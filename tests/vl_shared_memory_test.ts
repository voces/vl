// `vl build --shared-memory=<pages>` — a linear memory several instances can share.
//
// The flag declares the one memory SHARED (limits flag 0x03) with a max of <pages>, imported
// (`--import-memory`) or defined alike. It is what lets one module run in several Web Workers
// over one `WebAssembly.Memory({ shared: true })`; only the memory is shared, each instance keeps
// its own GC heap and globals. docs/internals/cli-design.md has the rationale and the allocator
// every instance shares.
//
// Gated like the other native suites (binary + seed); the `-O` rows also need binaryen's
// `wasm-opt` (`$VL_BINARYEN`, else `node_modules/.bin`). The `vl_` prefix puts it in the
// ci-native glob.
//
// @test-timing native

import { COMPILER, exists, nativeEnv, ROOT, VL, binaryen, wasmDis } from "./support/tree.ts";
import { memoryLimits, sections } from "./support/wasmMemory.ts";

const ENABLED = exists(VL) && exists(COMPILER);
const WASM_OPT = binaryen("wasm-opt");
const HAVE_OPT = exists(WASM_OPT);
if (!ENABLED) {
  console.warn(
    "[shared-memory] skipped — missing vl binary or seed wasm. Build:\n" +
      "  (cd scripts/vl-host && cargo build --release)\n" +
      "  scripts/refresh-compiler.sh",
  );
}

const dec = new TextDecoder();

const vl = async (args: string[], opts: { cwd?: string } = {}) => {
  const env = nativeEnv();
  if (HAVE_OPT) env.VL_WASM_OPT = WASM_OPT;
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    stdout: "piped",
    stderr: "piped",
    env,
    cwd: opts.cwd,
  }).output();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

/** Build `src` (or the file at `path`) with `flags`, answering the module bytes. */
const build = async (
  src: string | { path: string },
  flags: string[] = [],
): Promise<Uint8Array> => {
  const tmp = await Deno.makeTempDir();
  try {
    let input = `${tmp}/t.vl`;
    if (typeof src === "string") await Deno.writeTextFile(input, src);
    else input = src.path;
    const r = await vl(
      ["build", input, "-o", `${tmp}/t.wasm`, "--compiler", COMPILER, ...flags],
    );
    if (r.code !== 0) {
      throw new Error(`vl build ${flags.join(" ")} failed: ${r.err.trim()}`);
    }
    return await Deno.readFile(`${tmp}/t.wasm`);
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
};

const eq = (got: unknown, want: unknown, what: string) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g !== w) throw new Error(`${what}\n  want ${w}\n  got  ${g}`);
};

// A unit that writes and reads raw guest addresses — the shape a transliterated guest thread is.
const POKE = `export function put(addr: i32, v: i32) { __store_i32__(addr, v) }
export function peek(addr: i32): i32 { return __load_i32__(addr) }
export function pages(): i32 { return __memory_size__() }
export function grow(n: i32): i32 { return __memory_grow__(n) }
`;

// ── 1. the module shape ──────────────────────────────────────────────────────

Deno.test({
  name: "shared-memory: --import-memory imports env.memory SHARED with min 1 and the given max",
  ignore: !ENABLED,
  async fn() {
    const bytes = await build(POKE, ["--import-memory", "--shared-memory=16"]);
    eq(memoryLimits(bytes), { where: "imported", flag: 3, min: 1, max: 16 }, "limits");
    const plain = await build(POKE, ["--import-memory"]);
    eq(memoryLimits(plain), { where: "imported", flag: 0, min: 1, max: null }, "unshared limits");
  },
});

Deno.test({
  name: "shared-memory: without --import-memory the module DEFINES a shared memory and exports it",
  ignore: !ENABLED,
  async fn() {
    const bytes = await build(POKE, ["--shared-memory=4"]);
    eq(memoryLimits(bytes), { where: "defined", flag: 3, min: 1, max: 4 }, "limits");
  },
});

Deno.test({
  name: "shared-memory: a module that touches no linear memory is byte-identical with the flag",
  ignore: !ENABLED,
  async fn() {
    const src = "export function add(a: i32, b: i32): i32 { return a + b }\n";
    eq(
      Array.from(await build(src, ["--shared-memory=8"])),
      Array.from(await build(src)),
      "no memory, nothing to share",
    );
  },
});

Deno.test({
  name: "shared-memory: -O and -O3 keep the memory shared (binaryen gets --enable-threads)",
  ignore: !ENABLED || !HAVE_OPT,
  async fn() {
    for (const rung of ["-O", "-O3"]) {
      for (const link of [[], ["--import-memory"]]) {
        const bytes = await build(POKE, [rung, "--shared-memory=16", ...link]);
        const lim = memoryLimits(bytes);
        eq(
          lim && { flag: lim.flag, max: lim.max },
          { flag: 3, max: 16 },
          `${rung} ${link.join(" ")}`,
        );
      }
    }
  },
});

// Every byte outside the memory's limits is the default build's, for a unit that does not
// import `std:buffer` (the default path's own identity is the fixpoint's). A unit that does
// gets the shared allocator instead, so its code differs — pinned below.
const RAW = `__store_i32__(4096, 7)
__memory_fill__(4100, 1, 4)
print(__load_i32__(4096) + __load_i32__(4100))
`;

Deno.test({
  name: "shared-memory: for a unit without std:buffer the flag moves only the memory's limits",
  ignore: !ENABLED,
  async fn() {
    for (const [what, src] of [["POKE", POKE], ["RAW", RAW]]) {
      const plain = await build(src);
      const shared = await build(src, ["--shared-memory=256"]);
      const a = memoryLimits(plain), b = memoryLimits(shared);
      eq(a && { flag: a.flag, max: a.max }, { flag: 0, max: null }, `${what} default limits`);
      eq(b && { flag: b.flag, max: b.max }, { flag: 3, max: 256 }, `${what} shared limits`);
      // Swap the shared build's limits (03 01 80 02) for the default's (00 01): the same bytes.
      const s5 = sections(shared).find((s) => s.id === 5)!;
      const p5 = sections(plain).find((s) => s.id === 5)!;
      const back = new Uint8Array([
        ...shared.slice(0, s5.start - 1),
        ...plain.slice(p5.start - 1, p5.end),
        ...shared.slice(s5.end),
      ]);
      eq(back.length, plain.length, `${what} length once the limits are swapped back`);
      if (!back.every((x, i) => x === plain[i])) {
        throw new Error(`${what}: the shared build differs outside the memory section`);
      }
    }
  },
});

// The shared allocator is decided by the build: a default build of a unit that allocates
// carries no atomic at all, a shared build allocates through them.
const WASM_DIS = binaryen("wasm-dis");
Deno.test({
  name: "shared-memory: only a shared build allocates with atomics",
  ignore: !ENABLED || !exists(WASM_DIS),
  async fn() {
    const src = `import { Buffer } from "std:buffer"
print(Buffer(16).base)
`;
    const atomics = async (bytes: Uint8Array) => {
      const tmp = await Deno.makeTempDir();
      try {
        await Deno.writeFile(`${tmp}/m.wasm`, bytes);
        const { stdout } = await wasmDis([`${tmp}/m.wasm`, "--enable-threads", "--enable-gc", "--enable-reference-types"]);
        return (dec.decode(stdout).match(/\bi64\.atomic\.[a-z.0-9_]+/g) ?? []).sort();
      } finally {
        await Deno.remove(tmp, { recursive: true });
      }
    };
    eq(await atomics(await build(src)), [], "default build");
    const shared = await atomics(await build(src, ["--shared-memory=16"]));
    if (!shared.includes("i64.atomic.load") || !shared.includes("i64.atomic.rmw.cmpxchg")) {
      throw new Error(`the shared build does not allocate atomically: ${shared.join(" ")}`);
    }
  },
});

// A positive control for the origin refusal above: `std:buffer` builds and works correctly
// in both faces `__memory_shared__()` decides between, not just the default one.
Deno.test({
  name: "shared-memory: std:buffer builds and works in both shared and unshared builds",
  ignore: !ENABLED,
  async fn() {
    const tmp = await Deno.makeTempDir();
    try {
      const src = `import { Buffer, loadI32, storeI32 } from "std:buffer"
const a = Buffer(16)
storeI32(a, 0, 111)
const b = Buffer(16)
storeI32(b, 0, 222)
print(loadI32(a, 0))
print(loadI32(b, 0))
print(b.base > a.base)
`;
      await Deno.writeTextFile(`${tmp}/w.vl`, src);
      const plain = await vl(["run", "--compiler", COMPILER, `${tmp}/w.vl`]);
      eq(plain.code, 0, `default build: ${plain.err}`);
      eq(plain.out.trim().split("\n"), ["111", "222", "true"], "default build output");
      const shared = await vl(
        ["run", "--compiler", COMPILER, "--shared-memory=4", `${tmp}/w.vl`],
      );
      eq(shared.code, 0, `shared build: ${shared.err}`);
      eq(shared.out.trim().split("\n"), ["111", "222", "true"], "shared build output");
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});

// ── 2. one allocator over a shared memory ───────────────────────────────────

// The allocator's exports, as `tests/node/shared_memory.ts` drives them from several Workers.
const TWO = `import { Buffer, Buf, bufferMark, bufferPeak, bufferRelease, storeI32 } from "std:buffer"
let bumps = 0
export function put(addr: i32, v: i32) { __store_i32__(addr, v) }
export function peek(addr: i32): i32 { return __load_i32__(addr) }
function fill(n: i32, stamp: i32): Buf {
  const b = Buffer(n)
  let off = 0
  while off + 4 <= n {
    b.storeI32(off, stamp)
    off = off + 4
  }
  return b
}
export function alloc(n: i32, stamp: i32): i32 { return fill(n, stamp).base }
export function mark(): i32 { return bufferMark() }
export function peak(): i32 { return bufferPeak() }
export function release(m: i32) { bufferRelease(m) }
export function stress(count: i32, stamp: i32): i32 {
  const rec = Buffer(count * 8)
  let i = 0
  while i < count {
    const n = 4 + ((i * 7 + stamp) & 31) * 4
    const b = fill(n, stamp + i)
    rec.storeI32(i * 4, b.base)
    rec.storeI32(count * 4 + i * 4, n)
    i = i + 1
  }
  return rec.base
}
export function bump(): i32 {
  bumps = bumps + 1
  return bumps
}
`;

Deno.test({
  name: "shared-memory: --import-memory --shared-memory does not warn — instances share one allocator",
  ignore: !ENABLED,
  async fn() {
    const tmp = await Deno.makeTempDir();
    try {
      await Deno.writeTextFile(`${tmp}/two.vl`, TWO);
      const warn = async (flags: string[]) => {
        const r = await vl(
          ["build", `${tmp}/two.vl`, "--compiler", COMPILER, "-o", `${tmp}/o.wasm`, ...flags],
        );
        eq(r.code, 0, `build ${flags.join(" ")}: ${r.err}`);
        return r.err.split("\n").filter((l) => l.includes("warning")).join("\n");
      };
      eq(await warn(["--import-memory", "--shared-memory=16"]), "", "shared, no window");
      eq(await warn(["--shared-memory=16"]), "", "a defined memory");
      // The unshared hazard between separately built units is unchanged.
      if (!/no --heap-base/.test(await warn(["--import-memory"]))) {
        throw new Error("an unshared --import-memory unit that allocates should still warn");
      }
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});

// `__memory_shared__()` is std-internal (owner ruling 2026-09-24, D2355): a call from outside
// std is refused by the checker, at every syntactic position the corpus fixture pins (top
// level, an `if`, a function body) — and the refusal is unconditional, never reaching the
// point where `--shared-memory` would matter.
Deno.test({
  name: "shared-memory: __memory_shared__() outside std is refused, in every build",
  ignore: !ENABLED,
  async fn() {
    const fixture = `${ROOT}/tests/cases/memory/memory-shared-default-build.vl`;
    for (const flags of [[], ["--shared-memory=2"]]) {
      const r = await vl(["run", "--compiler", COMPILER, ...flags, fixture]);
      const label = flags.join(" ") || "default";
      eq(r.code, 1, `${label} build: ${r.err}`);
      if (!r.err.includes("'__memory_shared__' is internal to std")) {
        throw new Error(`${label} build: wrong refusal: ${r.err}`);
      }
    }
  },
});

// A RELATIVE path is judged by where the cwd actually puts it, not its spelling: a
// folder named `std/` in an unrelated project must not pass just because the argument
// happens to read `std/…` (D2355 review round 2).
Deno.test({
  name: "shared-memory: a relative std/ path in an unrelated project is still refused",
  ignore: !ENABLED,
  async fn() {
    const tmp = await Deno.makeTempDir();
    try {
      await Deno.mkdir(`${tmp}/std`);
      await Deno.writeTextFile(`${tmp}/std/evil.vl`, "print(__memory_shared__())\n");
      for (const target of ["std/evil.vl", "std/", "std"]) {
        const r = await vl(["check", target, "--compiler", COMPILER], { cwd: tmp });
        if (r.code === 0 || !r.err.includes("'__memory_shared__' is internal to std")) {
          throw new Error(`check ${target} from an unrelated project: ${r.code} ${r.err}`);
        }
      }
      // Same refusal on `run`/`build` — no import means the CLI's directory-walk
      // machinery never even runs, so this also pins the bare-entry (build/run) path.
      const runR = await vl(["run", "std/evil.vl", "--compiler", COMPILER], { cwd: tmp });
      if (runR.code === 0 || !runR.err.includes("'__memory_shared__' is internal to std")) {
        throw new Error(`run std/evil.vl from an unrelated project: ${runR.code} ${runR.err}`);
      }
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});

// The three commands must agree: `std/buffer.vl`'s own calls are std whether it is
// checked, built or run — the origin decision is the same one in all three.
Deno.test({
  name: "shared-memory: check, build and run agree that std/buffer.vl is std",
  ignore: !ENABLED,
  async fn() {
    const tmp = await Deno.makeTempDir();
    try {
      const checkR = await vl(["check", "std/buffer.vl", "--compiler", COMPILER], { cwd: ROOT });
      if (checkR.code !== 0) throw new Error(`check std/buffer.vl: ${checkR.code} ${checkR.err}`);
      const buildR = await vl(
        ["build", "std/buffer.vl", "--compiler", COMPILER, "-o", `${tmp}/buffer.wasm`],
        { cwd: ROOT },
      );
      if (buildR.code !== 0) throw new Error(`build std/buffer.vl: ${buildR.code} ${buildR.err}`);
      const runR = await vl(["run", "std/buffer.vl", "--compiler", COMPILER], { cwd: ROOT });
      if (runR.code !== 0) throw new Error(`run std/buffer.vl: ${runR.code} ${runR.err}`);
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});

// std:buffer's allocator grows the memory on demand; past the max it traps rather than handing
// out a `Buf` with no memory behind it.
const ALLOC =`import { Buffer, loadI32, storeI32 } from "std:buffer"
const a = Buffer(100000)
a.storeI32(99996, 7)
print(a.loadI32(99996))
print(__memory_size__())
const b = Buffer(200000)
print(b.length)
`;

// ── 4. the vl host ───────────────────────────────────────────────────────────

Deno.test({
  name: "shared-memory: `vl run --shared-memory` runs over a shared memory and traps past its max",
  ignore: !ENABLED,
  async fn() {
    const tmp = await Deno.makeTempDir();
    try {
      await Deno.writeTextFile(`${tmp}/a.vl`, ALLOC);
      const small = await vl(["run", "--compiler", COMPILER, "--shared-memory=3", `${tmp}/a.vl`]);
      eq(small.code, 1, `a Buffer past the max traps: ${small.err}`);
      // The output before the trap, then the reason `Buffer` prints (std.md STD3.3, diagnostics.md D6.1).
      eq(
        small.out.trim().split("\n"),
        [
          "7",
          "2",
          "std:buffer.Buffer: cannot allocate 200000 bytes (100000 in use): the memory (131072 bytes) " +
          "cannot grow to hold them; release scratch with bufferMark/bufferRelease, or raise --shared-memory=<pages>",
        ],
        "output before the trap",
      );
      if (!/unreachable/.test(small.err)) throw new Error(`not a clean trap: ${small.err}`);
      const big = await vl(["run", "--compiler", COMPILER, "--shared-memory=8", `${tmp}/a.vl`]);
      eq(big.code, 0, `under a larger max it runs: ${big.err}`);
      eq(big.out.trim().split("\n"), ["7", "2", "200000"], "output");
      // A prebuilt module that defines a shared memory runs directly.
      const built = await vl(
        ["build", `${tmp}/a.vl`, "--compiler", COMPILER, "--shared-memory=8", "-o", `${tmp}/a.wasm`],
      );
      eq(built.code, 0, `build: ${built.err}`);
      const pre = await vl(["run", `${tmp}/a.wasm`]);
      eq(pre.code, 0, `prebuilt run: ${pre.err}`);
      eq(pre.out.trim().split("\n"), ["7", "2", "200000"], "prebuilt output");
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});

Deno.test({
  name: "shared-memory: a malformed --shared-memory is a usage error (exit 2) on build and run",
  ignore: !ENABLED,
  async fn() {
    const tmp = await Deno.makeTempDir();
    try {
      await Deno.writeTextFile(`${tmp}/p.vl`, POKE);
      const cases: [string[], RegExp][] = [
        [["--shared-memory"], /takes the memory's maximum after `=`/],
        [["--shared-memory=0"], /from 1 to 65536/],
        [["--shared-memory=65537"], /from 1 to 65536/],
        [["--shared-memory=x"], /from 1 to 65536/],
        [["--shared-memory=+16"], /from 1 to 65536/],
        [["--shared-memory=1_6"], /from 1 to 65536/],
        [["--shared-memory="], /from 1 to 65536/],
        [["--shared-memory=4", "--shared-memory=4"], /given twice/],
      ];
      for (const [flags, want] of cases) {
        const r = await vl(
          ["build", `${tmp}/p.vl`, "--compiler", COMPILER, "-o", `${tmp}/p.wasm`, ...flags],
        );
        eq(r.code, 2, `build ${flags.join(" ")}: ${r.err}`);
        if (!want.test(r.err) || !r.err.startsWith("vl build:")) {
          throw new Error(`build ${flags.join(" ")}: ${r.err}`);
        }
      }
      // `vl run` speaks as itself, and a bare flag is named rather than "unknown".
      for (const [flags, want] of cases) {
        const r = await vl(["run", "--compiler", COMPILER, ...flags, `${tmp}/p.vl`]);
        eq(r.code, 2, `run ${flags.join(" ")}: ${r.err}`);
        if (!want.test(r.err) || !r.err.startsWith("vl run:")) {
          throw new Error(`run ${flags.join(" ")}: ${r.err}`);
        }
      }
      // A prebuilt module's memory is already declared: the flag is refused, not ignored.
      const plain = await vl(
        ["build", `${tmp}/p.vl`, "--compiler", COMPILER, "-o", `${tmp}/p.wasm`],
      );
      eq(plain.code, 0, `plain build: ${plain.err}`);
      const pre = await vl(["run", "--shared-memory=4", `${tmp}/p.wasm`]);
      eq(pre.code, 2, `run --shared-memory on a prebuilt module: ${pre.err}`);
      if (!/already built/.test(pre.err)) throw new Error(`prebuilt refusal: ${pre.err}`);
    } finally {
      await Deno.remove(tmp, { recursive: true });
    }
  },
});
