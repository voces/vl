// gen_typed.ts's contract: a seed and an index reproduce a program byte for byte, every program
// parses in the oracle's own parser, and the minimiser's reductions keep the tree renderable.

import { test } from "node:test";
import { generate, renderProgram } from "../../scripts/oracle/gen_typed.ts";
import { parse } from "../../scripts/oracle/syntax.ts";

test("gen_typed: the same (seed, index) writes the same program", () => {
  for (const [s, k] of [[1, 0], [1, 7], [3, 49], [42, 3]]) {
    const a = renderProgram(generate(s, k).tree), b = renderProgram(generate(s, k).tree);
    if (a !== b) throw new Error(`gen_typed seed ${s} index ${k}: two runs differ\nwant:\n${a}\ngot:\n${b}`);
  }
});

test("gen_typed: different indices write different programs", () => {
  const seen = new Set<string>();
  for (let k = 0; k < 20; k++) seen.add(renderProgram(generate(1, k).tree));
  if (seen.size < 20) throw new Error(`gen_typed seed 1: want 20 distinct programs of 20, got ${seen.size}`);
});

test("gen_typed: every program of the pinned set parses in the oracle", () => {
  for (const s of [1, 2, 3]) {
    for (let k = 0; k < 50; k++) {
      const src = renderProgram(generate(s, k).tree);
      try {
        parse(src);
      } catch (e) {
        throw new Error(`gen_typed seed ${s} index ${k}: want a parse, got ${e instanceof Error ? e.message : e}\n${src}`);
      }
    }
  }
});

// The nightly gate's control: a reduced family on a filed key matches its row, and one no rule
// names matches none, so it reds (minimise_typed.ts --gate).
test("gen_typed gate: a filed family matches its row and an unfiled one matches none", async () => {
  const { familyOf, familyRules } = await import("../../scripts/oracle/minimise_typed.ts");
  const rules = familyRules();
  const filed = { failure: { cls: "COMPILER-TRAP" as const, msg: "tyAt < tyIsOpenNullHole < noteIfHoleJoin" }, src: "const v = []\n" };
  const got = familyOf(filed, rules);
  if (got !== "hole-join-checker-trap") throw new Error(`gate control: want hole-join-checker-trap for the noteIfHoleJoin trap, got ${got}`);
  const fresh = { failure: { cls: "COMPILER-TRAP" as const, msg: "noSuchFunction < neverFiled" }, src: "print(1)\n" };
  const none = familyOf(fresh, rules);
  if (none !== null) throw new Error(`gate control: want no family for an unfiled trap site, got ${none}`);
  const wrong = { failure: { cls: "MISMATCH" as const, msg: "" }, src: "print(1)\n" };
  const w = familyOf(wrong, rules);
  if (w !== null) throw new Error(`gate control: want no family for a bare wrong value, got ${w}`);
});
