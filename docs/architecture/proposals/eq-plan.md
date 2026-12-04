# Equality as one derived plan (`eq-plan`)

[Architecture](../README.md) › [Proposals](README.md) › `eq-plan`

**Status:** planned

**Invariant.** Whether `==` is defined on a type, and how it is computed, is decided by
`eqPlan(ty)`, one memoized walk with no depth bound that both the checker's refusal and the
emitter's helper read.

## How it works

- **The fact.** `eqPlan(ty)` is either "not equatable, because X" or one compare helper per
  (type, rep) pair. Equatability is a property of the normalized type, never of storage.
- **How it is computed.** One recursive walk over the type with a seen set and a memo table:
  - a scalar compares by value; a vector is not equatable;
  - a list compares by length, then element-wise through the element's plan;
  - a record compares field-wise through each field's plan;
  - a union compares tag first (different tags are unequal), then the matching arm pair; a
    union against a concrete value is a tag test, then the payload;
  - a map compares as a key set, then each key's values;
  - a function value compares by identity.
  A type met again on the walk refers to its own entry, so a recursive type terminates without
  a depth bound.
- **What stays refused** is the design's rule, stated once in the plan: a type that is not
  equatable, a pair of operands sharing no value, a lossy number pair, and a vector.
- **Who reads.**
  - The checker refuses an `==` or `!=` only from the plan's "not equatable" answer and its reason.
  - The IR builder builds one equality op for every `==`/`!=` that is not a `null` literal test.
  - Lowering recurses on the two operands' reps and mints one helper per interned (left, right)
    rep pair. The helper is reserved before its body is written, so a child pair that reaches
    the same pair calls it, and a recursive record or union terminates by self-call.

The operand types the plan is asked about come from the delivery relation, where the two operands
are a symmetric delivery position (see [`built-ty`](built-ty.md)).

## Interface

- **Producers** (write the fact): the plan walk, memoized per type.
- **Readers** (consume it): the checker's equality refusal; the IR builder's equality op; the
  lowering's per-rep-pair helper.

## Entry points

Today's code this reads or replaces:

- `compiler/check_ty_relate.vl:isEquatable`: today's structural gate; becomes the plan's walk.
- `compiler/check_ty_relate.vl:eqCmpKindOfTy`: the emitter-capability gate mirrored in the checker; replaced.
- `compiler/check_ty_relate.vl:eqRefusals`: the one refusal home; keeps only design branches.
- `compiler/ir_build.vl:structEqOp`: the record compare op; folded into the one op.
- `compiler/ir_build.vl:unionEq`: the union compare op and its staged, cross-number and variant siblings.
- `compiler/ir_build.vl:listEq`: the list compare op; folded into the one op.
- `compiler/ir_build.vl:irClaimEqHelp`: today's per-row compare helper; becomes the per-rep-pair helper.

## Replaces

- `compiler/check_ty_relate.vl:eqCmpKindOfTy` and the checker's capability gate in
  `compiler/check_ty_relate.vl:eqRefusals`.
- The per-shape compare ops in the builder and their lowering (`compiler/ir_build.vl:structEqOp`,
  `compiler/ir_build.vl:unionEq`, `compiler/ir_build.vl:listEq`, `compiler/ir_lower.vl:unionEq`
  and siblings), and the legacy list and record compare cores they call.
- Any depth bound on a type walk that answers an equality question.

## How it is checked

Not checked mechanically yet. When built, a capability-probe template over union, record, list
and recursive shapes is graded against the oracle (`scripts/capability-probes.vl`), and the
verifier refuses an equality op whose operand reps have no helper.

## Prevents by construction

The checker and the emitter disagreeing on whether, or how, two values compare; and a compiler
trap on a recursive type.

## Open questions

- Whether a map compare and a union-of-records compare land with the generator or wait, by
  how cheaply each falls out of the recursion.
- Whether the plan's memo is per compilation or per instance key.

## Status and gaps

planned: today equality is a structural gate plus an emitter-capability gate, and one compare
core or routing arm per shape.

- Shapes the checker admits that the emitter has no compare for.
- Depth-bounded walks that answer differently from the unbounded gate.
- Recursive tagged unions that reach a compare core with no self-call.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- Union compare by tag and arm: from `docs/internals/unboxed-union-rep-design.md`
