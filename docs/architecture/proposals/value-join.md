# One value join and one contextual-typing rule (`value-join`)

[Architecture](../README.md) › [Proposals](README.md) › `value-join`

**Status:** planned

**Invariant.** `??`, the value `if` and `match` arms share one covariant join, and a literal checked
against a union picks its arm by one contextual-typing rule.

## How it works

- **The join.** `join(a, b)`: the least type both operands deliver to, computed covariantly
  through the type's structure, including a function type's result. It is one function, and
  every value-producing branch construct calls it:
  - `a ?? b` joins the non-null part of `a` with `b`;
  - a value `if` joins its arms;
  - a `match` joins its arms in order.
  Each arm is then delivered at the joined type through the delivery relation of
  [`built-ty`](built-ty.md), so the join decides the type and the relation decides any
  conversion.
- **The contextual-typing rule.** A literal checked against a union picks its arm by
  discriminant first, and only then widens. This holds when the arm holds an open type
  parameter: the discriminant names the arm, and the parameter is solved from the literal's
  fields inside that arm.
- **Who decides.** The checker, at the construct, from the arm types (and the expected type for
  the contextual rule).
- **Who reads.** The construct's result type, and through it every reader of the construct.

## Interface

- **Producers** (write the fact): the one join; the one contextual rule.
- **Readers** (consume it): the result type of `??`, `if` and `match`; the arm deliveries.

## Entry points

Today's code this reads or replaces:

- `compiler/check_operators.vl:coalLitJoinOf`: the `??` join; replaced by the one join.
- `compiler/check_if_value.vl:ifArmValTy`: a value `if` arm's type; feeds the one join.
- `compiler/check_match.vl:matchArmsJoin`: the `match` join; replaced by the one join.
- `compiler/check_fit_rules.vl:litJoinOf`: a literal-aware join; folded in.
- `compiler/check_union_arm.vl:recArmOf`: picks a record literal's union arm; becomes the contextual rule.
- `compiler/check_leaf_steps.vl:openFitArmOf`: fits a literal to an arm with an open parameter; folded in.

## Replaces

- The separate joins of `??`, `if` and `match`
  (`compiler/check_operators.vl:coalLitJoinOf`, `compiler/check_match.vl:matchArmsJoin`,
  `compiler/check_fit_rules.vl:litJoinOf`).
- The arm choices that widen before testing the discriminant.

## How it is checked

Not checked mechanically yet. When built, a capability-probe template that writes one pair of arm
types through `??`, `if` and `match` and requires one result type
(`scripts/capability-probes.vl`).

## Prevents by construction

Two branch constructs giving the same arms different result types, and a literal landing in the
wrong union arm because it was widened first.

## Open questions

- Whether a join of two function types with different parameter types meets them
  (contravariantly) or refuses.
- Whether the contextual rule applies when the discriminant is itself a type parameter.

## Status and gaps

planned: today each construct has its own join and arm choice.

- Function results joined by one construct and refused by another.
- A literal against a union with an open parameter widened before its arm is picked.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- Literal unions: from `docs/internals/litunion-compact-rep-design.md`
