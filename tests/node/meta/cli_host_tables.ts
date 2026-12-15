// The tables the CLI's VL brain (`compiler/cli.vl`, `compiler/cli_args.vl`) and its Rust
// host (`scripts/vl-host/src/main.rs`) each spell, held to one answer.
// A pure source scan: no seed, no binary.
//
// 1. Exit codes. `cli.vl` names its codes in `CliExit` and the `EXIT_*` consts;
//    the host names every code it exits with as an `EXIT_*` const of the same
//    value, never a bare `process::exit(<n>)`; `docs/internals/cli-design.md` §Exit codes
//    is the table a caller reads. All three must list the same codes, and no
//    `cliExit` write in `cli.vl` may go back to a bare number.
// 2. Value-taking flags. `argsValueFlags` (cli_args.vl) decides which token a help
//    scan skips as a flag's VALUE; `cliParseArgs` decides which flags take one. A
//    flag the parser takes a value for and the scan does not list makes
//    `vl check <flag> --help` print help instead of the usage error.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ROOT } from "../support/tree.ts";

const CLI_VL = readFileSync(`${ROOT}/compiler/cli.vl`, "utf8");
const CLI_ARGS_VL = readFileSync(`${ROOT}/compiler/cli_args.vl`, "utf8");
const MAIN_RS = readFileSync(`${ROOT}/scripts/vl-host/src/main.rs`, "utf8");
const DESIGN = readFileSync(`${ROOT}/docs/internals/cli-design.md`, "utf8");

function same(what: string, want: string[], got: string[]) {
  const w = [...new Set(want)].sort().join(", ");
  const g = [...new Set(got)].sort().join(", ");
  if (w !== g) throw new Error(`${what}\n  want: ${w}\n  got:  ${g}`);
}

// The body of a top-level `function <name>(` in `src`, up to the next line that
// is a lone `}` at column 0.
function body(src: string, head: RegExp, what: string): string {
  const m = head.exec(src);
  if (!m) throw new Error(`${what}: not found`);
  const rest = src.slice(m.index);
  const end = rest.search(/\n}\n/);
  if (end < 0) throw new Error(`${what}: no closing brace`);
  return rest.slice(0, end);
}

test("exit codes: cli.vl, the host and cli-design.md list one table", () => {
  const union = /^type CliExit = ([0-9 |]+)$/m.exec(CLI_VL);
  if (!union) throw new Error("cli.vl: `type CliExit = …` not found");
  const members = union[1].split("|").map((s) => s.trim());

  const consts = new Map<string, string>();
  for (const m of CLI_VL.matchAll(/^const (EXIT_[A-Z_]+) = (\d+)/gm)) {
    consts.set(m[1], m[2]);
  }
  same("cli.vl: the EXIT_* consts against CliExit", members, [
    ...consts.values(),
  ]);

  const from = DESIGN.indexOf("## Exit codes");
  const to = DESIGN.indexOf("\n## ", from + 1);
  const doc = DESIGN.slice(from, to < 0 ? DESIGN.length : to);
  const rows = [...doc.matchAll(/^\| (\d+) \|/gm)].map((m) => m[1]);
  if (rows.length === 0) {
    throw new Error("cli-design.md: no rows under `## Exit codes`");
  }
  same("cli-design.md §Exit codes against CliExit", members, rows);

  // Every code the host exits with is a named const, and each holds cli.vl's value.
  const hostConsts = new Map<string, string>();
  for (const m of MAIN_RS.matchAll(/^const (EXIT_[A-Z_]+): i32 = (\d+);$/gm)) {
    hostConsts.set(m[1], m[2]);
  }
  for (const name of ["EXIT_FAILED", "EXIT_USAGE", "EXIT_COMPILER_BUG"]) {
    if (!hostConsts.has(name)) {
      throw new Error(`main.rs: \`const ${name}\` not found`);
    }
  }
  for (const [name, value] of hostConsts) {
    if (consts.get(name) !== value) {
      throw new Error(`${name}: cli.vl ${consts.get(name)}, main.rs ${value}`);
    }
  }
  const bareHost = [...MAIN_RS.matchAll(/^.*process::exit\(\d+\).*$/gm)]
    .map((m) => m[0].trim());
  if (bareHost.length > 0) {
    throw new Error(
      `main.rs exits with a bare code:\n  ${bareHost.join("\n  ")}`,
    );
  }

  const bare = [...CLI_VL.matchAll(/^.*\b(cliExit|exit) = \d+.*$/gm)]
    .map((m) => m[0].trim());
  if (bare.length > 0) {
    throw new Error(`cli.vl writes a bare exit code:\n  ${bare.join("\n  ")}`);
  }
});

// The flags each subcommand's `cliParseArgs` arm takes a value for: an arm that
// advances `i`. An arm with no `sub == "…"` test applies to every subcommand.
function vlValueFlags(): Map<string, string[]> {
  const parse = body(CLI_VL, /^function cliParseArgs\(\)/m, "cliParseArgs");
  const loop = parse.slice(parse.indexOf("let i = 1"));
  const arms = loop.split(/\n {4}} else if |\n {4}if /).slice(1);
  const out = new Map<string, string[]>();
  for (const sub of ["check", "fmt", "test", "type"]) out.set(sub, []);
  for (const whole of arms) {
    const close = whole.indexOf("\n    }");
    const arm = close < 0 ? whole : whole.slice(0, close);
    const open = arm.indexOf("{\n");
    const cond = arm.slice(0, open);
    if (!/\bi = i \+ 1\b/.test(arm.slice(open))) continue;
    const subs = [...cond.matchAll(/sub == "([a-z]+)"/g)].map((m) => m[1]);
    const flags = [...cond.matchAll(/\ba == "([^"]+)"/g)].map((m) => m[1]);
    if (flags.length === 0) throw new Error(`no flag in arm: ${cond}`);
    for (const sub of subs.length > 0 ? subs : [...out.keys()]) {
      out.get(sub)!.push(...flags);
    }
  }
  return out;
}

function scanValueFlags(sub: string): string[] {
  const fn = body(CLI_ARGS_VL, /^function argsValueFlags\(/m, "argsValueFlags");
  const arm = new RegExp(`if cmd == "${sub}" \\{\\s*return \\[([^\\]]*)\\]`)
    .exec(fn);
  if (!arm) throw new Error(`argsValueFlags: no "${sub}" arm`);
  return [...arm[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

// `cliTakeExterns` takes `vl test`'s `--extern`s out of the argv before `cliParseArgs`
// sees it, so only the help scan lists it. Every other flag is in both tables: the
// token after a value-taking flag is always its value (owner ruling 2026-10-14), so
// `vl check --budget --help` is the same usage error, exit 2, as
// `vl check --severity --help`.
const SCAN_ONLY: Record<string, string[]> = { test: ["--extern"] };

test("value-taking flags: argsValueFlags agrees with cliParseArgs", () => {
  const vl = vlValueFlags();
  if (!vl.get("check")!.includes("--severity")) {
    throw new Error("the cliParseArgs scan lost `--severity`; it is broken");
  }
  for (const [sub, flags] of vl) {
    const scan = scanValueFlags(sub).filter((f) =>
      !(SCAN_ONLY[sub] ?? []).includes(f)
    );
    same(`\`vl ${sub}\`: argsValueFlags against cliParseArgs`, flags, scan);
  }
});
