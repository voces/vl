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
| P1 | a function-typed parameter that states no type: a concrete function's, erased, or one parameter retyped to an instance of a hole function in scope | its calls' arguments type it; a call may hand a hole function value, which the call instances | built (erasure stream) |
| M | `let x: T = []` / `Map()` | a write of `T`'s element in the same frame types it | prototyped |
| F | a parameter of record type with function fields | each call hands a literal of that record | planned |
| R | a function's result | the body's join is the declared result, with no wider union | planned |

A class whose erasure the design refuses (an annotation the language requires) is kept as a refusal
probe of one cell that must stay refused, not dropped.

Each class draws its decisions from its own RNG stream (`Gen.erOf`), seeded per cell and per class
apart from the structure stream. Adding a class moves neither the structure of a cell it does not
erase nor another class's decisions, so a baseline change reads as the new class's effect. The one
exception is a writer attempt the generator discards after a decision was drawn in it; that cell
carries the decision's tag too, so "a cell changes only where an erasure decision fired" holds by
tag. A function P1 erased that no call reaches exercises no inference and is tagged apart
(`erase:p1-uncalled`).

## Interface

- **Producer:** the erasure classes in `scripts/oracle/gen_typed.ts:Gen`. P1 marks the parameters it
  leaves unannotated on the function's scope entry (`bare`), and the call writers give an
  unannotated parameter's argument no stated type, as they do for a hole function's.
- **Readers:** the tree's annotation marks (a binding's `ann`, an erased parameter's `pann`), which
  `scripts/oracle/minimise_typed.ts:reduceCell` toggles in its ablation, so a reduced witness shows
  which erasure it needs ("parameter annotated"). The pinned gate and the nightly
  read the result unchanged. The typed reach report counts the open F1/F2 witnesses whose failure a
  generated cell shares; it measures each class.

## How it is checked

Each class lands as one PR, which states:
- the reach report before and after on 8,000 fresh-seed cells;
- the strict reach: new hits minimised, a hit counting only while the reduced witness needs the erasure;
- the class's check-refusal share, reported and not gated; a refusal of an erased spelling the design
  permits is a checker-inference find, filed or attached. The share is not gated because gating it
  would hide exactly the clause-2 finds the class exists to produce.

The pinned set's stability is checked by regenerating the 600 pinned cells before and after: every
cell that differs carries an erasure tag.

## Prevents by construction

The generator reaching only programs whose every inferred place it spelled itself. Most open
function-storage and template-versus-instance witnesses are typed only by inference over later uses:
an empty container typed by its writes, a hole function's parameter handed a function, a record of
functions handed to a hole parameter, a hole function stored at one signature and called at another.

## Status and gaps

- **U, P and P1** are built; **M** is prototyped; **F** and **R** are not built. Each class's reach
  and refusal share are in the PR that built it.
- **Gap:** the classes are not yet one table. "Parameter `i` states no type" has two encodings, a
  function's `hole` and P1's `bare`, which each call writer recombines. The step is one per-parameter
  `stated: boolean[]` on the function's scope entry (a hole function's all false), read by both call
  writers and by P1's argument choice; U, P and P1 then set it from the class table, and U and P move
  to the erasure streams (reshuffling the pinned set once).
- **Gap:** a `vl check` dump of a place's inferred type, to grade a class by intended against
  inferred type rather than by outcomes, is future work.
