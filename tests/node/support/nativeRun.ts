// Run an emitted module on the native host — `vl run <file>.wasm`, wasmtime — and classify the
// outcome (`tests/support/nativeOutcome.ts`): the executor `node --test` suites share.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { classifyRun, type NativeOutcome } from "../../support/nativeOutcome.ts";
import { COMPILER, VL } from "./vl.ts";

export type { NativeOutcome };

/** Run `wasm` on the native host, or with `engine` on that JavaScript engine through
 * `vl run --engine=<engine>` (a test pinning a JS engine's limits). The module file lives only for
 * the spawn. */
export const nativeRun = async (wasm: Uint8Array, engine?: "node"): Promise<NativeOutcome> => {
  const dir = mkdtempSync(join(tmpdir(), "vl-oracle-"));
  try {
    const file = join(dir, "m.wasm");
    writeFileSync(file, wasm);
    return await nativeRunFile(file, engine);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** Run the module at `file`, as `nativeRun` runs its bytes. */
export const nativeRunFile = (file: string, engine?: "node"): Promise<NativeOutcome> => {
  const r = spawnSync(VL, engine ? ["run", `--engine=${engine}`, file] : ["run", file], {
    env: { ...process.env, RUST_BACKTRACE: "0", NO_COLOR: "1", VL_COMPILER_WASM: COMPILER },
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
    throw new Error(
      `nativeRun: no native \`vl\` at ${VL} — build it: (cd scripts/vl-host && cargo build --release)`,
    );
  }
  if (r.error) throw r.error;
  return Promise.resolve(classifyRun({ success: r.status === 0, stdout: r.stdout, stderr: r.stderr }, engine));
};
