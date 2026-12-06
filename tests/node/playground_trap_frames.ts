// THE TRAPPING INSTRUCTION'S LINE, IN THE PLAYGROUND.
//
// A trap's report names the `at <line>:<col>  in `fn`` frames the seed joins from the emitter's
// `vl-src` section against each frame's byte offset (`tests/vl/trap_source_frames.test.vl` grades
// the native host). This suite is the PLAYGROUND's half: `runProgram` enables the section for the
// run-path compile (`setEmitNames`), runs the module on the browser's `WebAssembly.instantiate`
// (`runtime.ts`), and on a trap asks the seed for the report `vl run` prints
// (`compiler/trapHost.ts`).
//
// The join key is V8's `wasm-function[N]:0xNNN` offset, and V8 is V8 whether it is Node's
// (here) or the browser's, so this grades the offsets the page reads. The EXPECTED frames are
// the ones `tests/vl/trap_source_frames.test.vl` asserts for the same program.
//
// Loads the real seed (`build/vl-compiler.wasm`). It runs under `node --test` (deno-deprecation.md
// J2): the join key is V8's, and Node's V8 is the JS engine the project keeps.
//
// Run: node --test tests/node/

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createWasmChecker, type Exports, type WasmChecker } from "../../lsp/src/wasmChecker.ts";
import { runProgram } from "../../playground/src/playground.ts";
import { sourceRunWorker } from "../../playground/nodeRunWorker.ts";
import { workerExecutor } from "../../playground/src/sandbox.ts";
import { COMPILER, SKIP } from "./support/vl.ts";

const assertEquals = <T>(actual: T, expected: T, msg?: string): void => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg ? msg + ": " : ""}expected ${e}, got ${a}`);
};


// One compiled Module, a fresh Instance per checker — the module is immutable and compiling
// is the expensive half, so every checker gets its own store (independent `setEmitNames`).
const module = SKIP ? undefined : new WebAssembly.Module(new Uint8Array(readFileSync(COMPILER)));
const seedChecker = (): WasmChecker => {
  if (!module) throw new Error(`no seed at ${COMPILER}`);
  const instance = new WebAssembly.Instance(module, {});
  return createWasmChecker(() => instance.exports as unknown as Exports);
};

const seed = () => (module ? new WebAssembly.Instance(module, {}).exports : undefined);
const frames = (report: string | undefined): string[] =>
  (report ?? "").split("\n").filter((l) => l.startsWith("    at ")).map((l) => l.trim());

// A trap INSIDE a function: `boom` is declared on line 3 and its out-of-bounds read is on
// line 7; the module-scope call that reaches it is on line 11. The lines differ from the
// declarations, so a regression to naming the declaration (or to no frames) cannot pass.
const TRAP_SRC = [
  "// line 1",
  "// line 2",
  "function boom(n: i32): i32 {",
  "  // line 4",
  "  const xs = [1, 2]",
  "  // line 6",
  "  return xs[n]",
  "}",
  "// line 9",
  "print(boom(0))",
  "print(boom(9))",
  "",
].join("\n");

test("playground-trap: a trap resolves to the instruction's source frames", { skip: SKIP }, async () => {
    const result = await runProgram(TRAP_SRC, seedChecker(), { execute: workerExecutor(sourceRunWorker), seed });
    // The run trapped, so it is surfaced as an error diagnostic (positionless) plus the
    // resolved frames — the same block `vl run` prints for this program.
    if (!result.diagnostics.some((d) => d.severity === "error")) {
      throw new Error(`expected a runtime-error diagnostic, got ${JSON.stringify(result.diagnostics)}`);
    }
    assertEquals(
      frames(result.trapReport),
      ["at main.vl:7:10  in `boom`", "at main.vl:11:1  in `__start__`"],
      "resolved trap frames",
    );
    assertEquals(
      result.trapReport?.split("\n")[0],
      "Error: wasm trap: out of bounds array access",
      "the report's head, as `vl run` words it",
    );
});

test("playground-trap: a clean run carries no trap report", { skip: SKIP }, async () => {
    const result = await runProgram("print(1 + 2)\n", seedChecker(), { execute: workerExecutor(sourceRunWorker), seed });
    if (result.diagnostics.some((d) => d.severity === "error")) {
      throw new Error(`unexpected errors: ${JSON.stringify(result.diagnostics)}`);
    }
    assertEquals(result.logs, ["3"], "captured output");
    if (result.trapReport !== undefined) {
      throw new Error(`a clean run must carry no report, got ${JSON.stringify(result.trapReport)}`);
    }
});

test("playground-trap: a module-scope trap names its own line", { skip: SKIP }, async () => {
    // Depth 1 — the out-of-bounds read is at module scope, on line 3.
    const src = ["// line 1", "// line 2", "const xs = [1, 2]", "print(xs[9])", ""].join("\n");
    const result = await runProgram(src, seedChecker(), { execute: workerExecutor(sourceRunWorker), seed });
    if (!result.diagnostics.some((d) => d.severity === "error")) {
      throw new Error(`expected a runtime-error diagnostic, got ${JSON.stringify(result.diagnostics)}`);
    }
    assertEquals(frames(result.trapReport), ["at main.vl:4:7  in `__start__`"], "module-scope frame");
});
