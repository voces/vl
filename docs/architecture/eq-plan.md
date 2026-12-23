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
element, a record field and a map or set key, except for records stored apart (Gaps). An identity
compare is never a value compare in an instance of its function.

## Interface

- Producers: `check_operators.vl:eqApart` (admission and the refusal message) and
  `ir_eq.vl:eqPairPlan` (the compare plan over reps).
- Readers: `checkEqualityBinNode`, `recEqFieldsAt`, `ir_build.vl:valEq` (each compare of a union,
  list, record or nullable string),
  `ir_lower_ref.vl:lowerValEqWrite` (the call), the `$eq` bodies and the key helpers in
  `ir_helper.vl`.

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
relation: 1 compares by `$eq`, 0 shares no value, -1 is a pair it does not read (Gaps). A
union's member is read, and needs its arm in the layout, only where some member pair holding it
meets, so an arm no value of the other side reaches never decides the compare. Two lists whose
elements share no value are equal when both are empty.
Numbers meet at one number kind (`eqRepNumKind`); unions are planned member pair by member pair;
records meet at one concrete shape (`eqShapeSame`), each concrete record a side may hold
(`eqRecCands`) meeting the other side's record of its shape. Two records of one field-name set
stored apart, neither with a sub heap, meet field pair by field pair (`eqDeclaredMeet`) at an
operand, a list element or a field not below a union member; as two union members, or below one
(`eqMemberPlan`), they share no value.
The null arms of two nullable records meet whatever their record arms share, at an operand, a list
element or a field alike.

**One builder.** A compare of two numbers, booleans, atoms or strings, and a null test, is the
operator's own. For any other pair `ir_build.vl:valEq` builds both operands in written order, a union held at its box,
and hands them to one node (`RValEq`). The lowering calls the `$eq` of the two reps. Two operands that read
back as one scalar primitive compare inline. A function, map or vector meets no value of
another class (`eqPlanClass`), a nullable function or map is compared by its null alone
(`eqRepNullTested`), and a record member answers for every box tag its rows ride
(`eqRecTags`).

**Identity.** The parser's `===` and `!==` become a compare marked `binIdent`, the one record that it
is an identity. A pass that rebuilds a compare over new operands uses `ast.vl:mkBinaryOver`, which
keeps the mark. They ([E3.4](../spec/expressions.md#e3-4)) build as `RIdentityEq`: each
operand's reference, a box by its payload. Where one side holds a record or map it is `ref.eq`;
otherwise `ir_helper.vl:identFnCode` compares two functions by declaration and environment and a
list by the list it views.

## Key relation and hash

`ir_helper.vl:keyHashBare` hashes a number key at its own kind, so an `i32` 5 and an
`i64` 5 are two keys, as `==` makes them two values. A bare float key is stored in its canonical
spelling, so `-0.0` and `0.0` are one key and every NaN hashes alike.

## How it is checked

`tests/cases/equality/` holds a case per position (operand, union holder, list element, record
field, literal side); the oracle (`node scripts/oracle/oracle.ts cases`) compares every `@run` case
with its own model of the relation.

## Gaps

- A record shape is told apart by its fields' reps, and types with one rep make one shape: `{f: i32}` beside
  `{f: 1 | 2}`, and `{f: "a" | "b"}` beside `{f: "a" | "c"}`. It goes when a shape is told by its field types.
- A record with a nested record whose type lists its fields in another order than the row it is stored at has no
  readable row (`ir_eq.vl:eqRecRow`), so its compare with such a twin is refused at emit. It goes when
  `eqRecRow` matches a nested record by field name.
- A declared-type record pair of two shapes whose fields overlap (`{f: i32}` beside
  `{f: i32 | null}`) compares field by field: `recEqFieldsAt`,
  `check_operators.vl:recEqTypedChain` and `ir_eq.vl:eqDeclaredMeet` judge the declared types, not the
  concrete shapes. Below a union member the same two records are unequal (`eqMemberPlan`, a
  member-mode `$eq` row), so `a == b` and `(a as A | X) == b` answer differently; the split goes
  when the declared pair is judged at its concrete shapes.
- The builder picks a compare's route off the operands' types (`emit_plan_union.vl:eqRouteOf`)
  before `valEq` reads their reps. Every route but the number, numeric-union and no-value ones ends
  in `valEq`, so the rest go when those three are picked by rep too.
- A pair `eqPairPlan` declines (-1) is refused at emit after a clean check: nothing ties
  `eqApart`'s admission to the plan. It goes when the checker's admission asks the plan's member
  relation.
- `ir_lower_ref.vl:lowerValEqWrite` recovers two list operands by their nodes
  (`wasmEmit.vl:listEqOperandTail`) before their `$eq`. It goes when `valEq` delivers them recovered.
- A nested or nullable list of number literals (`(1 | 2)[][]`, `(1 | 2 | null)[]`) shares its rep with its base's list
  but not its box tag, and `unionArmOf` finds a tag through the rep's one recorded type, so in a
  program with both, a union holding either reads as holding neither. It goes when
  the two lists share a tag.
- The generic-instance pin (`check_relate_core.vl:binOpDefinedFor`) asks assignability instead of
  `eqApart`; a body's `==` is refused at the instance by re-checking the body.
