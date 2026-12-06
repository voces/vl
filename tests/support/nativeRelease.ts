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
// (4) THE BENCHMARK SHAPES. (1) and (3) pin purpose-built probes; `SHAPE_TABLE` pins the
//     modules the perf programme actually reasons about — `bench/<cat>/<name>/main.vl`,
//     the same sources `bench/run.sh` times — at `-O` and `-O3`. Per row: module bytes
//     within a stated band, plus exact counts of functions, allocation sites,
//     `call_indirect`, and (where they are the axis) `return_call` and `ref.eq`. This is
//     the regression gate the perf programme lacked: nothing re-measured at PR time, and
//     three perf documents drifted to numbers stale by up to 4.3x as a result. It is
//     deterministic for the same reason (1) and (3) are — it measures the artifact — and
//     it is explicitly the RELIABLE HALF: a shape pin cannot see a regression that keeps
//     the shape and adds work per iteration. See the table's own header for why it skips
//     the `none` rung and why nothing here is timed.
//
// (5) THE FEATURE ENABLES ACCEPT WHAT THE EMITTER WILL PRODUCE. `BINARYEN_FEATURES`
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
export const LOOPS = `${ROOT}/tests/fixtures/opt-loop`;
export const BENCH = `${ROOT}/bench`;
export const CASES = new URL("../cases/", import.meta.url);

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

// Allocation SITES surviving each rung, per fixture. `-O` is open-world binaryen
// and melts only what a single function already dominates; `-O3` is the release
// profile. The non-zero `-O3` rows are the characterized non-melts — the union box
// reached through a ref-typed local with two definitions, the surviving PAYLOAD
// value boxes of a union whose payload is read, and the BACKING ARRAY of a grown
// list (its `{backing,len,cap}` wrapper does melt; only the array survives). See
// `opt-profile-design.md` §3 and `unboxed-union-rep-design.md` §13.
export const MELT_TABLE: Array<{ fixture: string; none: number; O: number; O3: number }> = [
  { fixture: "struct-scratch-call", none: 3, O: 0, O3: 0 },
  // THE `none` COLUMN OF THE THREE LIST ROWS ROSE BY ONE AT THE STRING SLICE-HEADER CHANGE
  // (Stage 2b), AND NOT FOR A REASON IN THE FIXTURE. None of the three mentions a string.
  // What they count is the WHOLE module, and every module carries the shared
  // `__str_concat__` helper at the tail — which now `struct.new`s a `{backing,start,len}`
  // header around the backing it allocated. The site is in dead code here, which is exactly
  // why the `-O`/`-O3` columns are unmoved: 0/0 and 3/2 as before. Re-measured, not guessed.
  //
  // AND ROSE BY TWO MORE AT STAGE 2c, FOR THE SAME REASON AND ON THE SAME AXIS. The UTF-8
  // storage swap adds a third shared helper with allocations — `__utf8_enc__`, which
  // `array.new_default`s the byte backing and `struct.new`s the header around it, the two
  // sites `fromCodePoints` used to inline. Like `__str_concat__` it rides `aUsed`, so it is
  // present in every module that has a string OR a list and dead in all three of these
  // fixtures. `-O`/`-O3` unmoved again (0/0, 0/0, 3/2), which is the DCE proving the sites
  // are unreachable rather than an assertion that they are.
  //
  // AND FELL BY FOUR, ON ALL FOUR LIST ROWS, WHEN A PLAIN BUILD STOPPED EMITTING THE BODIES NO
  // ROOT REACHES: the
  // two sites each of `__str_concat__` and `__utf8_enc__` are now `unreachable` stubs. Every
  // reached function disassembles identically, and `-O`/`-O3` are unmoved.
  // Unoptimised, a failing list-index guard reads the module's one empty array of the backing's
  // type, so the two rows that had no empty backing gain its `array.new_fixed` (2 -> 3); `-O`
  // keeps its own trap, so its counts are unmoved.
  { fixture: "list-wrapper-literal", none: 3, O: 0, O3: 0 },
  { fixture: "list-wrapper-call", none: 3, O: 0, O3: 0 },
  // Both union-box producers here are two-armed helpers, and the RETURN SINK gives such a
  // function ONE construction site: every `return` writes the tag/payload pair into two
  // reserved locals and branches to a single exit that performs the only `struct.new`. So
  // the `none` column is one below the arm count, and the surviving box is a single
  // allocation site — which is the shape Heap2Local can own.
  //
  // The `-O` column is the sharper reading of what that bought. At TWO sites the box could
  // only disappear through `--closed-world` type refinement, so `union-box-call` melted at
  // `-O3` and not before; at one site plain escape analysis suffices and both fixtures melt
  // a rung EARLIER than they used to.
  { fixture: "union-box-call", none: 3, O: 0, O3: 0 },
  // `union-box-branch-local` writes a `let` on two branches by SEPARATE statements — an
  // init and an assignment inside an `if`. There is no merge point for a box to sink into,
  // so neither sink sees it and this row is unmoved. Collapsing it needs the binding's slot
  // to hold the tag/payload pair across a liveness window, which is a rep question and not
  // a sink (`unboxed-union-rep-design.md` §12.4).
  { fixture: "union-box-branch-local", none: 4, O: 4, O3: 2 },
  // The SAME shape with the payload READ, and the row that actually states the limit.
  // The `-O3` fall to 2 above is NOT the box melting: with the payload discarded,
  // closed-world field removal deletes the box's anyref field outright and the two
  // survivors are the now-single-field boxes. Read the payload and the field cannot go,
  // so the shape reads 4/4/4 — nothing melts at any rung, release profile included.
  //
  // Measured against a hand-built WAT A/B of this exact function: two `struct.new` sites
  // reaching one `(ref $uBox)` local reproduce 4/4/4, and the identical function holding
  // tag and payload in two scalar locals across the branch with ONE `struct.new` after it
  // reads 3/2/2 — the same as the three sinkable spellings. Nothing escapes either way,
  // so the blocker is Heap2Local's per-SITE, single-definition requirement, and routing
  // around it is local scalarization across a liveness window: a rep change
  // (`unboxed-union-rep-design.md` §12.4), not a sink.
  { fixture: "union-box-branch-local-read", none: 4, O: 4, O3: 4 },
  // D3623 split this row. Its unconditional pushes are now counted and the list is reserved,
  // which melts it outright (6/0/0, `list-wrapper-push-reserved`); the grown worst case keeps
  // its row, unchanged, by putting the pushes under an `if`.
  // Unoptimised, a push's grow lives in one shared `__grow_<row>__`, so the per-site backing
  // allocations are one site in the helper (5 -> 3, 6 -> 4). `-O` keeps the grow inline, so the
  // optimised counts, which are what the melt is about, did not move.
  { fixture: "list-wrapper-push", none: 3, O: 3, O3: 2 },
  { fixture: "list-wrapper-push-reserved", none: 4, O: 0, O3: 0 },
  // `union-box-call` with its payload READ instead of discarded. The read still blocks the
  // melt at two sites — that is what `opt-profile-design.md` §3 item 0 measured — but the
  // producer now has one site, and the two survivors at `-O`/`-O3` are the PAYLOAD
  // allocations (the data), not the box (the overhead).
  { fixture: "union-box-payload-read", none: 3, O: 2, O3: 2 },
  // The SAME program as `union-box-payload-read`, its producer written as one `return` of
  // an if-EXPRESSION. A union-valued if-expression lowers as a value-typed `if` that boxes
  // in each arm, which read 4/4/4 until the return path split it into per-arm exits. The
  // two rows must stay equal: they are one program in two spellings.
  { fixture: "union-sink-if-expression", none: 3, O: 2, O3: 2 },
  // The SAME program a THIRD way: a `const` BINDING whose init is the if-expression. It
  // read 5/4/4 — a box per arm plus the null box pre-seeded into the binding's
  // non-defaultable slot, which a void-`if` merge does not definitely assign. The BINDING
  // SINK writes the pair in each arm and builds the box once after the `if`, which
  // dominates every read and so retires the pre-seed too: three sites become one. All
  // three spellings must now read the same.
  { fixture: "union-sink-let-if", none: 3, O: 2, O3: 2 },
];

// Loop SHAPE per rung, per fixture in `tests/fixtures/opt-loop/`.
//   loops   — `(loop` headers in the module
//   rotated — those whose single child is an `if` (binaryen's rewrite; the shape
//             wasmtime compiles with a per-edge register shuffle and a spill)
//   carried — the largest set of distinct locals written inside one loop, i.e. the
//             values live across the back-edge. This is the SEVERITY axis: a
//             rotated loop carrying one value measured 1.00x, three measured 2.40x.
//
// The `none` column pins VL's OWN emission: it must stay 0-rotated on the scalar
// fixtures. If a compiler change starts emitting the rotated form directly, the
// default build inherits the whole penalty with no flag to escape it.
export const LOOP_TABLE: Array<{
  fixture: string;
  none: [number, number, number];
  O: [number, number, number];
  O3: [number, number, number];
}> = [
  // The CONTROL: rotated at both rungs and measured harmless (1.00x), which is why
  // `rotated` alone is not the alarm — `carried` is what grades it.
  //
  // Both scalar rows went 1 -> 2 loops when a `while` began to unroll by the range loop's proven
  // induction (#10947): a main loop of four copies, then the rolled rest. `none` stays 0-rotated;
  // `carried` is unchanged. Measured best of 15, master seed -> branch: `mixed-width` `-O`
  // 634 -> 271 ms, the 2.4x this row guards gone; the one-accumulator kernel at n = 2e8 67 -> 57 ms.
  { fixture: "scalar-accum-1", none: [2, 0, 2], O: [2, 2, 2], O3: [2, 2, 2] },
  // `bench/arith/mixed-width`'s kernel: the 2.43x row. One loop, rotated at both
  // rungs, four carried values.
  { fixture: "scalar-accum-3", none: [2, 0, 4], O: [2, 2, 4], O3: [2, 2, 4] },
  // `bench/arrays/binsearch`'s kernel: the 1.23x row, and the nested case. The two
  // already-rotated loops at `none` are list-growth helpers, not user loops; both
  // rungs inline them away and rotate all three that remain.
  //
  // `none` moved 5,2,8 -> 6,3,8 when `__str_eq__` gained its 8x unroll (PERF P3).
  // THE PROBE'S OWN LOOPS DID NOT MOVE — this counter is MODULE-WIDE, and it counts
  // the runtime helpers VL emits into every module. Per-function counts, master vs
  // that change: `$1` (bsearch itself) 2 -> 2, `$0`/`$3` 1 -> 1, and `$4` — the
  // two-string-ref `__str_eq__` — 1 -> 2, which is exactly what an unrolled loop
  // plus its scalar remainder looks like. `binsearch-probe` contains ZERO string
  // operations, so no user loop could have changed.
  //
  // Recorded because it is the gate's first live firing and it fired on the wrong
  // axis: the module-wide unit cannot distinguish "the probe's loop rotated" (the
  // 2.40x defect this gate exists to catch) from "a shared helper gained a loop"
  // (inert for this probe). Tightening it to the probe's own functions is filed;
  // until then a helper change legitimately moves these numbers and the fix is to
  // re-verify per-function and update the row, as done here.
  //
  // `none` then moved 6,3,8 -> 6,3,6 when the list-header hoist landed (PERF P5),
  // and this firing is NOT the previous one's shape — tightening the counter to the
  // probe's own functions would NOT have suppressed it, because the function that
  // moved IS the probe's own. Per-function counts, before vs after:
  //
  //   $0  bsearch      rot=0  carried 8 -> 6   <- the only row that moved
  //   $1  (helper)     rot=0  carried 4 -> 4, and its second loop 2 -> 2
  //   $3  (helper)     rot=1  carried 2 -> 2
  //   $4  (helper)     rot=1  carried 1 -> 1  (twice)
  //
  // `loops` and `rotated` are unchanged, and the loop that moved is UNROTATED at
  // `none`, so the mechanism this gate grades — a rotated back-edge materialising
  // its carried set at the block parameters on both edges — is untouched. What
  // left bsearch's loop is the two list-index frame slots the bounds guard used to
  // write per access (the nullable wrapper stash and its scratch); the hoist reads
  // the header into two locals BEFORE the loop instead, so they are written once
  // per loop rather than once per element. `-O` and `-O3` are byte-identical on
  // both sides (3,3,6), because both rungs already inlined the same helpers away.
  //
  // FEWER carried is the direction the gate's own model calls faster, and the
  // measurement agrees: `bench/arrays/binsearch` at `none` 1292 -> 1235 ms
  // (0.956, min-of-5 interleaved, noise floor 0.49%).
  // `none` then moved 6,3,6 -> 7,4,6 when `__str_hash__` gained its 4x unroll — the
  // SAME shape as the `__str_eq__` firing above, and verified the same way rather
  // than assumed. Per-function loop counts, master vs this change:
  //
  //   $4  rot  1 -> 1     $5  bsearch (the probe itself)  2 -> 2, BYTE-IDENTICAL
  //   $6       0 -> 0     $7  __str_hash__                1 -> 2   <- the only row
  //   $8       2 -> 2     $9                              0 -> 0
  //
  // `$7` takes one string ref, returns i32, and its body carries the FNV prime
  // 16777619 FIVE times — four unrolled steps plus the remainder — which is exactly
  // what an unrolled loop plus its scalar tail looks like. `binsearch-probe.vl`
  // contains ZERO string operations (grep for a quote returns 0), so it never calls
  // `$7`; the added loop and the added rotation are both unreachable from this
  // program and cost it nothing. `-O` and `-O3` are UNCHANGED at 3,3,6 because both
  // rungs already inline the helper away.
  //
  // This is the second time the module-wide unit has fired on the wrong axis, which
  // strengthens the filed tightening: the gate cannot tell "the probe\'s loop
  // rotated" (the 2.40x defect it exists to catch) from "a helper this program never
  // calls gained a loop". Until that lands, a helper change legitimately moves these
  // numbers and the fix is to re-verify PER FUNCTION and update the row.
  //
  // THIRD FIRING, SAME WRONG AXIS: 7,4,6 -> 11,4,6 at Stage 2c. The UTF-8 swap adds three
  // shared helpers at the module tail, and four of the module's loops are theirs —
  // `__utf8_dec__`'s continuation-byte walk (1), `__utf8_enc__`'s width pass and write pass
  // (2), `__utf8_cplen__`'s decode walk (1). Verified per function rather than assumed: the
  // probe's own `$5` is BYTE-IDENTICAL, no user function gained a loop, and ROTATED is
  // unchanged at 4 — the four new loops are all un-rotated helper bodies. `binsearch-probe`
  // contains zero string operations, so it calls none of them; `-O`/`-O3` stay 3,3,6 because
  // both rungs DCE the whole tail away. The gate has now fired three times on a helper the
  // probe cannot reach and zero times on the defect it exists to catch, which is the
  // strongest argument yet for scoping it to the probe's own functions.
  //
  // `-O`/`-O3` carried 6 -> 3 when run-once code stopped absorbing its hot callees
  // (docs/internals/optimizer-in-vl.md): `run` is called once from
  // top-level code, so `bsearch`, called from `run`'s loop, is its own function again and no
  // loop carries the caller's values and the callee's together. Fewer carried is this gate's fast direction.
  //
  // `none` 11,4,6 -> 3,0,6 when a plain build stopped emitting the bodies no root reaches.
  // The probe's own `bsearch`, `run` and start are BYTE-IDENTICAL; the eight loops that left are the six string
  // and UTF-8 helpers above, now `unreachable` stubs. So the `none` count is scoped to what the
  // program can reach, and the wrong-axis firings above can no longer recur. `-O`/`-O3` unchanged.
  // `none` 3,0,6 -> 3,0,3 when a plain build began writing a set read straight back as one
  // `local.tee`: no loop rotates, and three locals the loops carried are now tee'd stack values.
  { fixture: "binsearch-probe", none: [3, 0, 3], O: [3, 3, 3], O3: [3, 3, 3] },
];

// ── THE BENCHMARK SHAPE PINS ────────────────────────────────────────────────
//
// `MELT_TABLE` and `LOOP_TABLE` pin purpose-built probes. This table pins the
// ARTIFACT the perf programme actually reasons about: `bench/<cat>/<name>/main.vl`,
// the same source `bench/run.sh` times, compiled at the two optimizer rungs.
//
// WHY THIS EXISTS. Nothing re-measured at PR time, and the cost is on the record:
// three perf documents drifted to numbers stale by up to 4.3x and the filed-vs-shipped
// P7 split survived unnoticed. A wall-clock gate cannot pay that debt — `bench/README.md`
// records this box swinging up to 2.5x under contention even with `taskset`, which is the
// same ambiguity that made the `vl test` parallelism ratio unusable and flaked it twice.
// So nothing here is timed. Every column below is a property of the emitted module.
//
// WHAT THIS CAN AND CANNOT SEE. It cannot see a regression that keeps the shape and adds
// work per iteration — one extra `i32.add` inside a loop that already exists moves none of
// these counters and only a few bytes. It is the reliable half, not the whole answer; the
// CPU-time baseline is the other half and is deliberately not attempted here.
//
// THE SELECTIVITY IS MEASURED, NOT ASSERTED. A pin that reddens on unrelated work gets muted
// and then catches nothing, so the table was derived twice: once at 976e3b77, and again after
// rebasing over four changes that all touch EMITTED CODE — the union box sink for
// if-expression-initialised bindings, the numeric-litunion `is` lowering, generic function
// values crossing typed boundaries, and `recordMvValTyIx` routing. The compiler binary itself
// moved 1141634 -> 1147912 bytes across them. All 26 rung-rows below re-derived BYTE-IDENTICAL,
// on every counter. That is the evidence for the claim these rows only move when one of the
// shapes they name moves — none of these 13 programs contains the constructs those four
// changes rewrite.
//
// WHY ONLY `-O` AND `-O3`, WHEN THE OTHER TWO TABLES ALSO PIN `none`. Every counter here
// is MODULE-WIDE, and at `none` a module contained runtime helpers the program never calls:
// `binsearch-probe` contains zero string operations and carried `__str_hash__`. That
// is not hypothetical — LOOP_TABLE's `none` row has fired twice on exactly that wrong axis
// (`__str_eq__`'s 8x unroll, then `__str_hash__`'s 4x unroll), both times on a helper the
// probe cannot reach. `-O` and `-O3` run DCE, so at those rungs a module-wide count IS a
// reachability-scoped count and the wrong-axis firing cannot happen. A regression in VL's
// OWN emission is not lost by skipping `none`: the optimizer inlines VL's output, so extra
// emitted work still lands in these columns.
//
// The programs are BUILT, never run: they are sized for 1e7-1e8 iterations. Their stdout is
// adjudicated by `bench/run.sh` against `meta.json`'s `expect`, and `vl build` validates the
// module through the engine, so a build that exits 0 is a module wasmtime accepts.
//
// EDITING A BENCHMARK'S `main.vl` IS EXPECTED TO MOVE ITS ROW. The row describes that exact
// program; re-record it in the same change, as the playbook requires for any golden.
type ShapePins = {
  // Module bytes, BANDED (see `BYTES_TOL`). Bloat is what this catches — a lost inline, a
  // lost DCE, a re-materialised allocation, a helper that started unrolling. It cannot see
  // a single added instruction, and it is not trying to.
  bytes: number;
  // Top-level `(func` count. Falls when the optimizer inlines. A RISE means something
  // stopped inlining, which on these shapes is the difference between a direct call and a
  // call frame per iteration.
  fns: number;
  // `struct.new*`/`array.new*` sites, counted exactly as `MELT_TABLE` counts them. A rise
  // is an allocation the optimizer used to melt.
  allocs: number;
  // `call_indirect` sites. This is the closure-dispatch axis: `bench/algorithms/lambda-hot`
  // measures an indirect call at ~13ns against a 0.9ns direct call, 14x.
  indirect: number;
  // `return_call` sites — pinned only where tail calls are the point, because a return_call
  // APPEARING somewhere new is an improvement and must not redden.
  tail?: number;
  // `ref.eq` sites — pinned only on the string shapes, where it is the identity fast path
  // inside `__str_eq__`. Same reason: elsewhere its appearance is not a regression.
  refEq?: number;
};

// Bytes are graded within `max(3%, 16 bytes)` of the recorded value. The band is the
// mute-avoidance device: an exact byte golden on 13 modules reddens on instruction-selection
// noise, gets muted, and then catches nothing. 3% is far under the 2-4x collapse an inlining
// or DCE change produces on these modules (see the `none` -> `-O` columns of the survey in
// the commit that added this table), and far over a two-instruction difference. The 16-byte
// floor keeps the 144-300 byte modules from being pinned to single-digit slack.
export const BYTES_TOL_FRAC = 0.03;
export const BYTES_TOL_MIN = 16;

// Both directions are graded, and the SHRINK direction is not a formality: a benchmark whose
// module collapses has usually had its hot loop constant-folded away, and a benchmark that
// measures nothing is worse than one that measures slowly.
export const SHAPE_TABLE: Array<{ bench: string; axis: string; O: ShapePins; O3: ShapePins }> = [
  // CLOSURE DISPATCH, the devirtualisable case. `meta.json` records 0.048s for a direct call
  // against 0.666s for the same body reached through a lambda value (14x), and that `-O`
  // "collapses the lambda phases back to 0.033s". `indirect` is where that lives, and it is
  // now 0 at BOTH rungs: the element segment lists only the functions whose address is taken,
  // so binaryen sees a two-entry table and `Directize` resolves both call sites without the
  // release profile's `--closed-world`. `fns` 5 -> 3 is the DCE behind it — a listed function
  // is a use, so the every-function segment was rooting every function in the module.
  // SHOULD MOVE IF: closure calls stop lowering to `call_indirect` (a rep change), or `-O`
  // stops devirtualising them. Either is the 14x coming back.
  {
    bench: "algorithms/lambda-hot",
    axis: "closure call in a hot loop, four spellings",
    // D1999: functypes left the heap-type rec group, so `-O` merges identical signatures
    // into one type; `-O` 351 -> 329 bytes is the type section alone, code and counts unchanged.
    // D3663: `f3` and `f4` are called only directly, so they are lambda-lifted and build no
    // closure; `-O` now melts phases 3 and 4 as `-O3` does — 329 -> 258 bytes, 3 -> 1 fns,
    // 1 -> 0 allocs. #10947: phase 1's `while` unrolls, 258 -> 338 (`-O3` 269 -> 338); its `-O`
    // wall-time price is D17949.
    O: { bytes: 338, fns: 1, allocs: 0, indirect: 0 },
    O3: { bytes: 338, fns: 1, allocs: 0, indirect: 0 },
  },
  // HIGHER-ORDER BUILTINS. `xs.map(f).filter(g)` plus a `reduce`: the one shape where
  // `meta.json` records reaching for the builtin costing VL 2.01x against its own hand-written
  // loop, while Rust and V8 charge 0.86x and 0.79x. Same devirtualisation story as lambda-hot
  // and the same 0 indirect at both rungs, on the idiomatic spelling rather than a synthetic
  // one.
  // SHOULD MOVE IF: the callback stops being devirtualised at `-O`, or the pipeline's
  // intermediate arrays stop melting (`allocs`).
  // `-O` read 946 -> 976 when `std:array` gained `filled`, and only 5 of the 30 was that
  // export: an UNUSED std export cost one functype entry and one funcref table slot, no body,
  // the elem pointing at the trap stub. The narrowed element segment takes that slot back, and
  // with the table down to the callbacks `-O` reaches the shape `-O3` used to need
  // `--closed-world` for — 976 -> 869 bytes, 7 -> 4 fns, 10 -> 8 allocs, 2 -> 0 indirect.
  {
    bench: "algorithms/map-filter-reduce",
    axis: "map/filter/reduce callback pipeline",
    // D1999: functypes left the heap-type rec group, so `-O` merges identical signatures
    // into one type; `-O` 869 -> 809 bytes is the type section alone, code and counts unchanged.
    // 2026-10-06, shared constants (sunpa SP-043): an empty `[]` or `Map()` reads its type's one
    // zero-length backing from a global, and a capture-free lambda its one constant closure,
    // so those sites leave the function bodies: allocs 8 -> 6 at both rungs, bytes 809 -> 790 and 688 -> 697.
    // SP-056: a list index's guard branches to an out-of-line trap rather than a
    // `select` to -1, structure unchanged: `-O` 790 -> 834, `-O3` 697 -> 741 bytes.
    // D3068 (owner ruling A): `.map` and `.filter` test the current length each step, a cut-off
    // index trapping or skipped, structure unchanged: `-O` 834 -> 865, `-O3` 741 -> 770 bytes.
    // `ir_bce`: the IR proves the pipeline's list reads in bounds and drops their guards, structure
    // unchanged and the loop still runs (same output): `-O` 865 -> 817, `-O3` 770 -> 705 bytes.
    O: { bytes: 817, fns: 4, allocs: 6, indirect: 0 },
    O3: { bytes: 705, fns: 1, allocs: 6, indirect: 0 },
  },
  // THE CONTROL FOR THE TWO ABOVE. A four-way dispatch table is genuinely dynamic, so
  // `meta.json` records that `-O3` does NOT help here (1.469s vs 1.331s) — binaryen cannot
  // devirtualise a target it cannot see. `indirect` therefore stays 2 at BOTH rungs, and that
  // is the point of carrying this row: without it, "indirect went to 0" reads as unambiguously
  // good, when on this shape it would mean the optimizer had proved something false.
  // SHOULD MOVE IF: the dispatch lowering changes, or `--closed-world` starts (wrongly)
  // devirtualising a table-driven call.
  {
    bench: "algorithms/dispatch-table",
    axis: "4-way indirect dispatch (registry / interpreter shape)",
    // `-O` allocs 18 -> 22 at the string slice-header change (Stage 2b): this program builds
    // strings, and a string is now a HEADER over a backing — two `*.new` sites where it used
    // to be one. `-O3` is unmoved at 14, so `--closed-world` melts every header the extra
    // sites introduced. `indirect` is the row's real axis and did not move.
    // `fns` 6 -> 5 and the bytes with it when the element segment narrowed to the
    // address-taken functions: one function was reachable only as a table entry. `indirect`
    // stayed 2 at both rungs while lambda-hot and map-filter-reduce went to 0, which is this
    // row discriminating a dynamic target from a devirtualisable one, exactly as intended.
    // D1999: functypes left the heap-type rec group, so `-O` merges identical signatures
    // into one type; `-O` 672 -> 644 bytes is the type section alone, code and counts unchanged.
    // 2026-10-06, shared constants (sunpa SP-043): an empty `[]` or `Map()` reads its type's one
    // zero-length backing from a global, and a capture-free lambda its one constant closure,
    // so those sites leave the function bodies: allocs 22 -> 18 and 14 -> 10, bytes 644 -> 654 and 453 -> 468; `indirect`
    // held at 2.
    O: { bytes: 654, fns: 5, allocs: 18, indirect: 2 },
    O3: { bytes: 468, fns: 5, allocs: 10, indirect: 2 },
  },
  // TAIL CALLS. `meta.json` still carries the `vlDefect` entry from when VL emitted a plain
  // `call` in tail position; the emitter now emits `return_call`, and the same entry measures
  // what that is worth — 1.313s -> 0.638s (2.06x) with byte-identical output, and the depth
  // cap lifting from ~16_210 frames to at least 5_000_000. `tail` is a one-bit pin on that:
  // if it reads 0, this program is 2x slower AND traps at a depth it used to survive.
  // The feature-enable test below is its other half — a `return_call` binaryen refuses to
  // accept is a hard build failure rather than a slow module.
  // SHOULD MOVE IF: the tail-call emitter stops firing on a self-recursive tail call.
  {
    bench: "recursion/tailcall",
    axis: "self tail recursion at depth 5_000",
    O: { bytes: 145, fns: 2, allocs: 0, indirect: 0, tail: 1 },
    O3: { bytes: 144, fns: 2, allocs: 0, indirect: 0, tail: 1 },
  },
  // MUTUAL tail recursion — the case a self-call peephole would miss. Two functions, and the
  // surviving `return_call` count is 1 at both rungs because the optimizer inlines one of the
  // pair into the other; the emitter produces 2 before that.
  // SHOULD MOVE IF: tail-call emission regresses to direct calls across a mutual pair.
  {
    bench: "recursion/mutual",
    axis: "mutual tail recursion",
    O: { bytes: 214, fns: 2, allocs: 0, indirect: 0, tail: 1 },
    O3: { bytes: 206, fns: 2, allocs: 0, indirect: 0, tail: 1 },
  },
  // STRING EQUALITY. `refEq` is `__str_eq__`'s identity fast path, and `meta.json` on
  // `collections/map-string` measures what losing it costs: the same 10M-hit loop reads 497ms
  // with the shortcut and 1042ms without, 2.1x. It is a fast path user code cannot express, so
  // if it stops surviving the optimizer there is no spelling that recovers it.
  // `bytes` is the interesting column here for a different reason: `__str_eq__` carries an 8x
  // unroll (PERF P3), so this row is where an unroll being lost or doubled shows up.
  // SHOULD MOVE IF: `emitStrEqFnCode` changes, the identity fast path is dropped, or the
  // unroll factor moves.
  {
    bench: "strings/str-eq",
    axis: "string == : identity / equal / early-mismatch / late-mismatch",
    // Stage 2b (the string slice header) moved both rungs: allocs 14 -> 16 — two more
    // `struct.new` sites, one per string CONSTRUCTOR in the module (a header now wraps the
    // backing) — and bytes +101/+47 for the header reads the helper does. `refEq` HELD at 1,
    // which is the pin that matters here: `__str_eq__` still short-circuits on identity, now
    // comparing headers rather than element arrays. Two DISTINCT headers over the same
    // backing and range no longer short-circuit and walk instead — a lost optimisation, not
    // a wrong answer, and the pool still gives one header per distinct literal.
    //
    // 2026-09-03, the loop-local accumulator: `main.vl:20-26` builds its keys with
    // `let s = ""` then `s = s + ALPHA.slice(…)` in a loop, which is exactly the shape the
    // accumulator lowering claims, so the per-step `call $__str_concat__` becomes an inline
    // grow-check + `array.copy` + one header. bytes 1600 -> 1650 at `-O` and 1513 -> 1546
    // at `-O3`, with `fns`/`allocs`/`refEq` unchanged — per-instruction weight, and the
    // trade is that the key-building loop stops being O(n^2).
    //
    // 2026-09-23, immutable module consts: `const ALPHA` is now an immutable global, so `-O3`
    // reads its header's fields as constants and drops the header allocation, keeping only
    // the backing array: allocs 16 -> 15, bytes 1546 -> 1532. `-O` keeps the header
    // (bytes 1650 -> 1657).
    // 2026-10-06, shared constants (sunpa SP-043): an empty `[]` or `Map()` reads its type's one
    // zero-length backing from a global, and a capture-free lambda its one constant closure,
    // so those sites leave the function bodies: allocs 16 -> 12 and 15 -> 11, bytes 1657 -> 1645 and 1532 -> 1530; `refEq`
    // held at 1.
    // SP-056: a list index's guard branches to an out-of-line trap rather than a
    // `select` to -1, structure unchanged: `-O` 1645 -> 1717, `-O3` 1530 -> 1602 bytes.
    O: { bytes: 1717, fns: 3, allocs: 12, indirect: 0, refEq: 1 },
    O3: { bytes: 1602, fns: 3, allocs: 11, indirect: 0, refEq: 1 },
  },
  // STRING HASHING + MAP PROBE. 30M lookups over string keys built as distinct objects, so the
  // probe path is a real hash plus a real content compare rather than a pointer check. This is
  // the shape PERF P7 (`__str_hash__`'s 4x unroll, 1.135x) was measured on, and the row that
  // would have caught the filed-vs-shipped split: a hash-helper change moves these bytes.
  // SHOULD MOVE IF: `__str_hash__` or the probe sequence changes, or the key compare loses its
  // `ref.eq` head.
  {
    bench: "collections/map-string",
    axis: "string-keyed map: insert, hit/miss probe, iterate",
    // Stage 2b: allocs 18 -> 22 at `-O` and 19 -> 21 at `-O3` (a header per string
    // construction), bytes +156/+77 (`__str_hash__` and the probe both read the header).
    // `fns` at `-O3` went 3 -> 4: one helper stopped being inlined, because `__str_hash__`
    // grew a hoist prologue. That is the one line of this re-record that is a cost rather
    // than an accounting change, and it is the trade the prologue buys — the hoist takes the
    // header reads OUT of the per-code-point loop.
    //
    // 2026-09-01, the `toString` ruling: the ambient builtin this benchmark used to build
    // its keys with was retired, so `main.vl` now imports `std:fmt` and the module carries
    // that whole module's code. `-O` moves 2037 -> 7769 bytes, fns 4 -> 16, allocs 22 -> 91;
    // `-O3` moves 1926 -> 2147, fns 4 -> 5, allocs 22 -> 46. **The two rungs disagree on
    // purpose and that is the useful part**: VL has no cross-module DCE, so `-O` carries
    // every byte of `std:fmt`, and binaryen's DCE at `-O3` removes almost all of it. Read
    // the `-O3` row as this benchmark's real shape and the `-O` row as the cost of the
    // missing pipeline DCE. The pin still fires exactly on any codegen move — it is an
    // equality test — it just has more of std in it now.
    //
    // 2026-09-03, n-ary concat: `-O` moves allocs 91 -> 95 and bytes 7792 -> 8005 while
    // `-O3` is byte-identical (2147/46). The benchmark's own keys are `"key" + toString(i)`
    // — two operands, untouched — so every moved byte is in the `std:fmt` code `-O` carries
    // and `-O3` drops. A fused chain writes its `array.new_default` + `struct.new` INLINE
    // instead of calling `__str_concat__`, so STATIC alloc sites rise where DYNAMIC
    // allocations fall (n - 1 -> 1 per chain execution): this row counts sites, and the
    // direction it moves is the opposite of the direction the work moves.
    // D1999: functypes left the heap-type rec group, so `-O` merges identical signatures
    // into one type; `-O` 8005 -> 7643 bytes is the type section alone, code and counts unchanged.
    // Both rungs `fns` +1: `main` runs once, so the helper its loop calls stays a function
    // instead of being inlined into it (docs/internals/optimizer-in-vl.md).
    // Allocation sites unchanged; wasmtime and V8 timings unchanged.
    // `-O` fns 17 -> 16: a leaf helper of the `std:fmt` code it carries is inlined now
    // (docs/internals/optimizer-in-vl.md). Allocation sites unchanged.
    // D2290: the probe's wrap-trap (`__map_probe__`/`__map_probe_i32__`) now streams a
    // reason before it, cold-branch `__print_char__` code exactly like `emitNumCastTrapMsg`'s
    // per-site message above — `-O` 7670 -> 7960, `-O3` 2174 -> 2472 bytes, structure unchanged.
    // D2370: a module that never deletes grows no `live` array per map, so both rungs lose that
    // grow site: `allocs` 95 -> 93 and 46 -> 44, `-O` 7960 -> 7889 and `-O3` 2472 -> 2397 bytes.
    // `fns` and `refEq` unchanged.
    // D2625: `std:fmt`'s digit loop prepends, so it takes the site-cached append — one grow
    // site (`array.new_default` + header) and one `ref.eq` frontier test: `allocs` 93 -> 95 and
    // 44 -> 46, `refEq` 1 -> 2, bytes +160 / +240. Key building is 0.15 -> 0.10 s. The probe
    // loop's code is unchanged, yet reads ~1.6x under the default collector: master's garbage
    // forced one copying collection that compacted the keys, the new build's did not. Under
    // `VL_GC=none` (no compaction in either) the whole run is 3.30 -> 3.10 s at 300 passes.
    // D3565: `std:fmt` gained `toFixed`, which `-O` carries unused, and binaryen's `-O` now
    // inlines `std:fmt`'s `bnLen` leaf instead of keeping it: fns 16 -> 15, the rest held.
    // 2026-10-06, shared constants (sunpa SP-043): an empty `[]` or `Map()` reads its type's one
    // zero-length backing from a global, and a capture-free lambda its one constant closure,
    // so those sites leave the function bodies: allocs 95 -> 89 and 46 -> 43, bytes 8049 -> 8259 (8253 before
    // this change) and 2637 -> 2639.
    // SP-056: a list index's guard branches to an out-of-line trap rather than a
    // `select` to -1, structure unchanged: `-O` 8259 -> 8896 bytes.
    // D4784: `std:fmt` renders an integer into one exact-size string, so the per-digit
    // append sites and their `ref.eq` frontier test leave: allocs 89 -> 71 and 43 -> 20,
    // refEq 2 -> 1 at both rungs, bytes 8896 -> 8549 and 2639 -> 2292.
    // `-O` fns 15 -> 16, D3565 undone: `std:fmt`'s `bnLen` is a function again. A plain build
    // stubs the functions no root reaches, so the unreached `bnBitLen` (via `toFixed`/`parseF64`) no longer counts as
    // a caller of it; every caller left is run-once code, one of them in a loop, and `bnLen` has a
    // loop, so the run-once rule keeps it out (docs/internals/optimizer-in-vl.md).
    // Bytes 8549 -> 8333, allocation sites unchanged, `-O3` byte-identical.
    // Union-member instancing: `toString(i)` is called with a known `i32`, so `-O` builds
    // `toString`'s copy at `i32`, whose other arms (`renderF64` among them) are dead: `-O`
    // 8333 -> 2428 bytes, fns 16 -> 6, allocs 71 -> 17. `-O3` already dropped that code.
    // 2026-11-30: `for v in m.values()` walks its copied list (S5.5), one allocation more at
    // both rungs: allocs 17 -> 18 and 16 -> 17, bytes 2428 -> 2569 and 2262 -> 2394.
    // std intrinsic wrappers (#12169): `std:fmt`'s two scratch buffers come from `std:bytes`'
    // `zeroBytes`, called twice at module start, so `-O` keeps it as a function and its
    // negative-length trap message is a global: fns 6 -> 7, allocs 18 -> 20, 2569 -> 2856 bytes.
    // All at start-up; the loops are unchanged.
    O: { bytes: 2856, fns: 7, allocs: 20, indirect: 0, refEq: 1 },
    // At `-O3` the copy's dead arms take their boxes with them: allocs 20 -> 16, 2292 -> 2262.
    // 2026-12-05, `-O3` flexible inline size 40 (docs/internals/opt-profile-design.md): one helper is inlined into its
    // two callers, so fns 6 -> 5 and its two allocation SITES are copied, allocs 17 -> 19. The
    // dynamic allocations are unchanged (1,200,096 objects, 20,044,004 bytes) and fuel falls 0.41%.
    // std intrinsic wrappers (#12169): `-O3` keeps `zeroBytes` too, called only from
    // `__start__`: fns 5 -> 6, allocs 19 -> 20, 2394 -> 2661 bytes.
    O3: { bytes: 2661, fns: 6, allocs: 20, indirect: 0, refEq: 1 },
  },
  // MAP PROBE WITHOUT THE STRING COST. i32 keys, so this isolates the bucket walk and the
  // `?? -1` sentinel path from hashing and content compare — the two rows differ by exactly
  // the string work, which is what makes either one attributable.
  // SHOULD MOVE IF: the map probe sequence or the map struct access path changes.
  {
    bench: "collections/map-i32",
    axis: "i32-keyed map: insert, hit/miss probe, iterate",
    // Both rungs `fns` 2 -> 3: the probe helper `main`'s loop calls stays a function, because
    // `main` runs once (docs/internals/optimizer-in-vl.md).
    // Allocation sites unchanged; wasmtime and V8 timings unchanged.
    // D2290: the probe's wrap-trap now streams a reason (see `collections/map-string` above)
    // — `-O` 1215 -> 1509, `-O3` 1131 -> 1429 bytes, structure unchanged.
    // D2370: the pair index — the probe reads the index alone and no `live`/`hashes` grow is
    // emitted, `allocs` 13 -> 9 at both rungs, `-O` 1509 -> 1367, `-O3` 1429 -> 1283 bytes.
    // 2026-10-06, shared constants (sunpa SP-043): an empty `[]` or `Map()` reads its type's one
    // zero-length backing from a global, and a capture-free lambda its one constant closure,
    // so those sites leave the function bodies: allocs 9 -> 7 at both rungs, bytes 1367 -> 1372 and 1283 -> 1288.
    // 2026-11-30: `for v in m.values()` walks its copied list (S5.5): allocs 7 -> 8 at both
    // rungs, bytes 1372 -> 1515 and 1288 -> 1430.
    O: { bytes: 1515, fns: 3, allocs: 8, indirect: 0 },
    O3: { bytes: 1430, fns: 3, allocs: 8, indirect: 0 },
  },
  // MIXED MAP + STRING, the realistic one: tokenize by code-point scan and slice, then a
  // read-modify-write upsert. `meta.json` decomposes VL's cost as ~64% map upsert and ~21%
  // slice, so this row moves for a change to either. It is the only string row where `refEq`
  // survives alongside a live `fns: 5` — the helpers are all genuinely reachable.
  // SHOULD MOVE IF: `slice`, the code-point scan, or the two-probe upsert changes.
  {
    bench: "collections/word-freq",
    axis: "tokenize + word-frequency upsert (map + string)",
    // Stage 2b: allocs 25 -> 30 at both rungs. Note what did NOT happen — `meta.json`
    // attributes ~21% of this benchmark to `slice`, and `slice` is now allocation-free at the
    // ELEMENT level (a header, no `array.new_default` and no `array.copy`). The site COUNT
    // still rose because a header is a `struct.new` the counter sees; what fell is the bytes
    // copied per slice, which this table cannot see and `bench/run.sh` can.
    //
    // 2026-09-01, the `toString` ruling: `main.vl` builds its vocabulary with `toString`,
    // which is `std:fmt`'s export now rather than an ambient builtin, so the module carries
    // `std:fmt`. `-O` 2662 -> 3383 bytes, fns 5 -> 6, allocs 30 -> 51; `-O3` 2595 -> 2890,
    // fns 5 (held), allocs 30 -> 50. See `collections/map-string` above for why the two
    // rungs move by different amounts.
    //
    // 2026-09-02, the numeric-`as` ruling (D1041): `main.vl`'s `(seed % (v as! i64)) as! i32`
    // is an `i64 -> i32` cast, which is now EXACT-OR-FAIL rather than a silent wrap — so the
    // site carries a range test and a source-located trap message (the message is per-site
    // `__print_char__` code in the cold branch; see `emitNumCastTrapMsg`). `-O` 3383 -> 3617,
    // `-O3` 2890 -> 3099, structure unchanged at both rungs. One cast site, ~230 bytes.
    // D1999: functypes left the heap-type rec group, so `-O` merges identical signatures
    // into one type; `-O` 3617 -> 3215 bytes is the type section alone, code and counts unchanged.
    // Run-once `main` keeps the hot callees of its loops as functions
    // (docs/internals/optimizer-in-vl.md). `-O3` fns 5 -> 6, allocs 50 -> 52. `-O` moves
    // further, 3215 -> 8568 bytes, fns 6 -> 17, allocs 51 -> 101: `toString` is no longer
    // inlined into `main`, so open-world `-O` keeps the `std:fmt` code that came with it.
    // Timed with the old and new modules interleaved, wasmtime and V8 are unchanged (±5%).
    // `-O` fns 17 -> 16, the same leaf of `std:fmt` as on `collections/map-string`
    // (docs/internals/optimizer-in-vl.md). Allocation sites unchanged.
    // D2290: the map upsert's probe wrap-trap now streams a reason (see `collections/map-string`
    // above) — `-O3` 3140 -> 3383 bytes, structure unchanged; `-O` stayed within band.
    // D2370: no `live` grow in a module that never deletes (the i32-keyed map also drops its
    // `hashes`): `allocs` 101 -> 98 and 52 -> 49, `-O` 8568 -> 8702, `-O3` 3383 -> 3278 bytes.
    // D2625: the document builder's `doc = doc + …` is declared twice under one name, so the
    // binding proof declined it; both appends now take the site-cached lowering, and
    // `std:fmt`'s digit loop a third: `allocs` 98 -> 104 and 49 -> 54, `refEq` 1 -> 4, bytes
    // +477 / +467. Timed interleaved, 0.77 -> 0.80 s (unchanged within the box's noise).
    // D3565: `-O` fns 16 -> 15, the same `bnLen` inlining as on `collections/map-string`.
    // 2026-10-06, shared constants (sunpa SP-043): an empty `[]` or `Map()` reads its type's one
    // zero-length backing from a global, and a capture-free lambda its one constant closure,
    // so those sites leave the function bodies: allocs 104 -> 98 and 54 -> 51, bytes 9179 -> 9388 (9382 before
    // this change) and 3745 -> 3746.
    // SP-056: an `as!` reason is one call of the shared `__as_fail__` helper, which `-O` keeps as
    // a function: fns 15 -> 16, bytes within band. Cold path only.
    // SP-056: a list index's guard branches to an out-of-line trap rather than a
    // `select` to -1, structure unchanged: `-O` 9388 -> 9954, `-O3` 3746 -> 3861 bytes.
    // D4784: the same `std:fmt` integer renderer as on `collections/map-string`: allocs
    // 98 -> 82 and 51 -> 30, refEq 4 -> 3, `-O3` fns 6 -> 5, bytes 9954 -> 9630 and 3861 -> 3562.
    // `-O` fns 16 -> 17, the same `bnLen` as on `collections/map-string` once the plain build
    // stubs the unreached `bnBitLen`. Bytes 9630 -> 9506, the rest held.
    // The string accumulator keys its rows by declaration, so the document builder's `doc`
    // no longer collides with the tokenizer's `const doc` and both appends accumulate. The two
    // `ref.eq`s that leave are D2625's site-cache guards in `main` (`backing == cached`), not
    // `__str_eq__`'s: the map probe keeps its one. `refEq` 3 -> 1 at both rungs, bytes
    // 9356 -> 9270 and 3554 -> 3452. Timed interleaved: -O 0.726 -> 0.701 s, -O3 0.716 -> 0.720 s (medians).
    // Union-member instancing, as `collections/map-string` above: `-O` 9270 -> 3588 bytes,
    // fns 17 -> 6, allocs 82 -> 30.
    // std intrinsic wrappers, as `collections/map-string` above: fns 6 -> 7, allocs 30 -> 32,
    // 3588 -> 3926 bytes, all at start-up.
    O: { bytes: 3926, fns: 7, allocs: 32, indirect: 0, refEq: 1 },
    // At `-O3`: allocs 30 -> 28, 3452 -> 3434 bytes, and fns 5 -> 6, the `toString` copy
    // binaryen keeps as a function. Timed at `-O3`, min of 7: 835/885 -> 866/888 ms, noise.
    // std intrinsic wrappers: `zeroBytes` kept, from `__start__` only: fns 6 -> 7, allocs
    // 28 -> 29, 3434 -> 3706 bytes.
    O3: { bytes: 3706, fns: 7, allocs: 29, indirect: 0, refEq: 1 },
  },
  // ARRAY ELEMENT WRITE + READ, 400M of each, with the allocation hoisted out of the steady
  // state by construction. `fns: 1` is the load-bearing pin: every element accessor has been
  // inlined into the one loop, so a rise here means an element access became a call.
  // `allocs: 2` is the array plus its wrapper, both outside the loop.
  // SHOULD MOVE IF: the bounds-check sequence changes, or an accessor stops inlining.
  {
    bench: "arrays/fill-sum",
    axis: "hot-loop i32 array element write + read; per-access bounds check",
    // SP-056: a list index's guard branches to an out-of-line trap rather than a
    // `select` to -1, structure unchanged: `-O` 318 -> 346, `-O3` 298 -> 323 bytes.
    // A counted fill (`irBce`) proves `n <= a.length`, so both loops' guards go: `-O` 346 -> 314,
    // `-O3` 323 -> 291 bytes.
    O: { bytes: 314, fns: 1, allocs: 2, indirect: 0 },
    O3: { bytes: 291, fns: 1, allocs: 2, indirect: 0 },
  },
  // ARRAY READ IN A BRANCHY LOOP. The bench twin of `opt-loop/binsearch-probe`, which pins the
  // loop SHAPE; this pins the code SIZE of the same kernel, and the two are complementary —
  // the shape pin is blind to per-iteration work, and bytes are blind to a rotated back-edge.
  // SHOULD MOVE IF: the index guard changes, or the list-header hoist (PERF P5) regresses.
  {
    bench: "arrays/binsearch",
    axis: "binary search over a sorted i32 array",
    //
    // 2026-09-02, the numeric-`as` ruling (D1041): the SETUP loop's
    // `(seed % (3 * n as! i64)) as! i32` is exact-or-fail now, so it carries a range test and
    // a source-located trap message. `-O` 381 -> 607, `-O3` 346 -> 558, structure unchanged.
    // This is the row where that cost is most visible — the kernel is 381 bytes, so ONE cast
    // site is +59% — and it is visible because the module is tiny, not because the loop got
    // slower: the added code is a cold branch outside the search loop.
    //
    // Both rungs fns 1 -> 2, allocs 2 -> 3: the search function, called from `main`'s loop, is
    // no longer inlined into `main`, which runs once
    // (docs/internals/optimizer-in-vl.md). Timed at `-O3`: V8 1.70 -> 1.42 s, wasmtime 2.27 -> 2.05 s.
    //
    // SP-056: the two setup casts' reasons are calls of the shared `__as_fail__` helper, a
    // function of its own at both rungs (fns 2 -> 3). In a module this small the helper's body
    // outweighs the two per-character reasons it replaces: `-O` 694 -> 778, `-O3` 648 -> 757.
    O: { bytes: 778, fns: 3, allocs: 3, indirect: 0 },
    O3: { bytes: 757, fns: 3, allocs: 3, indirect: 0 },
  },
  // A KNOWN-SIZE LIST BUILT BY `push` (sunpa SP-036, D3623). The 16 pushes sit in a constant
  // 4x4 nest, so the list is reserved at 16 and each push appends through two locals while
  // under it; with the push inline the 4-trip loop unrolls, which is the +900 bytes. `allocs`
  // 7 -> 10 is the growing append's cold `array.new_default`, kept in each unrolled copy.
  // Master was 876 / 840 bytes and 7 allocs: no reserve, three growths per product.
  // SHOULD MOVE IF: the reserve or the region's append stops firing, or a push stops unrolling.
  // SP-056: the closing `trunc(…) as! i64` tests its range and names its failure through the
  // `__as_fail__` helper, inlined into its one caller (it was a bare `i64.trunc_f64_s`, with no
  // reason): `-O` 1787 -> 2090, `-O3` 1721 -> 2024 bytes, a cold branch after the loops.
  {
    bench: "arrays/push-known-size",
    axis: "building a list of compile-time-known size with push",
    // SP-056: a list index's guard branches to an out-of-line trap rather than a
    // `select` to -1, structure unchanged: `-O` 2090 -> 2401, `-O3` 2024 -> 2335 bytes.
    // D4782: the trap branch ends in `unreachable`, so `-O` drops each repeated check of one
    // index and shares one trap block: `-O` 2401 -> 2100, `-O3` 2335 -> 2034 bytes.
    O: { bytes: 2100, fns: 2, allocs: 10, indirect: 0 },
    O3: { bytes: 2034, fns: 2, allocs: 10, indirect: 0 },
  },
  // STRUCT FIELD THROUGH AN ARRAY (array-of-structs). The `P[]` is flattened (D3681): four
  // i32s per element in one array, so setup allocates no `P` (`allocs` 3 -> 2: the list and
  // its backing) and the scan reads two fields with two `array.get`s, no pointer chase. The
  // +107 / +120 bytes are the index clamp and the scaled lengths. Timed at `-O3`, 10^6
  // elements x 500 rounds: V8 0.93 -> 0.62 s, wasmtime 1.51 -> 1.26 s.
  // SHOULD MOVE IF: the flattening stops firing, or a struct starts being copied per access.
  {
    bench: "arrays/struct-aos",
    axis: "array-of-structs field scan",
    // SP-056: a list index's guard branches to an out-of-line trap rather than a
    // `select` to -1, structure unchanged: `-O` 452 -> 473, `-O3` 407 -> 428 bytes.
    // The unused string types are no longer emitted: `-O` 473 -> 455.
    // A whole-element read held in a local reads only the lanes of the fields the local is
    // read for, so the scan leaves no dropped `array.get` of `y` or `w`: `-O` 455 -> 436,
    // `-O3` 436 -> 417 bytes.
    // A counted fill (`irBce`) proves the scan's index, so its guard goes: `-O` 436 -> 406,
    // `-O3` 417 -> 387 bytes.
    O: { bytes: 406, fns: 1, allocs: 2, indirect: 0 },
    O3: { bytes: 387, fns: 1, allocs: 2, indirect: 0 },
  },
  // THE TIGHT SCALAR LOOP — `LOOP_TABLE`'s `scalar-accum-3` is this kernel, and it is the 2.43x
  // loop-rotation row. At 203 bytes with a single loop and no allocation, this is the ONE row
  // where the byte band is fine-grained enough to notice work added per iteration: 16 bytes of
  // slack against a loop body of a few dozen. Everywhere else that sensitivity is honestly
  // absent, which is why it is claimed only here.
  // SHOULD MOVE IF: scalar arithmetic lowering or width conversion changes. #10947: the loop's
  // `while` unrolls, four copies plus the rolled rest, 208 -> 396 (`-O3` 203 -> 396).
  {
    bench: "arith/mixed-width",
    axis: "mixed i32/i64/f64 accumulators in one tight loop",
    O: { bytes: 396, fns: 1, allocs: 0, indirect: 0 },
    O3: { bytes: 396, fns: 1, allocs: 0, indirect: 0 },
  },
];

// THE BENCHMARK SHAPE GATE. One test per `bench/<cat>/<name>`, grading the two optimizer
// rungs against `SHAPE_TABLE`. Nothing is timed and nothing is run; see the table's header
// for what that buys and what it gives up.
export const shapeOf = (wat: string, bytes: number, want: ShapePins): ShapePins => {
  const got: ShapePins = {
    bytes,
    fns: funcCount(wat),
    allocs: allocSites(wat),
    indirect: countOf(wat, /\bcall_indirect\b/g),
  };
  // The optional counters are read only when the row pins them, so an unpinned metric
  // cannot show up in a diff as `undefined` vs a number.
  if (want.tail !== undefined) got.tail = countOf(wat, /\breturn_call\b/g);
  if (want.refEq !== undefined) got.refEq = countOf(wat, /\bref\.eq\b/g);
  return got;
};

// Bytes are graded within a band and everything else exactly, so the exact compare drops
// them. Object rest keeps declaration order, and `shapeOf` builds `got` in the same order
// the table literals are written, so the two JSON strings are comparable.
export const exact = ({ bytes: _bytes, ...rest }: ShapePins) => rest;

// The same representative @run spread the `-O` suite uses, so the two rungs are
// compared on identical ground.
export const CASES_LIST = [
  "arith/ops.vl",
  "objects/struct.vl",
  "strings/basics.vl",
  "loops/while-sum.vl",
  "tostring/numbers.vl",
  "maps/basics.vl",
];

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

// Loop shape out of a `--wat` dump: (loops, rotated, maxCarried). Each `(loop` is
// taken to its balanced close so the counts are per loop rather than per module,
// and quoted strings are skipped so a name containing a paren cannot desync the
// scan.
export const loopShapes = (wat: string): [number, number, number] => {
  let loops = 0, rotated = 0, carried = 0;
  for (let i = 0; i < wat.length; i++) {
    if (!wat.startsWith("(loop", i)) continue;
    let depth = 0, end = i;
    for (let j = i; j < wat.length; j++) {
      const c = wat[j];
      if (c === '"') {
        const q = wat.indexOf('"', j + 1);
        if (q < 0) break;
        j = q;
        continue;
      }
      if (c === "(") depth++;
      else if (c === ")") {
        depth--;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    const body = wat.slice(i, end + 1);
    loops++;
    // ROTATED: the loop's single child is an `if` — binaryen's rewrite of the
    // top-tested `br_if`-out form VL emits.
    if (/^\s*\(if[\s(]/.test(body.replace(/^\(loop(\s+\$[^\s()]+)?/, ""))) rotated++;
    const written = new Set(
      (body.match(/\(local\.set\s+\$[^\s()]+/g) ?? []).map((s) => s.trim()),
    );
    if (written.size > carried) carried = written.size;
  }
  return [loops, rotated, carried];
};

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
  const shape = loopShapes(wat);
  const r = await vl(["run", out]);
  if (r.code !== 0) {
    throw new Error(`vl run exited ${r.code}: ${r.err.trim().split("\n")[0]}`);
  }
  return { sites, shape, out: r.out.length ? r.out.replace(/\n$/, "").split("\n") : [] };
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
