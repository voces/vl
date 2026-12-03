// Run `scripts/gen-std.vl`, the generator of std's checked-in copies, on the native `vl`.

import { COMPILER, nativeEnv, ROOT, VL } from "./tree.ts";

/** `vl run scripts/gen-std.vl -- <args>` from the checkout root: its exit code and output. */
export const genStd = async (args: string[]): Promise<{ code: number; out: string }> => {
  const r = await new Deno.Command(VL, {
    args: ["run", "scripts/gen-std.vl", "--compiler", COMPILER, "--", ...args],
    cwd: ROOT,
    stdout: "piped",
    stderr: "piped",
    // The generator runs `vl check --std-exports=` itself, on this same binary.
    env: nativeEnv({ NO_COLOR: "1", VL_BIN: VL }),
  }).output();
  const dec = new TextDecoder();
  return { code: r.code, out: dec.decode(r.stdout) + dec.decode(r.stderr) };
};

/** The std hash `scripts/gen-std.vl` computes over the tree at `dir`. */
export const genStdHash = async (dir: string): Promise<string> => {
  const r = await genStd(["--hash", dir]);
  if (r.code !== 0) throw new Error(`gen-std --hash ${dir} exited ${r.code}:\n${r.out}`);
  return r.out.trim();
};
