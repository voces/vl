// FNREP R1's controls (fnrep-r1-plan §6): `scripts/fnrep-shadow.vl --check` must pass on its own
// controls (D18057's witness at lost=1, D18092's repro at lost=0, a program with no function
// value at lost=0), and must FAIL when a program it gates carries a `lost` the allow list does
// not name, here D18057's witness marked `@run`. A gate that cannot fail is no gate.
//
// GATING: `SELFHOST_NATIVE_ALIGN=1` and the vl binary and seed, as the other `vl_*` suites.
// No assertion library, per CLAUDE.md: failures throw with want and got.
import { COMPILER, exists, nativeEnv, ROOT, VL } from "./support/tree.ts";

const ENABLED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1" && exists(VL) &&
  exists(COMPILER);

const check = async (path: string) => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args: ["run", "scripts/fnrep-shadow.vl", "--", "--check", path],
    cwd: ROOT,
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ JOBS: "2" }),
  }).output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout) + dec.decode(stderr) };
};

Deno.test({
  name: "fnrep shadow: the controls pass",
  ignore: !ENABLED,
  fn: async () => {
    const r = await check("scripts/fnrep-shadow/controls");
    if (r.code !== 0 || !r.out.includes("controls ok")) {
      throw new Error(`want exit 0 and "controls ok", got exit ${r.code}:\n${r.out}`);
    }
  },
});

Deno.test({
  name: "fnrep shadow: a lost the allow list does not name fails the gate",
  ignore: !ENABLED,
  fn: async () => {
    const dir = await Deno.makeTempDir({ prefix: "fnrep-shadow-neg." });
    try {
      const src = await Deno.readTextFile(
        `${ROOT}/scripts/fnrep-shadow/controls/d18057-lost.vl`,
      );
      await Deno.writeTextFile(`${dir}/d18057-run.vl`, `// @run\n${src}`);
      const r = await check(dir);
      if (r.code !== 1 || !r.out.includes("missing=hinc")) {
        throw new Error(
          `want exit 1 naming the lost member hinc, got exit ${r.code}:\n${r.out}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
