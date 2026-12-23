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
element, a record field and a map or set key. Two record types are one shape by one answer, whatever
the names, field order, member order or heap (Gaps lists the shapes one heap does not tell). An identity compare is never a value compare in an instance of its
function.

## Interface

- Producers: `check_operators.vl:eqApart` (admission and the refusal message) and
  `ir_eq.vl:eqPairPlan` (the compare plan over reps).
- The one answer to "same shape" ([T4.3](../spec/records.md#t4-3)): `tyquery.vl:tyShapeSame` over
  types, asked by rep through `ir_eq.vl:eqShapeSame`.
- Readers: `checkEqualityBinNode`, `ir_build.vl:valEq` (each compare of a union, list, record or
  nullable string),
  `ir_lower_ref.vl:lowerValEqWrite` (the call), the `$eq` bodies and the key helpers in
  `ir_helper.vl`.

## How it works

**The checker's producer.** `check_operators.vl:eqApart` decides whether a pair is admitted. A
bare number literal on either side takes the other side's type first ([T2](../spec/types.md#t2)),
and a list or record literal whose every leaf is a literal is delivered at the other operand's type
(`eqLitConst`, `eqLitDeliver`), so `[x] == [3]` with `x: i64` compares two `i64[]`; parentheses
around it take its type (`tailParensSync`). A literal holding a name is delivered too, by the same
one function (`eqLitDeliver`), where no named value is converted (`eqLitAt`): a scalar shares a
value with the field, a record or list is of the field's own shape. A literal already of the other
side's shape has nothing to take, so a body used at several instances records none of them. An `if`,
`match` or `??` it holds is seeded with the other side's type, as in a typed declaration, so a
literal holding one is checked after a side holding none. A pair the relation refuses is reported
once, with the message the same walk returns: the first number pair of two types and its path (`.f`,
`[]`), with the `as` cast to write.

**Record pairs.** Two records of different field sets share no value, so `eqApart` refuses them
wherever no other member pair overlaps, naming the fields that differ (`recEqOddMsg`). Two nullable
ones share only `null` and are refused too. Records of one field set whose field pairs overlap are
admitted, and the pair's `$eq` tells their shapes apart: `{f: i32}` and `{f: i32 | null}` are never
equal, and `({x: i32} | null) == ({x: f64} | null)` is true only when both are `null`.

**Same shape.** `tyShapeSame` compares two types as types: record fields by name, union members as
a set, and a recursive pair met again inside itself as the same, so field order, member order, a
second declaration and an unrolled recursion do not count. `eqShapeSame` asks it of the types two
record reps stand for, whatever heap each is stored at, and a record with no rep is an internal
error, never unequal. Its readers are the plan (`eqRecPlan`), the `$eq` body (`eqRecFnCode`), the row
a record is read at (`eqRecRow`) and the operand's rep (`ir_build.vl:eqOpndRep`: a variable held at
a twin row on one heap is compared at its checked type's rep; it goes when a variable is held at its
own type's rep; a literal is always built at its own). A record or union field is comparable when what it holds is, so a map at any depth
is refused (`isEquatable`), whatever the shapes. A key compare is the same `$eq` in key
mode, so keys follow it. `is` does not ask it: a type test asks assignability.

**The emitter's producer.** `ir_eq.vl:eqPairPlan` plans a compare over two reps with the same
relation: 1 compares by `$eq`, 0 shares no value, -1 is a pair it does not read (Gaps). A
union's member is read, and needs its arm in the layout, only where some member pair holding it
meets, so an arm no value of the other side reaches never decides the compare. Two lists whose
elements share no value are equal when both are empty.
Numbers meet at one number kind (`eqRepNumKind`); unions are planned member pair by member pair;
records meet at one concrete shape (`eqShapeSame`): each concrete record one side may hold
(`eqRecCands`: its own heap, or one below it) meets each of the other side's of its shape, wherever
the pair sits. The `$eq` body finds each side's concrete record by heap and calls that pair's own
`$eq`, whose two parameters may be on two heaps.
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

- Two shapes stored on one heap are told apart only by the operand's checked type, so read through a
  narrower type they compare as one: `{l: R}` beside `{l: R | null}` with `R` a record.
- A shape does not tell a number literal type from its base (`{f: i32}` beside `{f: 1 | 2}`), nor two
  string literal sets of one size (`{f: "a" | "b"}` beside `{f: "a" | "c"}`): the two are one rep on
  one heap. A record of the first number pair may be read at either type. Both gaps go when each
  shape has its own heap.
- A literal holding a record of the field's shape stored apart (a string literal set in another
  order) is refused, as a typed declaration refuses it. It goes when one shape is one storage.
- A list whose element is a union of records (`(P | Q)[]`) compares inside a record but is refused as
  an operand (`eqCmpKindOfTy` answers no core for it). It goes when that answer asks the plan.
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
