// A FUNCTION NESTED DEEP COMPILES AND RUNS IN THE EDITOR (D2182): the editor half.
//
// Generated code nests `{`, labelled loops and `if`s as deep as its control flow goes, and the
// compiler recurses once per level. Each witness proves it ran the right code: an `if` level only
// runs when `a != 0`, and the innermost statement breaks straight out of the outermost labelled
// loop when `a < 0`. The editor half runs at 600 levels: V8's stack is fixed near 1 MiB, and a
// cold start still caps nesting near 800 (D2189). Apple silicon frames are larger and overflow
// between 500 and 550, so darwin runs 500, loudly. Stays on Node: it drives the LSP's own
// `createWasmChecker` over the seed in V8, and re-runs itself under a set V8 stack. The native
// half is tests/vl-opt/deep_nesting.test.vl.
//
// GATING: needs the seed; registers as ignored without it.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { test } from "node:test";
import { COMPILER, commandAsync, exists } from "./support/tree.ts";
import { createWasmChecker, type Exports } from "../../lsp/src/wasmChecker.ts";
import { nativeRun } from "./support/nativeRun.ts";

const V8_N = process.platform === "darwin" ? 500 : 600;
if (V8_N !== 600) console.warn(`[deep-nesting] editor half runs ${V8_N} levels, not 600: V8 overflows near 550 on ${process.platform}/${process.arch}.`);
const HAVE_SEED = exists(COMPILER);

type Level = "bare" | "loop" | "if";
const SHAPES: [string, (k: number) => Level][] = [
  ["bare block", () => "bare"],
  ["labelled while loop", () => "loop"],
  ["if", () => "if"],
  ["mix of all three", (k) => (["bare", "loop", "if"] as Level[])[k % 3]],
];

const levels = (pick: (k: number) => Level, n: number): Level[] => Array.from({ length: n }, (_, k) => pick(k));

// One function whose body is `n` levels deep. A loop level adds one on the way in and one on the
// way out, then breaks its own label; the innermost statement leaves the OUTERMOST loop when
// `a < 0`, skipping every way-out increment below it.
const gen = (ls: Level[]): string => {
  const open: string[] = [];
  const close: string[] = [];
  ls.forEach((l, k) => {
    if (l === "bare") {
      open.push("{ const m = acc + 1; acc = m; ");
      close.push("} ");
    } else if (l === "loop") {
      open.push(`@L${k} while true { acc = acc + 1; `);
      close.push(`; acc = acc + 1; break @L${k} } `);
    } else {
      open.push("if a != 0 { acc = acc + 1; ");
      close.push("} ");
    }
  });
  const outer = ls.indexOf("loop");
  const inner = outer >= 0 ? `if a < 0 { break @L${outer} } ` : "";
  return [
    "function f(a: i32): i32 {",
    "  let acc = 0",
    `  ${open.join("")}${inner}${close.reverse().join("")}`,
    "  return acc",
    "}",
    "print(f(1))",
    "print(f(0))",
    "print(f(-1))",
    "",
  ].join("\n");
};

// What `f(a)` returns, by walking the levels the way the program does.
const expect = (ls: Level[], a: number): number => {
  let acc = 0;
  let depth = 0;
  while (depth < ls.length && !(ls[depth] === "if" && a === 0)) {
    acc += 1;
    depth += 1;
  }
  // `exitBelow`: loop levels at or past it were left by the innermost break.
  const outer = ls.indexOf("loop");
  const exitBelow = depth === ls.length && a < 0 && outer >= 0 ? outer : ls.length;
  for (let k = Math.min(depth, exitBelow) - 1; k >= 0; k--) if (ls[k] === "loop") acc += 1;
  return acc;
};

const want = (ls: Level[]) => [1, 0, -1].map((a) => String(expect(ls, a)));

// The editor half: the same seed under V8, whose stack is the LSP's and the playground's.
const checker = () => {
  const inst = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(COMPILER) as BufferSource), {});
  return createWasmChecker(() => inst.exports as unknown as Exports);
};

for (const [name, pick] of SHAPES) {
  const ls = levels(pick, V8_N);
  const src = gen(ls);
  const WANT = want(ls);
  test(`deep nesting (V8): ${V8_N} levels, ${name}, checks, formats and compiles, and runs natively`, { skip: !HAVE_SEED }, async () => {
    const c = checker();
    const diags = await c.check(src, "/tmp/main.vl", () => undefined);
    const errs = diags.filter((d) => d.severity === "error");
    if (errs.length !== 0) throw new Error(`check: want no errors, got ${JSON.stringify(errs).slice(0, 600)}`);
    if (c.formatSrc(src) === undefined) throw new Error("formatSrc: want a rendering, got undefined");
    // The editor's compile; its module runs on the native host.
    const { bytes, diagnostics } = await c.compile(src, "/tmp/main.vl", () => undefined);
    if (bytes === undefined) throw new Error(`compile: want a module, got ${JSON.stringify(diagnostics).slice(0, 600)}`);
    const r = await nativeRun(bytes);
    if (r.kind !== "ran" || JSON.stringify(r.logs) !== JSON.stringify(WANT)) {
      throw new Error(`run: want ${WANT}, got ${JSON.stringify(r).slice(0, 600)}`);
    }
  });
}

// The labelled-loop shape's stack margin. The editor half re-runs that case in a child `node`
// under a V8 stack of MARGIN_KB, a few percent above where it fails: at 600 levels on Node 22's V8
// it passes at 840 and fails at 830 on linux x86_64. A change that deepens the compiler's per-level
// recursion then fails here, not at V8's edge on one runner. Frame sizes differ elsewhere, so linux
// only.
const MARGIN_KB = 860;
test("deep nesting (V8): the labelled-loop case keeps its stack margin", { skip: !HAVE_SEED || process.platform !== "linux" || process.env.VL_DEEP_MARGIN_INNER === "1" }, async () => {
  const out = await commandAsync(process.execPath, {
    args: [
      "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
      `--stack-size=${MARGIN_KB}`,
      "--test",
      "--test-reporter=tap",
      "--test-name-pattern",
      "labelled while loop, checks",
      fileURLToPath(import.meta.url),
    ],
    // Without NODE_TEST_CONTEXT the child prints its own TAP instead of reporting to this runner.
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "NODE_TEST_CONTEXT")) as Record<string, string>, VL_DEEP_MARGIN_INNER: "1" },
    clearEnv: true,
  });
  const text = new TextDecoder().decode(out.stdout) + new TextDecoder().decode(out.stderr);
  if (out.code !== 0 || !/^# pass 1$/m.test(text)) {
    throw new Error(`want the labelled-loop case to pass under a ${MARGIN_KB} KB stack, got exit ${out.code}\n${text.slice(-800)}`);
  }
});
