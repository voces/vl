# Equality as one derived plan (`eq-plan`)

[Architecture](../README.md) › [Proposals](README.md) › `eq-plan`

**Status:** partial

**Invariant.** Whether `==` is defined on a type, and how it is computed, is decided by
`eqPlan(ty)`, one memoized walk with no depth bound that both the checker and the emitter read.

## Prevents by construction

The checker and the emitter disagreeing on whether, or how, two values compare. And a comparison
reading an operand out of its evaluation order
([expressions.md §E10.1](../../spec/expressions.md#e10-1)): `RValEq`'s operands are `Opnd`s, held
left to right, so nothing is lowered between them and no guard, tag test or null test of one
operand is written before the other is held.

## Interface

- **Producer:** the plan walk, memoized per type with a seen set, so a recursive type terminates.
  Scalars by value, lists by length then element, records field-wise, unions tag then arm, maps by
  key set then values, functions by identity; a vector is not equatable.
- **Checker:** refuses `==`/`!=` only from the plan's "not equatable" answer
  (`compiler/check_ty_relate.vl:eqRefusals`). Operand types come from [`built-ty`](built-ty.md).
- **IR and lowering:** one equality op per `==`/`!=` that is not a `null` test; lowering mints one
  helper per interned (left, right) rep pair, reserved before its body so recursion self-calls.

## Built (step 1)

- **Producer:** `compiler/ir_eq.vl:eqRepClaimed`, a pure recursion on the two operands' `RepNode`s
  (two lists whose element pair is numbers at one kind or a lossless widening, strings, or lists
  whose own pair is claimed; a packed width (`u8` to `i16`) is a number read as its `i32`,
  [types.md §T1.3](../../spec/types.md#t1-3)), and `compiler/ir_eq.vl:helpEqRepFn`, one `$eq` per interned rep pair,
  reserved before its body.
- **Readers:** `compiler/ir_lower_ref.vl:lowerValEqWrite` lowers `RValEq`;
  `compiler/ir_helper.vl:irEqRepFnCode` writes each `$eq` body by recursion on the element reps.
- Legacy's list storage compares reach the same `$eq` through `compiler/ir_eq.vl:eqRepOfStorage`.
- A packed list's wrapper and backing are its packed row's (`compiler/ir_eq.vl:eqRepSlot`, from
  `compiler/emit_rep.vl:repPackedRow`), and the element's raw `array.get` extends by the backing
  it names (`compiler/emit_bytes.vl:fbArrayGet`).

## Built (step 2, plain records)

- **Producer:** `compiler/ir_eq.vl:eqRepRecClaimed`, a recursion on the two records' reps, a
  niche-nullable record read as its record: one field-name set, each record at the struct row its
  rep reads back at (`eqRecRow`, against `compiler/ir_build.vl:rowRep`, installed as
  `eqRowRepFn` by `emitProgram` since the row's stored type is the IR build's answer), each field
  pair two numbers that meet, two strings, two claimed lists or two records claimed in turn, and a
  recursive record type claimed where its own pair is.
- **Concrete record** ([expressions.md §E3.1](../../spec/expressions.md#e3-1): two views of one
  record type are equal only over one concrete record): a record lifted wider reaches the compare
  as the wider record where its row is a prefix sub row of the declared one, so a record read at a
  heap with sub heaps (`compiler/ir_eq.vl:armSubHeaps`) may be any of them (`eqRecCands`). Each
  side's concrete heap is found by `ref.test`; two concrete records of one field-name set compare
  by their own pair's `$eq`, any other two are unequal.
- **Legacy bridge:** `compiler/wasmEmit.vl:emitStructEqRec` sends a struct row `$eq` claims
  (`compiler/ir_eq.vl:eqRepOfRow`) to that row's `$eq` over the two records it reads, so a list of
  records, a nested record field and a union arm's sub heap compare there too.
- **Readers:** `compiler/ir_build.vl:exprAtPre` sends a pair whose checked reps are claimed and
  whose operands are each stored at their rep's row (`recValEqAt`, which also declines a rep this
  function notes at another heap) to `recValEq`, which builds both operands and decides on the
  reps they are built at: a built pair the claim declines (a value held at an adopted layout) drops
  its nodes and goes on to legacy's compare. `compiler/ir_helper.vl:eqRecFnCode` writes the body:
  the null tests, the concrete heap, then each field read by name (`sFieldIndex`), every pair
  through `eqPairSame`, the one pair compare list elements also take. It takes no reference
  shortcut: a record's identity stays unobservable, and a NaN field is unequal to itself.

## Union operands (target)

Unions compare by value ([expressions.md §E3.1](../../spec/expressions.md#e3-1)). Over a union,
`==` compares per member pair at that pair's types: two values are equal when some member pair
(a, b) that meets under [E2.2](../../spec/expressions.md#e2-2) has the left holding a and the
right holding b, compared at the pair's wider type. A numeric member pair that cannot meet under
E2.2 refuses the operator (the checker). List and record member pairs are judged by their
element and field pairs, recursively, as E3.1 states. The pair set is a function of the two operand types (`eqPlan` over both), and each
operand's member, tag and payload read come from the union-arms layout, never re-derived here:

- **box beside a non-union value**: the value's type is one side of each pair; `(i32|string) == 3 as i64`
  compares the `i32` arm at `i64`.
- **box beside a box**: each meeting member pair is one arm of the `$eq` body. Each side's member is
  read under its own tag (tags are module-wide), so a box of another union type owes no retag: a
  compare delivers neither operand anywhere. Why: a retag belongs to a delivery, and routing a
  compare through `unionRetagOf` would decide a second time a fact the layout already holds.
- **atom union** (a string-literal union's i32 id) beside `string` or a box: the atom rides under the
  string tag; a literal set beside `string` compares by membership on the payload.
- **nullable beside its own `T`, or beside a union**: a null equals only a null; otherwise the inner
  value compares as above.
- **nullable beside nullable**, under each discipline: the i32 sentinel (`boolean`), the atom
  sentinel, the niche reference and the numeric box (`(i32|null) == (i64|null)`).
- **closure arms** compare by identity; **map arms** wait on the map compare (Open questions).

The tag and payload read of one arm: `compiler/ir_union.vl:unionArmOf(boxRep, memberRep, uTy)`
(agreed with union-arms' owner), composing the layout's own tag and self-boxed-arm facts. Every
case is one `$eq` per interned rep pair over the two held operands.

## Built (step 3, scalar, atom and list members)

- **Producer:** `compiler/ir_eq.vl:eqRepUnionClaimed`, on the two operands' `RepNode`s: a side is a
  plain number, boolean, string or list, a box (a `T | null` box included), a string or list
  niche, or the boolean niche (`eqUnionSide`); its members (`eqUnionArms`, one per kind and one
  per list rep, read at `compiler/ir_eq.vl:eqReadRep`, which reads an atom as its member string)
  are numbers, booleans, strings, lists of numbers, booleans or strings, and `null`; two number
  members that do not meet at a lossless kind (`eqArmsMeet`) decline the pair.
  `compiler/ir_union.vl:unionArmOf` answers a scalar, string, `null` or wrapper-backed list
  member's tag and payload rep (an atom member is asked as the string it rides as); the claim
  admits a box only when every member has one, and a list member only where the layout's wrapper
  for it is its own storage's.
- **List members** (`compiler/ir_eq.vl:eqListsMeet`), lists of lists judged by their element pair,
  recursively, the list `$eq` comparing inner lists that are equal only when both are empty by
  their lengths (`compiler/ir_eq.vl:eqRepElemEmptyOnly`); a member's tag is the one an `is` test
  reads (`compiler/emit_obj_lit_fits.vl:isArmTagOfTy`), its payload checked against its own
  wrapper. Two lists whose elements meet compare by
  their own pair's `$eq` (`eqRepClaimed`, which reads a boolean and an atom id as kinds of their
  own); two whose elements never hold equal values (scalars of two classes, or a list beside a
  scalar, at any depth) are equal only when both are empty; a number pair that cannot meet, and
  any other list pair, declines the claim. Whether two lists' elements can meet is judged by the
  elements' members (`eqUnionArms`), `null` among them; how an element pair compares is judged by
  its storage kind (`eqRepClaimed`): a nullable boolean or atom reads as its inner kind, its null
  a sentinel outside its values; a `null` element is never read, and beside a nullable element
  the pair is equal where that element is its null (`eqRepNullBeside`). List members of
  one side that share a tag are claimed only when they read their elements alike (`eqArmsHeld`).
- **Readers:** `compiler/ir_build.vl:heldValEq` builds `RValEq` from the operands' checked types,
  each operand built and held in written order; `compiler/ir_lower_ref.vl:lowerValEqWrite` calls
  the pair's `$eq`; `compiler/ir_helper.vl:eqUnionFnCode` writes one arm per meeting member pair,
  each payload read inside its pair's tag test.
- The compare's operand boxes are interned for every `==`/`!=` operand of a value union or
  numeric nullable type (`compiler/emit_collect.vl:collectU`), not only for two map reads.
- Not yet claimed, so still on the legacy routes below: record, map and closure members; `v128`
  lists; lists of records, of nullable lists, or of boxed nullable numbers (`(i32 | null)[]`); a
  box whose list members share a tag but read their elements differently (`null[]` beside
  `boolean[]`); list members whose elements meet only at `null` (`(string | null)[]` beside
  `(boolean | null)[]`) or pair an atom with a string; a record member of a union box.

## Gaps

- `compiler/wasmEmit.vl:emitListEqGCore`, `compiler/wasmEmit.vl:listEqTail` and
  `compiler/wasmEmit.vl:listEqXTail` still compare the pairs `$eq` does not claim (lists of records
  or union boxes): steps 2 and 3 delete them.
- `compiler/ir_eq.vl:eqRepOfStorage` re-derives a rep from legacy storage `(kind, slot)`, reading
  an atom list as the `i32[]` it is stored as. It goes when legacy's compare callers do (steps 2
  and 3).
- The union compare ops, each with its legacy tail: `RUnionEq` (`compiler/wasmEmit.vl:unionUnionBoxesTail`),
  `RUnionStagedEq` and its `RUnionStage` park ops (which write a side before the other is held),
  `RUnionNumCrossEq`, `RUnionVariantEq` and `RNulNicheEq` (`compiler/ir_lower.vl:nulNicheEq`,
  `nulNicheEqHead`). They now take only the pairs `eqRepUnionClaimed` declines. Step 3's later
  cuts claim record and closure members, and delete these ops with their tails.
- An atom operand, plain or nullable, is not claimed (`eqUnionSide` reads no atom rep):
  `compiler/emit_plan_union.vl:atomEqPlanOf` (`compiler/ir_build.vl:atomCompare`) compares it by
  interned id, folding and pinning literals by lexeme, and beside a plain `string` the string op
  decodes it (`compiler/ir_build.vl:eqOperandRaw`). A nullable atom beside an atom valued `if`
  is a loud refusal ("nullable eq right operand"). Step 3's atom-by-id cut makes these `RValEq`.
- `compiler/ir_eq.vl:eqReadRep` reads a box's atom member as its member string, mirroring
  `compiler/emit_rep.vl:btGo`'s literal-union arm; it and `eqOperandRaw` restate the layout's
  "an atom rides a box as its string" until `unionArmOf` answers an atom member itself.
- `compiler/ir_build.vl:exprAtPre` decides the union claim from the operands' checked types, which
  [`built-ty`](built-ty.md) makes the built types; until then a built rep the producer declines is
  an internal fault (`heldValEq`).
- `compiler/check_ty_relate.vl:eqRefusals` and `compiler/ir_eq.vl:eqRepUnionClaimed` decide union
  compares separately until `eqPlan` is the one walk: the claim declines a number pair that cannot
  meet, which the checker already refuses, and the checker's core-kind test refuses list pairs
  across storages or depths that `eqRepClaimed` and `eqRepUnionClaimed` claim (`i32[][]` beside
  `i32[]`, or a packed list beside another number list, plain or nullable, or `null[]` beside
  `(string | null)[]`): the checker step removes it.
- `compiler/check_ty_relate.vl:eqCmpKindOfArrayElem` still gates list equality on capability, so
  a list of nullable lists is refused: step 5.
- Legacy's record compare (`RStructEq`, `compiler/wasmEmit.vl:emitStructEqRec`'s field walk, the
  `__eq_<row>__` helpers of `eqHelpFnOf`) still answers a row `eqRepRecClaimed` declines (a
  packed-list field, a record of an open instance, a rep stored at two rows) and a union's
  variant row (`emitVariantFieldsEq`); `compiler/wasmEmit.vl:emitArmConcreteEq` restates the
  concrete-record compare for union record arms. Step 3's record-member cut deletes the field
  walk with `emitVariantFieldsEq` and `emitArmConcreteEq`; until then the walk takes no new
  caller, and the bridge sends every row `$eq` claims away from it. A record pair the claim
  declines compares by its declared fields there, with no concrete-record check, and
  `compiler/ir_build.vl:recValEq` builds a record pair's operands twice where the built pair is
  declined (once for the claim, once for legacy), until built types are the checked ones.
- `eqRecRow` reads `rowRep` through an installed function (`eqRowRepFn`) until the row's stored
  type has a home below the IR build.
- A fresh literal delivered to a narrower record type is built at the destination's row, so its
  extra fields are gone before the compare (the records mechanism's delivery, not this plan's).

- The element compare is per storage kind (`eqRepNumKind`, with `eqRepNullBeside` beside it),
  not the member-pair rule `compiler/ir_helper.vl:eqUnionFnCode` applies to operands; the
  member-pair rule per element pair replaces both.
- `compiler/ir_eq.vl:eqRepNullSentinel` restates the boolean and atom niches' null values (2,
  -1), as `eqArmHolds` and `compiler/ir_build.vl:nulSentinelStore` do; the rep layer declares
  none.

## How it would be built

Equality is one IR op lowered by recursion on the operands' reps, because per-shape compare cores
and refusal keys leave each missing shape a defect; one recursion covers every shape, and a
recursive type terminates by self-call. Equatability is a property of the type, never of storage.
An atom operand compares by interned id, so an atom compare stays O(1); `$eq` reads an atom by
id against a box's string member.
`compiler/check_ty_relate.vl:isEquatable` becomes the walk;
`compiler/check_ty_relate.vl:eqCmpKindOfTy` is deleted. The per-shape ops
`compiler/ir_build.vl:structEqOp`, `compiler/ir_build.vl:unionEq` and `compiler/ir_build.vl:listEq`
fold into the one op, and `compiler/ir_build.vl:irClaimEqHelp` becomes the per-rep-pair helper.
Any depth-bounded walk answering an equality question goes.

## Open questions

- Whether a map compare lands with the generator or waits.
- Whether the plan's memo is per compilation or per instance key.
