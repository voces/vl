// Tests for completion where no receiver is named: `scopeCompletionsFromBindings`, driven
// directly, and `completionsAt` over the seed.
//
// Run with: node --test tests/node/lsp_scope_completion.ts

import { test } from "node:test";
import {
  type Completion,
  type ScopeBinding,
  scopeCompletionsFromBindings,
} from "../../lsp/src/typeFeatures.ts";
import { completionsAt } from "../../lsp/src/features.ts";
import { wrapStdReader } from "../../lsp/src/editorText.ts";
import { LITERAL_PLACES, MATCH_ARMS, RECORD_PLACES, TYPES } from "./support/expected.ts";
import { seedChecker, byCore } from "./support/lsp.ts";
import { SEED_SKIP } from "./support/vl.ts";

const assertEquals = <T>(actual: T, expected: T, msg?: string): void => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${msg ? msg + ": " : ""}expected ${e}, got ${a}`);
  }
};

const kindOf = (cs: Completion[], name: string) =>
  cs.find((c) => c.name === name)?.kind;
const detailOf = (cs: Completion[], name: string) =>
  cs.find((c) => c.name === name)?.detail;

test("scopeCompletionsFromBindings: maps kinds 0/1/2 to variable/parameter/function", () => {
  const bindings: ScopeBinding[] = [
    { name: "a", kind: 0, type: "i32" },
    { name: "p", kind: 1, type: "string" },
    { name: "f", kind: 2, type: "(x: i32) => i32" },
  ];
  const cs = scopeCompletionsFromBindings(bindings);
  assertEquals(kindOf(cs, "a"), "variable");
  assertEquals(kindOf(cs, "p"), "parameter");
  assertEquals(kindOf(cs, "f"), "function");
});

test("scopeCompletionsFromBindings: an unknown kind degrades to variable", () => {
  // A future/out-of-range kind falls through to the default rather than throwing.
  const cs = scopeCompletionsFromBindings([{ name: "x", kind: 9, type: "" }]);
  assertEquals(kindOf(cs, "x"), "variable");
});

test("scopeCompletionsFromBindings: a non-empty type becomes the detail", () => {
  const cs = scopeCompletionsFromBindings([{ name: "a", kind: 0, type: "i32" }]);
  assertEquals(detailOf(cs, "a"), "i32");
});

test("scopeCompletionsFromBindings: an empty type drops detail to undefined", () => {
  const cs = scopeCompletionsFromBindings([{ name: "a", kind: 0, type: "" }]);
  // `detail` is omitted entirely (undefined) so the LSP item shows no type.
  assertEquals(cs[0].detail, undefined);
});

test("scopeCompletionsFromBindings: de-dups by name, last wins", () => {
  // A shadowing inner binding arrives after the outer one; the later entry wins.
  const cs = scopeCompletionsFromBindings([
    { name: "x", kind: 0, type: "i32" },
    { name: "x", kind: 1, type: "string" },
  ]);
  assertEquals(cs.length, 1);
  assertEquals(kindOf(cs, "x"), "parameter");
  assertEquals(detailOf(cs, "x"), "string");
});

test("scopeCompletionsFromBindings: empty input yields no completions", () => {
  assertEquals(scopeCompletionsFromBindings([]).length, 0);
});

// `mark` stands at the cursor.
const itemsAt = async (marked: string, mark: string): Promise<Completion[]> => {
  const head = marked.slice(0, marked.indexOf(mark)).split("\n");
  const reader = wrapStdReader((key) => key === "/w/lib.vl" ? "export type Dir = i32\nexport function pick(d: Dir) { }\n" : undefined);
  const ctx = { checker: seedChecker(), entryKey: "/w/main.vl", reader };
  const at = { line: head.length - 1, character: head.at(-1)!.length };
  return await completionsAt(marked.replace(mark, ""), at, ctx, new Map());
};
const namesAt = async (marked: string): Promise<string[]> => (await itemsAt(marked, "|")).map((c) => c.name);

test("completionsAt: an import's braces offer what its module exports", { skip: SEED_SKIP }, async () => {
  assertEquals((await namesAt('import { | } from "./lib"\n')).sort(), ["Dir", "pick"]);
  assertEquals(await namesAt('import { pick, | } from "./lib"\n'), ["Dir"]);
  assertEquals((await namesAt('import { | } from "std:random"\n')).includes("nextBelow"), true);
  assertEquals((await namesAt('import { pick } from "./lib"\n|')).includes("pick"), true);
});

test("completionsAt: a string's text and a comment offer nothing, a hole does", { skip: SEED_SKIP }, async () => {
  for (const text of ['const n = 1\nprint("|")\n', 'const n = 1\nprint("a.|")\n', "const n = 1 // a.|\n", 'const n = 1\nprint("a| \\{n}")\n']) {
    assertEquals(await namesAt(text), [], text);
  }
  assertEquals((await namesAt('const n = 1\nprint("a \\{|n}")\n')).includes("n"), true);
});

// What the type at `‸` offers, before the names in scope: `sortText` marks those items.
const expectedAt = async (code: string): Promise<string[]> =>
  (await itemsAt(TYPES + code, "‸")).filter((c) => c.sortText !== undefined).map((c) => c.name);

test("completionsAt: a record literal offers the fields it lacks, required ones first", { skip: SEED_SKIP }, async () => {
  for (const [code, want] of RECORD_PLACES) {
    assertEquals((await expectedAt(code + "\n")).join(" "), want, code);
  }
  const [name] = await itemsAt(TYPES + "const p: P = { ‸ }\n", "‸");
  assertEquals([name.insertText, name.detail, name.kind], ["name: ", "string", "property"]);
});

test("completionsAt: a literal type offers its members, inside the quotes and out", { skip: SEED_SKIP }, async () => {
  // What a test left of a type is in the new core's own order.
  const order = (names: string[]) => byCore(names, [...names].sort()).join(" ");
  for (const [code, want] of LITERAL_PLACES) {
    assertEquals(order(await expectedAt(code + "\n")), order(want.split(" ")), code);
  }
  const [north] = await itemsAt(TYPES + 'const d: D = "no‸"\n', "‸");
  assertEquals(north.range, { start: { line: 8, character: 14 }, end: { line: 8, character: 16 } });
});

test("completionsAt: a match offers the members no arm handles", { skip: SEED_SKIP }, async () => {
  for (const [arms, want] of MATCH_ARMS) {
    assertEquals((await expectedAt(`function f(d: D) { match d {\n${arms}\n} }\n`)).join(" "), want, arms);
  }
  assertEquals(await expectedAt("function f(u: A | B) { match u {\nA => print(1)\n‸\n} }\n"), ["B"]);
  assertEquals(await expectedAt("function f(n: 1 | 2 | 3 | null) { match n { 1 | 2 => print(1), ‸ } }\n"), ["3", "null"]);
});
