## `std:math`

Slice 1 of `docs/internals/std-math-design.md` — `hypot`, `atan2` and `PI` at both widths,
the module's first landing. The design's §C determinism contract is the spine: every op is
pure VL over the opcode intrinsics (`sqrt`, `abs`) and `+ - * /`, no host `Math` call, so the
only cross-host variance is IEEE-754 itself.

- **Superseded (sunpa SP-013, 2026-10-03).** Slice 1's `atan2` was a degree-8 minimax
  polynomial in `r*r` on the first octant, good to 1.36e-8 (f64) / 2.58e-7 (f32) absolute,
  that dropped the sign of a zero `y`; its `hypot` was the naive `sqrt(x*x + y*y)`, which
  overflows past ~1.3e154 (f64) / ~1.8e19 (f32). Both were replaced by the 1-ulp versions
  described under SP-013 below, which CHANGED THESE EXPORTS' VALUES: `atan2(0.3, 0.7)` was
  `0.4048917884765582` and is `0.40489178628508343`, `atan2(0.0, -0.0)` was `0` and is
  `PI`, `atan2(-0.0, -1.0)` was `PI` and is `-PI` (so the documented range went from
  `(-PI, PI]` to `[-PI, PI]`), and `hypot(1e200, 1e200)` was infinity and is
  `1.414213562373095e200`.
  `tests/cases/math/atan2-quadrants.vl` and `hypot.vl` still hold; their bound-style
  assertions are within the new contract.

### `sin`/`cos` (D3476, sunpa SP-002)

- **Reduction.** `reducePio2` returns `q mod 4` and leaves `x - q·π/2` in `[-π/4, π/4]` as the
  unevaluated sum `redHi + redLo` (two private module globals, written then read straight
  back by the caller; no result depends on an earlier call). Below `2^20·π/2` (≈1.647e6) it
  is Cody–Waite with π/2 in three 33-bit parts plus tails, the second and third rounds run
  only when the first cancelled more than 16 / 49 bits (fdlibm's shape; relative error of the
  reduced argument ≤ 2^-70 over 200k probes). Above it is an integer Payne–Hanek: the
  53-bit significand times a 192-bit window of 2/π taken from a 21-word table (one word of
  leading zeros, so the window may start before the binary point), product kept mod 2^192
  in 32-bit columns of i64, top two bits the quadrant, the 190 below the fraction, rounded
  to nearest, normalised with `clz`, turned into a double-double, and multiplied by π/2 in
  double-double (Dekker). Accurate to ~2^-100 relative for every finite double, including
  `6381956970095103·2^797`, the double closest to a multiple of π/2.
- **Kernels.** Degree-6-in-`x²` minimax polynomials for `sin` (relative error 2^-57.1) and
  `cos` (2^-62.1) on `[0, (π/4)²]`, from a Remez exchange in mpmath
  (`scripts/std-math/trig-remez.py sin64|cos64`, deleted once the coefficients were frozen in
  std:math), fed through fdlibm's tail-carrying kernel
  shapes so `redLo` is honoured. The f32 pair uses degree-4 kernels (2^-36.8 / 2^-33.1,
  `sin32|cos32`) evaluated in f64 on `redHi` alone, then one f64→f32 rounding.
- **The f32 pair evaluates in f64, a deliberate departure from std-math-design §C.4.** That
  clause rules out "compute in f64, cast down" because a cast-down function differs from one
  that rounds like the caller's f32 pipeline. For sin/cos there is no f32 pipeline to match
  (WGSL's `sin` is driver-defined, and sunsuz's peer confirmed no shader twin), while f32
  Cody–Waite cannot reach large arguments at all and f32 Horner would cost accuracy. The
  result is one rounding from a value good to ~2^-33, which is within 0.5014 f32 ulp, and
  wasm runs f64 arithmetic at f32 speed. The signature is f32 in and out, so no caller
  widens; what §C.4 protects (determinism, a published bound) holds.
- **Special values.** `|x| < 2^-26` (f64) / `2^-12` (f32) returns `x` from sin (this keeps
  `-0.0` and subnormals exact) and `1` from cos. NaN and ±∞ return the constant quiet NaN
  `0x7FF8000000000000` / `0x7FC00000` rather than `x - x`, because a NaN produced by
  arithmetic has an engine-chosen sign bit in wasm, and the contract is bits.
- **Exact-constant trap.** Under the exact-constant ruling a `const` initialised from other
  literal-valued consts is computed exactly, so Veltkamp's split written as
  `const c = 134217729.0 * P1; const hi = c - (c - P1)` folds to `hi = P1, lo = 0` and the
  double-double product silently loses its low half (it cost 0.7 ulp in the Payne–Hanek
  range before it was caught). The split halves of π/2 are therefore literals. Any rounding
  trick on constants in this module must be precomputed the same way.
- **Measured** (`scripts/std-math/trig-check.vl`, 2.88M points: 1M uniform in `[-1e6, 1e6]`
  at each width, 200k random bit patterns, near-multiples of π/2 for `k ≤ 20000` and random
  `k < 2^50` with their ±1-ulp neighbours, and specials; graded by mpmath, since ported to
  `trig-grade.vl`, which reproduces that grading byte for byte). Max error:
  `sin` 0.772 ulp, `cos` 0.761 ulp, `sin`/`cos` at f32 0.5014 ulp, against a published
  bound of 1 ulp. `scripts/std-math/trig-f32-exhaustive.vl` (removed in #11801; in git history) runs all 2,139,095,040
  non-negative finite f32 against the f64 pair (~150 s at `-O3`): worst 0.50148 ulp for both,
  and 396,590 (`sin` at f32) / 408,475 (`cos` at f32) results, ~0.02%, are not the correctly rounded
  f32, so the f32 bound is exhaustive rather than sampled.
- **Determinism.** The grid's transcript is byte-identical between wasmtime (`vl run`) and
  V8 (Deno), at `-O0` and at `-O3`, on every result bit; `trig-check.vl` fails otherwise.
  The fixtures pin exact values, so the corpus oracle (V8) and the native suites (wasmtime)
  each re-check them.
- **Cost.** One call, measured inside wasm at load ~20: 2.8 ns for `|x| ≤ 0.3`, 5.5–6 ns for
  `|x| ≤ 5000` under wasmtime and 7.9–9 ns under V8, against 17.6–18.4 ns for a JS loop over
  V8's `Math.sin`/`Math.cos`. The Payne–Hanek path is only taken above ≈1.6e6.
- **No `sinCosF64` (std-api-review, 2026-10-02: do not add).** Both values share one
  reduction, so a fused export would save ~2 ns of ~6, and nothing below π/4 where there is
  no reduction. It needs a two-value return: VL has no tuples, and a `{ sin, cos }` record
  return would make that record type permanent surface and lean on a multi-value lowering
  not yet verified as shipped. No consumer asked. Deferred until one measures the cost of
  the second reduction.
- **`redHi`/`redLo` assume per-instance module globals.** Each write is read back at once by
  the same call, so no result depends on an earlier call; a future threading model that
  SHARED module globals across instances would make this a race, and `reducePio2` would
  then need a real two-value return.

### `exp`/`log`/`pow` (sunpa SP-005)

- **What admits them.** sunpa's world generator calls `exp` in about twenty places and `pow`
  once, and carried its own `exp`/`ln`/`pow` in `src/worldgen/noise.vl`; the design's §E
  table already named `exp` and `pow`. `log` is exported rather than kept private (design §H
  O2 recommended private) because sunpa asked for it by name and `pow` needs it anyway, so
  the extra surface is one name over code that has to exist. `log2`, `log10`, `exp2`,
  `expm1` and `log1p` are not exported: nobody asked, and the header says so.
- **`exp`.** `x = k·ln2/32 + r`, `|r| ≤ ln2/64`, with `k·ln2/32` split so the high product
  is exact for every `|k| < 2^16`. `e^r - 1 = r + r²·Q(r)`, Q a degree-4 minimax fit (2^-63
  absolute). `2^(j/32)` comes from a 32-entry double-double table, so the result is
  `T_hi + (T_lo + T_hi·(e^r - 1))` with one rounding of note, then scaled by `2^(k>>5)`. A
  subnormal result adds 1 before the final rounding, so that rounding lands on the subnormal
  grid instead of rounding twice; `2^1024` is reached as `2^1023·2`.
- **`log`.** `x = 2^k·z`, `z ∈ [0.7109375, 1.421875)`, split into 32 buckets by z's top
  significand bits, bucket 18 centred on 1.0. Each bucket stores `1/c` rounded to 21
  significant bits, so `z·(1/c) - 1` is EXACT as `(zh·ic - 1) + zl·ic` with z split at 32
  bits: no FMA, no Dekker. `|r| ≤ 2^-6`; `log1p(r) = r - r²/2 + r³·P(r)`, P a degree-7
  minimax fit (2^-71 relative to r), with `r²/2` kept exact through a 21-bit split and every
  two-sum error carried. The result is a double-double good to ~2^-68 relative, written to
  the module globals `lgHi`/`lgLo` (the `redHi`/`redLo` pattern: written, then read straight
  back by the same call). Bucket 18 has `1/c = 1` and `-ln c = 0`, so `log` stays relative
  near `x = 1` where the result is tiny.
- **`pow`.** `y·(lgHi + lgLo)` as a double-double (Dekker's product), then `exp` of it with
  the low part folded into `r`. With `|y·log x| ≤ 746` that keeps the argument's absolute
  error near 2^-62, about 0.002 ulp of the result. Integer exponents take the same path: the
  pre-rounding error is a few hundredths of an ulp, so any exact result that is a double
  comes back exact (the grid checks every `a^b` for `|a| ≤ 40`, `|b| ≤ 80`). The edge cases
  are IEEE 754 / C99 Annex F `pow`, checked before any arithmetic. **Deviation from JS**:
  `Math.pow(1, NaN)`, `Math.pow(±1, ±Infinity)` are NaN in JS and 1.0 here. Likewise
  `atan2(-tiny, +large)` (a quotient that underflows) is `-0.0` here, as C99 has it
  (`atan2(-y, x) = -atan2(y, x)`), where V8's `Math.atan2` gives `+0.0`.
- **The f32 trio evaluates in f64 and rounds once**, as `sin`/`cos` at f32 do (§C.4's
  deliberate departure, same reason: no f32 pipeline to match, and one rounding from a value
  good to ~2^-41 gives 0.5000x f32 ulp). `exp` at f32 and `log` at f32 use lighter kernels on the
  same tables (degree-2 Q, degree-3 P, no double-double); `pow` at f32 is `logKernelF32` then
  `expKernelF32` in f64, whose ~2^-36 argument error is invisible at f32. The NaN `powWith`
  returns is mapped to the f32 quiet NaN explicitly, because a demoted NaN's bits are the
  engine's choice.
- **Constants and coefficients** came from `scripts/std-math/explog-tables.py` (mpmath, deleted
  once the tables were frozen in std:math; the Remez exchange was the trig script's). Every literal is the script's `repr`, so no constant
  is built from another (the exact-constant trap in the trig notes above does not arise).
- **Measured** (`scripts/std-math/math-check.vl`, 12,535,598 points over every function in
  this landing, graded at 256 bits by mpmath, since ported to `math-grade.vl`; for these three: uniform sweeps over each function's whole finite range, the unit interval, tiny
  arguments, subnormal results, random bit patterns, `log` within 1e-6 of 1, `pow` with `x`
  within 1e-9 of 1 and `|y|` up to 1e12, every small integer power, and every pair of 39
  edge values). Max error: `exp` 0.5265 ulp, `log` 0.5000, `pow` 0.5284 (0.5043 in
  the subnormals); `exp`/`log` at f32/`pow` at f32 0.5000. Every edge case matched, every exact
  power exact. `scripts/std-math/math-f32-exhaustive.vl` (removed in #11801; in git history) runs every f32 `exp` at f32 and
  `log` at f32 compute (~4.3e9; ~12 min with the arc functions, at `-O3`): worst 0.5000024 ulp for `exp` at f32, 0.5 for
  `log` at f32; 218 and 2 results differ from the f64 function rounded to f32.
- **Determinism.** The grid's transcript is byte-identical between wasmtime and V8 at `-O0`
  and `-O3` on every result; `math-check.vl` fails otherwise. The three fixtures
  (`tests/cases/math/exp-log-pow*.vl`) pin values the grader confirmed correctly rounded.
- **Cost** (wasmtime fuel per call, ~1 unit per instruction, load-independent; argument
  ranges `exp` [-10, 10], `log` [0.01, 100], `pow` x ∈ [0.1, 10], y ∈ [-5, 5]):

  | call | `-O0` | `-O3` |
  | --- | --- | --- |
  | `exp` | 161 | 109 |
  | `exp` at f32 | 122 | 79 |
  | `log` | 318 | 210 |
  | `log` at f32 | 128 | 74 |
  | `pow` | 592 | 428 |
  | `pow` at f32 | 314 | 214 |
  | sunpa `exp` (Taylor-13, no table) | 138 | 105 |
  | sunpa `ln` (atanh series) | 124 | 93 |
  | sunpa `pow` (`exp(y·ln x)`) | 266 | 201 |
  | naive 25-term Taylor `exp`, no reduction | 518 | 469 |

  sunpa's versions graded on the same grader: `exp` 1.05 ulp, `ln` 2.21, `pow` 1,498 ulp
  (the plain `exp(y·ln x)` amplifies `ln`'s rounding by `|y·ln x|`). `log` pays ~2× for
  its double-double, which `pow` needs; a single-double `log` would save ~100 fuel at
  ~0.52 ulp and was not worth a second code path.
- **Size** (this landing together with SP-013 below). The module's source goes from 13,004
  to 33,818 bytes. An unoptimised (`-O0`) program that imports anything from `std:math`
  emits the whole module, so it grows from 4,175 to 12,913 bytes (the exp/log tables are 160
  f64 constants); under `-O3` only what is called survives (`pow` alone: 2,710 bytes). The
  seed does not change: the compiler does not import std.

### `atan2`, `atan`, `asin`, `acos` and a scaled `hypot` at 1 ulp (sunpa SP-013)

- **Why.** sunpa's retargeting tool computes `atan2(|a×b|, a·b)` and writes f32 output; the
  slice-1 polynomial's ~1e-8 error flipped those bits, so it carried fdlibm's `atan`,
  `atan2`, `acos` and V8's scaled `hypot` in `src/tools/libm.vl`. The SP-013 ask is the
  sin/cos contract for all of them, plus `atan`/`asin`/`acos`.
- **One core.** `atanParts(t, tl)` is atan of a double-double `t ∈ [0, 1]`: reduced to
  `|u| ≤ 7/16` by `atan(t) = atan(c) + atan((t - c)/(1 + c·t))`, `c ∈ {1/2, 1}` (fdlibm's
  breakpoints), the reduced quotient kept as a double-double by `divParts` (the quotient's
  rounding error recovered with a Dekker product), then `u + u³·P(u²)`, P a degree-10
  minimax fit (`scripts/std-math/arc-tables.py`, deleted once the table was frozen; 2^-56.8 relative; the floor is the
  rounding of P's own coefficients). `arcParts(n, d)` is the angle of `(d, n)` in `[0, π]`:
  the smaller of `n`/`|d|` over the larger, then `π - a` or `π/2 ± a` added in
  double-double. Every public f64 function is a thin edge-case layer over it: `atan2`
  scales both arguments by one power of 2 into `[2^-62, 4)` (an exponent gap over 60 is
  answered directly: `y/x`, `π` or `π/2`), `atan(x)` is `atanParts(x)` or `π/2 -
  atan(1/x)`, and `asin`/`acos` are `arcParts` over `(x, sqrt(1 - x²))` with `1 - x²`
  exact (Dekker square) and the root corrected by one Newton step, so neither loses
  accuracy near ±1. Results land in the module globals `atHi`/`atLo` (the `redHi` pattern).
- **`hypot`** squares both arguments exactly (Dekker), sums them as a double-double, and
  corrects the rounded root with one Newton step whose `r·r` is exact. Outside `[1e-135,
  1e135]` both arguments are first scaled by one power of 2, so nothing overflows or
  underflows before the result does; `hypot(x, y)` is infinity only when the length is.
  Correctly rounded on every normal result graded; a subnormal result is scaled back from
  the tiny path and so rounds twice, which an independent 2.8M-point review measured at up
  to 0.7496 ulp (this grid's worst was 0.5019 over 250,012 subnormal results). It differs
  from V8's Kahan-summed `hypot` in the last bit sometimes; V8's is not correctly rounded
  either.
- **Edge cases are IEEE 754 / C99 Annex F**, in both `atan2`s: a zero `y` keeps its sign,
  `x = -0` gives `±π`, two infinities give `±π/4` or `±3π/4`; `hypot(±inf, NaN)` is
  infinity. Slice 1 returned `0` for `atan2(0, -0)`; that was the documented deviation and
  it is gone.
- **The f32 functions evaluate in f64 and round once** (the sin/cos departure from §C.4,
  same reason), on a degree-6 kernel (`atanKernelF32`, 2^-38 relative) without
  double-doubles; `asin`/`acos` at f32 form `1 - x·x` in f64, exact enough at f32;
  `hypot` at f32 is `sqrt(x·x + y·y)` in f64, where neither square can overflow.
- **Measured** (`scripts/std-math/math-check.vl`, 256 bits; the same run as
  exp/log/pow above): `atan` 0.6149 ulp, `asin` 0.6477, `acos` 0.6531,
  `atan2` 0.6468, `hypot` 0.5000 (0.7496 for subnormal results); every f32 one 0.5000. The
  exhaustive f32 run (`math-f32-exhaustive.vl`) covers every `atan` at f32, `asin` at f32,
  `acos` at f32 input: worst 0.50004 ulp, and 615 / 509 / 179 results differ from the f64 twin
  rounded. The f64 arc functions are within 1 ulp, not correctly rounded: 0.1–0.4% of
  results are the other neighbour, so they will differ from V8's (now correctly rounded)
  `Math.atan2`/`Math.acos` on that fraction, as they do from fdlibm.
- **Cost** (fuel per call; the slice-1 numbers are what these replace):

  | call | `-O0` | `-O3` |
  | --- | --- | --- |
  | `atan2` | 459 | 346 |
  | slice-1 `atan2` (polynomial) | 100 | 80 |
  | sunpa's fdlibm `atan2` | 272 | 227 |
  | `atan2` at f32 | 156 | 117 |
  | `atan` / fdlibm `atan` | 273 / 135 | 225 / 115 |
  | `atan` at f32 | 99 | 73 |
  | `asin` / `asin` at f32 | 399 / 112 | 333 / 89 |
  | `acos` / fdlibm `acos` | 424 / 99 | 346 / 82 |
  | `acos` at f32 | 110 | 85 |
  | `hypot` | 196 | 166 |
  | slice-1 naive `hypot` | 13 | 11 |
  | sunpa's V8 `hypot2` (array-based) | 180 | 145 |
  | `hypot` at f32 | 44 | 39 |

  The f64 arc functions pay 1.5–4× fdlibm for their double-double, which is what holds them
  to ~0.65 ulp at every graded argument. fdlibm's own bound was not measured here.

### `sinPi`/`cosPi`

- **Why.** A procedural tool rotating by quarter turns wrote `cos(PI / 2.0)` and got
  `6.1e-17`, not `0`: `PI` is not π. sin(πx) and cos(πx) are exact at every multiple of 1/2,
  because the reduction to `x - n/2` is exact (Sterbenz, and an `x` past 2^52 is an integer).
  The name follows IEEE 754-2019's `sinPi`/`cosPi`, C23's `sinpi` and Julia's `sinpi`.
- **Signs of zeros.** IEEE 754-2019 §9.2.1: `sinPi(+n)` is +0 and `sinPi(-n)` is -0 for an integer
  n, and `cosPi(n + 1/2)` is +0.
- **Accuracy.** `r·π` is a double-double (Dekker split of π's head plus its tail), fed to the
  `sin`/`cos` kernels. Graded against a 50-digit reference over 3,000 points (|x| up to
  4e6, and down to 4e-9): max 0.683 ulp (sin), 0.606 ulp (cos). The f32 pair rounds the f64
  result once, so within 1 f32 ulp; it does not use the f32 kernels, which would need an f32
  reduction of their own for no measured gain.

### One generic name per op (coordinator ruling 2026-12-16, the owner's `sin<T>`)

- Each export is `op<T>` whose body returns `match T { f64 => f64Op(…), f32 => f32Op(…), _ =>
  refuse … }`; the width kernels are private, spelled off the retired public names (D19646). An
  instance is one direct call into its kernel: `tests/node/effects_summary.ts` counts one more
  step through `hypot` than through the retired `hypotF64`.
- A literal argument now infers `f64`; an f32 call over literals writes `op<f32>(…)`
  (`tests/cases/math/*-f32.vl`). An integer argument is refused (`T = i32`), where `opF64(2)`
  adapted the literal.
- A math function used as a value (`xs.map(sin)`, `const f: (v: f64) => f64 = sin`) is refused
  until D18835 builds a shape function as a value; write `(v) => sin(v)`. `sinF64` ran there.
- A width-suffixed name is refused with the plain export named (`mimpStemNote`, `mimpNearMisses`).

### The numeric intrinsics by import (M5.3's numeric half)

- `std:math` re-exports the 24 numeric intrinsics from `vl:intrinsics` (`__sqrt__ as sqrt`), a
  compiler-committed module with no source (`compiler/driver.vl:intrOfExport`). An import binds
  the ambient intrinsic itself, so there is no wrapper and no change in width rules or literal
  adoption.

### Width-polymorphic constants (D19657)

- `PI`, `INFINITY` and `NAN` are unannotated constants (E9.1), each computed at its use's width,
  so the `_F32` twins were deleted. `INFINITY` and `NAN` divide by a private `const ZERO = 0.0`:
  a literal zero divisor draws `divide-by-zero` (D6.3), and an overflowing spelling such as
  `1.0e308 * 10.0` cannot be read at f32 because its literal overflows f32.
- A NaN they fold to is the canonical quiet NaN at each width (`compiler/ir_inline.vl:immFold`).
- An `if` joining `NAN` with an f32 value types as `f64 | f32`, as the hand-written `0.0 / 0.0` does.

### The cost of importing std:math (M5.3)

- `import { sqrt } from "std:math"` builds to 375 B against 244 B for `__sqrt__` from
  `vl:intrinsics` (+131; +92 beside interpolation). Much of it is the `__trap_flush__` host import
  std:math's trap paths keep live although no reached function traps. `std:fmt` and `std:stats`
  import from `vl:intrinsics` for this reason (std-api-review.md §1).
