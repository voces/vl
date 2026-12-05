# Programs typed by inference in the typed generator (`gen-erase`)

[Architecture](../README.md) › [Proposals](README.md) › `gen-erase`

**Status:** planned

**Invariant.** The typed generator writes each program at the types it intends, then erases an
annotation only where the checker's inference contract says the erased place infers that same type.
A program the oracle runs and the checker refuses after an erasure is a clause-2 find. A program
whose output then changes is a clause-1 find.

## Prevents by construction

The generator reaching only programs whose every inferred place it spelled itself. Today
`scripts/oracle/gen_typed.ts:Gen` builds an expression at a known type and erases an annotation in
only three places: a generic's or concrete function's parameters (the hole spelling), and a lambda's
parameters. Most open function-storage and template-versus-instance witnesses are typed only by
inference over later uses:
- an empty container typed by its later writes;
- a hole function's parameter handed a function and called at two types;
- a record of functions handed to a hole parameter and written through it;
- a hole function stored into a container at one signature and called at another.

The generator writes none of these.

## Interface

- **Producer:** one table of erasure classes in `scripts/oracle/gen_typed.ts`. Each row names a
  place class, the uses the generator records for it, and the legality rule: the inference fact,
  from [`hole-infer`](../hole-infer/README.md), [`list-elem-fact`](list-elem-fact.md) or
  [`place-solve`](place-solve.md), under which the erased place infers the intended type. A new class
  is a row, not a code path.

  | class | place | erasable when |
  |---|---|---|
  | M | `let x: T = []` / `Map()` | a write of `T`'s element in the same frame types it (`list-elem-fact`) |
  | P | a concrete function's parameter | every call and every value delivery passes the same type (`hole-infer`) |
  | P1 | a parameter called inside the body | the argument is a hole function value and the calls fix its instances |
  | F | a parameter of record type with function fields | each call hands a literal of that record |
  | R | a function's result | the body's join is the declared result, with no wider union |
  | U | a lambda's parameter | the destination states its type, or the body and calls fix it |
- **Producer:** the erasure decisions draw from their own RNG stream, seeded per cell apart from
  the structure stream. Adding a class leaves every cell's structure as it was, and a baseline
  change reads as the erasures' effect.
- **Readers:** the tree's existing `ann` marks (St), which `scripts/oracle/minimise_typed.ts:reduceCell`
  already toggles in its ablation, so a reduced witness shows which erasure it needs. The pinned gate
  and the nightly read the result unchanged. The typed reach report, which counts the open F1/F2
  witnesses whose failure a generated cell shares, measures each class.

## How it would be built

One class per PR, in order of the open witnesses each targets (P1, M, F, then R). Each PR states:
- the reach report before and after on 8,000 fresh-seed cells;
- the strict reach: new hits minimised, a hit counting only while the reduced witness needs the erasure;
- the check-refusal share; erasures get their own budget under the gate's 10% ceiling.

It supersedes the per-place hole spellings in `scripts/oracle/gen_typed.ts:Gen` (the hole choice in
the concrete, generic and lambda writers), which become rows P, P (generic), and U.

**Prototype measurement (M only, not committed).** Seed 70304, 2,000 cells:
- 57 cells had an erasable `let x: T = []` or `Map()`; 27 of them fail, against about 17% of cells normally.
- The failures fall in three checker-inference families: an `if` join reading an element of a list
  nothing writes (13 compiler traps), a `for` over a list no write has reached (11 check refusals), and
  a `??` fallback that does not bound an unwritten map's value (3 check refusals, newly filed).
- Strict reach on the open F1/F2 witnesses: 0.

So erasure finds checker-inference defects at a high rate. Matching the hand-written F1/F2 witness
shapes needs the P1 and F classes, whose legality rules depend on which instances a call fixes.

## Open questions

- Whether erasure check refusals count under the gate's single 10% ceiling or a budget of their own.
- Whether a class the design refuses (an erasure whose inferred type differs by rule, such as a
  literal against a union) is dropped or kept as a refusal probe that must stay refused.
- Whether the checker can report a place's inferred type (a `vl check` dump), so a class could be
  graded by intended-versus-inferred type directly instead of by outcomes alone.
