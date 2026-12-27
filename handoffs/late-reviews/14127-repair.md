# PR #14127's repair: OK to merge (Opus 5.6)
Read 6ae312f6, 25487071, the merge ffeef7e7 and eb6165da (every kind named in `cutsTo`, same answer). Ran 47be1b30.
Programs: tools/late-reviews/14127/repair/.
- Both faults are gone: t1u8 to t7u8 answer as today's compiler; records built field by field (c3 to c7, a08, b2) are right.
- New: a record that gets its flat type late, from a function, a list, a map, `??`, a closure, a generic call, an inner
  record, then written through both names (a01 to a05, a10, a16, a17), several of which today's compiler can't build.
  40 random pairs with the type given late, plain and `-O`: equal. 16 of mine with `-O`: equal.
- 162 rebuilds with `typeof` in signatures over three modules (reuse-typeof.test.vl): none refused, none differ.

## Notes, not blocking
1. The nested number choice (n1 to n3, n5): `const ys: (i32 | f64)[] = [if c { if d { 1 } else { 2 } } else { 2.5 }]` makes
   the element an f64. The same expression is an i32 in a `const`, a field, a `push`, an argument and a map entry on this
   core, and everywhere on today's. T3.6 "At a destination, each arm is delivered to it on its own" says i32. Master's
   core does the same, so it isn't new, but it is a mistake and not a difference on purpose.
2. A named literal out of range (a06, b5: `const o = { a: 300, … }`, `const p: P = o`) is refused rightly, but with
   "expected P, got {a: i32, …}", which doesn't say why. Today's names the literal and the range.
3. `(typeof x)[]` or `typeof` of a typed `let` in a signature is "not built yet" (b07; master too).
