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
