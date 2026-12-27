// Unit tests for full-document semantic tokens (roadmap D5) off the self-hosted
// wasm checker: `lsp/src/typeFeatures.ts` `semanticTokensDataFromWasm`.
//
// As with the other LSP helper tests, the request plumbing in `server.ts` can't
// be imported under Deno (it pulls in the Node-only `vscode-languageserver` and
// opens a connection on load), so these drive the pure helpers directly. The
// wire format is delta-encoded `[deltaLine, deltaChar, length, tokenType,
// tokenModifiers]` 5-tuples; we decode back to absolute (line, char, length,
// typeName, isDecl) and assert on those, so the tests read in terms of
// classifications rather than raw deltas. Run with:
//   node --test tests/node/lsp_semantic_tokens.ts
// (also included in `npm run test:node`).

import { test } from "node:test";
import { probing, byCore } from "./support/lsp.ts";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import {
  SEMANTIC_TOKEN_LEGEND,
  semanticTokensDataFromWasm,
} from "../../lsp/src/typeFeatures.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const assertEquals = <T>(actual: T, expected: T, msg?: string): void => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${msg ? msg + ": " : ""}expected ${e}, got ${a}`);
  }
};

const TYPE_NAMES: readonly string[] = SEMANTIC_TOKEN_LEGEND.tokenTypes;
const DECLARATION_BIT = 1; // index 0 in tokenModifiers

/** A decoded token: absolute position + the legend's *name* for its type. */
type Decoded = {
  line: number;
  char: number;
  length: number;
  type: string;
  isDecl: boolean;
};

/** Decode the flat delta-encoded `data` array back into absolute tokens. */
const decode = (data: number[]): Decoded[] => {
  if (data.length % 5 !== 0) throw new Error("data not in groups of five");
  const out: Decoded[] = [];
  let line = 0;
  let char = 0;
  for (let i = 0; i < data.length; i += 5) {
    const [dl, dc, length, ty, mod] = data.slice(i, i + 5);
    line += dl;
    char = dl === 0 ? char + dc : dc;
    out.push({
      line,
      char,
      length,
      type: TYPE_NAMES[ty],
      isDecl: (mod & DECLARATION_BIT) !== 0,
    });
  }
  return out;
};

// ---- LSP-on-wasm Stage 2: the wasm identifier classification ----------------
// Seed-gated (mirrors tests/node/lsp_wasm_checker.ts): the wasm `tokensAt` must
// classify identifiers variable / parameter / function.

const SEED = COMPILER;
const seedExists = !SEED_SKIP;
const ignore = !seedExists;
const noSiblings = () => undefined;
// The legend's first three indices ARE the wasm `bindKind` convention.
const KIND_NAME = ["variable", "parameter", "function"] as const;

test("wasm-tokens: identifier classification (variable / parameter / function)", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  // `f` (function), `n` (parameter), `r` (variable) decls + a `n` param use and
  // an `f` call use — one of each binding kind this slice colours.
  const src = [
    "function f(n: i32): i32 {",
    "  let r = n + 1",
    "  return r",
    "}",
    "let y = f(2)",
    "",
  ].join("\n");

  const wasm = await checker.tokensAt(src, "/tmp/x.vl", noSiblings);
  // Every wasm token, keyed by position, with its kind NAME + decl flag.
  const wasmAt = new Map(
    wasm.map((t) => [
      `${t.line}:${t.char}`,
      { type: KIND_NAME[t.bindKind], isDecl: t.isDecl, length: t.length },
    ]),
  );

  // Spot-check the kinds are actually present (not all the same).
  const f = wasmAt.get("0:9"); // `f` decl
  if (f?.type !== "function" || !f.isDecl) {
    throw new Error(`expected f as a function decl, got ${JSON.stringify(f)}`);
  }
  const n = wasmAt.get("0:11"); // `n` param decl
  if (n?.type !== "parameter" || !n.isDecl) {
    throw new Error(`expected n as a parameter decl, got ${JSON.stringify(n)}`);
  }
  const r = wasmAt.get("1:6"); // `r` variable decl
  if (r?.type !== "variable" || !r.isDecl) {
    throw new Error(`expected r as a variable decl, got ${JSON.stringify(r)}`);
  }
});

test("wasm-tokens: an importer's tokens exclude the dependency's (module-0 only)", { skip: ignore }, async () => {
  // Regression: the occurrence table spans every committed module, each with its
  // own module-local line/col. Without filtering to the entry module, a
  // dependency's decls (here mathx's `add`/`square` + their params, at mathx's
  // lines) bleed onto the importer's display — corrupting the `import` lines.
  const checker = loadWasmChecker(SEED, () => {})!;
  const main = `import { add, square } from "./mathx"\nlet r = add(square(3), 4)\nprint(r)\n`;
  const mathx =
    `export function add(a: i32, b: i32): i32 {\n  return a + b\n}\nexport function square(n: i32): i32 {\n  return n * n\n}\n`;
  const reader = (k: string) =>
    ({ "main.vl": main, "mathx.vl": mathx } as Record<string, string>)[k];

  const wasm = await checker.tokensAt(main, "main.vl", reader);
  // No token may sit on the `import` lines (0 and 1) — those came only from the
  // dependency bleed; main.vl's own tokens start at line 1 (`let r = …`).
  const onImportLine = wasm.filter((t) => t.line === 0);
  if (onImportLine.length !== 0) {
    throw new Error(`dependency tokens bled onto the import line: ${JSON.stringify(onImportLine)}`);
  }
  // The importer's OWN tokens survive: `add`/`square` uses (functions) on line 1.
  const addUse = wasm.find((t) => t.line === 1 && t.char === 8);
  if (addUse?.bindKind !== 2) {
    throw new Error(`expected the local \`add\` use as a function, got ${JSON.stringify(addUse)}`);
  }
});

test("wasm-tokens: a deep-`is` program's generated walkers reach no query family", { skip: ignore }, async () => {
  // A `r is Cfg` over a json-shape type is a runtime shape walk, so a SECOND
  // check pass generates predicate/builder functions as VL source, splices them
  // onto the token stream and re-checks — with the symbol table on. Every table
  // that re-check fills is one the editor reads, so the walkers arrived as
  // semantic tokens, inlay hints and completions at lines past the end of the
  // file. The three families are graded together because one guard serves them
  // all: an occurrence at a generated token is never recorded.
  // BOTH SPELLINGS: with an import the graph goes through the module pipeline,
  // which has always run the second pass, and without one it takes the
  // single-source path, which now does too. A guard wired for one is silent
  // about the other.
  const checker = probing(loadWasmChecker(SEED, () => {})!);
  const body = [
    "type Json = null | boolean | f64 | string | Json[] | Map<string, Json>",
    "type Cfg = { port: i32, host: string | null }",
    "function a(r: Json): i32 { if r is Cfg { return bump(r.port) }; return 0 }",
    "const m: Map<string, Json> = Map()",
    "const n = a(m)",
    "print(n)",
    "",
  ];
  const util = "export function bump(x: i32): i32 {\n  return x + 1\n}\n";
  const reader = (k: string) => k.endsWith("util.vl") ? util : undefined;
  const faces: [string, string, (k: string) => string | undefined, number][] = [
    ["imported", `import { bump } from "./util"\n${body.join("\n")}`, reader, 1],
    ["single-file", body.join("\n").replace("bump(r.port)", "r.port"), noSiblings, 0],
  ];

  for (const [face, src, read, off] of faces) {
    const lines = src.split("\n").length;
    const past = <T extends { line: number }>(xs: T[]) => xs.filter((x) => x.line >= lines);
    const toks = await checker.tokensAt(src, "/proj/main.vl", read);
    if (past(toks).length !== 0) {
      throw new Error(
        `${face}: tokens past the end of a ${lines}-line file: ${JSON.stringify(past(toks))}`,
      );
    }
    const hints = await checker.inlayHintsAt(src, "/proj/main.vl", read);
    if (past(hints).length !== 0) {
      throw new Error(`${face}: inlay hints past the end: ${JSON.stringify(past(hints))}`);
    }
    const names = (await checker.scopeAt(src, "/proj/main.vl", read, 4 + off, 0))
      .map((s) => s.name);
    const generated = names.filter((n) => n.startsWith("__vl") || n.startsWith("__vj"));
    if (generated.length !== 0) {
      throw new Error(`${face}: walker names offered as completions: ${generated.join(" ")}`);
    }
    // And the user's own program is still fully classified — the guard must not
    // have swallowed the source it was written to protect.
    const want = face === "imported" ? byCore("bump a m n", "m a n bump") : byCore("a m n", "m a n");
    if (names.join(" ") !== want) {
      throw new Error(`${face}: want the bindings ${want}, got ${JSON.stringify(names)}`);
    }
    const nUse = toks.find((t) => t.line === 5 + off && t.char === 6);
    if (nUse?.bindKind !== 0) {
      throw new Error(`${face}: expected the \`n\` use as a variable, got ${JSON.stringify(nUse)}`);
    }
  }
});

// ---- the lexical layer and the whole document --------------------------------

const wasmTokensOf = async (
  checker: ReturnType<typeof loadWasmChecker>,
  src: string,
): Promise<Decoded[]> => {
  const c = checker!;
  const idents = await c.tokensAt(src, "/tmp/x.vl", noSiblings);
  const lexical = c.tokens(src);
  const members = await c.memberTokensAt(src, "/tmp/x.vl", noSiblings);
  return decode(semanticTokensDataFromWasm(idents, lexical, members));
};

/** `text kind` per token of `src`. */
const kindsOf = (src: string): string[] =>
  loadWasmChecker(SEED, () => {})!.tokens(src).map((t) => `${t.text} ${t.kind}`);

test("wasm-lexical: every token carries its class", { skip: ignore }, () => {
  assertEquals(kindsOf("let x = 1 + 2 // hi\nif x == 3 { return true }\n"), [
    "let keyword", "x name", "= operator", "1 number", "+ operator", "2 number", "// hi comment",
    "if keyword", "x name", "== operator", "3 number", "{ punct", "return keyword", "true literal", "} punct",
  ]);
  // The exponent is part of the lexeme, so its sign is no operator.
  assertEquals(kindsOf("1.5e-7 / 2E+10 % n"), [
    "1.5e-7 number", "/ operator", "2E+10 number", "% operator", "n name",
  ]);
});

test("wasm-lexical: a string token carries its value, in one piece without holes", { skip: ignore }, () => {
  assertEquals(kindsOf('f("a\\tb \\u{1F600}", "v=\\{x} ok")'), [
    "f name", "( punct", "a\tb \u{1F600} string", ", punct",
    '"v=\\{ template', "x name", '} ok" template', ") punct",
  ]);
});

test("wasm-lexical: whole-document wasm-only assembly covers the TS feature", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const src = [
    "type Pair = { a: i32 }",
    "// a comment",
    "function inc(p: Pair): Pair {",
    "  let r = p.a + 1",
    "  return r",
    "}",
    "",
  ].join("\n");
  const toks = await wasmTokensOf(checker, src);
  const find = (l: number, c: number) =>
    toks.find((t) => t.line === l && c >= t.char && c < t.char + t.length);

  // Keyword / type / function / parameter / variable / number / operator /
  // comment all classify from the wasm-only assembly — the TS path's coverage.
  assertEquals(find(0, 0)?.type, "keyword", "`type`");
  assertEquals(find(1, 0)?.type, "comment", "`// a comment`");
  assertEquals(find(1, 0)?.length, "// a comment".length);
  assertEquals(find(2, 0)?.type, "keyword", "`function`");
  assertEquals(find(2, 9)?.type, "function", "`inc` decl");
  assertEquals(find(2, 13)?.type, "parameter", "`p` decl");
  assertEquals(find(3, 2)?.type, "keyword", "`let`");
  assertEquals(find(3, 6)?.type, "variable", "`r` decl");
  assertEquals(find(3, 14)?.type, "operator", "`+`");
  assertEquals(find(3, 16)?.type, "number", "`1`");
  // `p.a` member `a` (line 3, col 12) classifies as a property from the wasm
  // member slice — no TS AST walk.
  assertEquals(find(3, 12)?.type, "property", "`a` member");
});

test("wasm-lexical: `=>` is one keyword token, and `>=` stays an operator", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const toks = await wasmTokensOf(checker, "const f = (a: i32) => a >= 1\n");
  const at = (char: number) => toks.find((t) => t.char === char);
  assertEquals([at(19)?.type, at(19)?.length, at(20)], ["keyword", 2, undefined], "arrow");
  assertEquals([at(24)?.type, at(24)?.length], ["operator", 2], "comparison");
});

test("wasm-lexical: a keyword naming a member or a binding colours once, as the name", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const member = await wasmTokensOf(checker, "const r = { type: 1 }\nprint(r.type)\n");
  assertEquals(member.filter((t) => t.line === 1 && t.char === 8).map((t) => t.type), ["property"], "member");
  const bound = await wasmTokensOf(checker, "const from = 1\nprint(from)\n");
  assertEquals(bound.filter((t) => t.line === 1 && t.char === 6).map((t) => t.type), ["variable"], "binding");
});

// An interpolated string's text runs are coloured here, since the TextMate grammar would paint
// its holes as string too. A string without holes is left to the grammar and its escape scopes.
test("wasm-lexical: an interpolated string's parts are strings, its hole and a plain string are not", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const toks = await wasmTokensOf(checker, 'const x = 1\nconst s = "v=\\{x} ok"\nconst q = "abc"\n');
  const strings = toks.filter((t) => t.type === "string").map((t) => [t.line, t.char, t.length]);
  assertEquals(strings, [[1, 10, 5], [1, 16, 5]]);
});
