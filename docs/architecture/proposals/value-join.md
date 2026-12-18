# One value join and one contextual-typing rule (`value-join`)

[Architecture](../README.md) › [Proposals](README.md) › `value-join`

**Status:** planned. Built in part: in a generic template `if`, `match`, `??`, a list literal's
elements, the return set and a loop's `break` values meet their arms through one producer, with
the gaps [hole-infer](../hole-infer/README.md) names
(`compiler/check_value_join.vl:valueJoinArmTys`, a list or record literal arm's numbers at their
width beside another arm's parameter) and one apart rule
(`compiler/check_type_shape.vl:tyParamsPart`, in every join form). At a banked destination `??` and `if` share
`compiler/check_fit_rules.vl:litJoinOf`, and `compiler/check_unconsumed.vl:joinLeavesOf` banks it on
every `if`, `match`, loop and `??` a value reaches; `match` joins by `matchArmsJoin`, and with no
destination `??` joins by `compiler/check_operators.vl:coalJoinTys`. A `??` whose left has an
inference-hole member joins that member at its pin, through [hole-infer](../hole-infer/README.md)'s
`HD_COAL` derivation, and its other members by `coalJoinTys` (`coalHoleFaceJoin`); those members
skip the concrete `??` rule's `f32` adoption and literal-union fit. The concrete `??` builds a list
literal default at its left side's value, while the value `if` joins a list literal arm by T2.6 over
its element type, so the two forms build different lists beside an `f32[]`; the template
mirrors each.

**Invariant.** `??`, the value `if` and `match` arms share one covariant join, and a literal checked
against a union picks its arm by one contextual-typing rule.

## Prevents by construction

Two branch constructs typing the same arms differently, a literal widened into the wrong arm, or a
`??` result whose null the template decided before the pin.

## Interface

- **Producer:** `join(a, b)`, the least type both deliver to, covariant through structure including
  a function's result; each arm is then delivered at it through [`built-ty`](built-ty.md).
- **Producer:** the contextual rule: a literal against a union picks its arm by discriminant
  first, then widens. A type parameter of a declaration enclosing the literal is an ordinary field
  type there; a callee's parameter is solved at the call before the arm is picked.
- **An arm that always exits joins nothing**: a `return`, `break`, `continue`, `refuse` or
  never-returning call (`stmtAlwaysExits`) in value position is no entry of the join's tail, as a
  block tail after an exiting statement is none. A join with no entries is typed `never`, is no
  literal tree and contributes no paths; a reader asking whether a body or join never yields a
  value (`compiler/check_inferred_return.vl:bodyTailsNever`) reads "no entries", and a reader
  asking whether every entry is a literal reads a join with none as not a literal join.
- **Readers:** the result type of `??`, `if` (`compiler/check_if_value.vl:ifArmValTy` feeds it) and
  `match`, and through it every reader of the construct. A `??`'s left is delivered by the
  coalesce's own value delivery, never by forcing its operand node, which holds the `null`.

## How it would be built

`compiler/check_inferred_return.vl:bodyTailsNever` reads the tail traversal's entries instead of
its leaves' types, so `never` has the one producer `stmtAlwaysExits`.

Parked against L2. It deletes the separate joins `compiler/check_match.vl:matchArmsJoin`,
`compiler/check_operators.vl:coalJoinTys` (with the concrete half of `coalHoleFaceJoin`) and
`compiler/check_fit_rules.vl:litJoinOf` (which `??`
already shares with `if` at a destination, through `coalLitJoinOf`), and the arm
choices that widen before testing the discriminant: `compiler/check_union_arm.vl:recArmOf` becomes
the contextual rule, and `compiler/check_leaf_steps.vl:openFitArmOf` and
`compiler/check_assignable.vl:assignableObjLitUnion` (with its arm filter `unionArmBoxSafe`) fold
into it.

## Open questions

- Whether a join of two function types with different parameter types meets them
  (contravariantly) or refuses.
- Whether the contextual rule applies when the discriminant is itself a type parameter.
