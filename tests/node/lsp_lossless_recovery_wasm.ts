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
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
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

// The negative half, at the same surface: a LOSSY parse error still suppresses
// the checker, so no type diagnostic read off a mangled tree reaches the editor.
// In `[{x: 1} {x: 2}]` a `{` is not an element start for the separator recovery, so
// `expectClose` takes the text up to the `]` and the later elements are gone from the tree.
const LOSSY_SKIP = 'const a = [{ x: 1 } { x: 2 }]\nconst n: i32 = "hi"\n';

test("lsp lossless: a lossy parse error still suppresses the type tier", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const diags = await checker.check(LOSSY_SKIP, "/tmp/lossy.vl", noSiblings);
  if (diags.some((d) => d.message === TYPE_ERR)) {
    throw new Error(`a type diagnostic escaped a LOSSY parse: ${fmt(diags)}`);
  }
  if (!diags.some((d) => d.message.includes("expected `,`"))) {
    throw new Error(`want the parse diagnostic itself, got: ${fmt(diags)}`);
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
// THE LOSSY ARM HAS TO STAY LOSSY, or this measures nothing: it used `f(1 2)`
// until stage 2 made that recovery faithful, at which point the test would have
// gone on passing while its control had stopped being a control. `LOSSY_SKIP` is
// a skip-to-the-closer stage 2 deliberately did not convert.
test("lsp lossless: the flag column does not leak across checks on one instance", { skip: ignore }, async () => {
  const checker = loadWasmChecker(SEED, log)!;
  const first = await checker.check(RECOVERED, "/tmp/a.vl", noSiblings);
  if (!first.some((d) => d.message === TYPE_ERR)) {
    throw new Error(`setup: want the recovered file to typecheck, got: ${fmt(first)}`);
  }
  const second = await checker.check(LOSSY_SKIP, "/tmp/b.vl", noSiblings);
  if (second.some((d) => d.message === TYPE_ERR)) {
    throw new Error(
      `a stale lossless mark from the PREVIOUS check let the type tier through: ${
        fmt(second)
      }`,
    );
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
    `const xs = []\nlet k = 1\nxs.push(1)\n${mid}\nxs.push("s")\nprint(xs.length)\n`;
  const payloads = async (mid: string) =>
    (await checker.check(src(mid), "/tmp/dropped.vl", noSiblings)).filter((d) => d.code || d.data).length;
  if (await payloads("k = 2") === 0) throw new Error("the whole program's error carries no payload");
  const n = await payloads("switch (k) { case 1: xs.push(true) }");
  if (n !== 0) throw new Error(`want no payload past a dropped statement, got ${n}`);
});
