// A FUNCTION NESTED 10,000 LEVELS DEEP COMPILES AND RUNS (D2182).
//
// Generated code nests `{`, labelled loops and `if`s as deep as its control flow goes, and the
// compiler recurses once per level. Natively that stack is now bounded by memory rather than by
// the engine's default (the host gives every seed engine a large stack), and the passes that
// re-walked a level's whole subtree once per level are linear (D2190). Each witness proves it ran
// the right code: an `if` level only runs when `a != 0`, and the innermost statement breaks
// straight out of the outermost labelled loop when `a < 0`.
//
// `vl fmt` runs at 2,000 levels: its output is quadratic in the depth (each level is indented
// once more), so at 10,000 the rendering is hundreds of megabytes. The editor half runs at
// 600: V8's stack is fixed near 1 MiB, and a cold start still caps nesting near 800 (D2189).
// Apple silicon frames are larger and overflow between 500 and 550, so darwin runs 500, loudly.
//
// GATING: the native half is env-gated (`SELFHOST_NATIVE_ALIGN=1`) and needs the binary; both
// halves need the seed and register as ignored without it. No node_modules tool is used.
//
// @test-timing native

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { test } from "node:test";
import { COMPILER, ROOT, VL, commandAsync, exists, seedEnv } from "./support/tree.ts";
import { createWasmChecker, type Exports } from "../../lsp/src/wasmChecker.ts";
import { nativeRun } from "./support/nativeRun.ts";

const N = 10_000;
const FMT_N = 2_000;
const V8_N = process.platform === "darwin" ? 500 : 600;
if (V8_N !== 600) console.warn(`[deep-nesting] editor half runs ${V8_N} levels, not 600: V8 overflows near 550 on ${process.platform}/${process.arch}.`);
const HAVE_SEED = exists(COMPILER);
const GATED = process.env.SELFHOST_NATIVE_ALIGN === "1";
const NATIVE = GATED && HAVE_SEED && exists(VL);
if (GATED && !NATIVE) console.warn("[deep-nesting] skipped — missing vl binary or seed wasm.");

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

const vl = async (args: string[], extra: Record<string, string> = {}) => {
  const { code, stdout, stderr } = await commandAsync(VL, {
    args,
    cwd: ROOT,
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std`, PATH: process.env.PATH ?? "", ...seedEnv(), ...extra },
    clearEnv: true,
  });
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

const withFile = async (src: string, body: (file: string) => Promise<void>) => {
  const dir = mkdtempSync(join(tmpdir(), "vl-deep-nesting-"));
  try {
    const file = `${dir}/main.vl`;
    writeFileSync(file, src);
    await body(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

// The native half checks and runs ONE program, in place of one per shape. Its first levels cycle
// through each of the nine ordered (parent, child) pairs of the three kinds; the rest are labelled
// loops, so the innermost `break` leaves more than 16,384 enclosing frames and its `br` depth is a
// three-byte LEB. The editor half keeps its single shapes: under V8 a kind's frame size decides
// where the stack runs out.
const PAIRS: Level[] = ["bare", "bare", "loop", "bare", "if", "loop", "loop", "if", "if"];
const pairs = (n: number) => levels((k) => PAIRS[k % PAIRS.length], n);
const PAIR_LEVELS = 1_800;
const DEEP = levels((k) => (k < PAIR_LEVELS ? PAIRS[k % PAIRS.length] : "loop"), N);
const DEEP_WANT = want(DEEP);
test(`deep nesting (native): ${N} levels, every ordered pair then loops, checks and runs`, { skip: !NATIVE }, async () => {
  await withFile(gen(DEEP), async (file) => {
    // Two independent processes over one file, run side by side.
    const [chk, run] = await Promise.all([
      vl(["check", file, "--compiler", COMPILER]),
      vl(["run", file, "--compiler", COMPILER]),
    ]);
    if (chk.code !== 0) throw new Error(`vl check: want rc 0, got ${chk.code}\n${chk.err.slice(0, 600)}`);
    const got = run.out.trim().split("\n");
    if (run.code !== 0 || JSON.stringify(got) !== JSON.stringify(DEEP_WANT)) {
      throw new Error(`vl run: want rc 0 and ${DEEP_WANT}, got rc ${run.code} and ${got}\n${run.err.slice(0, 600)}`);
    }
  });
});

test(`deep nesting (native): ${FMT_N} levels, every ordered pair, formats`, { skip: !NATIVE }, async () => {
  await withFile(gen(pairs(FMT_N)), async (file) => {
    // `--check` answers 0 or 1 (formatted or not); a trap is 70, and a host error is 1 with
    // an `Error:` report, so the report is read too.
    const fmt = await vl(["fmt", "--check", file, "--compiler", COMPILER]);
    if ((fmt.code !== 0 && fmt.code !== 1) || fmt.err.includes("Error")) {
      throw new Error(`vl fmt --check: want rc 0 or 1 and no error, got ${fmt.code}\n${fmt.err.slice(0, 600)}`);
    }
  });
});

// Where the host cannot reserve the large stack it runs the compiler on its first thread with
// wasmtime's default wasm stack, so a deep program is the old clean refusal (exit 70), never an
// abort from a wasm stack larger than the native one. `VL_SEED_STACK=default` forces that path.
test("deep nesting (native): the small-stack fallback still exits 70, not an abort", { skip: !NATIVE }, async () => {
  await withFile(gen(levels(SHAPES[3][1], 3_000)), async (file) => {
    const run = await vl(["run", file, "--compiler", COMPILER], { VL_SEED_STACK: "default" });
    if (run.code !== 70 || !run.err.includes("call stack") || !run.err.includes("small compiler stack")) {
      throw new Error(`fallback vl run: want rc 70, a call-stack report and the small-stack note, got ${run.code}\n${run.err.slice(0, 600)}`);
    }
  });
});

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
