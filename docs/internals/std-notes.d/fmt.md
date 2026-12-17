## `std:fmt`

- **`toString` replaced an ambient builtin, by owner ruling** ([spec STD2.3](../../spec/std.md#std2-3)). The compiler
  once carried a builtin of that name over `i32 | boolean`; retiring it lost no capability
  (this domain is a strict superset) and bought the UFCS spelling, since builtins are not
  `self`-first. Because std has no deprecation story the compiler pays for the break with
  `typecheck.stdFmtMovedNote`, which appends the import line to both refusals, for
  `toString` and the old `toStr` alike.
- **A string identity arm is deliberately absent.** An arm that does nothing invites the
  name to grow into the universal renderer VL has no overloading or traits to deliver; the
  derived `show<T>` is that future (serde stage 2).
- **An `f32` has its own arm** (D18496, coordinator ruling 2026-12-05: a float renders at its
  own width). `renderF32` shares the exact Burger–Dybvig core `shortestDigitsOf` with the f64
  arm through `shortestDigits32`, which reads the f32's significand and exponent off its exact
  f64 widening, so the boundaries are f32's; an exact tie takes the even digit, as the hosts'
  `__print_f32__` do. Parsing an `f32` stays `docs/internals/serde-design.md` stage 0's.
- **The string surface moved to `std:str` for a correctness reason, not tidiness.** VL has
  no namespace import, so two modules each carrying a `split` would let a file import
  `toString` and `split`, or `trim` and `split`, but never all three — and whichever the
  caller reached for would silently decide whether their `join` was O(n) or O(n²). It
  costs bytes, because there is no cross-module dead-code elimination; quote the
  OPTIMIZATION RUNG when pricing that, since at `-O3` an unused parser costs nothing
  measurable and a constant-foldable probe prices the FOLD, not the renderer.
- **High zero limbs are left in place, and the reason has EXPIRED.** It was that `.pop()` on
  an `i64[]` did not lower — an `i64[]` PARAMETER refused loudly and an `i64[]` LOCAL was
  check-clean invalid wasm. Re-run 2026-09-03: `scripts/capability-probes/i64-list-pop.vl`
  **RUNS**, so by the old note's own instruction `bnLen` and the untrimmed limbs are now
  removable. That is a code change, not a comment one, and is left for whoever wants it.
- **`parseI32`'s `as! i32` is correct twice over.** The bounds refused everything outside
  i32 first; and since the 2026-09-02 numeric-`as` ruling
  ([spec E8.1](../../spec/expressions.md#e8-1)) an `i64 -> i32` `as!` is
  exact-or-fail rather than a wrap, so an out-of-range value would TRAP rather than
  silently wrap. Moving the cast in front of the check would turn the null channel's job
  into an abort. (Until that ruling landed the comment there read "`as i32` is an unchecked
  wrapping truncation on this compiler" — true of the compiler it was measured against and
  false of every one since.)
- **Two names, not one, for the integer parsers.** This is NOT `parseI64` followed by a
  narrow: it range-checks in the WIDE type first. The RETURN TYPE is the point — handing
  every i32 caller an `i64 | null` hands them a cast — and VL has no return-type
  overloading and no return-position generic, so a single
  `parseInt<T>(self: string): T | null` cannot be CALLED (the refusal is at the USE, not
  the definition).
- **`renderF64` tries Grisu3 before Burger–Dybvig** (`grisuDigits`, Loitsch 2010, ported from
  double-conversion's `FastDtoa`, which V8 runs for `Number::toString`). It needs 87 cached powers
  and a 64-bit high multiply (`mulHi`), and it answers only when its interval arithmetic proves
  the digits shortest and closest; anything nearer a boundary or a tie than its error bound
  returns null and takes the exact path, so the text is the exact path's by construction. Graded
  differentially against the exact path: 3M values (random bit patterns, full-precision
  fractions, subnormals, every binade's edges) identical, 43.1 s -> 1.3 s. Ryū was not taken: its
  table is about 600 128-bit entries and it replaces the exact path rather than sitting in front
  of it.
- **The Rust host's `print` USED TO disagree at exact decimal ties**, rounding away from
  even where the spec rounds to even, and `tests/vl/std_float_text.test.vl` pinned the
  divergence. D1011 closed it: that suite's third test is now named *"print(x) and
  toString(x) agree at every vector"* and asserts equality outright. `std:fmt`'s header
  saying `print(x.toString())` and `print(x)` agree is therefore TRUE, not a simplification.
- **`parseBoundedInt`'s symmetric version is not written** because it needs `0 - lo`, which
  overflows at `lo == i64 min`, and no caller wants it.
- **The digit test in `parseBoundedInt` is spelled inline** rather than through
  `isDigitByte` (which the f64 parser uses further down), because it is the hot loop's
  first test and the negated form lets the refusal return directly. One predicate, two
  spellings — if a third appears, collapse them.
- **`toFixed` is JS's `Number.prototype.toFixed`, ECMA-262 step for step** (owner ruling
  2026-10-03 (A) on `open-rulings.md` §`fmt-fixed-precision`; sunpa SP-015; D3565). The
  choices a reviewer should know were made, not drifted into:
  - **Exact, not float.** |x| is `m × 2^e`; the answer is `m × 10^digits × 2^e` rounded to
    an integer with ties upward, which for `e < 0` is "add `2^(-e-1)`, shift right `-e`" on a
    big natural. No float multiply anywhere, so `1.005` at two places is `"1.00"` because
    its double is below the tie. A scaled value under one half short-circuits to zero
    before any shift is materialised, so `5e-324` costs no 1074-bit numbers.
  - **`digits` outside 0..=100 traps.** JS throws `RangeError`. Clamping was the other
    candidate the ruling named; it was declined because a clamp hands back a string the
    caller did not ask for, silently, and the error model's channel for a caller bug is a
    trap (`std:array`'s `filled` traps the same way on a negative
    count). A `T | E` return was not considered: a formatter that can fail gives every call
    site a second error channel for an argument that is almost always a literal.
  - **|x| >= 1e21 renders as `toString`**, i.e. exponential (`"1e+21"`), matching JS rather
    than always printing fixed. The consumers that asked for it port JS, and agreement
    with JS is the one property a caller can test without reading this module. Non-finite
    values render `"NaN"` / `"Infinity"` / `"-Infinity"` for the same reason.
  - **The sign is read with `<`, not off the bit pattern** — the opposite of `renderF64` —
    because the spec does: `-0` renders `"0"`, but `-0.0001` at two places renders `"-0.00"`.
  - **`self: f64` only**, where `toString` takes `i32 | i64 | boolean | f64`: an `i64`
    above 2^53 is not exactly an f64, and an integer at N places is `toString` plus zeros.
    An `i32` widens in without a cast.
  - **Locale-free by contract.** Always `.`, never grouped. Display formatting with a
    locale is a separate, later `std:intl`; `toFixed` must not grow a locale parameter.
  - **Agreement, measured.** 1,000,000 random doubles × `digits` 0..20 (21M calls) in five
    families — raw bit patterns, exponents 2^-40..2^72, `n / 10^j`, exact binary ties
    `n / 2^k`, quarters — plus 20,000 × 0..100 and 50 edge values × 0..100, graded string for
    string against V8 (node and Deno): 0 mismatches.
  - **Cost.** Per call, measured as wasmtime fuel by bisection on an unoptimised build:
    ~1,500 at 0 digits, ~2,200 at 2, ~3,100 at 6, ~6,900 at 20, against ~14,000 for
    `toString` of the same values. One `-O` program that imports only `toFixed` is 4.5 KB.
- **`toStringInto` is a caller-owned buffer, chosen on a measurement** (std-api-review §2,
  "Out-parameters"). `std:json`'s renderer spent about 44% of json-render in number text, and
  `toString` hands back a fresh string the renderer then copies into its own buffer. With
  `toStringInto` writing there directly, json-render's CPU fell 15.4% (`wall-ab`, 15 runs, 95%
  CI −25.7% to −6.4%); f64-format and int-format, which go through `toString`, did not move
  (+3.3%, CI −6.0 to +14.7; +1.6%, CI −3.1 to +6.5). `toString` is now the writer into the
  module's scratch plus one decode, so the two cannot disagree. The parameter names follow
  `std:fs`'s `readFileInto(dst, dstOff)`, but the answer deliberately differs: the END offset,
  not a count, because a formatter is chained (`p = x.toStringInto(b, p)`) and a reader is not.
  A growable-list form (`push`) was not taken because `std:json` stores by index into a
  reserved buffer. The 25-byte bound is
  `-0.0000012345678901234567`: a sign, `0.`, five zeros and seventeen digits.

- `toStringI64Into(self: i64, dst, dstOff)` (perf lane, #11303) is `toStringInto`'s integer path
  exported on its own. The compiler renders a string chain's integer `toString` part with it, in
  place, so a template hole `"\{i}"` allocates no string (`compiler/tpl_hole.vl`). `toStringInto`
  was tried first and not kept: its union parameter boxes the argument and dispatches per call,
  and binding it pulls the float formatters into every module with an integer hole. On the
  #11303 text build it measured no faster than `toString` on node and added about 7.5 KB per
  module; the `i64` entry measured node -O 71 → 57 µs and Bun 382 → 240 µs (medians), +80 bytes.
  The name follows `parseI64` and `encodeHexI64` (verb, width, then `Into`), because `i64` beside
  a buffer and offset reads as an 8-byte store in std (`std:bytes`' `i64le`, `std:buffer`'s
  `storeI64`). `toStringInto`'s comment says "writing in place", not "allocating nothing": its
  union argument is boxed at each call.

- `toStringI64(self: i64)` is `toString`'s integer text without its union. A template hole of an
  integer type is lowered to it (`compiler/check_demands.vl:tplHoleHandled`), so the hole's
  lazy demand reaches `renderI64` and not the float renderers `toString`'s body also calls: an
  `i32` hole's build fell from 265.9M to 119.1M guest fuel. The name pairs with `toStringI64Into`.
