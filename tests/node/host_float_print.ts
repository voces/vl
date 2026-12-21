// The native host's `print` of an f64 against V8's `String(v)`: the shortest round-trip, the
// closest candidate, and on an exact tie the even digit (ECMA-262 `Number::toString`). The JS
// hosts sink through `String(v)` (playground/src/runtime.ts), so this is the agreement
// that keeps a `@log` line the same under either host (D16472, D1011).
//
// The sample: every power of two from 2^-1074 to 2^1023, where the gap below is half the gap
// above, the subnormal and normal boundaries, an exact tie, and seeded random finite doubles
// and subnormals, each at both signs. A double is spelled as its two 32-bit halves, so the
// program has no negative literal.
//
// GATING: `SELFHOST_NATIVE_ALIGN=1` and the built binary + seed wasm, as the other gated tests
// (`ci-release-shape`).
// No assertion library, per CLAUDE.md.
//
// @test-timing native

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { renderF32 } from "../../runtime/loader.js";
import { showF32 } from "../../scripts/oracle/interp.ts";
import { COMPILER, command, exists, ROOT, VL } from "./support/tree.ts";

const GATED = process.env.SELFHOST_NATIVE_ALIGN === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-host-float-print] skipped — missing vl binary or seed wasm.");
}

const dv = new DataView(new ArrayBuffer(8));
const toF64 = (b: bigint): number => {
  dv.setBigUint64(0, BigInt.asUintN(64, b), true);
  return dv.getFloat64(0, true);
};

// One seeded xorshift64, so the sample is the same on every run.
let state = 88172645463325252n;
const next = (): bigint => {
  state ^= (state << 13n) & 0xFFFFFFFFFFFFFFFFn;
  state ^= state >> 7n;
  state ^= (state << 17n) & 0xFFFFFFFFFFFFFFFFn;
  return state;
};

const SIGN = 0x8000000000000000n;
const EXP = 0x7FF0000000000000n;

const sample = (): bigint[] => {
  const out: bigint[] = [];
  // Every power of two: subnormal 2^-1074 .. 2^-1023, then normal 2^-1022 .. 2^1023.
  for (let i = 0n; i < 52n; i++) out.push(1n << i);
  for (let e = 1n; e <= 2046n; e++) out.push(e << 52n);
  out.push(
    0x000FFFFFFFFFFFFFn, // the largest subnormal
    0x0010000000000001n, // just above the smallest normal
    0x7FEFFFFFFFFFFFFFn, // the largest finite
    0x3FF0000000000001n, // 1 + ulp
    0x3FEFFFFFFFFFFFFFn, // 1 - ulp/2
    0x3E70000000000001n, // 2^-24 + ulp
    0x3E6FFFFFFFFFFFFFn, // 2^-24 - ulp
    4835952189745799117n, // an exact tie between two 17-digit candidates (D1011)
  );
  for (let i = 0; i < 3000; i++) {
    const b = next();
    if ((b & EXP) !== EXP) out.push(b & ~SIGN);
  }
  for (let i = 0; i < 500; i++) out.push(next() & 0x000FFFFFFFFFFFFFn);
  return [...out, ...out.map((b) => b | SIGN)];
};

test("host float print: the native `print` of an f64 is V8's `String(v)`, bit for bit", { skip: !ENABLED }, () => {
    const bits = sample();
    const pairs = bits.map((b) => `${b >> 32n}, ${b & 0xFFFFFFFFn}`).join(",\n  ");
    const src = `import { f64fromBits } from "std:math"\nconst xs: i64[] = [\n  ${pairs},\n]
let i = 0
while i < xs.length {
  print(f64fromBits((xs[i] << 32) | xs[i + 1]))
  i = i + 2
}
`;
    const dir = mkdtempSync(`${tmpdir()}/vl_host_float_print_`);
    try {
      const entry = `${dir}/probe.vl`;
      writeFileSync(entry, src);
      const { code, stdout, stderr } = command(VL, {
        args: ["run", entry, "--compiler", COMPILER],
        env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std` },
      });
      const dec = new TextDecoder();
      if (code !== 0) {
        throw new Error(`\`vl run\` exited ${code}:\n${dec.decode(stderr)}`);
      }
      const got = dec.decode(stdout).split("\n").slice(0, -1);
      if (got.length !== bits.length) {
        throw new Error(`want ${bits.length} lines, got ${got.length}`);
      }
      const bad: string[] = [];
      bits.forEach((b, i) => {
        const want = String(toF64(b));
        if (got[i] !== want) bad.push(`bits ${b}: want ${want}, got ${got[i]}`);
      });
      if (bad.length > 0) {
        throw new Error(
          `${bad.length} of ${bits.length} differ from String(v):\n${bad.slice(0, 20).join("\n")}`,
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
});

// An f32 renders at its own width (D18496): the native `print`, a template hole (std:fmt's
// `toString`) and the JS hosts' `renderF32` agree on every f32 power of two, the subnormal and
// normal boundaries and a seeded random sample, each at both signs; and `renderF32`'s exact
// test agrees with the oracle's independent one (`showF32`) on every one of them.
const f32view = new DataView(new ArrayBuffer(4));
const toF32 = (b: number): number => {
  f32view.setUint32(0, b >>> 0, true);
  return f32view.getFloat32(0, true);
};
const sample32 = (): number[] => {
  const out: number[] = [];
  for (let i = 0; i < 23; i++) out.push(1 << i);
  for (let e = 1; e <= 254; e++) out.push(e << 23);
  out.push(0x007FFFFF, 0x00800001, 0x7F7FFFFF, 0x3F800001, 0x3F7FFFFF, 0x3DCCCCCD);
  // The specials: +0, +Inf and NaN (with the sign bit below, -0 and -Inf); the ruling's
  // examples 0.1 (above), 2^-12 (an exact tie) and 1.5 * 0.1; 2^31 and 2^32, whole past 2^24.
  out.push(0, 0x7F800000, 0x7FC00000, 0x39800000, 0x3E19999A, 0x4F000000, 0x4F800000);
  for (let i = 0; i < 2000; i++) {
    const b = Number(next() & 0x7FFFFFFFn);
    if ((b & 0x7F800000) !== 0x7F800000 && b !== 0) out.push(b);
  }
  return [...out, ...out.map((b) => (b | 0x80000000) >>> 0)];
};
test("host float print: an f32 prints at its own width under every renderer", { skip: !ENABLED }, () => {
  const bits = sample32();
  const src = `import { f32fromBits } from "std:math"\nconst xs: i32[] = [\n  ${bits.map((b) => String(b | 0)).join(",\n  ")},\n]
for b in xs {
  const x = f32fromBits(b)
  print(x)
  print("\\{x}")
}
`;
  const dir = mkdtempSync(`${tmpdir()}/vl_host_float_print32_`);
  try {
    const entry = `${dir}/probe.vl`;
    writeFileSync(entry, src);
    const { code, stdout, stderr } = command(VL, {
      args: ["run", entry, "--compiler", COMPILER],
      env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: `${ROOT}/std` },
    });
    const dec = new TextDecoder();
    if (code !== 0) throw new Error(`\`vl run\` exited ${code}:\n${dec.decode(stderr)}`);
    const got = dec.decode(stdout).split("\n").slice(0, -1);
    if (got.length !== 2 * bits.length) throw new Error(`want ${2 * bits.length} lines, got ${got.length}`);
    const bad: string[] = [];
    bits.forEach((b, i) => {
      const v = toF32(b), want = renderF32(v);
      if (showF32(v) !== want) bad.push(`bits ${b}: renderF32 ${want}, oracle ${showF32(v)}`);
      if (got[2 * i] !== want) bad.push(`bits ${b}: print want ${want}, got ${got[2 * i]}`);
      if (got[2 * i + 1] !== want) bad.push(`bits ${b}: hole want ${want}, got ${got[2 * i + 1]}`);
    });
    if (bad.length > 0) throw new Error(`${bad.length} disagreements:\n${bad.slice(0, 20).join("\n")}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
