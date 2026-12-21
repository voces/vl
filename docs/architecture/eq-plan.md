# Equality by one overlap relation (`eq-plan`)

[Architecture](README.md) › `eq-plan`

**Status:** partial

**Invariant.** `==` and `!=` over two operand types are admitted by one relation, the overlap
relation ([E3.1](../spec/expressions.md#e3-1)): two types overlap when some value belongs to both.
Two numbers overlap only at one primitive; two unions where some member pair does, `null` with
`null` included; two lists where their elements do; two records of one field set where every field
pair does. The emitter compares each admitted pair by the same relation over reps, so a pair that
shares no value answers `false` (`true` for `!=`) wherever it sits: an operand, a union member, a
list element or a record field. Map and set keys are equal by the same relation
([T7.3](../spec/records.md#t7-3)).

## Prevents by construction

A pair the relation admits answers the same at every position: an operand, a union member, a list
element, a record field and a map or set key, except for records stored apart (Gaps).

## Interface

- Producers: `check_operators.vl:eqApart` (admission and the refusal message) and
  `ir_eq.vl:eqPairPlan` (the compare plan over reps).
- Readers: `checkEqualityBinNode`, `recEqFieldsAt`, the union and record `$eq` builders, and the
  key helpers in `ir_helper.vl`.

## How it works

**The checker's producer.** `check_operators.vl:eqApart` decides whether a pair is admitted. A
bare number literal on either side takes the other side's type first ([T2](../spec/types.md#t2)),
and a list or record literal whose every leaf is a literal is delivered at the other operand's type
(`eqLitConst`, `eqLitDeliver`), so `[x] == [3]` with `x: i64` compares two `i64[]`; parentheses
around it take its type (`tailParensSync`). A literal holding a name keeps its own type. A pair the
relation refuses is reported once, with the message the same walk returns: the first number pair
of two types and its path (`.f`, `[]`), with the `as` cast to write.

**Declared record pairs.** `check_operators.vl:recEqFieldsAt` rewrites a pair of two record rows
stored apart into a compare of its field pairs under the null guards a nullable side needs.
Records that share no value are left to the pair's `$eq`, so `({x: i32} | null) == ({x: f64} |
null)` is true only when both are `null`, as `({x: i32} | string) == ({x: f64} | string)` is true
only for one string.

**The emitter's producer.** `ir_eq.vl:eqPairPlan` plans a compare over two reps with the same
relation: 1 compares by `$eq`, 0 shares no value, -1 leaves the pair to the legacy lowering.
Numbers meet at one number kind (`eqRepNumKind`); unions are planned member pair by member pair;
records meet at one concrete shape (`eqShapeSame`), each concrete record a side may hold
(`eqRecCands`) meeting the other side's record of its shape. Two records of one field-name set
stored apart, neither with a sub heap, meet field pair by field pair (`eqDeclaredMeet`) at an
operand, a list element or a field not below a union member; as two union members, or below one
(`eqMemberPlan`), they share no value.
The null arms of two nullable records meet whatever their record arms share, at an operand, a list
element or a field alike. Every `==` the IR lowers calls its pair's `$eq`.

## Key relation and hash

`ir_helper.vl:keyHashBare` hashes a number key at its own kind, so an `i32` 5 and an
`i64` 5 are two keys, as `==` makes them two values. A bare float key is stored in its canonical
spelling, so `-0.0` and `0.0` are one key and every NaN hashes alike.

## How it is checked

`tests/cases/equality/` holds a case per position (operand, union holder, list element, record
field, literal side); the oracle (`node scripts/oracle/oracle.ts cases`) compares every `@run` case
with its own model of the relation.

## Gaps

- A declared-type record pair of two shapes whose fields overlap (`{f: i32}` beside
  `{f: i32 | null}`) compares field by field: `recEqFieldsAt`, `emit_mono.vl:recEqTypedChain`,
  `ir_build.vl:structEqApartOp` and `ir_eq.vl:eqDeclaredMeet` judge the declared types, not the
  concrete shapes. Below a union member the same two records are unequal (`eqMemberPlan`, a
  member-mode `$eq` row), so `a == b` and `(a as A | X) == b` answer differently; the split goes
  when the declared pair is judged at its concrete shapes.
- `ir_build.vl:unionNumCrossEq` builds a union compare across number widths that the relation no
  longer admits; its lowering calls the union `$eq`.
- The generic-instance pin (`check_relate_core.vl:binOpDefinedFor`) asks assignability instead of
  `eqApart`; a body's `==` is refused at the instance by re-checking the body.
