// Exact constants in the editor. An un-annotated literal `const` has no single type: it is an
// exact value, typed at each use as the literal written there would be (spec
// E9.1). So hover shows the VALUE — `const SIZE = 192` at the declaration and
// `SIZE: i64 = 192` at a use that took `i64` — the way gopls shows Go's untyped constants, and
// completion shows `= 192` where any other binding shows `: T`.
//
// The unchanged rows are as much the point as the new ones: a `let`, an annotated `const` and
// a `const` whose initializer is a call each still hover with their one type.

import { test } from "node:test";
import { probing, byCore } from "./support/lsp.ts";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import {
  exactConstHover,
  exactConstNote,
  exactConstValue,
  inlayHintsFromWasm,
  scopeCompletionsFromBindings,
} from "../../lsp/src/typeFeatures.ts";

const SEED = COMPILER;
const seedExists = !SEED_SKIP;
const ignore = !seedExists;
const noSiblings: ModuleReader = () => undefined;

const SRC = [
  /*  0 */ "export const SIZE = 192",
  /*  1 */ "const MASK = 1 << 40",
  /*  2 */ "const K = 2147483647 + 1",
  /*  3 */ "const M = 0xFFFFFFFF",
  /*  4 */ "const F = 0.1",
  /*  5 */ "const T = 1.0 / 3.0",
  /*  6 */ "const X: i64 = 5",
  /*  7 */ "let y = 3",
  /*  8 */ "function f(): i32 { return 7 }",
  /*  9 */ "const N = f()",
  /* 10 */ "const a: i64 = SIZE",
  /* 11 */ "const b: i32 = SIZE",
  /* 12 */ "const d: i64 = M",
  /* 13 */ "const e: i32 = M",
  /* 14 */ "const NEG = -7",
  /* 15 */ "print(a + b as i64 + d + e as i64 + X + y as i64 + N as i64 + MASK + K)",
  /* 16 */ "print(F)",
  /* 17 */ "print(T)",
  /* 18 */ "print(NEG)",
  "",
].join("\n");

// The hover a name at (line, col) leads with: the exact-constant line and its note, or the
// type `hoverTypeAt` gives any other binding.
const hoverAt = async (src: string, line: number, col: number, read = noSiblings) => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const exact = await checker.constAt(src, "/proj/main.vl", read, line, col);
  if (exact) return exactConstHover(nameAt(src, line, col), exact);
  return { code: await checker.hoverTypeAt(src, "/proj/main.vl", read, line, col), note: "" };
};

const nameAt = (src: string, line: number, col: number): string => {
  const text = src.split("\n")[line];
  let s = col;
  let e = col;
  while (s > 0 && /\w/.test(text[s - 1])) s--;
  while (e < text.length && /\w/.test(text[e])) e++;
  return text.slice(s, e);
};

const want = async (
  line: number,
  col: number,
  code: string | undefined,
  note: string,
  what: string,
  src = SRC,
  read = noSiblings,
) => {
  const got = await hoverAt(src, line, col, read);
  if (got.code !== code || got.note !== note) {
    throw new Error(
      `${what}: want ${JSON.stringify({ code, note })}, got ${JSON.stringify(got)}`,
    );
  }
};

const INT = "integer constant; typed at each use";

test("exact-const hover: the declaration shows its value", { skip: ignore }, async () => {
  await want(0, 13, "const SIZE = 192", INT, "SIZE decl");
});

test("exact-const hover: a use shows the type it took there", { skip: ignore }, async () => {
  await want(10, 15, "SIZE: i64 = 192", INT, "SIZE at an i64 use");
  await want(11, 15, "SIZE: i32 = 192", INT, "SIZE at an i32 use");
});

test("exact-const hover: a folded expression shows its exact value", { skip: ignore }, async () => {
  await want(1, 6, "const MASK = 1099511627776", INT, "MASK decl");
  await want(2, 6, "const K = 2147483648", INT, "K decl");
  await want(15, 62, "MASK: i64 = 1099511627776", INT, "MASK use");
  await want(14, 6, "const NEG = -7", INT, "NEG decl");
  // An argument to the generic `print` settles no width the editor can name, so no type.
  await want(18, 6, byCore("NEG = -7", "NEG: i32 = -7"), INT, "NEG use");
});

test("exact-const hover: a radix constant is a bit pattern", { skip: ignore }, async () => {
  await want(3, 6, "const M = 0xFFFFFFFF", "bit pattern; -1 at i32, 4294967295 at i64", "M decl");
  await want(12, 15, "M: i64 = 0xFFFFFFFF", "bit pattern; 4294967295 at i64", "M at i64");
  await want(13, 15, "M: i32 = 0xFFFFFFFF", "bit pattern; -1 at i32", "M at i32");
});

test("exact-const hover: a float constant", { skip: ignore }, async () => {
  const FLOAT = "float constant; typed at each use";
  await want(4, 6, "const F = 0.1", FLOAT, "F decl");
  await want(16, 6, byCore("F = 0.1", "F: f64 = 0.1"), FLOAT, "F use");
  // A float constant folds in IEEE (E9.1): 1 / 3 is the double it shows, exactly.
  await want(5, 6, "const T = 0.3333333333333333", FLOAT, "T decl");
});

// The type shown at a use is the one the read COMPILES at, or none. Each destination below
// is un-annotated or open, which is where the checked literal's own type and the emitted
// width disagree: `[K, L]` and `i64 | string` emit `i64.const 7`, and `K > 2` emits
// `i64.gt_s` while the literal `2` beside it reads as `i32`.
const OPEN = [
  /*  0 */ "const K = 3000000000",
  /*  1 */ "const L = 7",
  /*  2 */ "const un: i64 | string = L",
  /*  3 */ "const arr = [K, L]",
  /*  4 */ "const cmp = K > 2",
  /*  5 */ "const w: i64 = 5",
  /*  6 */ "const up = w > L",
  /*  7 */ "const F = 0.1",
  /*  8 */ "const g: f32 = F",
  /*  9 */ "const E = 1e30",
  /* 10 */ "const Z = 1e-400",
  /* 11 */ "const T = 1.0 / 3.0",
  /* 12 */ "const h: f64 = T",
  /* 13 */ "print(un)",
  /* 14 */ "print(arr[1] + w)",
  /* 15 */ "print(cmp && up)",
  /* 16 */ "print(g)",
  /* 17 */ "print(h + E + Z)",
  "",
].join("\n");

test("exact-const hover: an open destination shows the value with no type", { skip: ignore }, async () => {
  await want(2, 25, byCore("L = 7", "L: i64 = 7"), INT, "L into a union", OPEN);
  await want(3, 13, byCore("K = 3000000000", "K: i64 = 3000000000"), INT, "K in an array literal", OPEN);
  await want(3, 16, byCore("L = 7", "L: i64 = 7"), INT, "L in an array literal", OPEN);
  await want(4, 12, byCore("K = 3000000000", "K: i64 = 3000000000"), INT, "K beside a literal in a comparison", OPEN);
  // Beside a TYPED operand the width is that operand's, which is what compiles.
  await want(6, 15, "L: i64 = 7", INT, "L beside an i64", OPEN);
});

// Beside a typed operand of another KIND, or one the constant does not fit, the operator
// computes wider than that operand, so the neighbour's type is no answer and none is shown.
const WIDE = [
  /*  0 */ "const K = 3000000000",
  /*  1 */ "const F = 0.1",
  /*  2 */ "const H = 2.5",
  /*  3 */ "const n: i32 = 4",
  /*  4 */ "const x: f32 = 1.5",
  /*  5 */ "const c1 = K > n",
  /*  6 */ "const c2 = n + K",
  /*  7 */ "const c3 = K - n",
  /*  8 */ "const c4 = n + F",
  /*  9 */ "const c5 = n * H",
  /* 10 */ "const c6 = x + K",
  /* 11 */ "const c7 = n + 7",
  /* 12 */ "const S = 7",
  /* 13 */ "const c8 = n + S",
  /* 14 */ "const c9 = x + F",
  /* 15 */ "print(c1 && c9 > x)",
  /* 16 */ "print(c2 + c3)",
  /* 17 */ "print(c4 + c5)",
  /* 18 */ "print(c6)",
  /* 19 */ "print(c7 + c8)",
  "",
].join("\n");

test("exact-const hover: beside an operand it does not fit, no type", { skip: ignore }, async () => {
  const FLOAT = "float constant; typed at each use";
  await want(5, 11, byCore("K = 3000000000", "K: i64 = 3000000000"), INT, "K > n", WIDE);
  await want(6, 15, byCore("K = 3000000000", "K: i64 = 3000000000"), INT, "n + K", WIDE);
  await want(7, 11, byCore("K = 3000000000", "K: i64 = 3000000000"), INT, "K - n", WIDE);
  await want(8, 15, byCore("F = 0.1", "F: f64 = 0.1"), FLOAT, "n + F", WIDE);
  await want(9, 15, byCore("H = 2.5", "H: f64 = 2.5"), FLOAT, "n * H", WIDE);
  await want(10, 15, byCore("K = 3000000000", "K: f32 = 3000000000"), INT, "x + K", WIDE);
  // An integer that fits beside an integer operand takes that operand's type.
  await want(13, 15, "S: i32 = 7", INT, "n + S", WIDE);
  // A float beside a float operand it fits takes that width: `f32.add` of `f32.const 0.1…`.
  await want(14, 15, "F: f32 = 0.10000000149011612", "float constant (its f32 value here); typed at each use", "x + F", WIDE);
});

test("exact-const hover: a float at a typed use shows the value it computes with", { skip: ignore }, async () => {
  const FLOAT = "float constant; typed at each use";
  await want(8, 15, "F: f32 = 0.10000000149011612", "float constant (its f32 value here); typed at each use", "F at f32", OPEN);
  // E9.1: a float constant is the double it names, so at f64 it is not rounded.
  await want(12, 15, "T: f64 = 0.3333333333333333", FLOAT, "T at f64", OPEN);
  // A float constant is the double its tree folds to, shown by its shortest spelling.
  await want(9, 6, "const E = 1e30", FLOAT, "E decl", OPEN);
  // E9.1: 1e-400 is below the least double, so the constant is the double 0.0.
  await want(10, 6, "const Z = 0.0", FLOAT, "Z decl", OPEN);
});

test("exact-const hover: other bindings keep their one type", { skip: ignore }, async () => {
  await want(6, 6, "i64", "", "annotated const");
  await want(7, 4, "i32", "", "let");
  await want(9, 6, "i32", "", "const from a call");
});

test("exact-const hover: an exported const used from another module", { skip: ignore }, async () => {
  const util = "export const SIZE = 192\n";
  const main = 'import { SIZE } from "./util"\nconst w: i64 = SIZE\nprint(w)\n';
  const read = (key: string) => (key.endsWith("util.vl") ? util : undefined);
  await want(1, 15, "SIZE: i64 = 192", INT, "imported SIZE at i64", main, read);
});

// A position names the ENTRY document's token. `util`'s `BIG` sits at the same line and
// column as `main`'s import specifier `BIG`; the hover there must not answer with util's value,
// and references must not list util's occurrences as main's.
test("exact-const hover: another module's occurrence at the same position is not this one", { skip: ignore }, async () => {
  const util = "export const SIZE = 192\nexport const BIG = 5000000000\nexport function lf(x: i64): i64 { return x + BIG }\n";
  const main = 'import { SIZE, BIG, lf } from "./util"\nconst a: i64 = BIG\nprint(lf(a) + SIZE)\n';
  const read = (key: string) => (key.endsWith("util.vl") ? util : undefined);
  const got = await hoverAt(main, 0, 15, read);
  if (got.code !== byCore(undefined, "BIG = 5000000000")) throw new Error(`import specifier BIG: got ${JSON.stringify(got)}`);
  await want(1, 15, "BIG: i64 = 5000000000", INT, "BIG at i64", main, read);
  await want(2, 14, "SIZE: i64 = 192", INT, "SIZE beside an i64", main, read);
  const checker = loadWasmChecker(SEED, () => {})!;
  const refs = await checker.referencesAt(main, "/proj/main.vl", read, 1, 15, true);
  const at = refs.map((r) => `${r.start.line}:${r.start.character}`).sort();
  if (JSON.stringify(at) !== JSON.stringify(["1:15"])) {
    throw new Error(`BIG references in main: got ${JSON.stringify(at)}`);
  }
});

// References to the imported `L` from the entry list the entry's read only, never `lib.vl`'s
// declaration or its read inside `lf` as ranges of the entry.
test("references: an imported name lists no other module's ranges", { skip: ignore }, async () => {
  const lib = "export const L = 0xFFFFFFFF\nexport function lf(x: i64): i64 { return x + L }\n";
  const entry = 'import { L, lf } from "./lib"\nprint(lf(L))\n';
  const read = (key: string) => (key.endsWith("lib.vl") ? lib : undefined);
  const checker = loadWasmChecker(SEED, () => {})!;
  const refs = await checker.referencesAt(entry, "/proj/entry.vl", read, 1, 9, true);
  const at = refs.map((r) => `${r.start.line}:${r.start.character}`).sort();
  if (JSON.stringify(at) !== JSON.stringify(["1:9"])) {
    throw new Error(`L references in entry: got ${JSON.stringify(at)}`);
  }
});

// The member-access lookup had the same hole: `util`'s `p.s` sits at the line and column of
// the entry's `rr.longname`, with a narrower span, and member hover answered `string`.
test("member hover: another module's access at the same position is not this one", { skip: ignore }, async () => {
  const util = "export type P = { ab: i32, s: string }\n\n\nexport function g(p: P): string { return p.s }\n";
  const col = util.split("\n")[3].indexOf("p.s") + 2;
  const entry = 'import { g } from "./util"\nconst rr = { longname: 5 }\nprint(g({ ab: 1, s: "x" }))\n' +
    `const zz${" ".repeat(col - 15)} = rr.longname\nprint(zz)\n`;
  const read = (key: string) => (key.endsWith("util.vl") ? util : undefined);
  if (entry.split("\n")[3].indexOf("longname") > col) throw new Error("fixture: longname must cover the column");
  const checker = loadWasmChecker(SEED, () => {})!;
  const got = await checker.hoverTypeAt(entry, "/proj/main.vl", read, 3, col);
  if (got !== "i32") throw new Error(`rr.longname member hover: want "i32", got ${JSON.stringify(got)}`);
});

test("exact-const completion: the row shows the value", { skip: ignore }, async () => {
  const checker = probing(loadWasmChecker(SEED, () => {})!);
  const scope = await checker.scopeAt(SRC, "/proj/main.vl", noSiblings, 16, 0);
  const items = scopeCompletionsFromBindings(scope);
  const by = (n: string) => items.find((c) => c.name === n);
  const size = by("SIZE");
  if (size?.labelDetail !== " = 192" || size.detail !== "const SIZE = 192") {
    throw new Error(`SIZE completion: got ${JSON.stringify(size)}`);
  }
  const x = by("X");
  if (x?.labelDetail !== undefined || x!.detail !== "i64") {
    throw new Error(`annotated X completion keeps its type: got ${JSON.stringify(x)}`);
  }
});

test("exact-const inlay: a declaration carries no type hint", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const src = "const SIZE = 192\nlet y = 3\nprint(SIZE + y)\n";
  const hints = inlayHintsFromWasm(await checker.inlayHintsAt(src, "/tmp/x.vl", noSiblings), undefined, checker.tokens(src));
  const lines = hints.map((h) => `${h.line}${h.label}`);
  if (JSON.stringify(lines) !== JSON.stringify(["1: i32"])) {
    throw new Error(`want only the let's hint, got ${JSON.stringify(lines)}`);
  }
});

test("exact-const: go-to-definition and references still resolve", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const def = await checker.definitionSiteAt(SRC, "/proj/main.vl", noSiblings, 10, 15);
  if (def?.declLine !== 1 || def.range.start.character !== 13) {
    throw new Error(`SIZE definition: got ${JSON.stringify(def)}`);
  }
  const refs = await checker.referencesAt(SRC, "/proj/main.vl", noSiblings, 0, 13, true);
  const at = refs.map((r) => `${r.start.line}:${r.start.character}`).sort();
  if (JSON.stringify(at) !== JSON.stringify(["0:13", "10:15", "11:15"])) {
    throw new Error(`SIZE references: got ${JSON.stringify(at)}`);
  }
});

test("exact-const rendering: values and notes", () => {
  const v = exactConstValue({ kind: "float", shown: "1." + "0".repeat(30) + "1", mag: "" });
  if (v.text !== "1.0" || !v.rounded) throw new Error(`long float: got ${JSON.stringify(v)}`);
  const small = exactConstNote({ kind: "pattern", shown: "0xFF", mag: "255" });
  if (small !== "bit pattern; 255 at i32 and i64") throw new Error(`0xFF note: got ${small}`);
  const wide = exactConstNote({ kind: "pattern", shown: "0xFFFFFFFFFF", mag: "1099511627775" });
  if (wide !== "bit pattern; 1099511627775 at i64") throw new Error(`wide note: got ${wide}`);
});
