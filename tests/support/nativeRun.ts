// Run an emitted module on the native host — `vl run <file>.wasm`, wasmtime — and classify the
// outcome (`nativeOutcome.ts`). This is the corpus oracle's executor: the seed's bytes run where a
// user's program runs, not on the test runner's own engine.

import { classifyRun, type NativeOutcome } from "./nativeOutcome.ts";
import { VL } from "./tree.ts";

export type { NativeOutcome };

/** Run `wasm` on the native host, or with `engine` on that JavaScript engine through
 * `vl run --engine=<engine>` (a test pinning a JS engine's limits). The module file lives only for
 * the spawn; a trap is classified only on wasmtime, whose messages `TRAP_REASONS` names. */
export const nativeRun = async (wasm: Uint8Array, engine?: "node"): Promise<NativeOutcome> => {
  const file = await Deno.makeTempFile({ prefix: "vl-oracle-", suffix: ".wasm" });
  try {
    await Deno.writeFile(file, wasm);
    return await nativeRunFile(file, engine);
  } finally {
    await Deno.remove(file);
  }
};

/** Run the module at `file`, as `nativeRun` runs its bytes. */
export const nativeRunFile = async (file: string, engine?: "node"): Promise<NativeOutcome> => {
  let out: Deno.CommandOutput;
  try {
    out = await new Deno.Command(VL, {
      args: engine ? ["run", `--engine=${engine}`, file] : ["run", file],
      env: { RUST_BACKTRACE: "0", NO_COLOR: "1" },
      stdout: "piped",
      stderr: "piped",
    }).output();
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
    throw new Error(
      `nativeRun: no native \`vl\` at ${VL} — build it: (cd scripts/vl-host && cargo build --release)`,
    );
  }
  const dec = new TextDecoder();
  return classifyRun(
    { success: out.success, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) },
    engine,
  );
};
