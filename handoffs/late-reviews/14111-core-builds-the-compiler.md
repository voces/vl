# #14111 at d4a27d3d (C161, the new core builds the whole compiler): OK to merge

Built the head (r11) on master 17fdb033. Base for comparisons: r10 (the same master with
#14110, whose plain builds differ only in float casts). Programs: tools/late-reviews/14111/.

## The places its author named

- `unions.vl:isSameIn` / `isRecordIn` (a tested value handed on as the same reference): `b1` to
  `b3`. A value shown not to be one member goes to a function, a list, a second name and a
  narrower nullable place, is written through each and read through the first name; the same
  with a field held as `i32 | string` in one member and `i32` or `string` in others, from a record's
  field, in a linked list, through `match`, and compared with `==`. All as today's compiler, plain
  and `-O`.
- `storage.vl:layoutsOf` with `program.vl:madeBy` (a type test asks only about records that are
  made): `a1` to `a5` (a record made only inside a loop in an `if`, through a generic function, in
  a map, in a field; a member that is never made). Kept builds, since a module that tests is
  reused while another starts or stops making the record: `scn/k1` (a third member appears,
  goes, comes back from a list in a helper, then only one member is left) and `scn/k2` (a member
  first made in a module two imports away, then changed there): 10 steps, check, run and bytes
  equal a build from nothing. Not tried: a record that only the host makes.
- `stmts.vl` (no code for what nothing reaches), `oneOfWays` / `ofWays`: `l1` to `l3` print after a
  labelled block left early, a loop left by `break` behind a `continue`, a `for` whose body returns,
  `??` with a call that never returns, a lambda that returns, a `match` and an `if` chain with an
  arm that never returns, a value-`if` whose `else` returns, a method call on each member. All
  as today's (`l3` today's cannot build; the head's answers are right by hand).
- `nulls.vl:capturedKnown` (N5.3): a `let` that a sibling function, a later line or a lambda sets to
  null or another type is still refused where a stored function reads it (`n1e`, `n3e`, `n5e`,
  `n6e`); parameters behind a test, kept by functions in a list and a function that returns one,
  run (`n4`, newly right).

## Whole runs

- 14,406 repo programs against the base: 7 newly right, nothing lost, no valid program moved
  from "not built yet" to a type error.
- 6,000 random programs with known answers (tools/core-tests, seed 61): 5,644 right against
  5,635 on the base, the rest refused by name. The same five are wrong on both (below).

## Older, on master's core too (not this PR's)

Found by the random run, the same on the base. In tools/late-reviews/14111/older/:
- `p61_653-reduced.vl`: a `let p18: W2` filled field by field, `p18.next = a14` with `a14: K1 | W2`
  into `next: K1 | null`. Today's refuses (a W2 cannot share K1's layout); the core builds it and
  the program stops with "null reference".
- `p61_585`, `p61_1068`: an `is` answer differs from the generator's model (`is ?` against
  `last:K1(-4)`, `is K1(1)` against `is ?`). May be the model (N2.2); not looked into.

## For whoever merges it beside #14096

Both build N5.3: this PR in `nulls.vl:capturedKnown` with `closures.vl:newFunction`, #14096's third
part in `nulls.vl:isKept` and `functions.vl:captured`. One of the two has to go at the merge.
