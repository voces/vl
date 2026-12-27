// LOSSLESS RECOVERY, STAGE 1 — THE EDITOR PAYOFF, through the LSP's own path.
//
// The server compiles on every keystroke, so a file is mid-edit — and therefore
// syntactically broken — most of the time it is being read. Until now ANY parse
// diagnostic made `checkSrc` return before the checker ran, so the moment a brace
// was missing the editor lost EVERY type diagnostic in the file: squiggles
// vanished wholesale, and came back only when the syntax was repaired.
//
// The stage-1 rule (spec D2.2) lifts that bail for files whose
// every parse diagnostic is a LOSSLESS recovery — the unbraced-body arm, where
// the recovered statement is exactly the one the user wrote. This suite asserts
// it at the surface the LSP actually uses (`wasmChecker.check` / `.lint` /
// `.hoverTypeAt`), not just at the CLI: the driver has SIX pipeline entry points
// past the parser and they were gated one by one, so a CLI-only test would pass
// with the editor path still bailing.
//
// Seed-gated (self-ignores without `build/vl-compiler.wasm`), like every other
// `lsp_*_wasm_test.ts`; wired into ci.yml's "Editor features on the wasm
// compiler" step, which is what makes it run in CI at all.

import { test } from "node:test";
import { newCoreLacks } from "./support/lsp.ts";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { codeActionsAt, completionsAt } from "../../lsp/src/features.ts";
import { planRenameAt } from "../../lsp/src/rename.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const SEED = COMPILER;
const seedExists = !SEED_SKIP;
const ignore = !seedExists;
const logs: string[] = [];
const log = (m: string) => logs.push(m);
const noSiblings = () => undefined;

const BRACES = "an `if` body requires braces: `if cond { … }`";
const TYPE_ERR = "`n`: expected i32, got \"hi\"";

// Mid-edit: the `if` body's braces are not typed yet, and there is a real type
// error further down the file.
const RECOVERED = 'const c = true\nif c print(1)\nconst n: i32 = "hi"\nprint(n)\n';

const fmt = (ds: { message: string; range: { start: { line: number } } }[]) =>
  ds.map((d) => `${d.range.start.line}: ${d.message}`).join("; ") || "(none)";

test("lsp lossless: a missing brace and a later type error BOTH reach the editor", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const diags = await checker.check(RECOVERED, "/tmp/recovered.vl", noSiblings);
  if (diags.length !== 2) {
    throw new Error(`want 2 diagnostics, got ${diags.length}: ${fmt(diags)}`);
  }
  const parse = diags.find((d) => d.message === BRACES);
  const type = diags.find((d) => d.message === TYPE_ERR);
  if (parse === undefined || type === undefined) {
    throw new Error(`want the parse AND the type diagnostic, got: ${fmt(diags)}`);
  }
  // LSP positions are 0-based: the recovery is on source line 2, the type error
  // on line 3.
  if (parse.range.start.line !== 1) {
    throw new Error(`parse diagnostic on line ${parse.range.start.line}, want 1`);
  }
  if (type.range.start.line !== 2) {
    throw new Error(`type diagnostic on line ${type.range.start.line}, want 2`);
  }
  // Both are errors, and each carries a real span (not a zero-width caret).
  for (const d of [parse, type]) {
    if (d.severity !== "error") {
      throw new Error(`want severity error, got ${d.severity} on ${d.message}`);
    }
    if (d.range.end.character <= d.range.start.character) {
      throw new Error(`want a non-empty range on ${d.message}`);
    }
  }
});

// STAGE 2 (the `expectClose` conversion) AT THE EDITOR SURFACE: a half-written
// call is the most common mid-edit state there is, and a missing list separator
// is now INSERTED rather than skipped past — so `f(1 2)` is the two-argument
// call it looks like, and the type error under it reaches the editor with the
// parse diagnostic instead of blanking it. The phantom `expected 2, got 1` that
// the old skip-to-the-closer recovery would have invented must not appear.
const HALF_WRITTEN_CALL =
  'function f(a: i32, b: i32) { return a + b }\nprint(f(1 2))\nconst n: i32 = "hi"\n';

test("lsp lossless: a half-written call keeps its type feedback", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const diags = await checker.check(
    HALF_WRITTEN_CALL,
    "/tmp/halfcall.vl",
    noSiblings,
  );
  if (diags.some((d) => d.message.includes("wrong number of arguments"))) {
    throw new Error(`phantom arity error reached the editor: ${fmt(diags)}`);
  }
  if (!diags.some((d) => d.message === "expected `,` but found `2`")) {
    throw new Error(`want the inserted-separator diagnostic, got: ${fmt(diags)}`);
  }
  if (!diags.some((d) => d.message === TYPE_ERR)) {
    throw new Error(
      `want the type error to survive the recovery, got: ${fmt(diags)}`,
    );
  }
});

// In `[{x: 1} {x: 2}]` a `{` is not an element start for the separator recovery, so `expectClose`
// takes the text up to the `]` and the later elements are gone from the tree: a LOSSY parse. An
// editor sets that declaration aside (`compiler/mend.vl`) and checks the rest.
const LOSSY_SKIP = 'const a = [{ x: 1 } { x: 2 }]\nconst n: i32 = "hi"\n';

test("lsp lossless: a lossy parse error keeps the type tier of the other declarations", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const diags = await checker.check(LOSSY_SKIP, "/tmp/lossy.vl", noSiblings);
  if (diags.length !== 2 || !diags[0].message.includes("expected `,`") || diags[1].message !== TYPE_ERR) {
    throw new Error(`want the parse diagnostic and the type error below it, got: ${fmt(diags)}`);
  }
});

// The lint tier shares the gate, so an editor keeps its greyed-out unused
// bindings across a missing brace too.
test("lsp lossless: lint still runs over a recovered file", { skip: ignore }, () => {
  const checker = loadWasmChecker(SEED, log)!;
  const diags = checker.lint("const c = true\nif c print(1)\nlet unusedX = 5\n");
  if (!diags.some((d) => d.code === "unused-variable")) {
    throw new Error(`want the unused-variable lint, got: ${fmt(diags)}`);
  }
  // …and still returns [] for a LOSSY one (`function f( {` drops tokens).
  if (checker.lint("function f( {\n").length !== 0) {
    throw new Error("want [] on a lossy parse error");
  }
});

// THE RESET, on ONE instance — the shape only the LSP produces. The flag column
// is keyed by `P.diags` INDEX, so an entry left behind by the previous keystroke
// claims THIS file's diagnostic 0 was lossless. The editor re-enters `checkSrc`
// on a single wasm instance per keystroke, so "check a recovered file, then a
// lossy one" is a sequence a user types in under a second — and a missing reset
// makes the second check invent the phantom. Order matters here: the lossless
// file must go FIRST, or there is nothing stale to leak.
//
// The lossy arm reads the lint tier, which a lossy parse still closes.
test("lsp lossless: the flag column does not leak across checks on one instance", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const first = await checker.check(RECOVERED, "/tmp/a.vl", noSiblings);
  if (!first.some((d) => d.message === TYPE_ERR)) {
    throw new Error(`setup: want the recovered file to typecheck, got: ${fmt(first)}`);
  }
  const second = checker.lint(`${LOSSY_SKIP}let unusedX = 5\n`);
  if (second.length !== 0) {
    throw new Error(`a stale lossless mark from the PREVIOUS check let the lint tier through: ${fmt(second)}`);
  }
  // …and back the other way: the recovered file still typechecks after the lossy
  // one, so the reset does not leave the column wrongly EMPTY either.
  const third = await checker.check(RECOVERED, "/tmp/c.vl", noSiblings);
  if (!third.some((d) => d.message === TYPE_ERR)) {
    throw new Error(`want the type error again on re-check, got: ${fmt(third)}`);
  }
});

// `checkSrcSym` is a THIRD entry point with its own copy of the bail, and it is
// what serves hover / go-to-definition / find-references. Gating it separately
// is the difference between "the squiggles came back" and "the editor works".
test("lsp lossless: hover still answers inside a recovered file", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  // `n` is declared on line 3 (0-based 2) at column 6, in a file whose line 2
  // holds the unbraced-`if` recovery.
  const ty = await checker.hoverTypeAt(
    "const c = true\nif c print(1)\nconst n = 41 + 1\nprint(n)\n",
    "/tmp/recovered.vl",
    noSiblings,
    2,
    6,
  );
  if (ty !== "i32") {
    throw new Error(`want i32 for n across the recovery, got ${JSON.stringify(ty)}`);
  }
});

// A type error past a statement the parser dropped carries no code or payload, so no quick fix is
// offered: the payload would describe the program without that statement.
test("lsp lossless: no fix payload past a dropped statement", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const src = (mid: string) =>
    `const xs = [true]\nlet k = 1\n${mid}\nprint(hypot(3.0, 4.0))\nprint(k + xs.length)\n`;
  const payloads = async (mid: string) =>
    (await checker.check(src(mid), "/tmp/dropped.vl", noSiblings)).filter((d) => d.code || d.data).length;
  if (await payloads("k = 2") === 0) throw new Error("the whole program's error carries no payload");
  const n = await payloads("switch (k) { case 1: xs.push(true) }");
  if (n !== 0) throw new Error(`want no payload past a dropped statement, got ${n}`);
});

// ---- a declaration that does not parse ----------------------------------------------------------

const PROGRAM = `import { split } from "std:str"
type P = { x: i32 }
function add(a: i32, b: i32): i32 {
  return a + b
}
function plus(self: P, n: i32): P {
  return { x: self.x + n }
}
const parts = split("a b", " ")
const p: P = { x: add(1, 2) }
print(p.plus(parts.length).x)
`;
const KEY = "/tmp/broken.vl";
type Read = (key: string) => string | undefined;
const hoverOn = async (
  checker: ReturnType<typeof loadWasmChecker>, text: string, word: string, line: string, read: Read = noSiblings,
) => {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.startsWith(line));
  return await checker!.hoverTypeAt(text, KEY, read, at, lines[at].search(new RegExp(`\\b${word}\\b`)));
};
const broken = (from: string, to: string): string => {
  if (!PROGRAM.includes(from)) throw new Error(`the program holds no ${from}`);
  return PROGRAM.replace(from, to);
};

// Each breaks one declaration as typing does; the words are read on lines outside it.
const EDITS: [what: string, text: string, error: string][] = [
  ["a dot typed", broken("return a + b", "return a."), "3:"],
  ["a call half typed", broken("return a + b", "return add(a"), ""],
  ["a header half typed", broken("add(a: i32, b: i32): i32 {", "add(a: i32, b: "), ""],
  ["a brace gone", broken("  return a + b\n}", "  return a + b\n"), "2: expected `}` but found end of input"],
  ["an inner brace typed", broken("  return a + b", "  if a > b {\n  return a + b"), ""],
  ["a quote gone", broken('" ")', '")'), "8: Unterminated string literal"],
  ["a value gone", broken('split("a b", " ")', ""), "8: expected an expression but found end of line"],
  ["a statement half typed", `${PROGRAM}foo.\n`, ""],
  ["a name declared twice", `${PROGRAM}const p = 1\n`, ""],
];
test("lsp broken: one error, and the other declarations keep their hovers", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const reads: [string, string][] = [["plus", "print("], ["p", "print("], ["self", "function plus"]];
  for (const [what, text, error] of EDITS) {
    const diags = await checker.check(text, KEY, noSiblings);
    const errors = diags.filter((d) => d.severity === "error");
    if (errors.length !== 1 || !fmt(errors).startsWith(error)) {
      throw new Error(`${what}: want one error ${error}, got: ${fmt(errors)}`);
    }
    for (const [word, line] of reads) {
      const want = await hoverOn(checker, PROGRAM, word, line);
      const got = await hoverOn(checker, text, word, line);
      if (want === undefined || got !== want) throw new Error(`${what}: hover on ${word}: want ${want}, got ${got}`);
    }
  }
});

test("lsp broken: a function's written type outlives its broken body", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const got = await hoverOn(checker, broken("return a + b", "return a."), "add", "const p:");
  if (got !== "(a: i32, b: i32) => i32") throw new Error(`got ${got}`);
});

test("lsp broken: an import that leads nowhere leaves the others", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const text = `import { a } from "./gone"\nimport { clamp, clampp } from "std:math"\n${PROGRAM}const least = clamp(1.0, 0.0, 2.0)\nprint("\\{a} \\{clampp(1)}")\n`;
  const errors = fmt((await checker.check(text, KEY, noSiblings)).filter((d) => d.severity === "error"));
  if (!/^0: Cannot resolve [^;]*; 1: "clampp" is not exported [^;]*$/.test(errors)) throw new Error(`got: ${errors}`);
  for (const [word, line] of [["split", "const parts"], ["clamp", "const least"]]) {
    if (await hoverOn(checker, text, word, line) === undefined) throw new Error(`no hover on ${word}`);
  }
});

// What a file imports decides some of its mistakes, so a file set right mends its importer; and the
// text a `"` typed at the end gives is that text, not the broken one's stand-in.
test("lsp broken: no mistake outlives its cause", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  let lib: string | undefined;
  const read = (key: string) => key === "/tmp/lib.vl" ? lib : undefined;
  const text = `import { a } from "./lib"\n${PROGRAM}print(a)\n`;
  const count = async (t: string) => (await checker.check(t, KEY, read)).filter((d) => d.severity === "error").length;
  if (await count(text) !== 1) throw new Error("want one error without the file");
  lib = "export const a = 1\n";
  checker.bumpReaderGeneration();
  if (await count(text) !== 0) throw new Error("the error outlives the missing file");
  const quote = 'const q = "ab\nprint(q)\n';
  if (await count(quote) !== 1) throw new Error("want one error for an open quote");
  if (await count(quote.replace('"ab', '"ab"')) !== 0) throw new Error("the error outlives the open quote");
});

test("lsp broken: importers of a broken declaration raise nothing of it", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const lib = "export function f(a: i32 {\n  return a\n}\nexport const k = 2\n";
  const read = (key: string) => key === "/tmp/lib.vl" ? lib : undefined;
  const text = 'import { f, k } from "./lib"\nconst r = f(1)\nconst s = k + 1\nprint("\\{r} \\{s}")\n';
  const errors = (await checker.check(text, KEY, read)).filter((d) => d.severity === "error");
  if (errors.length !== 1 || !errors[0].message.startsWith("expected `)`")) throw new Error(`got: ${fmt(errors)}`);
  if (await hoverOn(checker, text, "s", "const s", read) !== "i32") throw new Error("no hover on s");
});

test("lsp broken: completion inside, rename and import tidying refused", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const ctx = { checker, entryKey: KEY, reader: noSiblings, log };
  // The receiver's own declaration parses once the member is written; another one stays broken.
  const text = broken("return a + b", "return a.").replace("print(p.plus(parts.length).x)", "print(p.)");
  const line = text.split("\n").findIndex((l) => l.startsWith("print("));
  const names = (await completionsAt(text, { line, character: 8 }, ctx, new Map())).map((c) => c.name);
  if (!names.includes("x") || !names.includes("plus")) throw new Error(`got ${names.slice(0, 9)}`);
  const plan = await planRenameAt(broken("return a + b", "return a."), KEY, noSiblings, checker, 9, 6);
  if (plan?.kind !== "refused" || !plan.reason.includes("does not parse")) {
    throw new Error(`want a refusal, got ${JSON.stringify(plan)}`);
  }
  const tidy = `import { max, min } from "std:math"\nimport { abs } from "std:math"\nprint(abs(1).\n`;
  const all = { start: { line: 0, character: 0 }, end: { line: 3, character: 0 } };
  const actions = codeActionsAt(tidy, "file:///tmp/broken.vl", all, [], () => [], undefined, checker);
  if (actions.length !== 0) throw new Error(`want no action, got ${actions.map((a) => a.title)}`);
});

// Lines at column 0 that start no statement, and real errors beside the broken declaration. A text's
// errors read as `line message`, by their first words.
const BESIDE: [what: string, text: string, errors: string[]][] = [
  ["type errors above and below", 'const e: i32 = "s"\nhello world\nconst f: i32 = "t"\n', [
    "0 `e`: expected i32", "1 `hello`", "2 `f`: expected i32",
  ]],
  ["a half-typed type", 'function f() {\n  const q: i32 = "s"\n}\ntype P = { x: i32, y: }\nf()\n', [
    "1 `q`: expected i32", "3 expected",
  ]],
  ["a call half typed", 'function f() {\n  const q: i32 = "s"\n  print("a")\n}\nf()\nprint("b".\n', [
    "1 `q`: expected i32", "5 expected",
  ]],
  ["a comment in the body", "function g(a: i32): i32 {\n  const b = a\n// old: b = 2\n  return b.\n}\nprint(g(1))\n", [
    "3 expected an identifier",
  ]],
  ["a string over lines in the body", 'function g(): i32 {\n  const s = "\nhello\n"\n  return s.\n}\nprint(g())\n', [
    "4 expected an identifier",
  ]],
  ["a list's items", "const l = [\nf(1),\nf(2.),\n]\nfunction f(a) { return a }\nprint(l.length)\n", ["2 "]],
  ["a line that asks for more", "const a = 1\nconst b = a > 0 &&\na < 3\nfoo.\nprint(b)\n", ["3 expected"]],
  ["a mistake on the line asked for", "const a = 1\nconst b = a > 0 &&\na.\nfoo.\n", ["2 expected", "3 expected"]],
  ["a quote gone above another string", 'import { split } from "std:str\nimport { concat } from "std:array"\nprint(split("a", "b").length)\nprint(concat([1], [2]).length)\n', [
    "0 Unterminated",
  ]],
  ["a type another names", "type E = { code., msg: string }\ntype R = E | null\nfunction f(): R { return { code: 1, msg: \"a\" } }\nprint(f() == null)\n", ["0 expected"]],
  ["a type's brace gone above an export", "export type P = { x: i32\n// f\nexport function f(p: P): i32 { return p.x }\n", ["2 expected"]],
  ["a quote gone above text with holes", 'const s = "\nconst k = 1\nprint("\\{k}")\n', ["0 Unterminated"]],
  ["another language's keyword", "var n = 0\nfunction f(): i32 { return n + 1 }\nprint(n)\nprint(f())\n", ["0 "]],
  ["a keyword mistyped", "fucntion foo(a: i32) {\n  print(a)\n}\nfoo(1)\nfoo(2)\n", ["0 "]],
  ["a type without its members", "type T =\n\nfunction g(): i32 {\n  return 1\n}\nprint(g())\n", [
    "2 expected an identifier but found `function`",
  ]],
  ["parameters half typed above a call", "function f(a: i32,\n\nconst z = 1\nprint(z)\n", ["2 `const`"]],
  ["a sound type over two lines", "type X = i32\ntype A = null |\nX\nfoo.\nconst a: A = 1\nprint(a == null)\n", ["3 expected"]],
  ["a record type left open", "type P = {\nexport function mk(): P {\n  return { x: 1 }\n}\nconst p = mk()\nprint(p.x)\n", ["1 "]],
  ["an extern half typed", "extern function now(): \nconst t = now()\nprint(t)\n", ["0 expected"]],
  ["two mistakes side by side", "foo.\n\n// note\nbar.\n", ["0 expected", "3 expected"]],
  ["two statements on a line", 'import { a } from "./gone"; foo.\nprint(a)\n', ["0 expected"]],
  ["line ends of Windows", "function g(a: i32): i32 {\r\n  return a.\r\n}\r\nconst z = 1\r\nprint(z)\r\n", ["1 expected"]],
  ["nothing but the mistake", 'import { a } from "./gone"\nconst k = (\n', ["0 Cannot resolve", "2 expected"]],
];
// The new core reports the names that these declarations would have declared.
const UNDECLARED = ["another language's keyword", "a keyword mistyped"];
const beside = async (rows: typeof BESIDE) => {
  const checker = loadWasmChecker(SEED, log)!;
  for (const [what, text, want] of rows) {
    const got = (await checker.check(text, KEY, noSiblings)).filter((d) => d.severity === "error")
      .map((d) => `${d.range.start.line} ${d.message}`).sort();
    if (got.length !== want.length || !want.every((w, i) => got[i].startsWith(w))) {
      throw new Error(`${what}: want ${want.join("; ")}, got: ${got.join("; ")}`);
    }
  }
};
test("lsp broken: the mistake stays in its place, and errors beside it show", { skip: ignore }, () =>
  beside(BESIDE.filter(([what]) => !UNDECLARED.includes(what))));
test("lsp broken: a name that a broken declaration would declare is no mistake", { skip: ignore, todo: newCoreLacks("silence about names that a broken declaration would declare") }, () =>
  beside(BESIDE.filter(([what]) => UNDECLARED.includes(what))));

test("lsp broken: files of one text do not share a mistake", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const twin = 'import { a } from "./a"\nexport const q = a\n';
  const files: Record<string, string> = { "/tmp/d1/i.vl": twin, "/tmp/d2/i.vl": twin, "/tmp/d1/a.vl": "export const a = 1\n" };
  const text = 'import { q } from "./d1/i"\nimport { q as r } from "./d2/i"\nprint(q)\nprint(r)\n';
  const errors = (await checker.check(text, KEY, (key) => files[key])).filter((d) => d.severity === "error");
  if (errors.length !== 1 || !errors[0].message.includes("/d2/a.vl")) throw new Error(`got: ${fmt(errors)}`);
});

// Three files, two of them broken: each shows its own mistake, and asking again changes nothing.
test("lsp broken: two broken files under one importer", { skip: ignore }, async () => {
  const files: Record<string, string> = {
    "/tmp/l1.vl": 'import { two } from "./l2"\nexport function mk(): i32 {\n  return two()\n\nexport const sum = 3\n',
    "/tmp/l2.vl": "export function two(): i32 {\n  return 2.\n}\n",
  };
  const read = (key: string) => files[key];
  const text = 'import { mk, sum } from "./l1"\nconst z = sum + 1\nprint(mk() + z)\n';
  const shared = loadWasmChecker(SEED, log)!;
  for (const t of [text, `${text}\n`, text]) {
    const all = [await shared.check(t, KEY, read), await loadWasmChecker(SEED, log)!.check(t, KEY, read)];
    const [here, fresh] = all.map((ds) => fmt(ds.filter((d) => d.severity === "error")));
    if (here !== fresh || here.includes("not exported") || here.split("; ").length !== 2) {
      throw new Error(`shared: ${here}\nfresh: ${fresh}`);
    }
    if (await hoverOn(shared, t, "z", "const z", read) !== "i32") throw new Error("no hover on z");
  }
});
