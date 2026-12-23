// D9.1 document highlights: `occurrencesAt`'s same-file occurrences of the symbol under the
// cursor, the declaration as the write. Seed-gated like the rest of the wasm suite.

import { test } from "node:test";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { documentHighlights } from "../../lsp/src/typeFeatures.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const SEED = COMPILER;
const seedExists = !SEED_SKIP;
const ignore = !seedExists;
const log = (_m: string) => {};

// `n` declared on line 0 col 4, used twice on line 1 (cols 6 and 10).
const src = "let n = 1\nprint(n + n)\n";
const key = "/proj/main.vl";
const read = (k: string): string | undefined => (k === key ? src : undefined);

test("document-highlight(wasm): decl + uses light up, decl classified write", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  // Cursor on the USE at line 1 col 6 — highlights still cover the decl.
  const occs = await checker.occurrencesAt(src, key, read, 1, 6);
  const highlights = documentHighlights(occs);
  const writes = highlights.filter((h) => h.kind === "write");
  if (writes.length !== 1) {
    throw new Error(`want exactly one write, got ${JSON.stringify(highlights)}`);
  }
  if (writes[0].range.start.line !== 0 || writes[0].range.start.character !== 4) {
    throw new Error(
      `want the write at 0:4 (the decl), got ${JSON.stringify(writes[0].range)}`,
    );
  }
  if (highlights.filter((h) => h.kind === "read").length !== 2) {
    throw new Error(`want two reads, got ${JSON.stringify(highlights)}`);
  }
});

test("document-highlight(wasm): a cursor off any binding yields no occurrences", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  // Line 1 col 0 is `p` of the builtin `print` call — not a tracked user binding.
  const refs = await checker.referencesAt(src, key, read, 1, 0, true);
  if (refs.length !== 0) {
    throw new Error(`want no occurrences, got ${JSON.stringify(refs)}`);
  }
});
