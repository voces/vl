// The editor around `await`: a function that waits keeps its names, its places and the type its callers see.

import { test } from "node:test";
import { deepStrictEqual } from "node:assert";
import { readFileSync } from "node:fs";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { probing } from "./support/lsp.ts";
import { importSpecifierForKey } from "../../lsp/src/typeFeatures.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const key = "/proj/main.vl";
const src = `import { Task } from "std:task"

function load(n: i32) {
  const t = make(n)
  const r = await t
  return r + n
}
function make(k: i32): Task<i32> {
  const twice = () => k * 2
  return load(twice())
}
function text(t: Task<string>) {
  const s = await t
  s
  t
  return s
}
`;
const read = (k: string): string | undefined =>
  k === key ? src : k.startsWith("std:") ? readFileSync(new URL(`../../std/${k.slice(4).replace(/\.vl$/, "")}.vl`, import.meta.url), "utf8") : undefined;
const rows = src.split("\n");
const SKIP = { skip: !!SEED_SKIP };

// By line and word: the type shown, and the places that name the same.
const WANT: [number, string, string | undefined, string][] = [
  [2, "load", "(n: i32) => Task<i32>", "2:9 9:9"],
  [2, "n:", "i32", "2:14 3:17 5:13"],
  [4, "t", "Task<i32>", "3:8 4:18"],
  [4, "await", undefined, ""],
  [5, "r +", "i32", "4:8 5:9"],
  [5, "n", "i32", "2:14 3:17 5:13"],
  [8, "twice", "() => i32", "8:8 9:14"],
  [9, "load", "(n: i32) => Task<i32>", "2:9 9:9"],
];

test("await(wasm): types and occurrences in a function that waits", SKIP, async () => {
  const checker = loadWasmChecker(COMPILER, () => {})!;
  for (const [line, word, type, places] of WANT) {
    const at = [src, key, read, line, rows[line].lastIndexOf(word)] as const;
    const occs = (await checker.occurrencesAt(...at)).map(({ range: { start } }) => `${start.line}:${start.character}`);
    deepStrictEqual([word, await checker.hoverTypeAt(...at), occs.join(" ")], [word, type, places]);
  }
});

test("await(wasm): what a task and its answer offer behind a dot", SKIP, async () => {
  const checker = probing(loadWasmChecker(COMPILER, () => {})!);
  const offers = async (line: number, name: string): Promise<boolean> =>
    [...await checker.memberCompletionsAt(src, key, read, line, 2), ...await checker.ufcsCandidatesAt(src, key, read, line, 2)].some((m) => m.name === name);
  deepStrictEqual(await offers(14, "pauses"), false);
  deepStrictEqual([await offers(13, "length"), await offers(14, "length")], [true, false]);
  deepStrictEqual([await offers(13, "onEnd"), await offers(14, "onEnd")], [false, true]);
});

test("completions name the module that a program imports, not the one that only std does", () => {
  const spec = (k: string) => importSpecifierForKey([], key, k, (s) => s);
  deepStrictEqual(["std:work", "std:loop", "std:str"].map(spec), ["std:task", "", "std:str"]);
});
