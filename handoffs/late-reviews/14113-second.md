# PR #14113 at 365226da, second look: OK to merge (Opus 5.6)
The earlier eight repairs hold on my old programs. The six new notes: 82 faulty programs, the advice followed word for word (tools/late-reviews/14113/second/, `fixed/` has the followed ones). 486 rebuilds with mistakes in every module, also in kept ones (reuse-notes.test.vl; 477 with errors): texts and bytes of a fresh build. 148 programs that ran on batch 22's core still run the same; the others that differ are #14120's own refusals.

## Small, none blocks
1. **s01, s06, s14: `let x = 0`, `x = 1.5`** says "round it, `trunc(1.5) as! i32` … or write a whole number". Today's says "`x` is an integer (from `0`); write `let x = 0.0`", which is what the writer nearly always wants. `startNote` has it for a value that is no constant (s02); a constant misses it. This is the commonest of the six.
2. **r07, r08: a constant outside the range.** `const n: i32 = 1e20`: `trunc(1e20) as! i32` compiles and stops when run ("out of range"). Say nothing, or that it doesn't fit.
3. **r11: a nominal place.** `type A = new i32`, `const n: A = 1.5`: with the advice, "expected A, got i32".
4. **s11: `x = y` with `y: f64 | null`.** `let x = 1.0` leads to the error about `null`. Give the note only where the rest of the type is numbers.
5. **g07**: `let x: f32 = 1.5` where `x` is also given an `f64`: leads to an error at that write. Only for a `let` that is written again.
6. o03: `Set<string | i32>()` is not built yet on this core; right once it is.
