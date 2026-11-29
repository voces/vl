// `vl build`'s input is the first argument that is neither a flag nor a flag's value (D18024): a
// flag may come before or after the file, and a path that begins with `-` is given after `--`.
//
// @test-timing native

import { COMPILER, exists, nativeEnv, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-build-args] skipped — missing vl binary or seed wasm.");
}

const vl = async (args: string[], cwd: string) => {
  const { code, stderr } = await new Deno.Command(VL, {
    args,
    cwd,
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1" }),
  }).output();
  return { code, err: new TextDecoder().decode(stderr) };
};

Deno.test({
  name:
    "build: a flag before the input file is a flag, and `--` gives a dash-led path",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl-build-args-" });
    try {
      await Deno.writeTextFile(`${dir}/p.vl`, "print(1)\n");
      await Deno.writeTextFile(`${dir}/-dash.vl`, "print(2)\n");
      const spellings: string[][] = [
        ["build", "--names", "p.vl", "-o", "a.wasm"],
        ["build", "-o", "a.wasm", "p.vl"],
        ["build", "--compiler", COMPILER, "p.vl", "-o", "a.wasm"],
        ["build", "p.vl", "--names", "-o", "a.wasm"],
        ["build", "-o", "a.wasm", "--", "-dash.vl"],
      ];
      for (const args of spellings) {
        await Deno.remove(`${dir}/a.wasm`).catch(() => {});
        const r = await vl(args, dir);
        const wrote = await Deno.stat(`${dir}/a.wasm`).then(
          () => true,
          () => false,
        );
        if (r.code !== 0 || !wrote) {
          throw new Error(
            `vl ${
              args.join(" ")
            }: want a.wasm written, got rc ${r.code}: ${r.err}`,
          );
        }
      }
      // No input left once the flags are read is the usage error, never a flag read as a path.
      const none = await vl(["build", "--names", "-o", "a.wasm"], dir);
      if (
        none.code === 0 || !none.err.includes("missing the <file.vl> input")
      ) {
        throw new Error(
          `vl build --names -o a.wasm: want the missing-input usage error, got rc ${none.code}: ${none.err}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
