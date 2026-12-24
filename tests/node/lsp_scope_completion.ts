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
import { seedChecker } from "./support/lsp.ts";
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

// `|` marks the cursor.
const namesAt = async (marked: string): Promise<string[]> => {
  const head = marked.slice(0, marked.indexOf("|")).split("\n");
  const reader = wrapStdReader((key) => key === "/w/lib.vl" ? "export type Dir = i32\nexport function pick(d: Dir) { }\n" : undefined);
  const ctx = { checker: seedChecker(), entryKey: "/w/main.vl", reader };
  const at = { line: head.length - 1, character: head.at(-1)!.length };
  return (await completionsAt(marked.replace("|", ""), at, ctx, new Map())).map((c) => c.name);
};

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
