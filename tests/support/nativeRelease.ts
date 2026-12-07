// The `-O` / `-O3` release-shape suite's MACHINERY — the fixture tables, the
// `wasm-dis` counters and the build helper. The tests that read it are the four
// `selfhost_native_release*_test.ts` files, one per table, because `deno test
// --parallel` gives one worker per FILE and all 36 of them in one file ran 33 s
// serially (docs/internals/perf-opportunities-2026-09.md §A3). Nothing is
// registered here; every `Deno.test` lives in one of those files, unchanged.

// NATIVE `vl build -O3` — the RELEASE PROFILE, gated end to end.
//
// `vl build -O3` shells out to `wasm-opt` with the audited release flag set
// (`--closed-world -O3 --gufa -O3` + the shared GC/reference-type/bulk-memory
// enables), documented in `docs/internals/opt-profile-design.md`. `-O` is the
// unchanged shrink rung and stays a single open-world `-O`.
//
// Two things are pinned here, and the first is the one webcraft P1.3 asked for.
//
// (1) THE MELT TABLE. Per-tick scratch allocations must disappear, so each
//     fixture in `tests/fixtures/opt-melt/` is built at (none) / `-O` / `-O3` and
//     the surviving allocation SITES are counted out of the `--wat` disassembly.
//     The counts are exact goldens: a fixture that stops melting is a regression,
//     and a fixture that STARTS melting is a finding that must be re-documented in
//     `opt-profile-design.md` — both should be loud, so neither direction is
//     tolerated silently. The count is over the whole module, which is the right
//     upper bound: unoptimized, some sites live in helpers the loop calls;
//     optimized, everything reachable has been inlined into the one loop.
//
// (2) THE PROFILE IS BEHAVIOUR-PRESERVING. `--closed-world` is an assumption about
//     the module boundary, not a peephole — it is sound only because VL's boundary
//     is scalar-only (spec M2.5). Every fixture and a representative corpus
//     spread is run through `vl run <module>` after optimization and must reproduce
//     its `@log` lines exactly.
//
// (3) THE LOOP SHAPE. Optimizing is not free: on tight scalar loops both rungs are
//     a LOSS under wasmtime, up to 2.4x, and the mechanism is a specific rewrite —
//     binaryen turns the loop VL emits,
//       (block $b (loop $l (br_if $b (eqz c)) BODY (br $l)))
//     into
//       (loop $l (if c (then BODY (br $l))))
//     moving the back-edge inside an `if`. The two are semantically identical and
//     V8 runs them at the same speed; wasmtime/Cranelift splits the rotated loop
//     into two blocks and materialises every loop-carried value at the block
//     parameters on BOTH edges, costing a register shuffle per edge plus a stack
//     round-trip of the widest accumulator on the loop-carried dependency chain.
//     The cost scales with how many values are carried: measured 1.00x at one,
//     1.36x at two, 2.40x at three (`opt-profile-design.md` §7).
//
//     Timing cannot be gated in CI, so what is pinned is the SHAPE that causes it:
//     per fixture per rung, how many loops there are, how many are rotated, and the
//     largest loop-carried set. Those are static counts over the `--wat` dump —
//     deterministic, independent of machine load, and causally tied to the
//     slowdown (hand-editing exactly this shape back recovers the whole 2.4x).
//
// (4) THE FEATURE ENABLES ACCEPT WHAT THE EMITTER WILL PRODUCE. `BINARYEN_FEATURES`
//     is shared by both rungs and by `--wat`, and binaryen HARD-FAILS validation on
//     an opcode whose feature is not enabled — exit 1 with NO OUTPUT FILE, so the
//     rung `bail!`s rather than degrading. `tests/fixtures/opt-tailcall/` pins the
//     tail-call enable that way, and the flag lists are read OUT OF `main.rs` so the
//     test cannot drift from what ships.
//
// A missing `wasm-opt` FAILS `-O3` exactly as `-O`: exit 1, no module on disk
// (`selfhost_native_release_test.ts` pins it).
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`, shared with the alignment suite)
// AND requires the vl binary + seed wasm + `wasm-opt` + `wasm-dis`; absent any,
// every case registers ignored with a one-line how-to-build note.

import { COMPILER, exists, hostWasmDis, nativeEnv, ROOT, VL, binaryen } from "./tree.ts";
// Re-exported so the four `selfhost_native_release*` suites keep importing them
// from here; the derivation itself is tree.ts's.
export { binaryen, COMPILER, exists, nativeEnv, ROOT, VL };

export const WASM_OPT = binaryen("wasm-opt");
export const WASM_DIS = binaryen("wasm-dis");
export const MELT = `${ROOT}/tests/fixtures/opt-melt`;

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const haveBin = exists(VL);
const haveSeed = exists(COMPILER);
const haveOpt = exists(WASM_OPT) && exists(WASM_DIS);
export const ENABLED = GATED && haveBin && haveSeed && haveOpt;
if (GATED && !ENABLED) {
  const why = !haveBin
    ? "missing vl binary"
    : !haveSeed
    ? "missing seed wasm"
    : "missing wasm-opt/wasm-dis (run npm ci)";
  console.warn(
    `[native-release] skipped — ${why}. Build:\n` +
      "  (cd scripts/vl-host && cargo build --release)\n" +
      "  scripts/fetch-seed.sh\n  npm ci",
  );
}

// The same representative @run spread the `-O` suite uses, so the two rungs are
// compared on identical ground.
export const logsOf = (s: string) =>
  [...s.matchAll(/^\s*\/\/\s*@log (.*)$/gm)].map((m) => m[1]);

export const vl = async (args: string[], env: Record<string, string> = {}) => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args: [...args, "--compiler", COMPILER],
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({ VL_WASM_OPT: WASM_OPT, VL_WASM_DIS: hostWasmDis(), ...env }),
  }).output();
  return {
    code,
    out: new TextDecoder().decode(stdout),
    err: new TextDecoder().decode(stderr),
  };
};

// One allocation site = one `struct.new*` / `array.new*` in the disassembly.
// `wasm-dis` folds instructions, so every site opens a paren; counted the same
// way `wasm-tools print` counts them (cross-checked: identical on all six).
export const allocSites = (wat: string) =>
  (wat.match(/\((?:struct|array)\.new[a-z_]*/g) ?? []).length;

// Opcode occurrences in a `--wat` dump. `\b` around each token keeps the three call
// forms apart: `return_call_indirect` is a word to itself and matches NEITHER
// `\breturn_call\b` nor `\bcall_indirect\b`, so a module using it cannot be double
// counted into both columns.
export const countOf = (wat: string, re: RegExp) => (wat.match(re) ?? []).length;

// `wasm-dis` opens every top-level function at one space of indent; nested folded
// instructions are indented further, so this counts DEFINED functions and not imports
// (which print as `(import ... (func ...))` on their own lines).
export const funcCount = (wat: string) => countOf(wat, /^ \(func /gm);

// Build `src` at `flags`, dump the WAT, and return the surviving site count plus
// what the module prints. `--wat` runs AFTER the optimizer, so the dump is of the
// artifact being counted, not of the input.
export const buildAndCount = async (src: string, flags: string[], tmp: string) => {
  const out = `${tmp}/m.wasm`;
  const b = await vl(["build", src, ...flags, "--wat", "-o", out]);
  if (b.code !== 0) {
    throw new Error(`vl build ${flags.join(" ")} failed: ${b.err.trim().split("\n")[0]}`);
  }
  const wat = Deno.readTextFileSync(`${tmp}/m.wat`);
  const sites = allocSites(wat);
  const r = await vl(["run", out]);
  if (r.code !== 0) {
    throw new Error(`vl run exited ${r.code}: ${r.err.trim().split("\n")[0]}`);
  }
  return { sites, out: r.out.length ? r.out.replace(/\n$/, "").split("\n") : [] };
};

// THE FEATURE-ENABLE GATE. A wasm feature that binaryen does not have enabled is
// not a missed optimization — it is a HARD FAILURE: `wasm-opt` exits 1 and writes
// no output, so the rung bails and the program cannot be built at all. That makes
// the enables a compatibility contract with whatever `compiler/*.vl` emits next,
// and `--enable-bulk-memory` and `--enable-tail-call` are both in the list AHEAD of
// the emitter producing their opcodes for exactly that reason.
//
// The fixture is `.wat`, not `.vl`, on purpose: a `.vl` tail-recursive program
// compiles to a plain `call` until the tail-call emitter slice lands, so it would
// pass with or without the enable — inert for precisely as long as the gate is the
// only thing standing between a flag edit and a broken `-O`.
//
// Both flag lists are parsed out of `main.rs` so this exercises what SHIPS. A
// rewrite that moves them elsewhere makes this test fail loudly rather than
// silently testing a stale copy.
export const rustList = (src: string, name: string): string[] => {
  const m = new RegExp(`const ${name}: &\\[&str\\] = &\\[([^\\]]*)\\]`).exec(src);
  if (!m) throw new Error(`could not find ${name} in scripts/vl-host/src/main.rs`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
};

// A rung's own passes, `OPT_PASSES` or `RELEASE_PASSES`, parsed out of
// `compiler/opt_scan.vl`, which builds every `-O`/`-O3` argv since rung R2.
export const vlList = (name: string): string[] => {
  const src = Deno.readTextFileSync(`${ROOT}/compiler/opt_scan.vl`);
  const m = new RegExp(`const ${name}\\s*=\\s*\\[([^\\]]*)\\]`).exec(src);
  if (!m) throw new Error(`could not find ${name} in compiler/opt_scan.vl`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
};
