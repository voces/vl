// W1a's shadow (`docs/internals/refactor-notes/2026-11-30-w1-whole-program-ir.md`): under
// `$VL_IR_PREBUILD=1` every function's IR is built before any is emitted and each claim compares
// its build with that one. The fixture's claims all agree, none is missing a prebuild, and the
// module is byte-identical to the one built without the switch. No assertion library, per CLAUDE.md.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) + needs the built binary + seed.
//
// @test-timing native

import { COMPILER, exists, nativeEnv, ROOT, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-ir-prebuild] skipped: missing vl binary or seed wasm.");
}

const FIXTURE = `${ROOT}/tests/ir-analyses/prebuild.vl`;

const build = async (
  out: string,
  extra: Record<string, string>,
): Promise<{ code: number; err: string }> => {
  const { code, stderr } = await new Deno.Command(VL, {
    args: ["build", FIXTURE, "--compiler", COMPILER, "-o", out],
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ NO_COLOR: "1", VL_NO_CACHE: "1", VL_COMPILE_CACHE: "0", ...extra }),
  }).output();
  return { code, err: new TextDecoder().decode(stderr) };
};

// The `w1a` rows of a build's `[ir] <path>: <n>\t<row>` lines, as `row -> n`.
const w1aRows = (err: string): Map<string, number> => {
  const rows = new Map<string, number>();
  for (const l of err.split("\n")) {
    const m = /^\[ir\] .*: (\d+)\t(w1a .*)$/.exec(l);
    if (m) rows.set(m[2], (rows.get(m[2]) ?? 0) + Number(m[1]));
  }
  return rows;
};

Deno.test({
  name: "vl-ir-prebuild: every claim agrees with its prebuilt IR, and the module is unchanged",
  ignore: !ENABLED,
  async fn() {
    const dir = await Deno.makeTempDir({ prefix: "vl-ir-prebuild-" });
    try {
      const on = await build(`${dir}/on.wasm`, { VL_IR_PREBUILD: "1", VL_IR_SHADOW: "1" });
      if (on.code !== 0) throw new Error(`want the shadow build to pass, got:\n${on.err}`);
      const off = await build(`${dir}/off.wasm`, {});
      if (off.code !== 0) throw new Error(`want the plain build to pass, got:\n${off.err}`);
      const rows = w1aRows(on.err);
      const agree = rows.get("w1a agree") ?? 0;
      const other = [...rows].filter(([k]) => k !== "w1a agree");
      if (agree !== 2 || other.length > 0) {
        throw new Error(
          `want 2 \`w1a agree\` rows (f, g) and no other w1a row, got:\n${
            [...rows].map(([k, n]) => `  ${n} ${k}`).join("\n")
          }`,
        );
      }
      const a = await Deno.readFile(`${dir}/on.wasm`);
      const b = await Deno.readFile(`${dir}/off.wasm`);
      if (a.length !== b.length || a.some((x, i) => x !== b[i])) {
        throw new Error(
          `want the module built under the shadow byte-identical to the plain one, got ${a.length} and ${b.length} bytes`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
