# Solved types for every un-annotated place (`place-solve`)

[Architecture](../README.md) › [Proposals](README.md) › `place-solve`

**Status:** planned

**Invariant.** Every un-annotated place (local, field, module binding, open container element) has
its type solved from all of its writes and deliveries before any reader is judged.

## How it works

- **The fact.** `tyOf(place)` for every place with no annotation: an un-annotated local, record
  field or module binding, and the element (or key and value) of an open `[]` or `Map()`.
- **Who decides.** One whole-module pass. Each such place gets a type variable. Every write to
  the place and every delivery of it (as an argument, a return, a field or element store, a
  binding) adds a constraint. The pass solves all of them together, before narrowing and before
  any reader is judged.
- **What it removes.** Because the solution uses every write and delivery, there is no first
  destination that wins, no narrowing computed on a type that is still open, and no answer that
  depends on which declaration the check reached first.
- **Widening.** Whether a later write widens the place or is refused against the earlier ones is
  a rule of the solver, stated once, the same for numeric and `null` writes.
- **Relation to hole inference.** This is the constraint scheme of
  [`hole-infer`](../hole-infer/README.md), extended from un-annotated parameters to every
  un-annotated place.

## Interface

- **Producers** (write the fact): the module-wide solve, after constraint collection.
- **Readers** (consume it): narrowing, every checker judge of a read, defaulting.

## Entry points

Today's code this reads or replaces:

- `compiler/check_assignable.vl:solvePlain`: today's solver for a hole's constraints; extended.
- `compiler/check_cstr_rows.vl:noteArgCstr`: an argument constraint; the collection side.
- `compiler/check_narrow_flow.vl:pinOpenRowFromDest`: pins an open element at its first closed destination; replaced.
- `compiler/check_top_level.vl:progCheckCalleeFirst`: checks a callee before its caller to escape source order; replaced.
- `compiler/check_node_tys.vl:nodeTyIxOf`: the per-node type column readers consult.

## Replaces

- "First destination wins" adaptation, including
  `compiler/check_narrow_flow.vl:pinOpenRowFromDest` and
  `compiler/check_narrow_flow.vl:pinOpenReadFromDest`.
- Narrowings computed on an open type.
- Declaration-order dependence and `compiler/check_top_level.vl:progCheckCalleeFirst`'s special
  cases.
- The asymmetry between numeric and `null` widening of a place.

## How it is checked

Not checked mechanically yet. When built, a capability-probe family that permutes declaration
order and write order over un-annotated places and requires the same outcome
(`scripts/capability-probes.vl`).

## Prevents by construction

A place's type depending on which write, delivery or declaration the check met first.

## Open questions

- The widening rule: whether writes widen a place's type or a disagreeing write is refused.
- Whether the solve is per module or whole-program for module bindings read across modules.

## Status and gaps

planned: today un-annotated parameters are solved; other places take the first type they meet.

- Open container elements pinned by their first closed destination.
- Narrowing of a place whose type is not yet settled.
- Outcomes that change when declarations are reordered.
- Numeric and `null` writes widening a place differently.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- The constraint scheme: from `docs/internals/l2-inferred-interfaces-design.md`
- Writes through narrowed parameters: from `docs/internals/write-inference-through-narrowed-params.md`
