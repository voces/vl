// D9.11 — `///` docs in hover, end to end: the native `docAt` query and the markdown
// layout the editor receives.
//
// The DISCRIMINATORS are the point of this file, not the happy path. A doc query that
// simply reported "the comment above the declaration" would pass a happy-path test and
// then attach a `//` note, an unrelated block two lines up, or a trailing `/// ` that
// comments the code beside it. Each of those has a row here, and each must come back
// UNDOCUMENTED — the same answer an undocumented declaration gives.
//
// The layout half is `docMarkdown`'s (`lsp/src/typeFeatures.ts`), which hover and
// completion share; what this file pins is that an undocumented declaration renders the
// BARE fence, byte for byte what hover produced before docs existed — no paragraph, no
// trailing blank line.

import { test } from "node:test";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { docMarkdown } from "../../lsp/src/typeFeatures.ts";
import { hoverAt } from "../../lsp/src/features.ts";
import { byCore } from "./support/lsp.ts";

const SEED = COMPILER;
const seedExists = !SEED_SKIP;
const ignore = !seedExists;
const noSiblings = () => undefined;

// One fixture, every case, so a cursor's answer is read against the same program the
// others are — a per-case source would hide a table that leaks between declarations.
const SRC = [
  /*  0 */ "/// Greets a person by name.",
  /*  1 */ "/// The second line of the same block.",
  /*  2 */ 'function greet(who: string): string { return "hi " + who }',
  /*  3 */ "",
  /*  4 */ "/// A two-dimensional point.",
  /*  5 */ "type Pt = { x: i32, y: i32 }",
  /*  6 */ "",
  /*  7 */ "/// The answer.",
  /*  8 */ "const answer = 42",
  /*  9 */ "",
  /* 10 */ "function plain(n: i32): i32 { return n }",
  /* 11 */ "",
  /* 12 */ "// Not documentation: two slashes.",
  /* 13 */ "function ordinary(n: i32): i32 { return n }",
  /* 14 */ "",
  /* 15 */ "/// Separated from the declaration by a blank line.",
  /* 16 */ "",
  /* 17 */ "function detached(n: i32): i32 { return n }",
  /* 18 */ "",
  /* 19 */ "/// Documented across two head keywords.",
  /* 20 */ "export function shared(n: i32): i32 { return n }",
  /* 21 */ "",
  /* 22 */ "const p: Pt = { x: 1, y: 2 }",
  /* 23 */ 'print(greet("a") + answer.toString() + plain(1).toString() +',
  /* 24 */ "  ordinary(1).toString() + detached(1).toString() +",
  /* 25 */ "  shared(1).toString() + p.x.toString())",
  "",
].join("\n");

const docAt = async (line: number, character: number): Promise<string | undefined> => {
  const checker = loadWasmChecker(SEED, () => {})!;
  return await checker.docAt(SRC, "/tmp/x.vl", noSiblings, line, character);
};

const wantDoc = async (line: number, character: number, want: string, what: string) => {
  const got = await docAt(line, character);
  if (got !== want) {
    throw new Error(
      `${what}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`,
    );
  }
};

const wantNoDoc = async (line: number, character: number, what: string) => {
  const got = await docAt(line, character);
  if (got !== undefined) {
    throw new Error(`${what}: want no doc, got ${JSON.stringify(got)}`);
  }
};

test("hover docs: a documented function, at its declaration", { skip: ignore }, async () => {
  await wantDoc(
    2,
    10,
    "Greets a person by name.\nThe second line of the same block.",
    "greet decl",
  );
});

// The reason the query resolves through the symbol table rather than reading the lines
// above the CURSOR: a use is where a reader actually asks.
test("hover docs: a USE shows its declaration's docs", { skip: ignore }, async () => {
  await wantDoc(
    23,
    8,
    "Greets a person by name.\nThe second line of the same block.",
    "greet use",
  );
});

test("hover docs: a documented `type`, at its declaration and at a use", { skip: ignore }, async () => {
  await wantDoc(5, 6, "A two-dimensional point.", "Pt decl");
  await wantDoc(22, 10, "A two-dimensional point.", "Pt use in an annotation");
});

test("hover docs: a documented `const`", { skip: ignore }, async () => {
  await wantDoc(8, 7, "The answer.", "answer decl");
});

// `export function f` puts two keywords between the block and the name, so a rule that
// looked one line above the NAME token would miss a block above the `export`.
test("hover docs: a declaration with two head keywords", { skip: ignore }, async () => {
  await wantDoc(20, 18, "Documented across two head keywords.", "shared decl");
});

test("hover docs: an UNDOCUMENTED declaration has no doc", { skip: ignore }, async () => {
  await wantNoDoc(10, 10, "plain decl");
});

// The discriminator. `//` is the ordinary comment spelling and must render nowhere.
test("hover docs: a `//` comment above a declaration is NOT a doc", { skip: ignore }, async () => {
  await wantNoDoc(13, 10, "ordinary decl");
});

// The other discriminator: adjacency. A blank line ends the block, the same rule the
// formatter attaches a comment by.
test("hover docs: a block separated by a blank line does NOT attach", { skip: ignore }, async () => {
  await wantNoDoc(17, 10, "detached decl");
});

// A trailing `///` comments the code beside it; it documents nothing, and the line BELOW
// it must not pick it up either.
test("hover docs: a trailing `///` documents nothing", { skip: ignore }, async () => {
  const src = [
    "const first = 1 /// trailing, not documentation",
    "const second = 2",
    "print(first + second)",
    "",
  ].join("\n");
  const checker = loadWasmChecker(SEED, () => {})!;
  for (const [line, col, what] of [[0, 7, "first"], [1, 7, "second"]] as const) {
    const got = await checker.docAt(src, "/tmp/x.vl", noSiblings, line, col);
    if (got !== undefined) {
      throw new Error(`${what}: want no doc, got ${JSON.stringify(got)}`);
    }
  }
});

// One space after the slashes is consumed and no more, so an indented continuation keeps
// its own indent — a nested list or an indented code block survives into the markdown.
test("hover docs: one space is stripped, further indent is kept", { skip: ignore }, async () => {
  const src = [
    "/// Documented.",
    "///   - a nested bullet",
    "///",
    "/// After a bare `///`.",
    "const listy = 1",
    "print(listy)",
    "",
  ].join("\n");
  const checker = loadWasmChecker(SEED, () => {})!;
  const got = await checker.docAt(src, "/tmp/x.vl", noSiblings, 4, 7);
  const want = "Documented.\n  - a nested bullet\n\nAfter a bare `///`.";
  if (got !== want) {
    throw new Error(`want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }
});


// ── the MULTI-MODULE face ────────────────────────────────────────────
// Every fixture above is a single file, and that is exactly what let a defect stand in the
// merged feature: the module pipeline serves each module's tokens from a cache rather than
// re-lexing, so a table filled only by the lex was EMPTY for every module — one `import`
// and hover went silent. The assertion is not "a doc comes back"; it is that the SAME
// program answers the same, with and without an import, so the two faces cannot drift.

const MM_LIB = 'export function helper(): i32 { return 7 }\n';
const mmRead = (key: string): string | undefined =>
  key.endsWith("lib") || key.endsWith("lib.vl") ? MM_LIB : undefined;

// The same declarations twice: once importing, once not. Line numbers are shared by
// construction — the import replaces a blank first line — so one coordinate grades both.
const MM_BODY = [
  "/// A documented function.",
  "function mine(): i32 { return 7 }",
  "/// A two-dimensional point.",
  "type Pt = { x: i32, y: i32 }",
  "/// The answer.",
  "const answer = 42",
  "const p: Pt = { x: 1, y: 2 }",
  "print(mine() + answer + p.x)",
  "",
];
const MM_SOLO = ["", ...MM_BODY].join("\n");
const MM_IMPORTING = [
  'import { helper } from "./lib"',
  ...MM_BODY.slice(0, 1),
  "function mine(): i32 { return helper() }",
  ...MM_BODY.slice(2),
].join("\n");

test("hover docs: an `import` does not silence the docs", { skip: ignore }, async () => {
  // A FRESH checker per arm. One checker asked both would let the single-module arm's rows
  // stay in the table and answer the multi-module arm's query — the very staleness this
  // defect is made of, and it made an earlier draft of this case pass on the broken seed.
  const ask = async (src: string, r: (k: string) => string | undefined, l: number, c: number) =>
    await loadWasmChecker(SEED, () => {})!.docAt(src, "/tmp/main.vl", r, l, c);
  // (label, line, col) — the declaration of each documented binding, and one USE.
  const spots: [string, number, number][] = [
    ["mine decl", 2, 10],
    ["Pt decl", 4, 6],
    ["answer decl", 6, 7],
    ["Pt use in an annotation", 7, 10],
  ];
  for (const [what, line, col] of spots) {
    const solo = await ask(MM_SOLO, noSiblings, line, col);
    const multi = await ask(MM_IMPORTING, mmRead, line, col);
    if (solo === undefined) throw new Error(`${what}: the single-module control has no doc`);
    if (multi !== solo) {
      throw new Error(
        `${what}: with an import ${JSON.stringify(multi)} != without ${JSON.stringify(solo)}`,
      );
    }
  }
});

// ── the markdown the editor receives ─────────────────────────────────────────
// `server.ts`'s `hoverMarkdown` is `docMarkdown` plus the `MarkupContent` wrapper, so the
// layout is graded here on `docMarkdown` itself — the same function the playground
// adapter composes with.

test("hover docs: an undocumented hover is the BARE fence — no paragraph, no trailing blank", () => {
  const md = docMarkdown("plain: (n: i32) => i32", "vl", undefined);
  const want = "```vl\nplain: (n: i32) => i32\n```";
  if (md !== want) throw new Error(`want ${JSON.stringify(want)}, got ${JSON.stringify(md)}`);
  // A doc query that answered "" rather than undefined must render identically: the
  // editor shows one hover, not two shapes of it.
  const empty = docMarkdown("plain: (n: i32) => i32", "vl", "");
  if (empty !== want) throw new Error(`empty doc diverged: ${JSON.stringify(empty)}`);
});

test("hover docs: a documented hover is the prose, a blank line, then the fence", () => {
  const md = docMarkdown("greet: (who: string) => string", "vl", "Greets a person.");
  const want = "Greets a person.\n\n```vl\ngreet: (who: string) => string\n```";
  if (md !== want) throw new Error(`want ${JSON.stringify(want)}, got ${JSON.stringify(md)}`);
});

test("hover: a name in an import or a re-export shows what its module says of it", { skip: ignore }, async () => {
  const files: Record<string, string> = {
    "std:math": "/// The long side.\nexport function hypot(a: f64, b: f64): f64 { return a + b }\n",
    "/w/lib.vl": "/// Doubles.\nexport function dbl(n: i32): i32 { return n + n }\nexport type P = { x: i32 }\n",
    "/w/mid.vl": 'export { dbl } from "./lib"\n',
  };
  const main = 'import { dbl as twice, P } from "./lib"\nimport { hypot } from "std:math"\nconst p: P = { x: twice(1) }\nprint(p.x)\n';
  const ctx = {
    checker: loadWasmChecker(SEED, () => {})!,
    entryKey: "/w/main.vl",
    reader: (key: string) => files[key],
    log: () => {},
  };
  const at = (character: number, line = 0) => hoverAt(main, { line, character }, ctx);
  const own = await hoverAt(files["/w/lib.vl"], { line: 1, character: 17 }, { ...ctx, entryKey: "/w/lib.vl" });
  if (!own?.includes("Doubles.")) throw new Error(`the declaration: got ${own}`);
  const passed = await hoverAt(files["/w/mid.vl"], { line: 0, character: 10 }, { ...ctx, entryKey: "/w/mid.vl" });
  for (const [what, got] of [["the name", await at(10)], ["its alias", await at(17)], ["a re-export", passed]]) {
    if (got !== own) throw new Error(`${what}: want ${own}, got ${got}`);
  }
  const type = await at(23);
  if (!type?.includes("x: i32")) throw new Error(`a type: got ${type}`);
  const std = await at(10, 1);
  // The new core has its own std beside the program, whatever the reader gives.
  if (!std?.includes(byCore("The long side.", "hypot: <T>(x: T, y: T) => T"))) throw new Error(`a std name: got ${std}`);
  if (await at(1) !== null || await at(33) !== null) throw new Error("only the names answer");
});
