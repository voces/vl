// The browser playground's LSP adapter (`playground/src/lspAdapter.ts`) drives
// the SAME self-hosted seed the Node LSP runs, through the env-agnostic
// `createWasmChecker` core. `playground/verify.ts` proves the full bundled path
// end-to-end, but it isn't part of `npm run test:node`; these tests pin the adapter
// in CI by injecting a seed-backed checker (the headless analogue of the
// browser's fetch) and exercising each seed-backed feature. They load the real
// seed (`build/vl-compiler.wasm`) — absent (fresh clone, no `refresh-compiler.sh`
// yet) they self-ignore, the same convention as the other wasm suites.
//
// It runs under `node --test` (the runner for JS-side tests, deno-deprecation.md J2): the
// playground is browser code, and Node's V8 is the JS engine the project keeps.
//
// Run: node --test tests/node/
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createWasmChecker, type Exports, type WasmChecker } from "../../lsp/src/wasmChecker.ts";
import * as lsp from "../../playground/src/lspAdapter.ts";
import { runProgram } from "../../playground/src/playground.ts";
import { sourceRunWorker } from "../../playground/nodeRunWorker.ts";
import { workerExecutor } from "../../playground/src/sandbox.ts";
import { vlHostImports } from "../../compiler/vlHostImports.ts";
import { COMPILER, SKIP } from "./support/vl.ts";

const assertEquals = <T>(actual: T, expected: T, msg?: string): void => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg ? msg + ": " : ""}expected ${e}, got ${a}`);
};


// One compiled Module for the file, a FRESH Instance per call below. Compiling is
// the expensive half and a `WebAssembly.Module` is immutable, so every helper still
// hands out its own store — which is what makes the tests independent.
const module = SKIP ? undefined : new WebAssembly.Module(new Uint8Array(readFileSync(COMPILER)));
const seedInstance = (): WebAssembly.Instance => {
  if (!module) throw new Error(`no seed at ${COMPILER}`);
  return new WebAssembly.Instance(module, {});
};

// Build a checker over the on-disk seed and wire it into the adapter (what the
// page does via `wasmCheckerBrowser.ts` + `initLsp`). Idempotent across tests —
// `initLsp` just replaces the module-level checker each call.
const initFromSeed = (): void => {
  const instance = seedInstance();
  lsp.initLsp(createWasmChecker(() => instance.exports as unknown as Exports));
};

// A bare seed-backed checker (no LSP wiring) — for the Run-path tests, which call
// `checker.compile` / `runProgram(…, checker)` directly.
const seedChecker = (): WasmChecker => {
  const instance = seedInstance();
  return createWasmChecker(() => instance.exports as unknown as Exports);
};

const noSiblings = () => undefined;

test("playground-run: compile emits wasm bytes for a clean program", { skip: SKIP }, async () => {
  const { bytes, diagnostics } = await seedChecker().compile("print(1 + 2)\n", "main.vl", noSiblings);
  if (diagnostics.length !== 0) {
    throw new Error(`expected no diagnostics, got: ${diagnostics.map((d) => d.message).join("; ")}`);
  }
  if (bytes === undefined || bytes.length === 0) throw new Error("expected non-empty wasm bytes");
  // A real wasm module starts with the `\0asm` magic.
  assertEquals([...bytes.slice(0, 4)], [0x00, 0x61, 0x73, 0x6d], "wasm magic");
});

test("playground-run: compile yields no bytes + a diagnostic on a type error", { skip: SKIP }, async () => {
  const { bytes, diagnostics } = await seedChecker().compile('const x: i32 = "no"\n', "main.vl", noSiblings);
  if (bytes !== undefined) throw new Error("expected no bytes for a type error");
  if (diagnostics.length === 0) throw new Error("expected a diagnostic");
});

test("playground-run: an EMIT-stage failure yields a POSITIONED error diagnostic", { skip: SKIP }, async () => {
  // The squiggle pass (`check`) runs parse+type only; an emit-stage failure
  // surfaces solely under codegen (`compile`). Before the span fix it was
  // positionless (line 0), so the playground counted "1 error" yet the
  // Diagnostics pane — which the Run verdict points at — rendered nothing. Now the
  // diagnostic anchors at the failing function's declaration (`useIt`, line 4 →
  // LSP 0-based line 3), so the pane has a real location to show.
  // The refusal is the harness's own: under `setTestEmitRefusal`, a call to
  // `__vl_test_emit_refusal_decl__` is refused with no node of its own, so no fix moves it.
  const src = "function __vl_test_emit_refusal_decl__() {}\n" +
    "// the test hook, refused at emit\n" +
    "const z = 9\n" +
    "function useIt(n: i32) {\n" +
    "  print(n + z)\n" +
    "  __vl_test_emit_refusal_decl__()\n" +
    "}\n" +
    "useIt(1)\n";
  const checker = seedChecker();
  checker.setTestEmitRefusal(true);
  let compiled;
  try {
    compiled = await checker.compile(src, "main.vl", noSiblings);
  } finally {
    checker.setTestEmitRefusal(false);
  }
  const { bytes, diagnostics } = compiled;
  if (bytes !== undefined) throw new Error("expected no bytes for an emit-stage failure");
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (errors.length !== 1) {
    throw new Error(`expected 1 emit error, got: ${JSON.stringify(diagnostics)}`);
  }
  // Positioned (not the old positionless line-0/col-0 span) — anchored at `useIt`.
  assertEquals(errors[0].range.start.line, 3, "emit error anchors at useIt's line");
  if (errors[0].range.start.character <= 0) {
    throw new Error(`expected a non-zero column, got ${errors[0].range.start.character}`);
  }
});

test("playground-run: runProgram compiles + runs + captures print output", { skip: SKIP }, async () => {
  const result = await runProgram("print(42)\nlet s = 0\nwhile s < 10 { s = s + 1 }\nprint(s)\n", seedChecker(), { execute: workerExecutor(sourceRunWorker) });
  if (result.diagnostics.some((d) => d.severity === "error")) {
    throw new Error(`unexpected errors: ${JSON.stringify(result.diagnostics)}`);
  }
  if (!result.compiled) throw new Error("expected a compiled module");
  assertEquals(result.logs, ["42", "10"], "captured print output");
});

// ---- the host tree-shakes the print sinks to what a module declares (veldt #4) ----

test("host-imports: `declared` selects the print sinks the module actually imports", () => {
  // No declared imports → an EMPTY sink object; the zero-glue host for a
  // print-free program.
  assertEquals(Object.keys(vlHostImports([], []).imports).length, 0, "empty selects nothing");
  // A subset → exactly that subset.
  assertEquals(
    Object.keys(vlHostImports([], ["__print_i32__"]).imports),
    ["__print_i32__"],
    "one selected",
  );
  // Omitted → all eight (the backward-compatible default a test host uses).
  assertEquals(Object.keys(vlHostImports([]).imports).length, 8, "default is all eight");
});

test("host-imports: a print-free program declares no sinks and still runs", { skip: SKIP }, async () => {
  const checker = seedChecker();
  // A print-free program imports NOTHING under the `imports` namespace — measured
  // 2026-09-08: `const x = 1` declares [], `print(1)` declares 4 of the 7 sinks.
  const { bytes } = await checker.compile("const x = 1\n", "main.vl", noSiblings);
  if (bytes === undefined) throw new Error("expected bytes for a clean program");
  const module = await WebAssembly.compile(bytes as BufferSource);
  const declared = WebAssembly.Module.imports(module)
    .filter((i) => i.module === "imports")
    .map((i) => i.name);
  assertEquals(declared, [], "a print-free program declares no print sinks");

  // And the Run path instantiates it against that empty sink object — no error,
  // no output.
  const result = await runProgram("const x = 1\n", checker, { execute: workerExecutor(sourceRunWorker) });
  if (result.diagnostics.some((d) => d.severity === "error")) {
    throw new Error(`unexpected errors: ${JSON.stringify(result.diagnostics)}`);
  }
  assertEquals(result.logs, [], "no output from a print-free program");
});

test("playground-lsp: cross-file hover resolves imported names + dependent locals", { skip: SKIP }, async () => {
  // The regression: a single-file LSP can't see `./mathx`, so `add`/`square`
  // (imported) come back untyped and `r` (whose type depends on them) collapses —
  // only `print` (a static builtin) worked. With the project files wired as the
  // workspace reader, the importer's graph resolves like it does in VS Code.
  const main = `import { add, square } from "./mathx"\nlet r = add(square(3), 4)\nprint(r)\n`;
  const mathx =
    `export function add(a: i32, b: i32): i32 {\n  return a + b\n}\nexport function square(n: i32): i32 {\n  return n * n\n}\n`;
  lsp.setWorkspace(() => ({ "main.vl": main, "mathx.vl": mathx }));
  try {
    initFromSeed();
    // `add` use on line 1 (`let r = add(...)`), 'add' at col 8 → its function type.
    const addHover = await lsp.hover(main, { line: 1, character: 8 }, "main.vl");
    if (!addHover || !addHover.contents.includes("add: (a: i32, b: i32) => i32")) {
      throw new Error(`add hover (cross-file): ${JSON.stringify(addHover)}`);
    }
    // `r` decl on line 1, col 4 → i32 — inferred only when add/square resolve.
    const rHover = await lsp.hover(main, { line: 1, character: 4 }, "main.vl");
    if (!rHover || !rHover.contents.includes("r: i32")) {
      throw new Error(`r hover (depends on cross-file): ${JSON.stringify(rHover)}`);
    }
  } finally {
    lsp.setWorkspace(() => ({})); // reset so the other tests run single-file
  }
});

test("playground-lsp: go-to-definition jumps cross-file to an imported name's source", { skip: SKIP }, async () => {
  // The regression: definitionAt returns the imported name's canonical decl span
  // (in the DEPENDENCY) with no module, so the host landed on the current file's
  // import line. The cross-file `importedNameSources` jump must win for imports.
  const main = `import { add, square } from "./mathx"\nlet r = add(square(3), 4)\nprint(r)\n`;
  const mathx =
    `export function add(a: i32, b: i32): i32 {\n  return a + b\n}\nexport function square(n: i32): i32 {\n  return n * n\n}\n`;
  lsp.setWorkspace(() => ({ "main.vl": main, "mathx.vl": mathx }));
  try {
    initFromSeed();
    // `add` use on line 1, col 8 → mathx.vl, the `add` decl (line 0, col 16).
    const addDef = await lsp.definition(main, { line: 1, character: 8 }, "main.vl");
    assertEquals(addDef?.file, "mathx.vl", "cross-file target");
    assertEquals(addDef?.start, { line: 0, character: 16 }, "add decl position in mathx");
    // A local use stays in-file (no `file`): `r` use on line 2 → its decl line 1.
    const rDef = await lsp.definition(main, { line: 2, character: 6 }, "main.vl");
    if (rDef?.file !== undefined) throw new Error(`local def should not be cross-file: ${JSON.stringify(rDef)}`);
    assertEquals(rDef?.start, { line: 1, character: 4 }, "r decl position");
  } finally {
    lsp.setWorkspace(() => ({}));
  }
});

test("playground-lsp: hover resolves a binding type off the seed", { skip: SKIP }, async () => {
  initFromSeed();
  const result = await lsp.hover("let x = 41\nprint(x + 1)\n", { line: 0, character: 4 });
  if (!result || !result.contents.includes("x: i32")) {
    throw new Error(`expected "x: i32", got ${JSON.stringify(result)}`);
  }
});

test("playground-lsp: semantic tokens are a well-formed delta stream", { skip: SKIP }, async () => {
  initFromSeed();
  const data = await lsp.semanticTokens("let x = 1\nprint(x)\n");
  if (data.length === 0 || data.length % 5 !== 0) {
    throw new Error(`malformed semantic-token data (len ${data.length})`);
  }
});

test("playground-lsp: inlay hint surfaces the inferred type", { skip: SKIP }, async () => {
  initFromSeed();
  const hints = await lsp.inlayHints("let x = 41\nprint(x)\n", {
    start: { line: 0, character: 0 },
    end: { line: 10, character: 0 },
  });
  if (!hints.some((h) => h.label.includes("i32"))) {
    throw new Error(`no inferred-type inlay hint: ${JSON.stringify(hints)}`);
  }
});

test("playground-lsp: go-to-definition jumps to the declaration", { skip: SKIP }, async () => {
  initFromSeed();
  // the `x` use on line 1 (`print(x)`) → its decl on line 0.
  const def = await lsp.definition("let x = 41\nprint(x)\n", { line: 1, character: 6 });
  if (!def || def.start.line !== 0) {
    throw new Error(`expected a jump to line 0, got ${JSON.stringify(def)}`);
  }
});

test("playground-lsp: identifier completion lists an in-scope binding", { skip: SKIP }, async () => {
  initFromSeed();
  const items = await lsp.completion("let x = 1\nprint(x)\n", { line: 1, character: 7 });
  if (!items.some((c) => c.label === "x")) {
    throw new Error(`missing in-scope \`x\`: ${JSON.stringify(items.map((c) => c.label))}`);
  }
});

test("playground-lsp: member completion lists a struct's fields after `.`", { skip: SKIP }, async () => {
  initFromSeed();
  const items = await lsp.completion("let p = { x: 1, y: 2 }\nprint(p.)\n", { line: 1, character: 8 }, ".");
  assertEquals(items.map((c) => c.label).sort(), ["x", "y"]);
});

test("playground-lsp: format reprints via the self-hosted formatter", { skip: SKIP }, () => {
  initFromSeed();
  const formatted = lsp.format("let   x=1\nprint( x )\n");
  if (formatted === undefined || !formatted.includes("let x = 1")) {
    throw new Error(`format did not reprint via the seed: ${JSON.stringify(formatted)}`);
  }
});

// The features below reached the playground when its adapter became a transport
// over `lsp/src/features.ts`; each is the server's answer, in project-key form.
const THREE_X = "let x = 41\nprint(x)\nprint(x + 1)\n";
const X_SPANS = [[0, 4], [1, 6], [2, 6]].map(([line, character]) => ({
  start: { line, character },
  end: { line, character: character + 1 },
}));

test("playground-lsp: references list every occurrence, by file", { skip: SKIP }, async () => {
  initFromSeed();
  const refs = await lsp.references(THREE_X, { line: 0, character: 4 }, true);
  assertEquals(refs, X_SPANS.map((range) => ({ file: "main.vl", range })));
});

test("playground-lsp: document highlights mark the declaration as a write", { skip: SKIP }, async () => {
  initFromSeed();
  const spans = await lsp.documentHighlights(THREE_X, { line: 1, character: 6 });
  assertEquals(spans?.map((s) => s.kind), ["write", "read", "read"]);
  assertEquals(spans?.map((s) => s.range), X_SPANS);
});

test("playground-lsp: document symbols outline each declaration with its extent", { skip: SKIP }, async () => {
  initFromSeed();
  const src = "function f(): i32 {\n  return 1\n}\nconst k = 2\nprint(f() + k)\n";
  const outline = await lsp.documentSymbols(src);
  assertEquals(outline?.map((n) => [n.name, n.kind, n.range.start.line, n.range.end.line]), [
    ["f", "function", 0, 2],
    ["k", "constant", 3, 3],
  ]);
});

test("playground-lsp: rename edits every occurrence, across project files", { skip: SKIP }, async () => {
  initFromSeed();
  assertEquals(await lsp.prepareRename(THREE_X, { line: 1, character: 6 }), {
    range: X_SPANS[1],
    placeholder: "x",
  });
  assertEquals(
    await lsp.rename(THREE_X, { line: 1, character: 6 }, "y"),
    { changes: { "main.vl": X_SPANS.map((range) => ({ range, newText: "y" })) } },
  );
  const main = `import { add } from "./mathx"\nlet r = add(1, 4)\nprint(r)\n`;
  const mathx = `export function add(a: i32, b: i32): i32 {\n  return a + b\n}\n`;
  lsp.setWorkspace(() => ({ "main.vl": main, "mathx.vl": mathx }));
  try {
    const answer = await lsp.rename(main, { line: 1, character: 8 }, "plus", "main.vl");
    if (answer === null || "error" in answer) throw new Error(`rename: ${JSON.stringify(answer)}`);
    assertEquals(Object.keys(answer.changes).sort(), ["main.vl", "mathx.vl"], "files edited");
    assertEquals(answer.changes["mathx.vl"].map((e) => e.range.start), [{ line: 0, character: 16 }]);
  } finally {
    lsp.setWorkspace(() => ({}));
  }
});

test("playground-lsp: hover carries the callee's effect summary", { skip: SKIP }, async () => {
  initFromSeed();
  const src = "let a: i32[] = [1]\nfunction push1(xs: i32[]) {\n  xs.push(1)\n}\npush1(a)\n";
  const result = await lsp.hover(src, { line: 4, character: 1 });
  if (!result?.contents.includes("writes: `xs`")) {
    throw new Error(`want the effect line, got ${JSON.stringify(result)}`);
  }
});

test("playground-lsp: a code action's kind filter is the protocol's", { skip: SKIP }, async () => {
  initFromSeed();
  const src = 'import { trim, join } from "std:str"\nprint(trim(" x "))\n';
  const range = { start: { line: 0, character: 15 }, end: { line: 0, character: 19 } };
  await lsp.diagnostics(src);
  const kinds = async (only?: string[]) =>
    (await lsp.codeActions(src, range, [], "main.vl", only)).map((a) => a.kind);
  assertEquals(await kinds(), ["quickfix", "source.organizeImports"], "no filter");
  assertEquals(await kinds(["source.organizeImports"]), ["source.organizeImports"], "organize only");
  assertEquals(await kinds(["source"]), ["source.organizeImports"], "a parent kind");
  assertEquals(await kinds(["quickfix"]), ["quickfix"], "quick fixes only");
});

test("playground-lsp: features degrade to empty before a seed is wired", async () => {
  lsp.initLsp(undefined);
  assertEquals(await lsp.semanticTokens("let x = 1\n"), []);
  assertEquals(await lsp.hover("let x = 1\n", { line: 0, character: 4 }), null);
  assertEquals(await lsp.definition("let x = 1\n", { line: 0, character: 4 }), null);
  assertEquals(await lsp.completion("let x = 1\n", { line: 0, character: 4 }), []);
  assertEquals(
    await lsp.inlayHints("let x = 1\n", {
      start: { line: 0, character: 0 },
      end: { line: 1, character: 0 },
    }),
    [],
  );
  assertEquals(lsp.format("let x=1\n"), undefined);
  assertEquals(await lsp.references("let x = 1\n", { line: 0, character: 4 }, true), null);
  assertEquals(await lsp.documentHighlights("let x = 1\n", { line: 0, character: 4 }), null);
  assertEquals(await lsp.documentSymbols("let x = 1\n"), null);
  assertEquals(await lsp.rename("let x = 1\n", { line: 0, character: 4 }, "y"), null);
  // Folding needs no seed: the lexical scan still answers.
  assertEquals(lsp.foldingRanges("function f() {\n  return\n}\n"), [{ startLine: 0, endLine: 1 }]);
});

// ── THE HOST↔SEED ABI GATE (webcraft A2, the LSP half) ──────────────────────
//
// The extension is pinned independently of the workspace's seed — it updates from
// the marketplace, the seed from the repo — so the pair really does drift. When it
// does, the failure is NOT a missing result: #1848 changed a string's element unit
// from a UTF-32 code point to a UTF-8 byte while adding, removing and re-typing
// NOTHING, so every `typeof exp.foo === "function"` probe still passes and the
// reader quietly returns mojibake. The CLI's version of this printed raw UTF-32 at
// exit 0 for two days.
//
// `speaksAbi` refuses the seed instead. Every query degrades to "no result" (the
// existing safe idiom — the LSP falls back to its TS path), EXCEPT diagnostics and
// compile, which report the mismatch: an empty diagnostic list is indistinguishable
// from "your file is clean", which is the one answer worse than saying nothing.

// A checker over a seed whose `hostAbi` is overridden — the drift, without needing
// a genuinely old artifact on disk. `undefined` removes the export entirely, which
// is what any pre-stamp seed looks like.
const checkerAtAbi = (abi: number | undefined): WasmChecker => {
  const instance = seedInstance();
  // A PLAIN COPY, not a Proxy: a wasm export is a non-configurable own data
  // property, so a `get` trap that returns anything else throws a TypeError.
  const real = instance.exports as unknown as Exports;
  const patched: Exports = { ...real };
  if (abi === undefined) delete patched.hostAbi;
  else patched.hostAbi = () => abi;
  return createWasmChecker(() => patched);
};

test("lsp-abi: the real seed matches, so a clean program still checks clean", { skip: SKIP }, async () => {
  const diags = await seedChecker().check("print(1 + 2)\n", "main.vl", noSiblings);
  if (diags.length !== 0) {
    throw new Error(
      `the on-disk seed should satisfy the gate; got: ${diags.map((d) => d.message).join("; ")}`,
    );
  }
});

test("lsp-abi: a MISMATCHED seed reports, and names both generations", { skip: SKIP }, async () => {
  const diags = await checkerAtAbi(1).check("print(1 + 2)\n", "main.vl", noSiblings);
  if (diags.length !== 1) {
    throw new Error(`expected exactly one diagnostic, got ${diags.length}`);
  }
  const d = diags[0];
  if (d.code !== "seed-abi-mismatch") throw new Error(`wrong code: ${d.code}`);
  // Both numbers must appear: the whole cost of the CLI bug this comes from was a
  // re-grade that could not tell WHICH of the two artifacts was wrong.
  if (!d.message.includes("host ABI 2") || !d.message.includes("host ABI 1")) {
    throw new Error(`message names only one generation: ${d.message}`);
  }
});

test("lsp-abi: a PRE-STAMP seed (no hostAbi export) is a mismatch too", { skip: SKIP }, async () => {
  // Absent is not a pass: a seed exporting nothing here predates the stamp, which is
  // exactly the vintage that produces the bug.
  const diags = await checkerAtAbi(undefined).check("print(1 + 2)\n", "main.vl", noSiblings);
  if (diags.length !== 1 || diags[0].code !== "seed-abi-mismatch") {
    throw new Error(`expected the mismatch diagnostic, got: ${JSON.stringify(diags)}`);
  }
  if (!diags[0].message.includes("predates ABI versioning")) {
    throw new Error(`should name the pre-stamp case: ${diags[0].message}`);
  }
});

test("lsp-abi: a mismatched seed emits NO wasm from the Run path", { skip: SKIP }, async () => {
  const { bytes, diagnostics } = await checkerAtAbi(1).compile("print(1 + 2)\n", "main.vl", noSiblings);
  if (bytes !== undefined) throw new Error("a mismatched seed must not hand back bytes");
  if (diagnostics.length !== 1 || diagnostics[0].code !== "seed-abi-mismatch") {
    throw new Error(`Run path should explain itself, got: ${JSON.stringify(diagnostics)}`);
  }
});

test("lsp-abi: a mismatched seed degrades the QUERY paths to no result", { skip: SKIP }, async () => {
  // The other surfaces stay silent on purpose — the LSP falls back to its TS path
  // and produces a right answer by another route, so a diagnostic there would be
  // noise rather than news.
  const c = checkerAtAbi(1);
  const def = await c.definitionAt("const x = 1\nprint(x)\n", "main.vl", noSiblings, 1, 6);
  if (def !== undefined) throw new Error("definitionAt should degrade to undefined");
});
