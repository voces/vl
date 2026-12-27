# #14095 (C161) at 27fb6458 (what a test showed holds past calls and around loops; ends of bodies with no written result; answers about large unions remembered)

Verdict: **OK to merge**. Nothing that could read a wrong value is accepted, no program prints
another answer than on the base, nothing is lost.
Base: batch 1225s at 9e0d56d2. Reviewer on Fable 5.2, first round.
Programs: tools/late-reviews/14095/ (h* a call through a value, l* loops, e* and
v* ends of bodies, scn/ kept builds).

## What was tried

- **A test past a call through a value, 26 programs** (`h*`). The test `u is A` is told by a field,
  and the hook that the call runs writes that field of the same record: directly, through a list,
  a map, a holder record, a generic setter, a function in a list, a value of the wider type, a
  `const` of one string, `+=` on a number field, a nested field (`p.q = 9`) and the nested record
  itself, a field that the test only saw as not null, a field of several number types. Each is
  refused ("not built yet: what a test showed of a part, past this code"); today's compiler runs
  two of them and prints a value the type forbids (`h13`: 122, `h15`: 20), so the core is the
  stricter one. A test told by a list's or a map's elements does not stand over the call (`h12`,
  `h14`), nor one about a field, an element, a map entry or a captured variable (`h11`, `h19`,
  `h20`). A known callee that writes the field ends the test by name, and one that writes another
  field of the same record keeps it (`h26`–`h28`). `h18`, `h25`, `h27` run and print today's answers.
- **Loops, 19 programs** (`l*`). The read comes before the call in the body and the write is in a
  callee of the callee, behind a ring of two functions, behind `continue`, in a second inner loop,
  in a lambda made in the loop, in a callback of `map`, through a function that a call returns, in
  the loop's own condition, on a captured local, on a field through a holder, on an element: all
  refused. A callee that writes its own local of the same name, another field, or only pushes,
  keeps the test (`l15`, `l18`, `l5`, `l20`, `l9` run with today's answers; `l17`, a callee that
  only pushes, is still refused as on the base).
- **Ends of bodies with no written result, 4 programs**: a loop with a `return` inside, `match`
  arms, a lambda, a recursive and a generic function give null at the end and the joined type to
  the caller (`e1`: by hand, today's cannot build it; `e2`: today's answers).
- **Kept builds, 25 steps in three folders**: `scn/k1` only the callee's writes change (a field in
  the loop, in a recursive callee, through a copy of the name); `k2` the store that breaks a trusted
  test appears in and leaves another module; `k3` a variable of a third module written two calls
  down, and the middle module stops calling it. Each step equals a fresh build and the caller
  flips between running and refused at the right steps.
- **Repo programs** against the base. Old spelling (14,406): nothing lost, 7 newly right by `@log`,
  3 by today's compiler, 5 refused in other words. `Map<` files (2,241): 2,240 identical, 1 newly
  run and right.

## Notes (none blocks)

- `functions/return-void-call-in-void-function` runs on today's compiler; the base said "not built
  yet: a function that may end with no value" and, second, "return: expected void, got void"; the
  head says only the second. Smallest (`v4.vl`): `const f: (i32) => void = (x) => { if x == 2 {
  return g(200) }; g(x) }` with `g` a function of no result. The same body in a plain function runs
  now (`v1`, `v2`). The words are wrong for a valid program, and were there before this PR.
- `arrays/is-list-arm-for-at-numeric-literal-set` (today's runs it) is a type error on base and
  head; the head's words name `i64 | 1 | 2` where the base said `i32`.
- A store of the same literal type (`h.k = "a"` on a field `"a" | "b"`, `scn/k2` step 4, `h24`) also
  breaks the trust. Stricter than needed, not wrong.
- Not tried: the speed of checking ir.vl, which the author names as known.
