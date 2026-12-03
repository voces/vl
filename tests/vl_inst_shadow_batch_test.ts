// INST's shadow keeps per-slot tables (compiler/inst_shadow.vl) that `instShadowReset` empties at
// each prebuild through a hook, which the checker-state ratchet's walk cannot follow; the opt-out
// file names this test as the proof that the reset runs. On one compiler instance, a program's
// shadow rows must not depend on the program compiled before it. The shadow compiler is a 42 s
// build, so the test takes it from `$VL_SHADOW_COMPILER` (Sweep's shadow job builds it) and is
// skipped without it. No assertion library, per CLAUDE.md.

import { nativeEnv, ROOT, VL } from "./support/tree.ts";

const SHADOW = Deno.env.get("VL_SHADOW_COMPILER") ?? "";

// A holds many hole slots; B holds a slot whose own build declines, so its rows read the slot's
// recorded rows without B writing them, and A's would show through a reset that did not run. A
// shadow compiler with `instShadowReset` emptied fails this pair; a pair of programs that build
// every slot does not (their kept headers are consumed as they lower).
const A = `${ROOT}/tests/cases/functions/hole-fn-use-order-permutations.vl`;
const B =
  `${ROOT}/tests/cases/closures/error-record-if-joined-with-records-handed-to-hole-param-one-type.vl`;

/** Each file's `inst hole` shadow rows, from one `vl check --batch --codegen` run over `files`. */
const rows = async (files: string[]): Promise<Map<string, string[]>> => {
  const { stderr } = await new Deno.Command(VL, {
    args: [
      "check",
      "--batch",
      "--json",
      "--codegen",
      ...files,
      "--compiler",
      SHADOW,
    ],
    stdout: "piped",
    stderr: "piped",
    env: { ...nativeEnv(), VL_INST_SHADOW: "2", VL_IR_SHADOW: "1" },
  }).output();
  const out = new Map<string, string[]>(files.map((f) => [f, []]));
  for (const line of new TextDecoder().decode(stderr).split("\n")) {
    const m = line.match(/^\[ir\] (.+?): (\d+\t.*)$/);
    if (m && m[2].includes("inst hole") && out.has(m[1])) {
      out.get(m[1])!.push(m[2]);
    }
  }
  for (const v of out.values()) v.sort();
  return out;
};

Deno.test({
  name:
    "inst shadow: a program's rows are the same after another program on one instance",
  ignore: SHADOW === "",
  fn: async () => {
    const alone = new Map<string, string[]>();
    for (const f of [A, B]) alone.set(f, (await rows([f])).get(f)!);
    for (const [f, r] of alone) {
      if (r.length === 0) {
        throw new Error(
          `${f}: want inst hole rows (a shadow compiler), got none`,
        );
      }
    }
    for (const order of [[A, B], [B, A]]) {
      const got = await rows(order);
      const second = order[1];
      const want = alone.get(second)!.join("\n");
      const have = got.get(second)!.join("\n");
      if (have !== want) {
        throw new Error(
          `${second} after ${
            order[0]
          }: want its rows alone\n${want}\ngot\n${have}`,
        );
      }
    }
  },
});
