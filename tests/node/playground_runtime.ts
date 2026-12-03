// THE PLAYGROUND'S RUNTIME — `playground/src/runtime.ts`, the browser half of the playground's
// Run path, over the shared JS imports (`compiler/vlHostImports.ts`). The two externs a browser
// must answer for itself are pinned here: `std:random`'s entropy and `std:time`'s two clocks. The
// same programs run on wasmtime and on `vl run --engine=node` in `tests/vl_std_random_test.ts`
// and `tests/vl_std_time_test.ts`; this file is the third host, the one a reader of the
// playground gets.
//
// It runs under `node --test` (the runner for JS-side tests, deno-deprecation.md J2), not Deno.
// It needs the `vl` binary and the seed, and skips with a build note when either is missing,
// except under SELFHOST_NATIVE_ALIGN=1, where a missing one fails.
//
// Run: node --test tests/node/
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runWasmBytes } from "../../playground/src/runtime.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const VL = process.env.VL_HARNESS_BIN ||
  join(ROOT, "scripts/vl-host/target/release", process.platform === "win32" ? "vl.exe" : "vl");
const COMPILER = join(ROOT, "build/vl-compiler.wasm");

const missing = !existsSync(VL) ? "missing vl binary" : !existsSync(COMPILER) ? "missing seed wasm" : "";
if (missing && process.env.SELFHOST_NATIVE_ALIGN === "1") {
  throw new Error(`SELFHOST_NATIVE_ALIGN=1 but ${missing}; a gated run does not skip`);
}
const SKIP = missing
  ? `${missing}. Build: (cd scripts/vl-host && cargo build --release); scripts/refresh-compiler.sh`
  : false;

/** Compile VL source to wasm bytes through the native tool, with the tree's own std. */
const build = (src: string): Uint8Array => {
  const tmp = mkdtempSync(join(tmpdir(), "vl-playground-runtime-"));
  try {
    const f = join(tmp, "t.vl");
    const o = join(tmp, "t.wasm");
    writeFileSync(f, src);
    const r = spawnSync(VL, ["build", f, "-o", o, "--compiler", COMPILER], {
      env: { ...process.env, RUST_BACKTRACE: "0", VL_STD: join(ROOT, "std"), VL_COMPILER_WASM: COMPILER },
      encoding: "utf8",
    });
    if (r.status !== 0) throw new Error(`vl build failed: ${(r.stderr ?? "").trim()}`);
    return new Uint8Array(readFileSync(o));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
};

// `tests/vl_std_random_test.ts`'s BYTES_SRC: two 4,099-byte draws, their lengths, how often they
// agree, and how many bits are set.
const BYTES_SRC = `import { randomBytes } from "std:random"
import { toString } from "std:fmt"

const a = randomBytes(4099)
const b = randomBytes(4099)
print(toString(a.length))
print(toString(randomBytes(0).length))
print(toString(randomBytes(1).length))
let same = 0
let ones = 0
let i = 0
while i < a.length {
  if a[i] == b[i] { same = same + 1 }
  let v = a[i]
  while v != 0 {
    ones = ones + (v & 1)
    v = v >> 1
  }
  i = i + 1
}
print(toString(same))
print(toString(ones))
`;

test("std:random: randomBytes through the playground's runtime", { skip: SKIP }, async () => {
  const [len, zero, one, same, ones] = (await runWasmBytes(build(BYTES_SRC))).map(Number);
  if (len !== 4099 || zero !== 0 || one !== 1) {
    throw new Error(`want lengths 4099/0/1, got ${len}/${zero}/${one}`);
  }
  // Two independent draws agree on about 16 of 4,099 bytes; 200 is far past chance.
  if (same > 200) throw new Error(`two draws agree on ${same} of 4099 bytes`);
  // 32,792 bits, about half set; the bound is many standard deviations wide.
  if (ones < 15000 || ones > 17800) throw new Error(`${ones} of 32792 bits set`);
});

// `tests/vl_std_time_test.ts`'s CLOCKS_SRC: the wall clock, then how often the monotonic clock
// went backwards over a spin, and how far it advanced.
const CLOCKS_SRC = `import { nowMillis, monotonicNanos } from "std:time"
import { toString } from "std:fmt"

print(toString(nowMillis()))
const first = monotonicNanos()
let prev = first
let back = 0
let spin = 0
let i = 0
while i < 2000 {
  let k = 0
  while k < 2000 {
    spin = spin + k
    k = k + 1
  }
  const t = monotonicNanos()
  if t < prev { back = back + 1 }
  prev = t
  i = i + 1
}
print(toString(back))
print(toString(prev - first))
print(toString(spin))
`;

test("std:time: both clocks through the playground's runtime", { skip: SKIP }, async () => {
  const wasm = build(CLOCKS_SRC);
  const before = Date.now();
  const out = await runWasmBytes(wasm);
  const after = Date.now();
  const [wall, back, advanced] = [Number(out[0]), Number(out[1]), BigInt(out[2])];
  if (!(wall >= before - 1000 && wall <= after + 1000)) {
    throw new Error(`nowMillis want within [${before}, ${after}], got ${out[0]}`);
  }
  if (back !== 0) throw new Error(`monotonicNanos went backwards ${back} times`);
  if (advanced <= 0n) throw new Error(`monotonicNanos did not advance (${out[2]})`);
});
