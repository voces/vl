// The seed's tokens and the import statements among them (`lsp/src/tokens.ts`), which rename,
// organize imports, auto-import and folding all read.
//   node --test tests/node/lsp_tokens_wasm.ts

import { test } from "node:test";
import { organizeImportEdits } from "../../lsp/src/typeFeatures.ts";
import { importStatements, localName, specAt } from "../../lsp/src/tokens.ts";
import { file, seedChecker } from "./support/lsp.ts";
import { SEED_SKIP } from "./support/vl.ts";

const eq = (got: unknown, want: unknown, what: string): void => {
  const [g, w] = [JSON.stringify(got), JSON.stringify(want)];
  if (g !== w) throw new Error(`${what}\n  want ${w}\n  got  ${g}`);
};

/** `path: name>local …` per import statement of `src`. */
const imports = (src: string): string[] =>
  importStatements(seedChecker().tokens(src)).map((s) =>
    `${s.path}:${(s.specs ?? []).map((p) => ` ${p.name.text}>${localName(p)}`).join("")}`
  );

test("imports: every spelling of a statement, and nothing that only looks like one", { skip: SEED_SKIP }, () => {
  const src = [
    'import { add, mul as times } from "./util"',
    '// import { fake } from "./comment"',
    "import {",
    "  // }",
    "  aa, // bb, cc",
    "  as,",
    '} from "./multi"',
    'import "./bare"',
    'import {} from "./empty"',
    'const s = "import { zz } from \\"./text\\""',
  ].join("\n");
  eq(imports(src), ["./util: add>add mul>times", "./multi: aa>aa as>as", "./bare:", "./empty:"], "statements");
});

test("imports: a statement still being typed is left out, and the next one is read", { skip: SEED_SKIP }, () => {
  for (const open of ["import", "import {", "import { a", "import { a,", "import { a }", "import { a } from"]) {
    eq(imports(`${open}\nimport { b } from "./b"\n`), ["./b: b>b"], open);
  }
});

test("imports: a position finds its specifier by name or alias, up to the end of the word", { skip: SEED_SKIP }, () => {
  const [{ specs }] = importStatements(seedChecker().tokens('import { add, mul as times } from "./util"'));
  const at = [8, 9, 12, 13, 14, 17, 18, 21, 26, 27].map((character) => specAt(specs!, { line: 0, character }));
  eq(at, [-1, 0, 0, -1, 1, 1, -1, 1, 1, -1], "specifier per column");
});

test("imports: dropping the last name takes its trailing comma along", { skip: SEED_SKIP }, () => {
  const src = 'import { // note\n  aa,\n  bb,\n} from "./m"\n';
  const dead = { start: { line: 2, character: 2 }, end: { line: 2, character: 4 } };
  eq(organizeImportEdits(file(src), [dead]).map((e) => e.newText), ['import { // note\n  aa,\n\n} from "./m"'], "a commented import keeps its layout");
});

test("tokens: a string never closed ends at its line", { skip: SEED_SKIP }, () => {
  const src = 'const a = "open\nconst b = 1\n';
  eq(seedChecker().tokens(src).map((t) => t.text), ["const", "a", "=", "const", "b", "=", "1"], "tokens");
});

test("tokens: spans are offsets into the source, across lines and wide characters", { skip: SEED_SKIP }, () => {
  const src = 'const é = "😀\n\\t" // 😀 end\r\nprint(é)\n';
  const toks = seedChecker().tokens(src);
  eq(toks.map((t) => src.slice(t.from, t.to)), ["const", "é", "=", '"😀\n\\t"', "// 😀 end", "print", "(", "é", ")"], "spans");
  eq(toks[3].end, { line: 1, character: 3 }, "a string's end on its last line");
});
