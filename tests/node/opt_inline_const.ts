// A GLOBAL'S INITIALIZER IS TAKEN APART ONLY WHERE ITS RECORD OPERAND IS A `struct.new` (D3679).
//
// The inline-record step stores a never-written record's fields in a parent that a constant
// expression builds by deleting the operand's `struct.new`. A `global.get` operand cannot be
// taken apart in a constant expression, and the emitter never writes one, so these modules are
// hand-written: the `struct.new` control is inlined and the `global.get` one stays refused,
// and both print the same values after `-O3`.
//
// The step runs through `compiler/optHost.ts`, the JS embedder's `-O` chain (the seed and
// binaryen.js on one engine), so this runs under `node --test`. The optimized module prints
// through the VL host ABI and runs on the native `vl run`. Needs binaryen.js (`npm ci`) and
// skips without it.
//
// Run: node --test tests/node/
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type Binaryen, optimizeModule } from "../../compiler/optHost.ts";
import { assertEq, COMPILER, exec, SKIP as NO_VL, VL } from "./support/vl.ts";

const loadBinaryen = async (): Promise<Binaryen | undefined> => {
  try {
    const m = (await import("binaryen")).default;
    // deno-lint-ignore no-explicit-any
    const b = m as any;
    return typeof b === "function" ? await b() : b;
  } catch {
    return undefined;
  }
};

const B = NO_VL ? undefined : await loadBinaryen();
const SKIP = NO_VL || (B ? false : "no binaryen.js: run `npm ci`");

// `$p` is built by its initializer from `OPERAND`, then its record field is replaced and read.
const module = (operand: string) => `
(module
  (rec
    (type $v (struct (field f64) (field f64)))
    (type $p (struct (field (mut (ref $v))) (field f64))))
  (import "imports" "__print_f64__" (func $print (param f64)))
  (global $g (ref $v) (struct.new $v (f64.const 1) (f64.const 2)))
  (global $p (ref $p) (struct.new $p ${operand} (f64.const 3)))
  (func $main
    (call $print (struct.get $v 1 (struct.get $p 0 (global.get $p))))
    (struct.set $p 0 (global.get $p)
      (struct.new $v (f64.const 5) (f64.add (f64.const 1) (struct.get $p 1 (global.get $p)))))
    (call $print (struct.get $v 0 (struct.get $p 0 (global.get $p))))
    (call $print (struct.get $v 1 (struct.get $p 0 (global.get $p))))
    (call $print (struct.get $v 1 (global.get $g))))
  (start $main))`;

const O_INLINE_EXPLAIN = 2;

/** Optimize `wat` at `-O3` with the inline step explaining itself; its explanation and output. */
const optimized = (wat: string): { explain: string; out: Uint8Array } => {
  const b = B!;
  const parsed = b.parseText(wat);
  parsed.setFeatures(b.Features.All);
  const bytes = parsed.emitBinary() as Uint8Array;
  parsed.dispose();
  const seed = new WebAssembly.Instance(
    new WebAssembly.Module(new Uint8Array(readFileSync(COMPILER))),
    {},
  );
  let explain = "";
  const out = optimizeModule(seed.exports, b, bytes, {
    release: true,
    bits: O_INLINE_EXPLAIN,
    print: (t) => explain += t,
  });
  return { explain, out };
};

/** Run `wasm` on the native host; its printed lines. */
const runNative = (wasm: Uint8Array): string[] => {
  const dir = mkdtempSync(join(tmpdir(), "vl-node-opt-inline-"));
  try {
    const f = join(dir, "m.wasm");
    writeFileSync(f, wasm);
    const r = exec(VL, ["run", f]);
    if (r.code !== 0) throw new Error(`vl run: exit ${r.code}\n${r.err}`);
    return r.out.trim().split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const CASES: [string, string, RegExp][] = [
  [
    "a struct.new operand is taken apart",
    "(struct.new $v (f64.const 7) (f64.const 8))",
    /type \d+ field 0 \(type \d+\): inlined;/,
  ],
  [
    "a global.get operand stays refused",
    "(global.get $g)",
    /type \d+ field 0 \(type \d+\): not inlined: type \d+ is made in a constant expression/,
  ],
];

for (const [name, operand, want] of CASES) {
  test(`opt inline const: ${name}`, { skip: SKIP }, () => {
    const { explain, out } = optimized(module(operand));
    if (!want.test(explain)) {
      throw new Error(`explain\n  want: ${want}\n  got:  ${explain.trim()}`);
    }
    const first = operand.startsWith("(global.get") ? 2 : 8;
    assertEq(runNative(out), [first, 5, 4, 2].map(String), "printed");
  });
}
