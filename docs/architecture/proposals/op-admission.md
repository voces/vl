# Structural operation admission (`op-admission`)

[Architecture](../README.md) › [Proposals](README.md) › `op-admission`

**Status:** planned

**Invariant.** An operation is admitted by `supports(ty, op)`, a structural relation computed from
a type's shape and stored form; over a union it is defined iff it is defined on every member's
base type.

## How it works

- **The fact.** `supports(ty, op)`: whether operation `op` (equality, ordering, arithmetic,
  indexing, member access, iteration, rendering, cast, keying a collection) is defined on `ty`,
  with the reason when it is not. It is computed once per (type, operation) and memoized.
- **The rules**, each stated once over the type's shape:
  - a union is equatable iff every member is (equality's plan is [`eq-plan`](eq-plan.md));
  - an operation over a union is defined iff it is defined on every member's base type, where a
    literal member's base is its primitive and built-in methods count as defined;
  - any hashable `K` keys a collection, decided per instance from the solved `K`;
  - a nullable widening of a record field is a delivery (see [`built-ty`](built-ty.md)), not a
    layout join, so it is admitted wherever the delivery is.
- **Who decides.** The checker, from the normalized type. The stored form enters only where the
  design ties an operation to it (a vector has no single truth value).
- **Who reads.** Every checker admission site: the binary operators, member access, indexing,
  `for`, interpolation and `as`. Each asks the relation and renders its reason; none keeps a
  per-kind table of its own.

## Interface

- **Producers** (write the fact): the relation, memoized per (type, operation).
- **Readers** (consume it): every checker site that admits or refuses an operation.

## Entry points

Today's code this reads or replaces:

- `compiler/check_ty_relate.vl:isEquatable`: the per-kind equality table; replaced.
- `compiler/check_ty_relate.vl:eqRefusals`: the equality refusal; reads the relation.
- `compiler/check_ty_rep.vl:mapKeyTySupported`: the key-type gate; replaced by "any hashable `K`".
- `compiler/check_relate_core.vl:tplUnionRendersTy`: the interpolation walk over a union; replaced.

## Replaces

- `compiler/check_ty_relate.vl:isEquatable`'s per-kind cases and
  `compiler/check_ty_rep.vl:mapKeyTySupported`'s key gate.
- The list-only and map-only member arms.
- `compiler/check_relate_core.vl:tplUnionRendersTy`'s walk and the `as%` scalar path.
- The index and `for` arms' own softening of a union receiver.

## How it is checked

Not checked mechanically yet. When built, a capability-probe template per operation over union,
literal-union and nullable-field shapes (`scripts/capability-probes.vl`), each graded against the
oracle; a refusal must name the member that lacks the operation.

## Prevents by construction

One admission site accepting a shape another refuses, and an operation refused over a union
whose every member supports it.

## Open questions

- Which built-in methods count as defined on a literal member's base type.
- Whether "hashable" is a structural property of the type or a ruled list of kinds.

## Status and gaps

planned: today each admission site keeps its own per-kind table.

- Unions refused for an operation every member supports.
- Collection keys refused for a hashable type outside the gate's list.
- Interpolation and casts of a union decided by a separate walk.
- Nullable field widenings treated as layout joins.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- Refusals graded by contract or mechanism: from `docs/internals/check-reject-audit-2026-09.md`
- Struct keys: from `docs/internals/a15-2-struct-keys-design.md`
