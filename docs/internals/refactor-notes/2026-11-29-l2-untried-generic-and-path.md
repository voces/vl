# L2 S3.4d: the retry's entry point, the generic member and the path fact (lane CENSUS), 2026-11-29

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

## The check-time classes (corrected probe)

An earlier probe read the check's fact sets from inside the late round, where `fnTagDecide` has
already reset them. Its "no fact" class was therefore everything late-only that is not open, split
or refused. The fixed probe snapshots the fact sets and records whether the retry ran, at check
time:

| check-time class | non-PATH, non-generic | non-PATH, generic | PATH, non-generic | PATH, generic | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| fact-not-tried: an arrow fact names the set, but `ftTry`'s retry never visits it | 8 | 46 | 9 | 32 | 95 |
| tried: the retry runs and leaves the set untagged without refusing it | 15 | 0 | 11 | 0 | 26 |
| no fact | 29 | 12 | 29 | 30 | 100 |

The retry's entry point is the call loop in `fnTagDecide`. It visits only the sets that a
check-time call, a mint row or an escape goes through. A set whose calls all go through a hole
parameter carries no check-time call set, so the retry never asks about it, even when the facts
name it.

## The ablation: the generic member and the path are independent ingredients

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

- **A direct set with a generic member is late-only because of that member.** Remove it and the
  check decides the set (4 of 4).
- **A PATH set stays late-only without it** (2 of 2). The path is its own ingredient.

The generic member makes a direct set late-only, but not by lacking a fact: 78 of the 120 generic sets are fact-not-tried.

## Which single change closes the most

**(c) The retry visits every set an arrow fact names**, not only the sets check-time calls go
through.
- An experiment adds that one loop.
- Late-only sets fall from 221 to about 118 over the 125 programs.
- It loses 10 runs:
  - 8 of them are the written-`let` and parameter-seeded record shape (D17958's family). They
    fail with "cannot yet lower" and "ref valtype with no interned shape".
  - 1 is a mono "no reach" error.
  - 1 trips the second-decider internal error.

So the facts for a set that reaches a written binding the parameter seeds are not complete at
check time.

**Recommendation: (c) gated.** The retry visits fact-named sets, except a set that a written
binding or record seeded by a hole parameter holds. The gate is measured first: how many of the
95 it closes, and 0 runs → not-runs over all of `tests/cases` in both drain orders. The path fact
(a) and a generic-member fact are not needed for the fact-not-tried sets. They remain for the
100 sets with no fact.

## The bar, for (c)

The bar is as in the untried-set note:
- the sets (c) closes move from late to check, with each program's byte delta and output named;
- 0 runs → not-runs, in both drain orders;
- the freeze census does not rise;
- the codes 10/20/40 stay 0;
- L2 within +1%.
