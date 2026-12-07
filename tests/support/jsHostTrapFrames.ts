// The playground's trap path, on Node: run a module through `playground/src/runtime.ts` and print,
// as one JSON array on stdout, the `at` lines of the report the seed renders for the trap
// (`compiler/trapHost.ts`), the report the playground shows under a runtime error. Exit 0 with the
// frames when the module traps, exit 3 when it runs clean. `tests/vl/trap_source_frames.test.vl`
// spawns it, so the JS host's frame offsets are graded on a JS engine and the test runner executes
// no wasm itself.
//
// Run: node tests/support/jsHostTrapFrames.ts <module.wasm> <seed.wasm>
import { readFileSync } from "node:fs";
import process from "node:process";
import { runWasmBytes } from "../../playground/src/runtime.ts";
import { type SeedExports, trapReport } from "../../compiler/trapHost.ts";

const wasm = new Uint8Array(readFileSync(process.argv[2]));
try {
  await runWasmBytes(wasm);
} catch (e) {
  const seed = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(process.argv[3])), {});
  const report = trapReport(
    seed.exports as SeedExports,
    wasm,
    "node",
    e instanceof Error ? e.message : String(e),
    e instanceof Error ? e.stack : undefined,
    (e as { codeOffsetDelta?: number } | null)?.codeOffsetDelta ?? 0,
  );
  if (report === undefined) {
    process.stderr.write("the seed has no trap renderer\n");
    process.exit(2);
  }
  const frames = report.split("\n").filter((l) => l.startsWith("    at ")).map((l) => l.trim());
  console.log(JSON.stringify(frames));
  process.exit(0);
}
process.exit(3);
