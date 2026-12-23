// The seed's checker for the editor tests, and a document as the import edits read it. A test
// using either is skipped with `SEED_SKIP` when no seed is built.

import { sourceTextOf } from "../../../lsp/src/features.ts";
import type { SourceText } from "../../../lsp/src/typeFeatures.ts";
import type { WasmChecker } from "../../../lsp/src/wasmChecker.ts";
import { loadWasmChecker } from "../../../lsp/src/wasmCheckerNode.ts";
import { COMPILER, SEED_SKIP } from "./vl.ts";

const loaded = SEED_SKIP ? undefined : loadWasmChecker(COMPILER, () => {});

export const seedChecker = (): WasmChecker => {
  if (loaded === undefined) throw new Error("no compiler seed");
  return loaded;
};

export const file = (text: string): SourceText => sourceTextOf(text, seedChecker());
