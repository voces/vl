// The browser playground's LSP adapter (`playground/src/lspAdapter.ts`) and Run path over the
// on-disk seed, injected where the page fetches it: each seed-backed feature, the features' answers
// before a seed is wired, and the gate on a seed of another host ABI.
import { wrapStdReader } from "../../lsp/src/editorText.ts";
import { readFileSync } from "node:fs";
import process from "node:process";
import { test } from "node:test";
import { checkerOver, CORE_EXPORTS, type Exports, REQUIRED_EXPORTS, type WasmChecker } from "../../lsp/src/wasmChecker.ts";
import { sourceRunWorker } from "../../playground/nodeRunWorker.ts";
import * as lsp from "../../playground/src/lspAdapter.ts";
import { runProgram } from "../../playground/src/playground.ts";
import { workerExecutor } from "../../playground/src/sandbox.ts";
import { loadBrowserChecker } from "../../playground/src/wasmCheckerBrowser.ts";
import { STD_SOURCES } from "../../std/embedded.ts";
import { seedExports } from "./support/sharedInstance.ts";
import { assertEq, COMPILER, SKIP } from "./support/vl.ts";
import { NEW_CORE, newCoreLacks } from "./support/lsp.ts";

/** A checker over its own instance of the seed, its exports first passed through `patch`. */
const seedChecker = (patch: (e: Exports) => void = () => {}): WasmChecker => {
  // A copy: a wasm instance's exports are read-only.
  const make = () => {
    const seed = { ...seedExports() };
    patch(seed);
    return seed;
  };
  return checkerOver(make, process.env.VL_CORE, wrapStdReader, () => Object.keys(STD_SOURCES));
};
const none = () => undefined;
const at = (line: number, character: number) => ({ line, character });
const has = (what: string, got: string | undefined, want: string) => {
  if (!got?.includes(want)) throw new Error(`${what}: want "${want}" in ${JSON.stringify(got)}`);
};

// ── the Run path ────────────────────────────────────────────────────────────

const execute = workerExecutor(sourceRunWorker);
const logsOf = async (src: string): Promise<string[]> => {
  const { logs, compiled, diagnostics } = await runProgram(src, seedChecker(), { execute });
  assertEq([!!compiled, diagnostics.filter((d) => d.severity === "error")], [true, []], "the run compiles");
  return logs;
};

test("playground-run: a program compiles, runs and has its output captured", { skip: SKIP }, async () => {
  assertEq(await logsOf("print(42)\nlet s = 0\nwhile s < 10 { s = s + 1 }\nprint(s)\n"), ["42", "10"], "output");
});

test("playground-run: a program that prints nothing asks for no print sink, and runs", { skip: SKIP }, async () => {
  const { bytes } = await seedChecker().compile("const x = 1\n", "main.vl", none);
  const imports = WebAssembly.Module.imports(new WebAssembly.Module(bytes as BufferSource));
  assertEq(imports.filter((i) => i.module === "imports"), [], "print sinks");
  assertEq(await logsOf("const x = 1\n"), [], "output");
});

test("playground-run: a type error yields a diagnostic and no bytes", { skip: SKIP }, async () => {
  const { bytes, diagnostics } = await seedChecker().compile('const x: i32 = "no"\n', "main.vl", none);
  assertEq([bytes, diagnostics.length], [undefined, 1], "bytes and diagnostics");
});

test("playground-run: an emit-stage failure is anchored at the function that fails", { skip: SKIP || (NEW_CORE && "the hook is in today's emitter") }, async () => {
  // Under `setTestEmitRefusal` a call to this function is refused at emit with no node of its own.
  const src = `function __vl_test_emit_refusal_decl__() {}
const z = 9
function useIt(n: i32) {
  print(n + z)
  __vl_test_emit_refusal_decl__()
}
useIt(1)
`;
  const checker = seedChecker();
  checker.setTestEmitRefusal(true);
  const { bytes, diagnostics } = await checker.compile(src, "main.vl", none);
  assertEq(bytes, undefined, "bytes");
  assertEq(diagnostics.filter((d) => d.severity === "error").map((d) => d.range.start), [at(2, 9)], "errors");
});

// ── the editor features ─────────────────────────────────────────────────────

/** A test over a seed-backed adapter, with `files` as the open project. */
const lspTest = (name: string, body: () => Promise<void> | void, files: Record<string, string> = {}, todo: string | false = false) =>
  test(`playground-lsp: ${name}`, { skip: SKIP, todo }, async () => {
    lsp.initLsp(seedChecker());
    lsp.setWorkspace(() => files);
    try {
      await body();
    } finally {
      lsp.setWorkspace(() => ({}));
    }
  });

const MATHX = `export function add(a: i32, b: i32): i32 {
  return a + b
}
export function square(n: i32): i32 {
  return n * n
}
`;
const MAIN = 'import { add, square } from "./mathx"\nlet r = add(square(3), 4)\nprint(r)\n';
const PROJECT = { "main.vl": MAIN, "mathx.vl": MATHX };

lspTest("hover types an imported name, and a local that depends on it", async () => {
  has("add", (await lsp.hover(MAIN, at(1, 8), "main.vl"))?.contents, "add: (a: i32, b: i32) => i32");
  has("r", (await lsp.hover(MAIN, at(1, 4), "main.vl"))?.contents, "r: i32");
}, PROJECT);

lspTest("go-to-definition jumps into the file an imported name comes from", async () => {
  const add = await lsp.definition(MAIN, at(1, 8), "main.vl");
  assertEq([add?.file, add?.start], ["mathx.vl", at(0, 16)], "add");
  const r = await lsp.definition(MAIN, at(2, 6), "main.vl");
  assertEq([r?.file, r?.start], [undefined, at(1, 4)], "r, declared in this file");
}, PROJECT);

lspTest("rename edits every file that names the function", async () => {
  const answer = await lsp.rename(MAIN, at(1, 8), "plus", "main.vl");
  if (answer === null || "error" in answer) throw new Error(`rename: ${JSON.stringify(answer)}`);
  assertEq(Object.keys(answer.changes).sort(), ["main.vl", "mathx.vl"], "files edited");
  assertEq(answer.changes["mathx.vl"].map((e) => e.range.start), [at(0, 16)], "mathx.vl");
}, PROJECT);

lspTest("hover carries the callee's effect summary", async () => {
  const src = "let a: i32[] = [1]\nfunction push1(xs: i32[]) {\n  xs.push(1)\n}\npush1(a)\n";
  has("push1", (await lsp.hover(src, at(4, 1)))?.contents, "writes: `xs`");
}, {}, newCoreLacks("the effects of a function (an open question for the owner)"));

// `x`, declared on line 0 and read on lines 1 and 2.
const X = "let x = 41\nprint(x)\nprint(x + 1)\n";
const X_SPANS = [at(0, 4), at(1, 6), at(2, 6)].map((start) => ({ start, end: at(start.line, start.character + 1) }));

lspTest("a binding's hover, inlay hint, definition, references, highlights and rename", async () => {
  has("hover", (await lsp.hover(X, at(0, 4)))?.contents, "x: i32");
  const hints = await lsp.inlayHints(X, { start: at(0, 0), end: at(10, 0) });
  has("inlay hints", hints.map((h) => h.label).join(), "i32");
  assertEq((await lsp.definition(X, at(1, 6)))?.start, at(0, 4), "definition");
  assertEq(await lsp.references(X, at(0, 4), true), X_SPANS.map((range) => ({ file: "main.vl", range })), "references");
  const marks = await lsp.documentHighlights(X, at(1, 6));
  assertEq(marks?.map((m) => m.kind), ["write", "read", "read"], "highlight kinds");
  assertEq(marks?.map((m) => m.range), X_SPANS, "highlights");
  assertEq(await lsp.prepareRename(X, at(1, 6)), { range: X_SPANS[1], placeholder: "x" }, "prepareRename");
  const edits = X_SPANS.map((range) => ({ range, newText: "y" }));
  assertEq(await lsp.rename(X, at(1, 6), "y"), { changes: { "main.vl": edits } }, "rename");
});

lspTest("semantic tokens are a delta stream of five numbers each", async () => {
  const data = await lsp.semanticTokens(X);
  assertEq([data.length > 0, data.length % 5], [true, 0], "tokens");
});

lspTest("completion lists a binding in scope, and a record's fields after a dot", async () => {
  has("in scope", (await lsp.completion("let xy = 1\nprint(x)\n", at(1, 7))).map((c) => c.label).join(), "xy");
  const fields = await lsp.completion("let p = { x: 1, y: 2 }\nprint(p.)\n", at(1, 8), ".");
  assertEq(fields.filter((c) => c.kind === "variable").map((c) => c.label).sort(), ["x", "y"], "fields");
});

lspTest("format reprints the source", () => {
  assertEq(lsp.format("let   x=1\nprint( x )\n"), "let x = 1\nprint(x)\n", "formatted");
});

lspTest("document symbols outline each declaration with its extent", async () => {
  const outline = await lsp.documentSymbols("function f(): i32 {\n  return 1\n}\nconst k = 2\nprint(f() + k)\n");
  const rows = outline?.map((n) => [n.name, n.kind, n.range.start.line, n.range.end.line]);
  assertEq(rows, [["f", "function", 0, 2], ["k", "constant", 3, 3]], "outline");
});

lspTest("a code action's kind filter is the protocol's", async () => {
  const src = 'import { trim, join } from "std:str"\nprint(trim(" x "))\n';
  await lsp.diagnostics(src);
  const [FIX, ORGANIZE] = ["quickfix", "source.organizeImports"];
  for (const [only, want] of [[undefined, [FIX, ORGANIZE]], [[ORGANIZE], [ORGANIZE]], [["source"], [ORGANIZE]], [[FIX], [FIX]]] as const) {
    const got = await lsp.codeActions(src, { start: at(0, 15), end: at(0, 19) }, [], "main.vl", only && [...only]);
    assertEq(got.map((a) => a.kind), want, `only ${only}`);
  }
});

test("playground-lsp: before a seed is wired each feature answers nothing", async () => {
  lsp.initLsp(undefined);
  const src = "let x = 1\n";
  const p = at(0, 4);
  assertEq(
    [await lsp.semanticTokens(src), await lsp.completion(src, p), await lsp.inlayHints(src, { start: at(0, 0), end: at(1, 0) })],
    [[], [], []],
    "lists",
  );
  assertEq(
    [
      await lsp.hover(src, p), await lsp.definition(src, p), await lsp.references(src, p, true),
      await lsp.documentHighlights(src, p), await lsp.documentSymbols(src), await lsp.rename(src, p, "y"),
    ],
    [null, null, null, null, null, null],
    "queries",
  );
  assertEq(lsp.format("let x=1\n"), undefined, "format");
  assertEq(lsp.foldingRanges("function f() {\n  return\n}\n"), [], "folds");
});

// ── the seed gate ───────────────────────────────────────────────────────────
//
// A workspace seed built from another compiler may speak another host ABI (its strings would be
// mis-decoded) or lack an export the checker calls. Each query then answers nothing, and
// diagnostics and compile report the mismatch: an empty diagnostic list reads as "your file is clean".

const P = "print(1 + 2)\n";
const STALE: [string, (e: Exports) => void, string[]][] = [
  ["of another ABI", (e) => e.hostAbi = () => 1, ["host ABI 2", "host ABI 1"]],
  ["with no ABI stamp", (e) => delete e.hostAbi, ["predates ABI versioning"]],
  ["missing an export the checker calls", (e) => delete e.diagOrderKey, ["diagOrderKey"]],
];
for (const [name, patch, words] of STALE) {
  test(`lsp-abi: a seed ${name} reports it, compiles nothing and answers no query`, { skip: SKIP }, async () => {
    const c = seedChecker(patch);
    const { bytes, diagnostics } = await c.compile(P, "main.vl", none);
    assertEq(bytes, undefined, "bytes");
    for (const diags of [await c.check(P, "main.vl", none), diagnostics]) {
      assertEq(diags.map((d) => d.code), ["seed-abi-mismatch"], "diagnostics");
      for (const w of words) has("message", diags[0].message, w);
    }
    assertEq(await c.definitionSiteAt("const x = 1\nprint(x)\n", "main.vl", none, 1, 6), undefined, "definitionSiteAt");
  });
}

lspTest("folds a block once the seed is wired", () => {
  assertEq(lsp.foldingRanges("function f() {\n  return\n}\n"), [{ startLine: 0, endLine: 1 }], "folds");
});

test("lsp-abi: the tree's own seed passes, so a clean program checks clean", { skip: SKIP }, async () => {
  assertEq(await seedChecker().check(P, "main.vl", none), [], "diagnostics");
});

test("lsp-abi: REQUIRED_EXPORTS names every export the checker calls", () => {
  const src = ["wasmChecker.ts", "claimFallback.ts"]
    .map((f) => readFileSync(new URL(`../../lsp/src/${f}`, import.meta.url), "utf8")).join("\n");
  const called = new Set([...src.matchAll(/\bexp\.(\w+)/g)].map((m) => m[1]));
  // `rowText` and `textQuery` build their export names from a column's.
  for (const [, name] of src.matchAll(/\browText\(exp, "(\w+)"/g)) called.add(`${name}Len`);
  for (const [, name] of src.matchAll(/\btextQuery\("(\w+)"/g)) called.add(`${name}At`).add(`${name}CharAt`);
  const missing = [...called].filter((n) => n !== "hostAbi" && !REQUIRED_EXPORTS.includes(n) && !CORE_EXPORTS.includes(n));
  assertEq(missing, [], "add to REQUIRED_EXPORTS, or to CORE_EXPORTS");
});

// ── a compiler that stops ───────────────────────────────────────────────────

test("playground: a stopped compiler is said in the file, and another takes its place", { skip: SKIP }, async () => {
  const instantiate = WebAssembly.instantiate;
  const made: Exports[] = [];
  // Exports a test can replace: a wasm instance's own are read-only.
  const patched = async (module: WebAssembly.Module) => {
    made.push({ ...(await instantiate(module, {})).exports } as unknown as Exports);
    return { exports: made.at(-1) };
  };
  (WebAssembly as { instantiate: unknown }).instantiate = patched;
  try {
    const response = { ok: true, arrayBuffer: () => Promise.resolve(readFileSync(COMPILER)) } as unknown as Response;
    lsp.initLsp(await loadBrowserChecker(() => Promise.resolve(response)));
    const messages = async (src: string) => (await lsp.diagnostics(src)).map((d) => d.message);
    for (let round = 0; round < 3; round++) {
      made[round].checkSrcSym = () => {
        throw new RangeError("Maximum call stack size exceeded");
      };
      const stopped = await messages(`print(${round})\n`);
      assertEq([stopped.length, stopped[0]?.startsWith("The VL compiler stopped")], [1, true], "the note");
      has("the next check", (await messages(`nope(${round})\n`))[0], "nope");
      await new Promise((next) => setTimeout(next, 100));
      assertEq(made.length, round + 3, "one instance serves and one waits");
    }
  } finally {
    WebAssembly.instantiate = instantiate;
    lsp.initLsp(undefined);
  }
});
