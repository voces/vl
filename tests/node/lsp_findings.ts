// The LSP's read of the checker's finding table (proposals/findings.md step 1): a finding the
// checker decides reaches the editor with the severity its code gives, the code and the span.

import { test } from "node:test";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const KEY = "/proj/main.vl";
const SRC = `export function f(k: i32): i32 {
  if k == 1 { return 1 }
  else if k == 2 { return 2 }
  else if k == 3 { return 3 }
  if k == null { return 9 }
  return 0
}
`;

test("lsp findings: the checker's table reaches the editor with its code's severity", {
  skip: !!SEED_SKIP,
}, async () => {
  const checker = loadWasmChecker(COMPILER, (_m: string) => {})!;
  const diags = await checker.check(SRC, KEY, () => undefined);
  const got = diags
    .filter((d) => d.code === "prefer-match" || d.code === "dead-null-test")
    .map((d) => [d.severity, d.code, d.range.start.line, d.range.start.character]);
  const want = [["hint", "prefer-match", 1, 2], ["warning", "dead-null-test", 4, 5]];
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`want ${JSON.stringify(want)}, got ${JSON.stringify(got)} (all: ${JSON.stringify(diags)})`);
  }
});
