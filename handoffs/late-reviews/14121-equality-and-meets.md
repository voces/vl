# PR #14121 at aab68cbc: one fault first (recursive functions that build lists); the rest is OK
Reviewer: Opus 5.6. Base: 42b6cf6e (master). Programs: tools/late-reviews/14121/ (about 60 by hand on the PR's core, the base's and today's compiler; the ones that ran also with `-O`, same answers), and the author's keys.vl and joins.vl from a new seed (77001, 120 programs each): 223 right, 17 "not built yet", none wrong.

## Fault: `stmts.vl:depthOf` stops ordinary recursion
"not built yet: a result that holds itself" for functions whose base case gives an empty list, map or record of them, and whose other return fills it. Master's core runs all of these, and today's compiler all but e1:
- e9: `if n < 1 { return [] }`, `const r = s(n - 1)`, `r.push([n])`, `return r` (and with `{ z: n, w: [n] }`)
- h0: `return [...r, { n, p: { q: n } }]`
- e1: `return [{ k: r.length }]`; e3, e8: lists in a record; e4: two functions that call each other; e5: a map
The first round sees only `[]`, so the second is deeper by what is really there, and the third is the same as the second. A result that never settles is deeper in every round. So count the rounds in a row that got deeper and stop at a few, or let a part that said nothing (`NOTHING`) take any depth once.

## Notes, none blocks
1. h6: `Set<P | null>` that holds a `{ v, k }` read as `P = { v: i32 }`: the compiler traps. Master says "not built yet". a7 traps too, and has the same kind of set.
2. k2, k4, k7, k8: a `Set` whose elements are, or hold, a `readonly f64[]` that may be an `i32[]` gives an invalid module, on master too. Today's prints 1.
3. h2: `m["a"] ?? { r: 5, n: 2, e: 1 }` beside an `A` without `e` is refused; T4.10 makes it a union. On master too.
4. h4: a `Set<P>` of five layouts, one with `i32 | string` in the hidden field, is "not built yet: a map read as another type", on master too. Today's runs it.

486 rebuilds, none refused, match a fresh build in texts and bytes (reuse-meets.test.vl).
