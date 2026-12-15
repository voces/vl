# Trigonometry names (`trig-names`)

[Architecture](../README.md) › [Proposals](README.md) › `trig-names`

**Status:** planned. Raised by #13025 ("`cos`/`sin`/`atan2` as builtins like `sqrt`, or a hint";
the user wrote `cos(x)` and found only `cosF64`).

**Spec:** [M5.3](../../spec/modules.md#m5-3) (the ambient set, and its planned shrink),
[M5.1](../../spec/modules.md#m5-1) (receiver overloading: every numeric type is one class),
[STD3](../../spec/std.md) (`std:math`'s index row).

**Invariant.** A float function has one home, `std:math`, and one spelling per operation once a
width-generic body is expressible; until then, a plain name a user writes is answered by a
refusal that names the width-suffixed export.

## Options weighed

1. **Ambient `cos`, `sin`, `atan2` like `sqrt`.** Refused: M5.3's planned move takes the 24
   numeric intrinsics *out* of the ambient set into `std:math` (owner direction), so adding trig
   to it moves against a ruled direction. `sqrt` is ambient only because it is a wasm instruction;
   trig is ordinary VL code in `std:math`.
2. **Plain `cos(x: f64)` in `std:math` beside `cosF32`.** Possible today, but it is a second
   spelling of `cosF64` (std review: duplication), and an `f32` argument is refused with a lossy
   conversion message rather than finding `cosF32`.
3. **One width-generic `cos<T: f32 | f64>(x: T): T`.** The right end state: one name, as Swift's
   and Kotlin's overloaded `cos`, Zig's `@cos` and Rust's `f64::cos`/`f32::cos` give. It is not
   expressible today: M5.1 puts every numeric type in one class, so `cos(self: f64)` and
   `cos(self: f32)` cannot coexist, and a generic body that narrows `x is f64` does not narrow per
   instance (probe: `function c<T>(x: T): T { if x is f64 { return x * 2.0 } return x }`
   refuses `c(1.5 as f32)`). A shape function ([`shape-walk`](shape-walk.md)), whose type match
   is decided at the instance key, makes it expressible.
4. **A hint.** An undeclared `cos`, `sin`, `tan`, `atan2`, `exp`, `log`, `pow`, `hypot` names the
   `std:math` exports and the import to add (the DX lane's V-006 item).

## Proposal

Take 4 now (a diagnostic, no language change). Take 3 when shape functions land: `std:math` then
exports `sin`, `cos`, `atan2`, … width-generic, and the suffixed names go in the same PR with a
refusal naming the plain one. Decline 1 and 2.

## Open questions

1. Confirm declining ambient trig (option 1) against M5.3's planned shrink.
2. Confirm that the suffixed names are replaced, not kept beside the generic ones, when 3 lands.
