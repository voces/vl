# Programs typed by inference in the typed generator (`gen-erase`)

[Architecture](README.md) › `gen-erase`

**Status:** partial

**Invariant.** The typed generator writes each program at the types it intends, then erases an
annotation only where the checker's inference contract says the erased place infers that same type.
A program the oracle runs and the checker refuses after an erasure is a clause-2 find. A program
whose output then changes is a clause-1 find.

## How it works

`scripts/oracle/gen_typed.ts:Gen` builds every expression at a known type, as the
[`oracle`](oracle.md) page describes. An erasure then removes the annotation of a place whose type
the checker infers from its uses, so the program exercises the inference instead of the annotation.
Each class of place has a legality rule: the inference fact under which the erased place infers the
intended type. It comes from [`hole-infer`](hole-infer/README.md),
[`list-elem-fact`](proposals/list-elem-fact.md) or [`place-solve`](proposals/place-solve.md).

| class | place | erasable when | state |
|---|---|---|---|
| U | a lambda's parameter | the destination states its type, or the body and calls fix it | built (structure stream) |
| P | a concrete or generic function's parameters | every call and every value delivery passes the same type | built (structure stream) |
| P1 | a function-typed parameter of a concrete function | its calls' arguments type it; a call may hand a hole function value, which the call instances | built (erasure stream) |
| M | `let x: T = []` / `Map()` | a write of `T`'s element in the same frame types it | prototyped |
| F | a parameter of record type with function fields | each call hands a literal of that record | planned |
| R | a function's result | the body's join is the declared result, with no wider union | planned |

The erasure decisions draw from their own RNG stream (`Gen.er`), seeded per cell apart from the
structure stream. Adding a class leaves the structure of every cell it does not erase as it was,
so a baseline change reads as the erasures' effect. The one exception: a writer attempt the
generator discards after an erasure decision was drawn in it. That cell carries the decision's tag
too, so "a cell changes only where an erasure decision fired" holds by tag.

## Interface

- **Producer:** the erasure classes in `scripts/oracle/gen_typed.ts:Gen`. P1 marks the parameters it
  leaves unannotated on the function's scope entry (`bare`), and the call writers give an
  unannotated parameter's argument no stated type, as they do for a hole function's.
- **Readers:** the tree's `ann` marks, which `scripts/oracle/minimise_typed.ts:reduceCell` toggles in
  its ablation, so a reduced witness shows which erasure it needs. The pinned gate and the nightly
  read the result unchanged. The typed reach report counts the open F1/F2 witnesses whose failure a
  generated cell shares; it measures each class.

## How it is checked

Each class lands as one PR, which states:
- the reach report before and after on 8,000 fresh-seed cells;
- the strict reach: new hits minimised, a hit counting only while the reduced witness needs the erasure;
- the class's check-refusal share, reported and not gated.

The pinned set's stability is checked by regenerating the 600 pinned cells before and after: every
cell that differs carries an erasure tag.

## Prevents by construction

The generator reaching only programs whose every inferred place it spelled itself. Most open
function-storage and template-versus-instance witnesses are typed only by inference over later uses:
an empty container typed by its writes, a hole function's parameter handed a function, a record of
functions handed to a hole parameter, a hole function stored at one signature and called at another.

## Status and gaps

- **P1 (built).** On 8,000 fresh-seed cells, 828 carry a P1 decision. Reach is unchanged at 13 of 33
  rows with a specific key, and strict reach is 0. P1's failures name one new family and faces of
  four filed ones. Check refusals among erased cells: 4.3%.
- **M (prototyped).** On 2,000 cells, 27 of the 57 with an erasable binding fail, against about 17%
  of cells normally. The failures fall in three checker-inference families, one of them newly filed.
- **Gap:** the classes are not yet one table. U and P are the hole spellings in the lambda, concrete
  and generic writers, drawn from the structure stream; moving them to the erasure stream reshuffles
  the pinned set once. P1 is written at its two sites (the parameter writer and the call writers).
- **Gap:** F and R are not built.

## Rulings

Coordinator rulings, 2026-12-05:
- The proposal is approved; P1 is built first.
- A class's check-refusal share is reported per class in its PR body and is not a gate. A refusal of
  an erased spelling the design permits is a checker-inference find: it is filed or attached.
- A class whose erasure the design refuses (an annotation the language requires) is kept as a
  refusal probe, one cell, that must stay refused; it is not dropped.
- A `vl check` dump of a place's inferred type, to grade a class by intended against inferred type,
  is future work, out of scope now.
- The separate erasure stream stands; the pinned set is kept stable.
