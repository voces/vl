// OPENING A SHARED LINK RUNS IT ONCE. The page resolves a load with `initialLoad`
// (`playground/src/projects.ts`): a URL hash decoded by `share.ts` becomes the entry buffer and
// is run when the compiler is ready; a remembered session or the default sample loads without
// running. This suite takes a source through the link format and the load decision, then
// through the page's Run path in the run worker, as the page's readiness block does.
//
// Loads the real seed (`build/vl-compiler.wasm`); skips with a build note when it is missing,
// except under SELFHOST_NATIVE_ALIGN=1.
//
// Run: node --test tests/node/
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createWasmChecker, type Exports } from "../../lsp/src/wasmChecker.ts";
import { sourceRunWorker } from "../../playground/nodeRunWorker.ts";
import { runProgram } from "../../playground/src/playground.ts";
import { initialLoad } from "../../playground/src/projects.ts";
import { SAMPLES } from "../../playground/src/samples.ts";
import { workerExecutor } from "../../playground/src/sandbox.ts";
import { decodeHash, encodeSource } from "../../playground/src/share.ts";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";

const same = (got: unknown, want: unknown, what: string): void => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`${what}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }
};

const LAST = { sampleIndex: 1, files: [{ name: "main.vl", source: "print(5)\n" }] };

test("run on load: a shared link runs, and its source is the entry buffer", { skip: SEED_SKIP }, async () => {
  const src = "const x = 6\nprint(x * 7)\n";
  const shared = await decodeHash(await encodeSource(src));
  const load = initialLoad(shared, null, SAMPLES, "main.vl");
  same([load.runOnLoad, load.sampleIndex], [true, 0], "runOnLoad, sampleIndex");
  const entry = load.files.find((f) => f.name === "main.vl")?.source;
  same(entry, src, "entry buffer");
  const instance = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array(readFileSync(COMPILER))), {});
  const checker = createWasmChecker(() => instance.exports as unknown as Exports);
  const r = await runProgram(entry!, checker, { execute: workerExecutor(sourceRunWorker) });
  same(r.logs, ["42"], "output");
});

test("run on load: a remembered session or the default sample does not run", () => {
  const last = initialLoad(null, LAST, SAMPLES, "main.vl");
  same([last.runOnLoad, last.sampleIndex, last.files], [false, 1, LAST.files], "last session");
  const fresh = initialLoad(null, null, SAMPLES, "main.vl");
  same([fresh.runOnLoad, fresh.sampleIndex, fresh.files], [false, 0, SAMPLES[0]!.files], "default sample");
});

test("run on load: a shared link wins over the remembered session", () => {
  const load = initialLoad("print(9)\n", LAST, SAMPLES, "main.vl");
  same([load.runOnLoad, load.sampleIndex], [true, 0], "runOnLoad, sampleIndex");
  same(load.files.find((f) => f.name === "main.vl")?.source, "print(9)\n", "entry buffer");
});

test("run on load: a session whose sample is gone keeps its buffers under sample 0", () => {
  const load = initialLoad(null, { ...LAST, sampleIndex: 999 }, SAMPLES, "main.vl");
  same([load.runOnLoad, load.sampleIndex, load.files], [false, 0, LAST.files], "stale session");
});
