# #14070 (named numbers, repeated names, captured records), OK to merge at 853d8de0
Reviewer: Opus 5.6. Heads read: c510dcef, 12b3a6a8, 853d8de0.
- c510dcef, blocking, fixed: `[x, y].includes(y)` with two number types, the narrower one named, was refused (right on batch 11).
- 12b3a6a8, found by the author: a crash on `mk(null)` at a written place. Fixed.
- Holds: g01 to g09, i1, i4 (names that repeat), d1, d2, k1; 1,940 comparisons of named with plain numbers (ari.py, pair.py, pair2.py); 5,884 method calls (num.py); .d.ts and wasm of exports as before; all repo programs at c510dcef.
- Not blocking: 2 of 7,225 rebuilds keep two function instances that nothing calls (reuse-numbers.test.vl, 320 and 420).
- Still open: `Id<P1>` finds no method beside `P1` (i2, i3); the un-annotated lambda parameter (c6).
# 200f2a8a: OK to merge
The two rebuilds above came from a real fault, which the author found: `reuse.vl:typeText` left out which declaration a name is, so a kept module could call another library's method (wrong text, on master since batch 11). I had wrongly called them harmless. reuse-declaration.test.vl: 140 programs that swap the library, differ 0.
