// Unit tests for inlay-hint derivation (roadmap D6) off the self-hosted wasm
// checker — specifically the source-aware behaviour: suppressing hints on
// declarations the user *already annotated*, hinting an omitted function return
// type, and honouring the request range.
//
// Run with:
//   node --test tests/node/lsp_inlay_hint.ts
// (also included in `npm run test:node`).

import { test } from "node:test";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { inlayHintsFromWasm } from "../../lsp/src/typeFeatures.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { byCore } from "./support/lsp.ts";

const assertEquals = <T>(actual: T, expected: T, msg?: string): void => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${msg ? msg + ": " : ""}expected ${e}, got ${a}`);
  }
};

// ---- inlay hints off the self-hosted checker -----------------------
// `wasmChecker.inlayHintsAt` supplies the inferred types + name-end positions;
// `inlayHintsFromWasm` drops the annotated ones and those outside the range. Seed-gated; self-ignores when the seed is absent.

const SEED = COMPILER;
const seedExists = !SEED_SKIP;
const ignore = !seedExists;
const noSiblings = () => undefined;

test("wasm-inlay: value + function-return hints, annotated suppressed", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  // `x` inferred (hint), `add` return inferred (hint after `)`), `a`/`b` params
  // annotated (suppressed), `s` inferred (hint).
  const src = "let x = 1 + 2\nfunction add(a: i32, b: i32) {\n  return a + b\n}\nlet s = \"hi\"\n";
  const candidates = await checker.inlayHintsAt(src, "/tmp/x.vl", noSiblings);
  const hints = inlayHintsFromWasm(candidates, undefined, checker.tokens(src));
  const labels = hints.map((h) => h.label).sort();
  // `: i32` for `x`, `: i32` for the `add` return, `: string` for `s` — the two
  // annotated params produce no hint.
  assertEquals(labels, [": i32", ": i32", ": string"], "wasm inlay labels");
  // The function-return hint sits just after the param list's `)` (line 1, col 29).
  const ret = hints.find((h) => h.label === ": i32" && h.line === 1);
  if (ret === undefined) throw new Error(`expected a return hint on line 1; got ${JSON.stringify(hints)}`);
  assertEquals(ret.char, "function add(a: i32, b: i32)".length, "return hint after `)`");
});

test("wasm-inlay: a return hint sits after the parameter list, whatever a default or comment holds", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const rows: [string, number[][]][] = [
    ['function f(a: string = ")", b: i32 = 1) { return b }\n', [[0, 39]]],
    ["function f(\n  a: i32, // )\n  b: i32,\n) { return b }\n", [[3, 1]]],
    ["function f(a: (i32) => i32, b: i32): i32 { return b }\n", []],
  ];
  for (const [src, want] of rows) {
    const candidates = await checker.inlayHintsAt(src, "/tmp/x.vl", noSiblings);
    const hints = inlayHintsFromWasm(candidates, undefined, checker.tokens(src));
    assertEquals(hints.map((h) => [h.line, h.char]), want, src);
  }
});

test("wasm-inlay: a range filters the native hints", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const src = "let a = 1\nlet b = 2\nlet c = 3\n";
  const candidates = await checker.inlayHintsAt(src, "/tmp/x.vl", noSiblings);
  const ranged = inlayHintsFromWasm(candidates, {
    start: { line: 1, character: 0 },
    end: { line: 1, character: 100 },
  }, checker.tokens(src));
  assertEquals(ranged.map((h) => h.line), [1], "only the line-1 hint survives the range");
});

// Regression: a whole-program compile records inlay candidates for EVERY module,
// each with module-local line/col. The checker must return ONLY the entry
// module's (table index 0); otherwise a dependency's hints (e.g. `./mathx`'s
// function-return types) render against the importer — bleeding onto the
// `import` line and into string literals (the `inlayModuleAt` filter).
test("wasm-inlay: a dependency's hints don't bleed onto the importer", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const main = `import { add, square } from "./mathx"
import { TAU as twoPi } from "./mathx"

let r = add(square(3), 4)
print(r)
print(twoPi)
`;
  const mathx = `export function add(a: i32, b: i32): i32 {
  return a + b
}
export function square(n: i32): i32 {
  return n * n
}
export const TAU: f64 = 6.28318
`;
  const files: Record<string, string> = { "main.vl": main, "mathx.vl": mathx };
  const candidates = await checker.inlayHintsAt(
    main,
    "main.vl",
    (key) => files[key],
  );
  const hints = inlayHintsFromWasm(candidates, undefined, checker.tokens(main));
  // The ONLY unannotated decl in main.vl is `let r` (inferred `i32`). `mathx`'s
  // params/returns/`TAU` are in module 1 and must not appear.
  assertEquals(
    hints.map((h) => ({ line: h.line, char: h.char, label: h.label })),
    byCore([{ line: 3, char: 5, label: ": i32" }], [
      { line: 3, char: 5, label: ": i32" },
      { line: 3, char: 23, label: "b:" },
      { line: 3, char: 19, label: "n:" },
    ]),
    "only the entry module's hint survives",
  );
});

// A function whose every call is a statement lowers as `void`, which is an optimisation
// the editor must not show: hover and the return inlay keep the type the body infers, so a read
// added later is not a type error the hint itself put there.
test("wasm-inlay: a function called only as a statement shows its inferred return, not void", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, () => {})!;
  const src = 'function greet(n: string) {\n  print(n)\n  return "hi " + n\n}\ngreet("a")\n';
  const candidates = await checker.inlayHintsAt(src, "/tmp/x.vl", noSiblings);
  const hints = inlayHintsFromWasm(candidates, undefined, checker.tokens(src));
  assertEquals(hints.map((h) => h.label), byCore([": string"], [": string", "n:"]), "statement-only function's return inlay");
  const hover = await checker.hoverTypeAt(src, "/tmp/x.vl", noSiblings, 0, 9);
  assertEquals(hover, "(n: string) => string", "statement-only function's hover");
});
