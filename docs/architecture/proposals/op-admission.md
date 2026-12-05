# Structural operation admission (`op-admission`)

[Architecture](../README.md) › [Proposals](README.md) › `op-admission`

**Status:** planned

**Invariant.** An operation is admitted by `supports(ty, op)`, one structural relation over a type's
shape and stored form; over a union it holds iff it holds on every member's base type.

## Prevents by construction

One admission site accepting a shape another refuses, or a union refused that every member supports.

## Interface

- **Producer:** the relation, memoized per (type, operation), with a reason when undefined. A
  literal member's base is its primitive; any hashable `K` keys a collection; a nullable field
  widening is a delivery ([`built-ty`](built-ty.md)); union equality is [`eq-plan`](eq-plan.md).
- **Readers:** every checker admission site (binary operators, member access, indexing, `for`,
  interpolation, `as`), each rendering the relation's reason with no per-kind table of its own;
  `compiler/check_ty_relate.vl:eqRefusals` among them.

## How it would be built

Its first case is the string-literal-union rule; the equatability gate
(`compiler/check_ty_relate.vl:isEquatable`) and the union member-access check consume it. It deletes
`compiler/check_ty_relate.vl:isEquatable`'s per-kind cases,
`compiler/check_ty_rep.vl:mapKeyTySupported`'s key gate, the list-only and map-only member arms,
`compiler/check_relate_core.vl:tplUnionRendersTy`'s walk and the `as%` scalar path, and the index
and `for` arms' own softening of a union receiver.

## Open questions

- Which built-in methods count as defined on a literal member's base type.
- Whether "hashable" is a structural property of the type or a ruled list of kinds.
