# #14092 at c05838f5 (lambdas and functions in records at the types their uses give)

Verdict: **not yet**, one finding: valid programs that ran on the base now get a type error.
Base: master at f76c6cbc. Reviewer on Fable 5.2, first round.
Programs: tools/late-reviews/14092/ (a* one set under several names, b* lambdas
at a place, c* and e* type parameters from functions, d* a written function type handed on).

## Finding 1 (blocks): a function's written parameter now outvotes the list or map beside it

`generics.vl:addWritten` binds a type parameter from the parameter type that the function handed
over has written. Where a list or a map of another number type binds the same parameter, the call is
now refused; before, the list decided and the function took its elements widened. Smallest (`e1.vl`):

```
function halfF(a: f64): f64 { return a / 2 }
function each<A, B>(xs: A[], f: (A) => B): B[] {
  const out: B[] = []
  for x in xs { out.push(f(x)) }
  return out
}
const xs: i32[] = [1, 2]
for s in each(xs, halfF) { print(s) }
```

Today's compiler and the base's core: 0.5 1. Head: "argument 1: expected f64[], got i32[] — a list
never widens".

Same fault:
- `e10.vl`: `first(xs, big)` with `xs = [1, 2, 3]` held in a `const` and `big(x: f64)`: base 2, head
  the same type error.
- `e8.vl`, `c12.vl`: `mapv(m, halfF)` and `mapv(m, tripL)` on a `Map<string, i32>`: base 0.5 3, head
  "expected Map<string, f64>, got Map<string, i32>" (and `i64`).
- `e7.vl`: `fold(xs, z, addL)` with `addL(a: i64, b: i32)` and `fold(xs, 0.5, addF)`: base
  4000000000 4000000000.5 4000000000, head type error. Today's refuses the third line of this file
  itself, so only the first two count.
- `e6.vl`: `keep(pos, xs)` with the function first: base 2, head and today's refuse. This one today's
  compiler refuses too, so it is the spec's call which is right; the four above are not.

What still runs: the same calls with a list literal as the argument (`each([1, 2], halfF)`), with an
`i64` function over an untyped `const xs = [1, 2]` (`e2.vl`), with a union or nullable parameter
(`e3`, `e4`), and a plain `ap(halfF, n)` with `n` an `i32` variable (`e5`).

## What else was tried (no fault)

- **One set under several names, 28 programs** (`a*`): records that met in a list, a map, an `if`,
  a `match`, a `let`, a field of another record, three levels deep, lists of functions inside
  records, a function written through one name and called through each other name, before and
  after the meeting, by a callee, with closures that capture. 19 print today's answers; 8 more run
  where today's compiler refuses, each right by hand (`a2`, `a5`, `a7`, `a15`, `a17`, `a18`, `a19`,
  `a22`, `a27`, `a6b`); `a3`, `a9`, `a6` are still refused by name.
- **Lambdas at a place, 15 programs** (`b*`): the result the place asks is taken as if written, and
  the arithmetic is still the parameter's (`(a) => a * 100000 * 100000` at `(i32) => i64` wraps as
  today's does with the result written, `bx1.vl`), through nested lambdas, unions with null and
  with a function type of another length, records, lists, maps, results that are unions, literal
  unions, lists, in loops and through function values.
- **Type parameters from functions, 17 other programs** (`c*`): two errors that must stay stay
  (`c2e`, `c7e`); the rest print today's answers. `e12.vl` (`pipe(1, [halfF])`) runs where today's
  and the base refuse, and prints 0.5: the function's written `f64` decides there too.
- **A written type handed on** (`d*`): every program of mine is still "not built yet: a function at
  a type with other parameters than the one it has" on base and head alike, so only the test's own
  shape (through a generic) is built.
- **Kept builds, 28 steps in three folders** (`scn/k1` a record and a list of another module that
  meet in the importer, `k2` lambdas at a type whose result the other module rewrites, `k3` a
  function of another module whose written types bind the type parameters): each step equals a
  fresh build. 29 programs at `-O` print the same as plain.
- **Repo programs** against the base. The 14,406 in the old spelling: nothing lost, 64 newly right;
  `generics/error-lambda-bound-fn-list-result-at-generic-union-elem` is refused again as its
  `@error-at` asks. The 2,241 files that write `Map<`: 2,223 identical, 16 newly run and each
  prints what today's compiler prints, 2 refused in other words.
- Not from this PR's change of answers, but its words moved: `inference/result-told-apart-by-written-types`
  runs on today's compiler ("x two false false") and is a type error on base ("field `v`: expected
  () => F0, got function") and head ("expected {t: "a", v: i32}, got F0 | F1 | F2") alike.

## Second round: the repair at a2160a8e: OK to merge

Built and run against batch 1225s (45b91801), reviewer on Fable 5.2.

- Finding 1 is fixed: `e1`, `e8`, `e10`, `c12` and `e7` print today's answers again. `e6`
  (`keep(pos, xs)`, function first) and the third line of `e7` now run too, where today's compiler
  refuses them, and print the right numbers (2 3 1 and 4000000000); the author's note says they stay
  refused, so that is worth a look, but nothing in them is wrong.
- What must stay refused is: a function of a narrower or another parameter over a named list
  (`g1e`–`g4e`), over a list inside a record, a `readonly` list and a map (`g5e`, `g6e`, `g9e`), and a
  `(T) => T` function whose result the list could not hold (`g7e`, `g7f`).
- 12 new programs that today's compiler runs print its answers: a named list inside a record handed
  on through a second generic function, `readonly A[]` over a plain and a `readonly` list, a list and
  a plain value binding one parameter (`ins(fs, n, halfF)`), a map and a function over its values,
  two lists and a two-parameter function, lists of lists, a list of records, `T | null` (`g5`–`g12`).
- The other 86 programs of the first round give the same on first head, batch and repair.
- Kept builds: 36 steps in four folders equal fresh builds (`scn/k4` new: the other module changes
  the function's written types and the list's element type; step 5 is rightly refused).
- Repo programs against the batch: all 14,406 old-spelling and all 2,241 `Map<` files identical.
