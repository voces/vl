// THE PLAYGROUND'S SAMPLES RUN WHEN PICKED. Picking a sample runs it with no opt-in
// (`loadSample` in `playground/src/main.ts`), on the grounds that a sample is ours and
// terminates. This suite holds every sample to that: each one compiles on the seed and runs to
// completion with output, through the same `runProgram`/`runProject` the page's Run calls, except
// the one sample that exists to show a diagnostic, which must fail to compile and not run.
//
// Loads the real seed (`build/vl-compiler.wasm`); skips with a build note when it is missing,
// except under SELFHOST_NATIVE_ALIGN=1.
//
// Run: node --test tests/node/
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createWasmChecker, type Exports, type WasmChecker } from "../../lsp/src/wasmChecker.ts";
import { runProgram, runProject } from "../../playground/src/playground.ts";
import { sourceRunWorker } from "../../playground/nodeRunWorker.ts";
import { workerExecutor } from "../../playground/src/sandbox.ts";
import { SAMPLES } from "../../playground/src/samples.ts";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";

const module = SEED_SKIP ? undefined : new WebAssembly.Module(new Uint8Array(readFileSync(COMPILER)));
const seedChecker = (): WasmChecker => {
  if (!module) throw new Error(`no seed at ${COMPILER}`);
  const instance = new WebAssembly.Instance(module, {});
  return createWasmChecker(() => instance.exports as unknown as Exports);
};

// The sample whose purpose is a diagnostic; every other sample must run clean.
const isErrorSample = (name: string): boolean => name.startsWith("error ");

for (const sample of SAMPLES) {
  test(`playground sample runs when picked: ${sample.name}`, { skip: SEED_SKIP }, async () => {
    const checker = seedChecker();
    const files = Object.fromEntries(sample.files.map((f) => [f.name, f.source]));
    const entry = sample.files[0]!.name;
    const result = sample.files.length > 1
      ? await runProject(files, entry, checker, { execute: workerExecutor(sourceRunWorker) })
      : await runProgram(files[entry]!, checker, { execute: workerExecutor(sourceRunWorker) });
    const errors = result.diagnostics.filter((d) => d.severity === "error");
    if (isErrorSample(sample.name)) {
      if (errors.length === 0 || result.compiled) {
        throw new Error(`want a compile error and no run, got ${errors.length} errors, compiled=${result.compiled}`);
      }
      return;
    }
    if (errors.length > 0) {
      throw new Error(`want a clean run, got: ${errors.map((d) => d.message).join("; ")}`);
    }
    if (result.logs.length === 0) throw new Error("want printed output, got none");
  });
}

test("playground samples: exactly one sample is the diagnostic sample", () => {
  const n = SAMPLES.filter((s) => isErrorSample(s.name)).length;
  if (n !== 1) throw new Error(`want 1 error sample, got ${n}`);
});
