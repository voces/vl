// The playground's trap path, on Node: run a module through `playground/src/runtime.ts` and print,
// as one JSON array on stdout, the source frames `compiler/vlSrcSection.ts` joins against V8's
// stack, the same lines the playground shows under a runtime error. Exit 0 with the frames when
// the module traps, exit 3 when it runs clean. `tests/vl/trap_source_frames.test.vl` spawns it, so the
// JS reader is graded on a JS engine and the test runner executes no wasm itself.
//
// Run: node tests/support/jsHostTrapFrames.ts <module.wasm>
import { readFileSync } from "node:fs";
import process from "node:process";
import { runWasmBytes } from "../../playground/src/runtime.ts";
import { sourceFrames } from "../../compiler/vlSrcSection.ts";

const wasm = new Uint8Array(readFileSync(process.argv[2]));
try {
  await runWasmBytes(wasm);
} catch (e) {
  console.log(JSON.stringify(sourceFrames(wasm, e instanceof Error ? e.stack : undefined)));
  process.exit(0);
}
process.exit(3);
