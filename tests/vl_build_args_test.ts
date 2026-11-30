// `vl build`'s input is the first argument that is neither a flag nor a flag's value (D18024): a
// flag may come before or after the file, and a path that begins with `-` is given after `--`.
// Any other argument is refused by name with exit 2, never ignored (D3574).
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

Deno.test({
  name:
    "build: every flag spelled right builds, and a misspelled or unknown one exits 2 naming it (D3574)",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "vl-build-args-" });
    try {
      await Deno.writeTextFile(`${dir}/p.vl`, "print(1)\n");
      const right: string[][] = [
        ["--names"],
        ["--no-validate"],
        ["--source-map"],
        ["--wat"],
        ["--initial-memory=1MiB"],
        ["--max-memory=16MiB"],
        ["--compiler", COMPILER],
      ];
      for (const f of right) {
        await Deno.remove(`${dir}/a.wasm`).catch(() => {});
        const r = await vl(["build", "p.vl", ...f, "-o", "a.wasm"], dir);
        if (r.code !== 0) {
          throw new Error(
            `vl build p.vl ${
              f.join(" ")
            }: want a module, got rc ${r.code}: ${r.err}`,
          );
        }
      }
      const wrong: [string[], string][] = [
        [["--bogus"], "unknown flag `--bogus`"],
        [["--name"], "unknown flag `--name`"],
        [["-O3 --names"], "unknown flag `-O3 --names`"],
        [["-03"], "unknown flag `-03`"],
        [["q.vl"], "a second input `q.vl`"],
      ];
      for (const [f, said] of wrong) {
        await Deno.remove(`${dir}/a.wasm`).catch(() => {});
        const r = await vl(["build", "p.vl", ...f, "-o", "a.wasm"], dir);
        const wrote = await Deno.stat(`${dir}/a.wasm`).then(
          () => true,
          () => false,
        );
        if (r.code !== 2 || !r.err.includes(said) || wrote) {
          throw new Error(
            `vl build p.vl ${
              f.join(" ")
            }: want exit 2 naming ${said} and no module, got rc ${r.code}, wrote ${wrote}: ${r.err}`,
          );
        }
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
