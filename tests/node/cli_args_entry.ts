// The pump's host-only `args` entry (`compiler/cli_args.vl`), driven in-process on the seed the
// way the host drives it: argv in, the requests served, and the record and `--extern` defines it
// hands the host read back. Here because they are visible only in-process: std has no wasm
// embedding and the args entry is unreachable from VL. The refusals and help the host prints
// are tests/vl/cli_args_entry.test.vl.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER as SEED, SEED_SKIP } from "./support/vl.ts";

const skip = SEED_SKIP;
const ignore = !!SEED_SKIP;

type Exports = Record<string, (...args: number[]) => number>;

const CMD_DONE = 0;
const CMD_LIST_DIR = 1;
const CMD_READ_FILE = 2;
const CMD_PRINT_OUT = 4;
const CMD_PRINT_ERR = 5;
const CMD_REALPATH = 17;
const CMD_DEFINE = 19;

const compiled = ignore
  ? undefined
  : (await WebAssembly.instantiate(readFileSync(SEED), {})).module;

/** One pump session over `argv`, the host's trailing `--color=never` added. */
function pump(argv: string[]) {
  const exp = new WebAssembly.Instance(compiled!, {})
    .exports as unknown as Exports;
  exp.cliArgReset();
  for (const a of [...argv, "--color=never"]) {
    for (const c of a) exp.cliArgPush(c.codePointAt(0)!);
    exp.cliArgCommit();
  }
  const read = (len: string, at: string) => {
    const bytes = new Uint8Array(exp[len]());
    for (let i = 0; i < bytes.length; i++) bytes[i] = exp[at](i);
    return new TextDecoder().decode(bytes);
  };
  let out = "";
  const err: string[] = [];
  const defines: string[] = [];
  for (let guard = 0; guard < 1000; guard++) {
    const cmd = exp.cliNext();
    if (cmd === CMD_DONE) return { out, err, defines, code: exp.cliExitCode() };
    if (cmd === CMD_PRINT_OUT) out += read("cliCmdDataLen", "cliCmdDataAt");
    else if (cmd === CMD_PRINT_ERR) {
      err.push(read("cliCmdDataLen", "cliCmdDataAt"));
    } else if (cmd === CMD_DEFINE) {
      defines.push(read("cliCmdDataLen", "cliCmdDataAt"));
    } else if (cmd === CMD_REALPATH || cmd === CMD_READ_FILE) {
      exp.cliFileCommit(0);
    } else if (cmd === CMD_LIST_DIR) exp.cliDirCommit(0);
    else throw new Error(`the args entry asked for command ${cmd}`);
  }
  throw new Error("the pump never finished");
}

const args = (argv: string[]) =>
  pump(["args", "--color-stderr=never", "--stdout-tty=no", ...argv]);

function expect(what: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) throw new Error(`${what}\n  want: ${w}\n  got:  ${g}`);
}

test(
  "args entry: `vl run` parses into one record field per value, in order",
  { skip },
  () => {
    const r = args(["run", "p.vl", "a", "--extern", "N=1", "--", "--b"]);
    expect("rc", r.code, 0);
    expect(
      "record",
      r.out,
      [
        "vl-args",
        "cmd run",
        "engine wasmtime",
        "color auto",
        "file p.vl",
        "arg a",
        "arg --b",
        "extern N=1",
        "",
      ].join("\n"),
    );
    // A newline and a backslash in a value are escaped, so neither can split a field.
    expect(
      "escaped",
      args(["run", "-e", "a\\b\nc"]).out.split("\n")[4],
      "inline a\\\\b\\nc",
    );
  },
);

test(
  "pump: `vl test` hands each `--extern` to the host and refuses a malformed one",
  { skip },
  () => {
    expect(
      "defines",
      pump(["test", "--extern", "A=1", "--extern=B=2", "t.vl"]).defines,
      ["A=1", "B=2"],
    );
    const r = pump(["test", "--extern", "A=1", "--extern=B=2", "--help"]);
    expect("help first", [r.code, r.defines], [0, []]);
    const bad = pump(["test", "--extern", "A"]);
    expect("bad", [bad.code, bad.err], [2, [
      "vl test: `--extern A` — the value is spelled NAME=VALUE, e.g. `CTXB=0`",
    ]]);
    expect("colour", pump(["check", "--color=purple", "x.vl"]).err, [
      "vl: `--color=purple` — --color takes always, never, or auto",
    ]);
  },
);
