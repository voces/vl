# Trigonometry names (`trig-names`)

[Architecture](../README.md) › [Proposals](README.md) › `trig-names`

**Status:** planned

**Spec:** [M5.3](../../spec/modules.md#m5-3) (the ambient set, and its planned shrink: a
coordinator ruling), [M5.1](../../spec/modules.md#m5-1) (receiver overloading: every numeric type
is one class), [functions.md T9.11](../../spec/functions.md) (shape functions) and T9.13 (a union
bound), [std.md](../../spec/std.md) STD3's `std:math` row. Step 2 below replaces `std-math-design.md`
§D's "a width-suffixed pair per op" and its O1, a recommendation with no ruling recorded.

**Invariant.** An undeclared name that is the stem of width-suffixed std exports is answered by a
refusal naming each of them and the import, from the one missing-import producer; no float function
becomes ambient.

## Options weighed

1. **Ambient `cos`, `sin`, `atan2` like `sqrt`.** Declined: M5.3's planned move takes the numeric
   intrinsics out of the ambient set into `std:math`; `sqrt` is ambient only as a wasm instruction,
   and trig is VL code in `std:math`. Zig (`@cos`) and OCaml keep trig ambient; Go and Kotlin
   import it.
2. **A plain `cos(x: f64)` beside `cosF32`.** Declined: a second spelling of `cosF64`, and an `f32`
   argument silently widens and gets an `f64` result, so `cosF32` (its own f32 kernel) is never
   found.
3. **One width-generic `cos`.** The end state, as Kotlin's and Julia's overloads, Swift's
   `Self -> Self` and Rust's per-type methods give. Not expressible today: `cos(self: f64)` and
   `cos(self: f32)` cannot coexist (M5.1), a `match T { f64 => …, f32 => … }` body is refused at
   an instance (it joins the arms, where T9.11 takes the first), and `<T: f32 | f64>` is T9.13,
   not built.
4. **A hint.** Today `sin(1.0)` gets "did you mean 'min'?" and `atan2(1.0, 2.0)` gets "did you
   mean 'atanF32'?", the wrong function.

## Proposal

Step 1 (now, no language change): the stem rule below, in the missing-import producer.

```vl
print(cos(0.0)) // refused: undeclared identifier 'cos' — "std:math" exports `cosF64` and `cosF32`; add `import { cosF64 } from "std:math"`
```

Step 2 (when T9.11 holds at instances and T9.13 is built): `std:math` exports `sin`, `cos`,
`atan2`, … generic over the float width, one instance per width calling that width's kernel, and
the suffixed names go in the same PR, each with a refusal naming the plain one. That is a one-way
door: every program calling `cosF64` takes one refusal-guided rename, as M5.3's own moves do.
Until it lands, `std:math` holds a plain `sqrt` (after M5.3's move) beside a suffixed `cosF64`.

Cost: step 1, none at run time. Step 2, one instance per width used, no run-time dispatch.

## Prevents by construction

A suggestion that names a different function than the one meant (the edit-distance hint picking
`atanF32` for `atan2`); a hint list that misses an export added later.

## Interface

- **Producer:** `compiler/missing_import.vl:mimpSpecsFor`, over the std export index. New rule: an
  undeclared `n` with no export of its own, where `nF64` or `nF32` (std's width suffixes) is
  exported, answers those exports ahead of edit-distance suggestions.
- **Reader:** the undeclared-identifier refusal, unchanged.

## Open questions

1. Confirm declining ambient trig (option 1).
2. Confirm step 2 as the end state, replacing the suffixed names when it lands.
