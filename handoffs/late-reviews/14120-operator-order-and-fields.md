# PR #14120 at 1be55b8a (C164 part B): one kind of valid call refused; the rest is OK
Reviewer: Opus 5.6. Base for "before": 3f384779. Programs: tools/late-reviews/14120/ (about 130 by hand, on the PR's core, the base's core and today's compiler), and 12 programs of the author's order.vl from new seeds (7001 to 7012), 480 lines, all true on both cores.

## Fault
A literal argument is checked against a type that only the literals of the call gave:
- m7: `function t<T>(xs: T[]): i32`, `t([{ k: 1, z: 2 }, { k: 2 }])` is refused: "sets `z`, which {k: i32} does not declare". It ran before on both cores. The same list in a variable, or with `function t(xs)`, still runs (m6).
- g2: `g<T>(x: T, y: T)`, `g({ k: 3 }, { k: 1, z: 2 })`, the same. With `...r: T[]` it runs (j1).
No place declares anything there. T9.5 says that `<T>` is as no annotation, and T4.4 that such a parameter keeps every field of its literal.
Cause: `calls.vl:run` hands `checkFields` the bound type `s.params[k]`. Walking the written type `sig.params[k]` beside it, and stopping where that is `T`, keeps the refusals of `{ v: T }` and of `o: A`.
That also lets b1, b6 and n1 through, where `T` comes from a variable or a map beside the literal. Refusing those can be argued (as `push` does), but both cores ran them and the spec doesn't say so.

## Missed refusals, none blocks
- l5: `e<T>(...x: { v: T }[])`, `e({ v: 1, w: 2 })` runs; today's refuses.
- l1: `e<T>(x: { v: T })`, `e(if true { { v: 1, w: 2 } } else { … })` runs, on today's too.

## For the spec
`a ?? 0 is i32` is accepted and means `a ?? (0 is i32)`: 3 for `a = 3` (pp11). E1.2's reason holds for `is` too, and E1.1's table has no place for it; `b & 3 is i32` is `b & (3 is i32)` (pp15).

## Right
Formatter keeps every pair of parentheses that matters (fm.vl); variables, calls and lists that hold more fields go to written places (c1 to c6, h1 to h4, h7, h8, i1); unions, nullable, nested and function-valued places refuse (c8, d1, e1, e3, i2, i3).

486 rebuilds (243 of programs that build) match a fresh build in texts and bytes (reuse-fields.test.vl).

# Repair at 57d8b710: OK to merge
Read the commit; ran 21 new programs (tools/late-reviews/14120/repair/) and all earlier ones on my own build. m7, g1, g2, m2, m8, b1, b6 to b8 and n1 run again, l5 is refused, nothing else changed. The new rule for literals inside a variable's literal gave no wrong answer.
Left, none newly refused: after `g(y)` with `g(r: { o: { k: i32 } | null })`, `y.o.z` says "no field 'z' on null" for `y = { o: { k: 5, z: 6 } }` (a1, b3, b4; the base refused `y` itself). `e(1)` with nothing for `...x: { v: T }[]` is an internal error, on the base too (b6).

# One more commit, head 26e9515b: OK
`??` beside `is` and `!is` refused without parentheses on both cores (26 forms, repair/is-*.vl); with parentheses, in a call, an `if` or a `match` they run as before.
