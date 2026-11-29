# L2 S3.4d: the generic-member and path facts, which one first (lane CENSUS), 2026-11-29

This follows `2026-11-29-l2-untried-late-sets.md`. Its population is the 221 sets the late tag
decision alone decides: 125 `tests/cases` programs at master `8860a4636`. Design only, nothing
built.

## The two axes

The class probe traces each late call's callee back to its origin. It records whether the origin
is a hole parameter reached through a path (index, field, map `.get`, const or written alias, or a
list literal of the parameter), and whether the set has a generic member.

| | non-generic | generic member | total |
| --- | ---: | ---: | ---: |
| PATH (the callee reads a hole parameter through a path) | 49 | 62 | 111 |
| not PATH: direct through the parameter, call result, type parameter, no parameter, no late call | 52 | 58 | 110 |
| total | 101 | 120 | 221 |

The non-PATH generic 58 are: 51 direct calls through the parameter, 3 self-applied calls and 4
declared type parameters.

## The ablation: two independent facts

Each program was graded with its generic members replaced by un-annotated twins
(`function same<T>(k: T): T` → `function same(k)`), and nothing else changed.

| program | untried sets | without the generic member |
| --- | ---: | ---: |
| `D17957`'s witness (direct, generic) | 1 | 0 |
| `functions/generic-fn-value-hole-alias-at-two-types.vl` | 1 | 0 |
| `functions/generic-fn-value-hole-recursive-at-two-types.vl` | 1 | 0 |
| `functions/generic-fn-value-hole-two-sources-at-two-types.vl` | 2 | 0 |
| `closures/listed-hole-fn-called-at-two-types.vl` (PATH, list literal) | 2 | 1 |
| `closures/list-of-hole-param-written-after-listing.vl` (PATH, list literal) | 2 | 2 |

- **A direct set with a generic member is untried because of that member.** Remove it and the
  check decides the set (4 of 4).
- **A PATH set stays untried without it** (2 of 2). The path is its own ingredient.

So (b), arrow facts that carry a generic member, and (a), the path fact, are not one fact.

## Which single change closes the most

- **(b) alone:** the generic member's arrow fact, an instance per call type. It closes the
  direct generic sets, which is up to 58. Of those, 51 are D17957's family, ablated 4 of 4. The 3
  self-applied and 4 type-parameter sets are not yet ablated. It closes none of the PATH 62 by
  itself, because the path is still missing.
- **(a) alone:** the path fact. It closes up to the 49 non-generic PATH sets. That needs the path
  family's own ablation of its 7 sub-shapes, which isn't done yet. It closes none of the 62, whose
  generic member is still missing.
- **(a) + (b):** up to 49 + 62 + 58 = 169 of 221.

**Recommendation: (b) first.**
- Its population (≈51 to 58) is about the same as (a)'s 49, and its mechanism is ablated where
  (a)'s isn't.
- It is a prerequisite for the 62 PATH sets: (a) built first leaves them untried until (b) lands.
- The fact means the same thing it does for a non-generic member: a member's results at the
  call's argument types. A generic member's results are asked per instance at those types.

Then (a), which closes the 49 and, with (b), the 62. The composed edge's 6 sets fall inside (a)
as a pin. The rest stay on their own rows: D17958–D17963, 52 sets.

## The bar, for (b)

The bar is as in the untried-set note:
- D17957's family moves from late to check, with each program's byte delta and output named;
- 0 runs → not-runs, in both drain orders;
- the freeze census does not rise;
- the codes 10/20/40 stay 0;
- L2 within +1%.
