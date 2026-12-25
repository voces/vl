// A large file's tokens after an edit are those that a scan of the whole text gives.
import { test } from "node:test";
import { retokenized } from "../../lsp/src/retokenize.ts";
import { seedChecker } from "./support/lsp.ts";
import { assertEq, SEED_SKIP } from "./support/vl.ts";

const TEXT = `import { a } from "./a" // one
/* a comment
   on three lines
*/
function f(x: i32): string {
  const s = "é \\{x + 1} and \\{f(x)} end"
  const t = "\\{if x > 1 {
    "in \\{x}"
  } else { "no" }}"
  return s + t // "two" \`s\` and \`t\`,
  // \`x\`
}
print(f(3)); print("a\\"b")
`;
const PIECES = ["", "a", " ", "\n", "\"", "\\{", "}", "/*", "*/", "//", "{", "(", "x.y", "é", "'c'", "\n\n  if x {\n", "\"\\{x}\"", "1.5", "`", "`a`", "\n`"];

// Longer than the text that is always scanned whole.
const PAD = `//${"x".repeat(10_000)}\n`;

test("lsp-retokenize: an edit anywhere gives the tokens of the whole text", { skip: SEED_SKIP }, () => {
  const checker = seedChecker();
  for (let at = 0; at <= TEXT.length; at++) {
    for (const cut of [0, 1, 7]) {
      const put = PIECES[(at * 7 + cut) % PIECES.length];
      const now = TEXT.slice(0, at) + put + TEXT.slice(at + cut);
      checker.tokens(PAD + TEXT);
      const got = checker.tokens(PAD + now).slice(1).map((t) => ({
        ...t,
        start: { ...t.start, line: t.start.line - 1 },
        end: { ...t.end, line: t.end.line - 1 },
        from: t.from - PAD.length,
        to: t.to - PAD.length,
      }));
      assertEq(got, checker.tokens(now), `the tokens after ${JSON.stringify(put)} for ${cut} at ${at}`);
    }
  }
});

test("lsp-retokenize: only the lines that differ are scanned", { skip: SEED_SKIP }, () => {
  const checker = seedChecker();
  const parts: string[] = [];
  const now = TEXT.replace("f(3))", "f(3) +\n f(4))");
  const got = retokenized(TEXT, checker.tokens(TEXT), now, (part) => {
    parts.push(part);
    return checker.tokens(part);
  });
  assertEq(parts, ['print(f(3) +\n f(4)); print("a\\"b")'], "the scanned text");
  assertEq(got, checker.tokens(now), "the tokens");
});
