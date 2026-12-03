// The seed reads `vl`'s command line, so a default seed that does not load stops `vl build`,
// the command a seed is rebuilt with. The remedy line names one command, and from a broken or
// ABI-less default seed that command alone restores a working `vl build`: refresh-compiler.sh
// --allow-refetch installs the published seed (here a `file://` release) and self-compiles.

import { COMPILER, exists, nativeEnv, ROOT, VL } from "./support/tree.ts";

const ENABLED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1" && exists(VL) &&
  exists(COMPILER);
const REMEDY = "scripts/refresh-compiler.sh --allow-refetch";

const run = async (
  cmd: string,
  args: string[],
  env: Record<string, string>,
) => {
  const out = await new Deno.Command(cmd, {
    args,
    cwd: ROOT,
    env: nativeEnv(env),
    stdout: "piped",
    stderr: "piped",
  }).output();
  const dec = new TextDecoder();
  return {
    code: out.code,
    text: dec.decode(out.stdout) + dec.decode(out.stderr),
  };
};

const sha256 = async (bytes: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map((b) => b.toString(16).padStart(2, "0")).join("");

for (
  const [what, bytes] of [
    ["a corrupt seed", new TextEncoder().encode("not a compiler")],
    [
      "a seed with no host ABI",
      new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]),
    ],
  ] as const
) {
  Deno.test({
    name:
      `seed recovery: from ${what}, the remedy line's command restores \`vl build\``,
    ignore: !ENABLED,
    fn: async () => {
      const dir = await Deno.makeTempDir({ prefix: "vl_seed_recovery_" });
      try {
        const seed = `${dir}/seed.wasm`;
        await Deno.writeFile(seed, bytes);
        const rel = `${dir}/release`;
        await Deno.mkdir(rel);
        const good = await Deno.readFile(COMPILER);
        await Deno.writeFile(`${rel}/vl-compiler.wasm`, good);
        await Deno.writeTextFile(
          `${rel}/vl-compiler.wasm.sha256`,
          `${await sha256(good)}  vl-compiler.wasm\n`,
        );
        await Deno.writeTextFile(`${dir}/p.vl`, "print(6 * 7)\n");
        const env = { VL_COMPILER_WASM: seed };
        const build = ["build", `${dir}/p.vl`, "-o", `${dir}/p.wasm`];

        const before = await run(VL, build, env);
        if (before.code !== 1 || !before.text.includes(REMEDY)) {
          throw new Error(
            `want rc 1 naming \`${REMEDY}\`, got ${before.code}:\n${before.text}`,
          );
        }
        const [script, ...flags] = REMEDY.split(" ");
        const fixed = await run("bash", [
          script,
          ...flags,
          "--no-fuel-sidecars",
        ], {
          ...env,
          VL,
          SEED: seed,
          OUT: seed,
          VL_SEED_BASE: `file://${rel}`,
        });
        if (fixed.code !== 0) {
          throw new Error(
            `the remedy failed, rc ${fixed.code}:\n${fixed.text}`,
          );
        }
        const after = await run(VL, build, env);
        if (after.code !== 0) {
          throw new Error(
            `vl build after the remedy, rc ${after.code}:\n${after.text}`,
          );
        }
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    },
  });
}
