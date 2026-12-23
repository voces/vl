// D9.3 document symbols: `nestedDocumentSymbols` over `declExtentsAt`, the compiler's own walk
// of the tree (`compiler/extents.vl`), so a symbol's `range` is the whole declaration and a
// nested one is a child. The exported flag comes from `moduleSurface`. The seed-backed tests
// are skipped without a seed, like the rest of the wasm suite.

import { test } from "node:test";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import {
  nestedDocumentSymbols,
  type OutlineNode,
} from "../../lsp/src/typeFeatures.ts";
import type { WasmExtent } from "../../lsp/src/wasmChecker.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const SEED = COMPILER;
const seedExists = !SEED_SKIP;
const ignore = !seedExists;
const log = (_m: string) => {};

// ---- the nested outline, over extents supplied as data ----------------------

const eq = (got: unknown, want: unknown, what: string): void => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) throw new Error(`${what}\n  want ${w}\n  got  ${g}`);
};

const at = (line: number, character: number) => ({ line, character });
const extent = (
  kind: WasmExtent["kind"],
  name: string,
  parent: number,
  hdr: [number, number],
  from: [number, number],
  to: [number, number],
): WasmExtent => ({
  kind,
  name,
  parent,
  header: at(hdr[0], hdr[1]),
  range: { start: at(from[0], from[1]), end: at(to[0], to[1]) },
});

/** `name:kind(child, …)` — the tree shape as one string. */
const shape = (nodes: readonly OutlineNode[]): string =>
  nodes
    .map((n) =>
      n.children.length === 0
        ? `${n.name}:${n.kind}`
        : `${n.name}:${n.kind}(${shape(n.children)})`
    )
    .join(",");

test("nested-symbols: a block is not a symbol, and its contents re-parent", () => {
  const syms = nestedDocumentSymbols([
    extent("function", "outer", -1, [0, 9], [0, 0], [6, 1]),
    extent("block-if", "", 0, [1, 2], [1, 2], [5, 3]),
    extent("function", "inner", 1, [2, 13], [2, 4], [4, 5]),
  ], new Set());
  eq(shape(syms), "outer:function(inner:function)", "the if block vanished");
});

test("nested-symbols: a lambda bound to a const is the const, not a second entry", () => {
  const bound = nestedDocumentSymbols([
    extent("const", "f", -1, [0, 6], [0, 0], [2, 1]),
    extent("lambda", "", 0, [0, 10], [0, 10], [2, 1]),
  ], new Set());
  eq(shape(bound), "f:constant", "one entry for a const-bound lambda");
  // A callback lambda has no binding to be named by, so it keeps its own entry.
  const free = nestedDocumentSymbols([
    extent("function", "g", -1, [0, 9], [0, 0], [4, 1]),
    extent("lambda", "", 0, [1, 12], [1, 12], [3, 3]),
  ], new Set());
  eq(shape(free), "g:function((lambda):function)", "the callback shows");
});

test("nested-symbols: range is the declaration, selection is the name", () => {
  const syms = nestedDocumentSymbols(
    [extent("function", "add", -1, [0, 16], [0, 0], [2, 1])],
    new Set(["add"]),
  );
  const s = syms[0];
  eq(s.range, { start: at(0, 0), end: at(2, 1) }, "range spans the declaration");
  eq(s.selection, { start: at(0, 16), end: at(0, 19) }, "selection is the name");
  if (!s.exported) throw new Error("add is in the export set");
});

test("nested-symbols: an empty export set leaves flags false, drops nothing", () => {
  const syms = nestedDocumentSymbols(
    [extent("type", "Point", -1, [0, 12], [0, 0], [2, 1])],
    new Set(),
  );
  eq(shape(syms), "Point:type", "the entry survives a degraded surface");
  if (syms[0].exported) throw new Error("no surface means no exported flag");
});

// ---- seed-backed: real extents over a real module ---------------------------

const extSrc = [
  'import { fmt } from "std:fmt"', //      0
  "", //                                   1
  "export type Point = {", //              2
  "  x: i32,", //                          3
  "}", //                                  4
  "", //                                   5
  "const LIMIT = 9", //                    6
  "", //                                   7
  "export function classify(", //          8
  "  n: i32,", //                          9
  "): string {", //                       10
  "  if n > LIMIT {", //                  11
  '    return "big"', //                  12
  "  } else {", //                        13
  "    let step = (k: i32): i32 => {", //  14
  "      k * 2", //                       15
  "    }", //                             16
  "    for i in 0 to 3 {", //             17
  "      fmt(step(i))", //                18
  "    }", //                             19
  "  }", //                               20
  '  "other"', //                         21
  "}", //                                 22
  "", //                                  23
  "print(classify(1))", //                24
  "",
].join("\n");

test("extents(wasm): the shape of a real module", { skip: ignore }, () => {
  const checker = loadWasmChecker(SEED, log)!;
  const rows = checker.declExtentsAt(extSrc);
  const got = rows.map((r) =>
    `${r.kind}:${r.name}@${r.header.line}:${r.header.character}` +
    `[${r.range.start.line}..${r.range.end.line}]<${r.parent}`
  );
  const want = [
    "type:Point@2:12[2..4]<-1",
    "const:LIMIT@6:6[6..6]<-1",
    "function:classify@8:16[8..22]<-1",
    "block-if:@11:2[11..13]<2",
    "block-else:@13:4[13..20]<2",
    "lambda:@14:15[14..16]<4",
    "block-for:@17:4[17..19]<4",
  ];
  eq(got, want, "kind, name, header, range and parent of every row");
});

test("extents(wasm): a declaration range opens at its export keyword", { skip: ignore }, () => {
  const checker = loadWasmChecker(SEED, log)!;
  const fn = checker.declExtentsAt(extSrc).find((r) => r.name === "classify")!;
  if (fn.range.start.character !== 0) {
    throw new Error(`want col 0, got ${fn.range.start.character}`);
  }
  // …and the header still points at the name, which is what an editor selects.
  if (fn.header.character !== 16) {
    throw new Error(`want the name at col 16, got ${fn.header.character}`);
  }
});

test("extents(wasm): a half-typed block yields the extents that CLOSED", { skip: ignore }, () => {
  const checker = loadWasmChecker(SEED, log)!;
  // The editor asks on every keystroke, so a file mid-edit is the normal input:
  // `b` is unclosed and its `if` never closes. Nothing may throw.
  const rows = checker.declExtentsAt(
    "function a() {\n  x()\n}\n\nfunction b() {\n  if y {\n    z()\n",
  );
  const names = rows.filter((r) => r.kind === "function").map((r) => r.name);
  eq(names, ["a", "b"], "both functions still report");
  const a = rows.find((r) => r.name === "a")!;
  if (a.range.end.line !== 2) {
    throw new Error(`the closed function keeps its own end: ${a.range.end.line}`);
  }
  if (!rows.some((r) => r.kind === "block-if")) {
    throw new Error("the unclosed if must still produce a row");
  }
});

test("extents(wasm): a file that does not typecheck still outlines", { skip: ignore }, () => {
  const checker = loadWasmChecker(SEED, log)!;
  // `undefinedFn` resolves to nothing: a `vl check` error, not a parse one. The
  // walk runs before the checker, so it answers anyway.
  const rows = checker.declExtentsAt(
    'function broken(): i32 {\n  return undefinedFn("s")\n}\n',
  );
  eq(rows.map((r) => `${r.kind}:${r.name}`), ["function:broken"], "one row");
});

test("extents(wasm): a document with no declarations produces no rows", { skip: ignore }, () => {
  const checker = loadWasmChecker(SEED, log)!;
  for (const src of ["", "\n\n", "}}}\n", "print(1)\n"]) {
    const rows = checker.declExtentsAt(src);
    if (rows.length !== 0) {
      throw new Error(
        `want no rows for ${JSON.stringify(src)}, got ${rows.length}`,
      );
    }
  }
});

test("document-symbols(wasm): the nested outline of a real module", { skip: ignore }, () => {
  const checker = loadWasmChecker(SEED, log)!;
  const rows = checker.declExtentsAt(extSrc);
  const exported = new Set(
    checker.moduleSurface(extSrc, "/proj/main.vl").exports.map((e) => e.name),
  );
  const syms = nestedDocumentSymbols(rows, exported);
  eq(
    shape(syms),
    "Point:type,LIMIT:constant,classify:function((lambda):function)",
    "blocks are not symbols; the lambda re-parents onto the function",
  );
  const fn = syms.find((s) => s.name === "classify")!;
  // The whole body: this is what sticky scroll pins under the outline model.
  eq(fn.range, {
    start: { line: 8, character: 0 },
    end: { line: 22, character: 1 },
  }, "the function's range is its declaration");
  if (!fn.exported) throw new Error("classify must carry the exported flag");
});
