# #14069 at a9fe5a39 (after 06f374c3: a write to an element starts a fact, `+=` reads what a test showed, one rule for a call read later)

**Verdict: OK. No wrong answer, no accepted mistake, nothing lost.** The first part of #14069 (06f374c3) is in
batch 12; this is for the commits after it, whichever pull request carries them.

## What was run

- 113 programs in `tools/late-reviews/14069/elements/` (`a1` to `a44`, `b1` to `b46`, `c1` to `c20`, `o1` to
  `o3`), each on today's compiler, batch 10's core and this head. The fact after `xs[0] = v` is ended by every
  writer tried: another name for the list (a parameter, a `const`, a destructured field, a row of a list of
  lists, the result of `map` or `filter`), a write at an index that may be 0 (`xs[i]`, `xs[j]` with `i == j`),
  a write of the variable in the index or of the list on the right side (`xs[i] = (i = 1)`, `zs[0] = (zs = ys).length`,
  `xss[0][0] = (xss[0] = q).length`), a holder replaced on the way (`h.r = q`, in the right side's call too),
  `insert`, `clear`, `sort`, `pop`, `fill`, a lambda made before or after the write, a stored function run by
  another function, a method, a function handed in, recursion in one and two functions (also through a record
  that holds the list, and through a function value), a loop that writes null at its end, `continue` to a
  label after the write, the null side of `&&`, an `if` used as a value.
- Where the head newly runs a program, today's compiler prints the same: `a11` (a whole number written into
  `(f64 | null)[]` and `(i64 | null)[]` reads as the element's type: 0.5, 8000000000), `a29`, `a44`, `b31`,
  `b33`, `b35`, `b43`, `c12`, `c16`, `c17`, `c18`. Plain and `-O` agree on these 13.
- `xs[0] += g()` and `o.k += g()` where `g` writes null there (`a32`, `b40`, `b41`, `k2`): the head runs them and
  prints what a read before the call gives (3, 6, 7 and 9). Today's compiler refuses these; the order is the one
  it uses on lists without null (`o1.vl`: both print 2 2 100 2 6 2).
- The 245 programs of the reviews of #14049 and the 16 of 06f374c3: 10 changed, all as meant (one real mistake
  that was named "not built yet" is an error again, three newly run with today's output, six say `null` where
  they said `i32 | null`).
- Kept builds, `elements/scn/k1` to `k3` (13 steps: a callee in another module that starts to write the
  element, to push and reverse, to write through a helper, a shared list written by a stored function, a
  holder whose list is replaced): a kept cache gives what a build from nothing gives, and the fact ends at
  the step where the callee begins to write.
- The repo's 14,406 programs against 06f374c3 (which equals batch 10): 5 changed. Two newly right
  (`generics/type-param-write-cell-reads-at-pin.vl`, `soundness/path-assignment-strips-null.vl`), one refusal
  now named, two stop at a later error that master has too (`generics/hole-param-written-into-nullable-place.vl`
  now reaches `lit("a")`, the text argument to an untyped parameter that the integrator gave to CORE-4b).

## Notes, none blocking

- A write at another written index or a `push` on the same list ends the fact with a plain type error
  (`c2`, `c3`, `c4`, `c6`, `a24`, `a28`, `a40`), and today's compiler runs these. N1.1 ends an element's fact at
  "a write to the container at any index", so the error is the spec's; these seven belong on C133's page.
  A write to another list is named "not built yet" (`c7`, `c8`), which fits.
- `b13.vl`, `b18.vl`: today's compiler accepts `zs[0] = (zs = ys).length` followed by `zs[0] + 1` and stops with
  "cast failure" at run time. The core refuses both.
