// D18356 split a generic's instances by its pins' declared names, but only for a body that holds
// a per-instance pick. This pins the other half (D15262): two records of one shape through a
// generic that picks nothing per instance still build ONE instance, so the module has as many
// functions as the same program called with one record.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) and requires the built binary and seed wasm.
//
// @test-timing native

import { COMPILER, exists, ROOT, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-instance-split-pin] skipped — missing vl binary or seed wasm.");
}

const WASM_DIS = `${ROOT}/node_modules/.bin/wasm-dis`;

// The number of functions the module `src` builds to.
const funcCount = async (src: string): Promise<number> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_inst_split_" });
  try {
    await Deno.writeTextFile(`${dir}/x.vl`, src);
    const b = await new Deno.Command(VL, {
      args: ["build", `${dir}/x.vl`, "-o", `${dir}/x.wasm`, "--compiler", COMPILER],
      stdout: "piped",
      stderr: "piped",
      env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std` },
    }).output();
    if (b.code !== 0) throw new Error(`vl build failed:\n${new TextDecoder().decode(b.stderr)}`);
    const d = await new Deno.Command(WASM_DIS, { args: [`${dir}/x.wasm`], stdout: "piped" }).output();
    return new TextDecoder().decode(d.stdout).split("\n").filter((l) => l.startsWith(" (func ")).length;
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const HEAD = "type P = { x: i32 }\ntype Q = { x: i32 }\n" +
  "function firstX<T>(xs: T[]): T { return xs[0] }\n" +
  "const p: P = { x: 1 }\nconst q: Q = { x: 2 }\n";

Deno.test({
  name: "instance split pin: same-shape records with no per-instance pick share one instance",
  ignore: !ENABLED || !exists(WASM_DIS),
  fn: async () => {
    const one = await funcCount(HEAD + "print(firstX([p]).x)\nprint(firstX([p]).x)\n");
    const two = await funcCount(HEAD + "print(firstX([p]).x)\nprint(firstX([q]).x)\n");
    if (one !== two) {
      throw new Error(`want one instance for P and Q (same function count)\n  want ${one}\n  got  ${two}`);
    }
  },
});
