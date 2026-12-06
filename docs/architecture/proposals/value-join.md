# One value join and one contextual-typing rule (`value-join`)

[Architecture](../README.md) › [Proposals](README.md) › `value-join`

**Status:** planned

**Invariant.** `??`, the value `if` and `match` arms share one covariant join, and a literal checked
against a union picks its arm by one contextual-typing rule.

## Prevents by construction

Two branch constructs typing the same arms differently, or a literal widened into the wrong arm.

## Interface

- **Producer:** `join(a, b)`, the least type both deliver to, covariant through structure including
  a function's result; each arm is then delivered at it through [`built-ty`](built-ty.md).
- **Producer:** the contextual rule: a literal against a union picks its arm by discriminant
  first, then widens; an open type parameter in the arm is solved from the literal's fields.
- **Readers:** the result type of `??`, `if` (`compiler/check_if_value.vl:ifArmValTy` feeds it) and
  `match`, and through it every reader of the construct. At a banked destination a `??` joins its
  left's value and its default through the valued `if`'s join (`compiler/check_fit_rules.vl:litJoinOf`,
  reached from `compiler/check_operators.vl:coalLitJoinOf`), and `joinLeavesOf` banks the
  destination on every `if`, `match`, loop and `??` its value reaches.

## How it would be built

Parked against L2. It deletes the separate joins `compiler/check_match.vl:matchArmsJoin` and
`compiler/check_fit_rules.vl:litJoinOf` (which `??` already shares with `if`), and the arm
choices that widen before testing the discriminant: `compiler/check_union_arm.vl:recArmOf` becomes
the contextual rule and `compiler/check_leaf_steps.vl:openFitArmOf` folds into it.

## Open questions

- Whether a join of two function types with different parameter types meets them
  (contravariantly) or refuses.
- Whether the contextual rule applies when the discriminant is itself a type parameter.
