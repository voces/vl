// A cursor query (definition, hover type, effects) answers from the entry file only. The
// merged module graph records every module's identifier occurrences, so an imported module's
// identifier at the same line and column as the cursor, with a narrower span, must not win the
// lookup (definition would jump into the other module and effects would go blank). Loads the
// real seed; self-ignores without one.

//
// Run with:  node --test tests/node/query_entry_only.ts

import { test } from "node:test";
import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { newCoreLacks } from "./support/lsp.ts";

// util.vl line 3 (0-based 2) holds `a` at column 9, inside main.vl's `farAway` on the same
// line, so the two files' occurrences overlap at (line 3, col 9).
const util = "export function far(a: i32): i32 {\n  const b = a\n  return a + b\n}\n";
const main = 'import { far } from "./util"\nfunction farAway(x: i32): i32 { x }\n' +
  "print(farAway(far(1)))\n";
const read: ModuleReader = (key: string) =>
  ({ "/proj/util.vl": util, "/proj/main.vl": main } as Record<string, string>)[key];

test("cursor queries answer from the entry file only", { skip: SEED_SKIP }, async () => {
  const checker = loadWasmChecker(COMPILER, () => {})!;
  // LSP coordinates: 0-based line 2, character 9 is inside `farAway` in main.vl.
  const def = (await checker.definitionSiteAt(main, "/proj/main.vl", read, 2, 9))?.range;
  const wantDef = '{"start":{"line":1,"character":9},"end":{"line":1,"character":16}}';
  if (JSON.stringify(def) !== wantDef) {
    throw new Error(`definition: want ${wantDef} (farAway's declaration), got ${JSON.stringify(def)}`);
  }
});

test("the effects at the cursor are the entry file's", { skip: SEED_SKIP, todo: newCoreLacks("the effects of a function (an open question for the owner)") }, async () => {
  const checker = loadWasmChecker(COMPILER, () => {})!;
  const eff = await checker.effectsAt!(main, "/proj/main.vl", read, 2, 9);
  const wantEff = "writes: none · reads: none · allocates: no · cost: 0 steps · I/O: none";
  if (eff !== wantEff) throw new Error(`effects: want ${wantEff}, got ${eff}`);
});
