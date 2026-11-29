# Retiring `SRangeLoop` and `SForIn`: scope, 2026-11-29

Lane COV-START, unit briefed by the coordinator: measure and design the I8 change that lowers range
and for-in loops as native `SLoop`s, with the unrolled copies as real `v + k` temps. That change
retires `rangeProvenIndex` and leaves `ir_bce` as the one proof site. No build: this note is the
scope and a recommendation for the coordinator to rule on.

## 1. Population

The instrument is a scratch compiler, never refreshed into a seed, that banks one row per
`SRangeLoop` and `SForIn` in each claimed function and one row per `forRangeStmt` arm decision. It
was run over the 10,024-program corpus list from the checkout root. Plain and `-O` rows agree in all
588 programs measured at both rungs, so the remaining programs were measured plain only: both rungs
build the same IR, and `-O` passes run later.

| programs that build | count | top originating grids |
|---|--:|---|
| any `SRangeLoop` | 41 | `tests/cases/loops` 11, `traps` 5, `closures` 3, `intrinsics` 3 |
| — partial (4x main loop) | 33 | `loops` 10, `traps` 4, `intrinsics` 3, `functions` 2 |
| — rolled through legacy's helpers (wrap exit, dynamic step) | 12 | `loops` 5, `closures` 2, `bench/algorithms` 1 |
| any `SForIn` | 994 | `closures` 228, `unions` 108, `generics` 103, `maps` 66 |
| — list walk | 948 | `closures` 223, `unions` 104, `generics` 103, `lists` 50 |
| — map walk | 80 | `maps` 49, `unions` 10, `closures` 7, `bench/collections` 3 |
| either | 1,018 of 10,024 | |

Range-loop arm decisions, counted in programs (one program can hold several arms):

| arm | programs |
|---|--:|
| rolled | 110 |
| unrolled (full) | 54, plus 19 hoisted |
| partial, wrap exit | 20 |
| rolled, proven | 13 |
| rolled, wrap exit | 12 |
| partial | 11 |
| partial, proven | 10 |
| partial, hoisted | 7 |
| rolled, hoisted | 4 |
| rolled, dynamic step | 4 |

**The I8 holdouts:** none. `scripts/ir-i8-census/holdouts/` holds only its README, so no holdout
involves either node.

Rolled and fully unrolled range loops are already native in the IR: a `SBlock`/`SLoop`, and a block
of copies that each read a constant. Only the partial arm, plus the rolled arm's wrap exit and
dynamic step, go through `SRangeLoop`. Every list and map walk goes through `SForIn`.

## 2. The native form

**The partial range loop as IR.** `d` is `PARTIAL_UNROLL_COPIES - 1` (one less for `to`):

```
lim = bound - d          // constant-folded; the INT_MIN select only for a bound that can be negative
block brk {
  block mainOut { loop main {
    if !(v < lim) { br mainOut }
    u = v
    copy k (k = 0..3): the body, its reads of v replaced by temp t_k = u + k,
                       each copy in its own continue block when the body continues
    v = u + 4
    br main
  } }
  the rolled loop the builder already writes (v < bound; v = v + 1)
}
```

The copies' reads are real temps, so nothing reads `v` through an emit-time side table.

- **Wrap exit:** a rolled `SLoop` whose step is preceded by `if v == bound { br brk }`.
- **Dynamic step:** a rolled `SLoop` whose test is a select over `step > 0` of `v < b` and `v > b`.

Both are plain `SIf` and `RPrimOp` nodes, and neither needs a legacy helper.

**The list walk as IR:** `n = len(xs); i = 0; loop { if !(i < n) break; x = xs[i]; body; i = i + 1 }`.
Its copies read `xs[i + k]` the same way. Map walks (80 programs) and list-union walks (`xfLu`)
need a native key or arm read first. They stay `SForIn` for a later step.

**Where it goes.** The builder writes every loop rolled. Partial unroll becomes an IR pass,
`ir_unroll.vl`, run at every rung:

- it copies the rolled body with ir_inline's existing body copier (`IlCopy`, `copyRhs`);
- it rewrites each copy's reads of the loop variable to `u + k`.

The cheap-body test (`partialUnrollCost`) moves to the IR, as a node count over the copied body.
Unrolling as a pass keeps the AST plan out of the builder, and leaves one unroller for range loops
and walks alike.

**What it deletes.**

- *With the IR change alone:*
  - `SRangeLoop` and its arms in `ir`, `ir_dce`, `ir_defuse`, `ir_inline`, `ir_verify`, `ir_bce`
    and `lint`;
  - `ir_lower.vl`'s `rangeLoop`, and its `urLocalRead` and `urSlotUnrolled` reads (`plainVarLocal`);
  - `ir_build.vl`'s `forRangeHelperLoop`;
  - the IR's call of `rangeProofOpen` (`ir_lower_ref.vl:641`) and its `rangeProvenIndex` read in
    `emitListIdxGuardHoisted`;
  - for list walks, `forIn` and `walkFrames` in `ir_lower.vl`.
- *Not with it:* `urSlot`, `urBase`, `urVal`, `rangePartial*Open`/`Close` and `rangeProvenIndex`
  itself. Legacy's emitter still writes the range loops of the functions the IR does not claim, so
  these go when legacy's emitter goes.

## 3. Cost: is partial unroll a win?

The A/B compares two scratch compilers built from one tree. In the no-unroll one, the partial
range arm and the for-in copies (`rangePartialUnrollOk`, `forInCopiesOf`) are switched off. Builds
are `-O`, and my own background load was paused during each timing.

- **V8** (`bench/vs-rust/bench.ts --reps 15 --no-rustc`, ns per unit, two interleaved runs each):
  `array` 0.71 / 0.74 unrolled, against 0.83 / 0.77 rolled, about 10%. The other five kernels are
  inside the noise. The kernel module is 4,399 bytes against 3,830.
- **wasmtime** (`vl run`, best of 5, ms, two interleaved runs each), on the `array` kernel's two
  shapes over 1M `i32`s × 200 passes:

| shape | unrolled | rolled |
|---|--:|--:|
| `for i in 0 until xs.length { s = s + xs[i] * (r + 1) }` | 197 / 224 | 344 / 311 |
| `for x in xs { s = s + x * (r + 1) }` | 237 / 211 | 303 / 344 |

Unroll is a measured win today: 1.4–1.7x natively on a range sum, 1.3–1.4x on a walk, and about
10% in V8. So the native form must unroll. The smaller change, where native loops stay rolled,
would give that win back.

## 4. Bounds checks

- **The rolled loop**, and the partial loop's rolled tail, read `xs[v]` under `v < bv` with
  `bv = len(xs)` set before the loop. That is exactly #10900's captured-bound rule, pinned by
  `bound-proven`, so it needs no new rule.
- **The main loop's copies are not covered.** Their index is `u + k` under `u < len(xs) - d` with
  `0 <= k <= d`. That needs one new fact: a list, an index, and a slack `d`. The head yields it, and
  it proves an index temp `u + k` for `0 <= k <= d`. `countsUp` must also accept the step
  `v = u + 4` where `u = v`. The list walk's copies need the same rule.
- **Plain builds.** `ir_bce` runs under `-O` only, while legacy's range proof also serves plain
  builds: up to 23 programs hold a `proven` arm (13 rolled, 10 partial; one program may hold both). Retiring `rangeProvenIndex` from the IR therefore means
  running `ir_bce` at every rung. Its cost is one walk per claimed function, to be measured as claim
  fuel in the PR. Otherwise plain builds keep a guard on every proven range loop.

A spot check: a range loop and a `while` loop over a list, each calling a recursive (not inlined)
function in the body. Legacy's plain range proof keeps the guard there too, because the call ends
its hoist row. So on that shape legacy proves no more than `ir_bce`'s call kill.

## 5. Recommendation

Do it in two PRs, each graded on the corpus's `runs`, the BCE pins, a guard census against master,
and `bench/vs-rust` plus the two sum shapes above. The bar is no unroll win lost.

1. **Range loops.**
   - The builder writes every range loop rolled, wrap exit and dynamic step included.
   - `ir_unroll.vl` writes the partial copies with `u + k` temps, at every rung.
   - `ir_bce` gains the slack fact and runs at every rung.
   - `SRangeLoop`, `forRangeHelperLoop`, `rangeLoop` and the IR's reads of `rangeProofOpen`,
     `rangeProvenIndex` and `urLocalRead` are deleted.
   - Reach: 41 programs.
2. **List walks.**
   - Native `SLoop` walks, unrolled by the same pass and proven by the same fact.
   - `SForIn` keeps only map and list-union walks until their native reads land.
   - Reach: 948 programs.

Two rulings are wanted first:

- `ir_bce` at every rung, since it is the plain-build proof once legacy's is gone;
- whether `ir_unroll` may change plain bytes. It will, behind the behaviour and cost gates; byte
  identity is not a gate.
