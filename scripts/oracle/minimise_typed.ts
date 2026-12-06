// Reduces a gen_typed.ts cell the compiled side gets wrong to a minimal witness, then ablates it.
// A reduction (a statement deleted, an expression replaced by the smallest one of its type) is kept
// only while the failure's class AND its message hold, and the oracle still runs the program.
// The ablation changes one ingredient of the witness at a time; the ingredients whose change makes
// the failure vanish are the family (CLAUDE.md: group by ablation, never by message).
// Siblings: scripts/day-one/reduce.vl and minimise.vl reduce day-one pairs by line removal over VL
// text and re-render their own axis plans; this one edits gen_typed.ts's typed tree, which only the
// TypeScript generator holds, so it cannot be a mode of theirs.
// Kind: reducer
//
//   node scripts/oracle/minimise_typed.ts --seed S --index K [--json OUT]
//   node scripts/oracle/minimise_typed.ts --report <verdicts.jsonl> [--all] [--gate] [--out report.md] [--json OUT]
// `--report` minimises every failing gen_typed cell of a `oracle.ts diff` verdict file (cells named
// `gt_s<S>_<K>`, regenerated from their seed) and groups them by family; only the clause-1 ones
// (wrong value, trap, invalid module) unless `--all`. `--gate` then fails unless every family is a
// filed open row's, by known/'s `typed` rules. NAMED_SEED names a compiler trap's site. Needs a
// fresh seed.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { type Blk, type Ex, generate, type Node, renderProgram, type St } from "./gen_typed.ts";
import { interpret } from "./oracle.ts";
import { KNOWN_DIR, listLines } from "./lists.ts";

const VL = process.env.VL ?? "scripts/vl-host/target/release/vl";
const SEED_WASM = process.env.SEED_WASM ?? "build/vl-compiler.wasm";
const CASE_TIMEOUT_MS = 20_000;

export type Failure = { cls: "MISMATCH" | "TRAP" | "COMPILER-TRAP" | "INVALID-WASM" | "REJECT" | "CHECK"; msg: string };

// A compiler message without its positions. Names stay: a reduction never renames, and a deleted
// declaration must not pass as the same refusal.
const norm = (m: string) => m.replace(/\b(at )?\d+:\d+\b/g, "_").trim().slice(0, 160);

// How the compiled side fails a program the oracle runs, or null when it agrees (or the oracle
// does not run it cleanly, which a reduction must never reach).
export function failureOf(src: string, dir: string): Failure | null | "oracle" {
  const o = interpret(src);
  if (o.kind !== "ok") return "oracle";
  const file = `${dir}/w.vl`;
  writeFileSync(file, src);
  const r = spawnSync(VL, ["run", "--compiler", SEED_WASM, file], { encoding: "utf8", timeout: CASE_TIMEOUT_MS });
  if (r.error) return { cls: "TRAP", msg: "timeout" };
  const err = r.stderr ?? "";
  if (r.status === 0) {
    const raw = r.stdout ?? "";
    const out = raw === "" ? [] : (raw.endsWith("\n") ? raw.slice(0, -1) : raw).split("\n");
    return out.join("\n") === o.out.join("\n") ? null : { cls: "MISMATCH", msg: "" };
  }
  if (/the compiler itself trapped/.test(err)) return { cls: "COMPILER-TRAP", msg: trapSite(file) };
  // A refusal is `vl check`'s report: its first `[ERROR]: ` line, and the stage in its summary.
  const at = /^\[ERROR\]: (.*)$/m.exec(err);
  if (/\((type|parse) error\)/.test(err) && at) return { cls: "CHECK", msg: norm(at[1]) };
  if (/failed to compile|failed to parse WebAssembly|translation error|Invalid input WebAssembly|failed to validate/.test(err)) {
    // The validator's complaint without its offsets and type indices.
    const v = /failed to validate inside [^:]*: ([^\n]*?)(\s*\(at offset|$)/m.exec(err)?.[1] ?? "";
    return { cls: "INVALID-WASM", msg: v.replace(/\$\w+/g, "$").trim() };
  }
  if (/emitProgram:|emit error|internal compiler error/.test(err)) {
    const line = err.split("\n").find((l) => /emitProgram:|internal compiler error/.test(l)) ?? "";
    return { cls: "REJECT", msg: norm(line.replace(/^\[ERROR\]: /, "")) };
  }
  if (at) return { cls: "CHECK", msg: norm(at[1]) };
  return { cls: "TRAP", msg: /wasm trap: ([^\n]*)/.exec(err)?.[1]?.trim() ?? "" };
}

// Where the compiler traps, by its three innermost function names, read from a seed built with
// `--names` (NAMED_SEED; `vl build compiler/entry.vl --names -o <seed>`). Without one it is "".
const NAMED = process.env.NAMED_SEED ?? "";
function trapSite(file: string): string {
  if (!NAMED) return "";
  const r = spawnSync(VL, ["run", "--compiler", NAMED, file], { encoding: "utf8", timeout: CASE_TIMEOUT_MS });
  const names = [...(r.stderr ?? "").matchAll(/vl!([A-Za-z0-9_]+)\$/g)].map((m) => m[1]);
  return names.slice(0, 3).join(" < ");
}

const sameFailure = (a: Failure | null | "oracle", b: Failure) =>
  a !== null && a !== "oracle" && a.cls === b.cls && a.msg === b.msg;

// Every statement list and every replaceable expression in the tree, outermost first.
function walk(root: Blk) {
  const blocks: Blk[] = [];
  const exprs: Ex[] = [];
  const stmts: St[] = [];
  const visit = (n: Node | St) => {
    if (typeof n === "string") return;
    if (n.kind === "b") { blocks.push(n); n.stmts.forEach(visit); return; }
    if (n.kind === "e") { if (n.leaf !== null) exprs.push(n); n.parts.forEach(visit); return; }
    stmts.push(n);
    (n.useAlt && n.alt ? n.alt : n.parts).forEach(visit);
  };
  visit(root);
  return { blocks, exprs, stmts };
}

// Delete statements, then shrink expressions, until neither moves.
export function minimise(root: Blk, want: Failure, dir: string, log = false): { root: Blk; tests: number } {
  let tests = 0;
  const holds = () => { tests++; return sameFailure(failureOf(renderProgram(root), dir), want); };
  let moved = true;
  while (moved) {
    moved = false;
    for (const b of walk(root).blocks) {
      // Halves first, then single statements, from the end (later statements use earlier names).
      for (let size = Math.max(1, b.stmts.length >> 1); size >= 1; size >>= 1) {
        for (let i = b.stmts.length - size; i >= 0; i -= size) {
          if (b.stmts.slice(i, i + size).some((x) => x.tag === "return")) continue;
          const cut = b.stmts.splice(i, size);
          if (holds()) { moved = true; if (log) console.error(`  - ${cut.length} stmt(s)`); } else b.stmts.splice(i, 0, ...cut);
        }
        if (size === 1) break;
      }
    }
    for (const e of walk(root).exprs) {
      if (e.parts.length === 1 && e.parts[0] === e.leaf) continue;
      const old = e.parts;
      e.parts = [e.leaf!];
      if (holds()) { moved = true; if (log) console.error(`  ~ ${e.leaf}`); } else e.parts = old;
    }
  }
  return { root, tests };
}

// ---- ablation ----

export type Ablation = { ingredient: string; outcome: string; needed: boolean };

function clone<T>(x: T): T { return structuredClone(x); }

// The edits that change one ingredient of the witness, each over a fresh copy of the tree.
function edits(root: Blk): { ingredient: string; apply: (r: Blk) => boolean }[] {
  const out: { ingredient: string; apply: (r: Blk) => boolean }[] = [];
  const { stmts } = walk(root);
  stmts.forEach((s, i) => {
    const at = (r: Blk) => walk(r).stmts[i];
    if (s.alt) {
      const what = s.tag === "generic" ? "generic" : "function";
      out.push({ ingredient: `${what} spelled ${s.useAlt ? "declared, not hole" : "hole, not declared"}`, apply: (r) => { const t = at(r); t.useAlt = !t.useAlt; return true; } });
    }
    for (const pa of s.pann ?? []) {
      out.push({ ingredient: "parameter annotated", apply: (r) => { const t = at(r); t.parts[pa.at] = pa.ann; return true; } });
    }
    if (s.tag === "decl" && s.ann !== undefined) {
      const on = s.parts[1] !== "";
      out.push({ ingredient: on ? "binding unannotated" : "binding annotated", apply: (r) => { const t = at(r); t.parts[1] = on ? "" : t.ann!; return true; } });
    }
    if (s.tag === "decl" && typeof s.parts[0] === "string" && s.parts[0].startsWith("let ")) {
      out.push({ ingredient: "`let` spelled `const`", apply: (r) => { const t = at(r); t.parts[0] = (t.parts[0] as string).replace(/^let /, "const "); return true; } });
    }
    if (s.tag === "frame") {
      out.push({
        ingredient: "body at top level, not in `run()`",
        apply: (r) => {
          const k = r.stmts.findIndex((x) => x.tag === "frame");
          if (k < 0) return false;
          const body = r.stmts[k].parts[1] as Blk;
          r.stmts.splice(k, 2, ...body.stmts);
          return true;
        },
      });
    }
  });
  return out;
}

export function ablate(root: Blk, dir: string): Ablation[] {
  return edits(root).map((e) => {
    const r = clone(root);
    if (!e.apply(r)) return { ingredient: e.ingredient, outcome: "n/a", needed: false };
    const f = failureOf(renderProgram(r), dir);
    const outcome = f === null ? "agrees" : f === "oracle" ? "oracle does not run it" : `${f.cls}${f.msg ? ": " + f.msg : ""}`;
    // An ingredient is needed when changing it makes the program run and agree.
    return { ingredient: e.ingredient, outcome, needed: f === null };
  });
}

// The constructs the witness still holds, read off its text: what a family is made of.
export function constructs(src: string): string[] {
  const c: [string, RegExp][] = [
    ["hole function", /^function \w+\((\w+(, )?)*\) /m],
    ["declared generic", /^function \w+</m],
    ["lambda", /=>/],
    ["closure write", /const w\d+ = \(\) =>/],
    ["`is` test", /\bis\b/],
    ["unwritten []", /\[\]/],
    ["Map", /Map\(\)/],
    ["null", /\bnull\b/],
    ["valued if", /\(if /],
    ["for-in", /\bfor \w+ in\b/],
    ["push", /\.push\(/],
    ["field write", /^\s*\w+(\.\w+)+ = /m],
    ["record", /\{ a: /],
    ["union", /\w \| (?!null)\w/],
    ["run() frame", /^function run\(\)/m],
  ];
  return c.filter(([, re]) => re.test(src)).map(([n]) => n);
}

export type Witness = { cell: string; failure: Failure; src: string; lines: number; tests: number; ablation: Ablation[]; family: string };

export function reduceCell(seed: number, index: number, dir: string): Witness | null {
  const { tree } = generate(seed, index);
  const f = failureOf(renderProgram(tree), dir);
  if (f === null || f === "oracle") return null;
  const { root, tests } = minimise(tree, f, dir);
  const src = renderProgram(root);
  const ablation = ablate(root, dir);
  const needed = ablation.filter((a) => a.needed).map((a) => a.ingredient).sort();
  // The family is the failure and what its ablation needs; the constructs it holds are reported, not keyed.
  const family = `${f.cls}${f.msg ? " " + f.msg : ""} | needs: ${needed.join("; ") || "-"}`;
  return { cell: `gt_s${seed}_${String(index).padStart(4, "0")}`, failure: f, src, lines: src.split("\n").length - 1, tests, ablation, family };
}

function renderWitness(w: Witness): string {
  return [
    `### ${w.cell} (${w.failure.cls}, ${w.lines} lines, ${w.tests} reductions tried)`,
    "",
    `holds: ${constructs(w.src).join(", ")}`,
    "",
    "```vl",
    w.src.trimEnd(),
    "```",
    "",
    "| ingredient changed | outcome | needed? |",
    "| --- | --- | --- |",
    ...w.ablation.map((a) => `| ${a.ingredient} | ${a.outcome} | ${a.needed ? "**yes**" : "no"} |`),
    "",
  ].join("\n");
}

// A filed family, as a known/ line `typed <row> <class-regex> <key-regex> [<witness-regex>]`: a
// reduced witness belongs to it when its class, its key (class, then the trap site or message) and,
// where given, its minimised text match. A regex writes a space as `\s`.
export type FamilyRule = { row: string; cls: RegExp; key: RegExp; src: RegExp | null };
export function familyRules(lines = listLines(KNOWN_DIR)): FamilyRule[] {
  return lines.map((l) => l.split("#")[0].trim()).filter((l) => l.startsWith("typed ")).map((l) => {
    const [, row, cls, key, src] = l.split(/\s+/);
    return { row, cls: new RegExp(`^(${cls})$`), key: new RegExp(key ?? ""), src: src ? new RegExp(src) : null };
  });
}
export function familyOf(w: { failure: Failure; src: string }, rules: FamilyRule[]): string | null {
  const key = `${w.failure.cls}${w.failure.msg ? " " + w.failure.msg : ""}`;
  return rules.find((r) => r.cls.test(w.failure.cls) && r.key.test(key) && (!r.src || r.src.test(w.src)))?.row ?? null;
}
// Whether a row is closed, by its status line; a fresh failure in a closed row's family is a regression.
function rowClosed(row: string): boolean {
  for (const dir of ["inventory", "inventory-2"]) {
    try {
      const t = readFileSync(new URL(`../../docs/internals/${dir}/${row}.md`, import.meta.url), "utf8");
      return /^\*\*closed/m.test(t);
    } catch { /* the other inventory */ }
  }
  return false;
}

// A verdict the gate never baselines: a wrong value, a trap (the program's or the compiler's), an
// invalid module. Refusals (emit or check) are minimised only under `--all`.
function clauseOne(r: { verdict: string; why?: string }): boolean {
  if (r.verdict === "DISAGREE" || r.verdict === "UNSOUND") return true;
  return r.verdict === "COMPILED-BAD" && !/emit error|emitProgram|internal compiler error/.test(r.why ?? "");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : ""; };
  const dir = mkdtempSync(`${tmpdir()}/gt-min-`);
  try {
    const ws: Witness[] = [];
    if (flag("--report")) {
      const cells = readFileSync(flag("--report"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
        .filter((r) => /^gt_s\d+_\d+$/.test(r.cell) && (args.includes("--all") ? r.verdict !== "AGREE" && r.verdict !== "SKIP" : clauseOne(r)));
      for (const r of cells) {
        const m = /^gt_s(\d+)_(\d+)$/.exec(r.cell)!;
        const w = reduceCell(Number(m[1]), Number(m[2]), dir);
        console.error(`${r.cell}: ${w ? `${w.failure.cls}, ${w.lines} lines` : "no longer fails"}`);
        if (w) ws.push(w);
      }
      const fams = new Map<string, Witness[]>();
      for (const w of ws) fams.set(w.family, [...(fams.get(w.family) ?? []), w]);
      const md = [`# gen_typed families: ${ws.length} failing cells, ${fams.size} families`, ""];
      for (const [f, list] of [...fams].sort((a, b) => b[1].length - a[1].length)) {
        list.sort((a, b) => a.lines - b.lines);
        md.push(`## ${list.length} × ${f}`, "", `cells: ${list.map((w) => w.cell).join(" ")}`, "", renderWitness(list[0]));
      }
      if (flag("--out")) writeFileSync(flag("--out"), md.join("\n")); else console.log(md.join("\n"));
      // `--gate`: every reduced family must be a filed open row's; an unmatched one, or one whose
      // row is closed, fails the run.
      if (args.includes("--gate")) {
        const rules = familyRules();
        let bad = 0;
        for (const w of ws) {
          const row = familyOf(w, rules);
          const why = row === null ? "no filed family" : rowClosed(row) ? `${row} is closed: a regression` : "";
          console.log(`typed gate: ${w.cell} ${w.failure.cls}${w.failure.msg ? " " + w.failure.msg : ""} -> ${row ?? "-"}${why ? "  RED: " + why : ""}`);
          if (why) bad++;
        }
        console.log(`typed gate: ${ws.length} clause-1 cell(s), ${bad} outside a filed open family`);
        if (bad) process.exitCode = 1;
      }
    } else {
      const w = reduceCell(Number(flag("--seed")), Number(flag("--index")), dir);
      if (!w) { console.log("the cell does not fail"); process.exit(1); }
      ws.push(w);
      console.log(renderWitness(w));
      console.log(`family: ${w.family}`);
    }
    if (flag("--json")) writeFileSync(flag("--json"), ws.map((w) => JSON.stringify(w)).join("\n") + "\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
