# Solved types for every un-annotated place (`place-solve`)

[Architecture](../README.md) › [Proposals](README.md) › `place-solve`

**Status:** planned

**Invariant.** Every un-annotated place (local, field, module binding, open container element) has
its type solved from all of its writes and deliveries before any reader is judged.

## Prevents by construction

A place's type depending on which write, delivery or declaration the check met first.

## Interface

- **Producer:** one whole-module solve. Each un-annotated place gets a type variable; every write
  and delivery adds a constraint (`compiler/check_cstr_rows.vl:noteArgCstr` on the collection side),
  solved together by `compiler/check_assignable.vl:solvePlain` before narrowing. It extends the
  constraint scheme of [`hole-infer`](../hole-infer/README.md) from parameters to every place.
  The solve is per module ([modules.md §M7.1](../../spec/modules.md#m7-1)): a module binding takes
  the type its own module's writes give it, and an importer's write
  ([modules.md §M2.3](../../spec/modules.md#m2-3)) is checked against that type and never changes it.
- **Readers:** narrowing, every checker judge of a read (through
  `compiler/check_node_tys.vl:nodeTyIxOf`), defaulting.

## How it would be built

Parked on L2. It deletes "first destination wins" adaptation
(`compiler/check_narrow_flow.vl:pinOpenRowFromDest`, `compiler/check_narrow_flow.vl:pinOpenReadFromDest`),
narrowings computed on an open type, declaration-order dependence with
`compiler/check_top_level.vl:progCheckCalleeFirst`'s special cases, and the asymmetry between
numeric and `null` widening, which becomes one solver rule.

## Open questions

- The widening rule: whether writes widen a place's type or a disagreeing write is refused.
