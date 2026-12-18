# Equality as one derived plan (`eq-plan`)

[Architecture](../README.md) › [Proposals](README.md) › `eq-plan`

**Status:** partial

**Invariant.** Whether `==` is defined on a type, and how it is computed, is decided by
`eqPlan(ty)`, one memoized walk with no depth bound that both the checker and the emitter read,
and a map key's equality and hash are derived from it.

## Prevents by construction

The checker and the emitter disagreeing on whether, or how, two values compare. And a comparison
reading an operand out of its evaluation order
([expressions.md §E10.1](../../spec/expressions.md#e10-1)): `RValEq`'s operands are `Opnd`s, held
left to right, so nothing is lowered between them and no guard, tag test or null test of one
operand is written before the other is held. And a component pair judged one way at a list
element, another at a record field and a third at a union member: one relation,
`compiler/ir_eq.vl:eqPairPlan`, judges every pair.
A map's key hash disagreeing with its key equality: the hash reads `keyCanon(K)`, derived from
`eqPairPlan(K, K)`, and key-mode `$eq` is `eqPairPlan`'s own recursion; the oracle arm checks
that they agree.

## Interface

- **Producer:** the plan walk, memoized per type with a seen set, so a recursive type terminates.
  Scalars by value, lists by length then element, records field-wise, unions tag then arm, maps by
  key set then values, functions by identity; a vector is not equatable.
- **Checker:** refuses `==`/`!=` only from the plan's "not equatable" answer
  (`compiler/check_ty_relate.vl:eqRefusals`). Operand types come from [`built-ty`](built-ty.md).
- **IR and lowering:** one equality op per `==`/`!=` that is not a `null` test; lowering mints one
  helper per interned (left, right) rep pair, reserved before its body so recursion self-calls.
- **Null test:** whether a `==`/`!=` is a null test, and which side is its `null` side, is decided
  from the operand types, never a side's spelling: the checker at the checked types (`isNullTy` in
  `compiler/check_operators.vl:checkEqualityBinNode`), the emitter at the instance's
  (`compiler/emit_plan_null.vl:nulNameSide`, read by `deadNullTestOperand`). A dead one runs both
  sides in written order and answers its constant (`compiler/ir_build.vl:deadNulTest`).
- **Numeric pair type:** each member pair of a numeric-union dispatch compares at
  `compiler/check_num_adopt.vl:numPairOpTy` over its two sides' members, an integer member of a
  literal-bearing side at `i64` and a float member at its own type
  (`compiler/wasmEmit.vl:njPairSideTy`).

## Built (the pair relation)

- **Producer:** `compiler/ir_eq.vl:eqPairPlan(a, b)`, one recursion on two `RepNode`s with a
  seen set: 1 the pair compares by `$eq`, 0 it shares no value, -1 it is not claimed and legacy
  keeps it. Numbers meet at `eqWideKind`; strings meet strings; two lists by their element pair
  (a pair at 0 leaves two lists equal only when both are empty); two records by one field-name set
  and every field pair (a field pair at 0 makes the record pair 0), over the concrete records
  each may be (`eqRecCands`); two values of two classes are 0; a union or nullable side by its
  member pairs, each judged by the same relation. Storage is part of the answer: a list is read at
  the kind its element is, a nullable string, boolean or atom element or field at its niche, a
  box-held field (a union or a boxed nullable) at its box, and an atom by its id; an atom beside a
  string meets, compared as its member string.
  Two nullables of one storage (one sentinel) compare as one i32. A number pair E2.2 refuses is
  -1 (the compare is the checker's to refuse, and legacy keeps it until it does); the same pair
  inside a concrete record no declared type names is 0 ([records.md §T4.3](../../spec/records.md#t4-3)).
- **Readers:** `eqRepClaimed`, `eqRepRecClaimed` and `eqRepUnionClaimed` are `eqPairPlan` at the
  operands (1 for a list or record pair, not -1 for a union pair) plus their storage preconditions;
  `compiler/ir_helper.vl:eqPairSame` is the one pair emitter, which a list's elements, a record's
  fields and (through `eqArmSame`) a union's members take: a pair at 0 unread, a union or nullable
  side by the pair's `$eq` with each side read at its own storage.

## Built (step 1)

- **Producer:** `compiler/ir_eq.vl:eqPairPlan` (`eqRepClaimed`), a pure recursion on the two operands' `RepNode`s
  (two lists whose element pair is numbers at one kind or a lossless widening, strings, or lists
  whose own pair is claimed, or records or union boxes held at a ref slot whose backing holds the
  reference their pair's `$eq` takes; a packed width (`u8` to `i16`) is a number read as its `i32`,
  [types.md §T1.3](../../spec/types.md#t1-3)), and `compiler/ir_eq.vl:helpEqRepFn`, one `$eq` per interned rep pair,
  reserved before its body.
- **Readers:** `compiler/ir_lower_ref.vl:lowerValEqWrite` lowers `RValEq`;
  `compiler/ir_helper.vl:irEqRepFnCode` writes each `$eq` body by recursion on the element reps.
- Legacy's list storage compares reach the same `$eq` through `compiler/ir_eq.vl:eqRepOfStorage`.
- A packed list's wrapper and backing are its packed row's (`compiler/ir_eq.vl:eqRepSlot`, from
  `compiler/emit_rep.vl:repPackedRow`), and the element's raw `array.get` extends by the backing
  it names (`compiler/emit_bytes.vl:fbArrayGet`).

## Built (step 2, plain records)

- **Producer:** `compiler/ir_eq.vl:eqPairPlan` (`eqRepRecClaimed`), a recursion on the two records' reps, a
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

## Built (step 3, scalar, atom, list and record members)

- **Producer:** `compiler/ir_eq.vl:eqPairPlan` (`eqRepUnionClaimed`), on the two operands'
  `RepNode`s: a side is a plain number, boolean, string, list or record, a box (a `T | null` box
  included), a string or list niche, the boolean or atom niche at its null sentinel
  (`eqRepNullSentinel`), or a plain atom id (`eqUnionSide`); its members
  (`eqUnionArms`, one per scalar kind and one per list or record rep, read at
  `compiler/ir_eq.vl:eqReadRep`, which reads an atom as its member string) are numbers, booleans,
  strings, lists, records and `null`, each member pair judged by the relation.
  `compiler/ir_union.vl:unionArmOf` answers a member's tag and how its payload is read: a scalar,
  string, `null` or wrapper-backed list by the tag an `is` test reads
  (`compiler/emit_obj_lit_fits.vl:isArmTagOfTy`), in the payload box; a record by the arm
  `injectRecArm` boxes it under, its payload on that arm's heap, read by `uaRead` (the box itself
  or the payload box, told apart by `__box_payload__` on a heap that carries an id). The claim
  admits a box only when every member has an arm, a list member only where the layout's wrapper
  for it is its own storage's, and a record member only where every record arm of the union is
  one a member names (`compiler/ir_union.vl:unionRecArmsNamed`).
- **List members:** two lists whose elements never hold equal values (scalars of two classes,
  a list beside a scalar, `null` beside a value, at any depth) are equal only when both are
  empty: their list `$eq` reads no element pair. A nullable element pair of two storages
  (`(string | null)` beside `(boolean | null)`) compares by its own union `$eq`; `null` beside a
  nullable element is that element's null test. A list member is read at the payload rep
  `unionArmOf` answers for it: a `null[]` under a `(boolean | null)[]` member's tag is that
  member's backing and reads as it. List members of one side that share a tag are
  claimed only when they read their elements alike (`eqArmsHeld`).
- **Record members:** a member's payload is cast to its arm's heap and compared by the record
  pair's `$eq` (`eqRecFnCode`), so a box beside a box or beside a plain record compares field by
  field across members (`{x: i32[]}` beside `{x: string[]}`, both empty, are equal).
- **Atom by id:** an atom side's payload is its interned id; two ids compare as i32s, and an id
  beside a string calls the atom-string `$eq` (`compiler/ir_helper.vl:eqAtomStrFnCode`, the rep
  pair of an atom and a string), one arm per interned id comparing the string's bytes with that
  id's text (`compiler/emit_lit_atoms.vl:litAtomTextOf`). The atom-string `$eq` is rewritten once every thunk is written, so it
  reads every interned id, and the interner is closed there: a later new atom is an emit failure (`compiler/ir_helper.vl:irAtomReadersRewrite`, from `dfeFlush`,
  after every thunk). It is a second id-to-text decode beside the literal union's
  (`atomStrPlanOf`) because an `RAtom` rep carries no member set, so the pair's `$eq` decodes over
  every interned id; both read the one producer, `litAtomTextOf`. A rep that carries its member
  texts lets the two share one chain.
- **Readers:** `compiler/ir_build.vl:heldValEq` builds `RValEq` from the operands' checked types,
  each operand built and held in written order; `compiler/ir_lower_ref.vl:lowerValEqWrite` calls
  the pair's `$eq`; `compiler/ir_helper.vl:eqUnionFnCode` writes one arm per meeting member pair,
  each payload read inside its pair's tag test.
- The compare's operand boxes are interned for every `==`/`!=` operand of a value union or
  numeric nullable type (`compiler/emit_collect.vl:collectU`), not only for two map reads.
- Not yet claimed, so still on the legacy routes below: map and closure members; `v128`
  lists; a box whose list members share a tag but read their elements differently; a box whose
  union holds a record arm no member names (a shape keeping its own tag, arm-lead step 4).

## Key relation and hash (target)

A map key or set member compares by the key relation ([records.md §T7.3](../../spec/records.md#t7-3)):
`==`, except that a float leaf compares by SameValueZero. Key equality and the key hash both read
from `eqPairPlan(K, K)`: equality runs its recursion, and the hash reads a projection derived
from it, `keyCanon(K)`, so equal keys have equal hash inputs:

- **Projection:** `keyCanon(K)` is derived from `eqPairPlan(K, K)` and carries no tag. At each
  position, the members that can meet are merged. Numbers are read at the one kind they meet at
  (`eqWideKind` over the position's numeric members, so `3` and `3 as i64`, or `3` and `3.0`, are
  one input). Strings and atoms are read as text. Lists are read by length, then by elements
  projected at the merged element type, so every empty list is one input. Records are read by
  field-name set, with fields in name order, each projected at the field type merged across the
  members of that set. An integer leaf at an all-integer position is `tag64` of its sign-extended
  `i64` (`keyLeafHash`). `boolean` is read as its `i32`. `null` is one fixed input. Each value class (number, string,
  list, record, `null`) adds a fixed discriminant, which is not a tag, so classes rarely collide.
- **Float leaves:** a float leaf is first widened to its position's kind, then canonicalised (`-0`
  to `0`, every NaN to the one NaN; `compiler/ir_helper.vl:keyHashNumFnCode` for a member or field,
  `compiler/ir_helper.vl:keyHashBare` for a bare key, where an integer key hashes its own bits),
  then read by its bits. This applies to key mode and the hash alike. The hash folds those bits
  high into low before `tag64` (`keyBitsTag`: `bits ^ bits >>> 32`, a bijection), the one place a
  float's bits become a tag: a short mantissa leaves a tag's variation in its high bits only. Only the hash and the compare
  canonicalise: the append stores a new key as given, at every leaf, so a stored key keeps its
  first-inserted spelling (T7.3) and no key is copied on insertion or lookup.
- **Key mode** of a pair's `$eq`: the same recursion as `==`, with float leaves read as above.
- **Hash:** one `$hash` per key rep and mode, reserved before its body so a recursive type
  self-calls. It combines `keyCanon(K)`'s inputs in order by `h = (rotl(h, 5) ^ leaf) * 0x9E3779B9`
  (`keyRot`, `keyMix`), not by a linear `h * 31 + leaf`: `tag64` of a small integer is close to
  linear in it, so a linear combine maps keys whose leaves differ by matched amounts to one hash.
  A record or list reached through a union arm is hashed in wide mode (`KEY_OP_HASH_WIDE`), where
  every number leaf, at every depth, reads its `f64` value, because another arm may hold an equal
  key at another kind (`{x: 1}` and `{x: 1.0}` under `{x: i32} | {x: f64}`). Until `keyCanon` is
  built this is a coarser input than `eqWideKind`, which equal keys still share. A record is hashed over the fields of its declared
  row. Under §E3.1's concrete-record rule, equal records share one concrete record type, so they
  read the same prefix, and a difference beyond the row is only a collision. The probe settles a
  collision with key-mode `$eq`.
- **Checked by:** an oracle arm over each key type's position-matrix values, asserting that
  `hash(a) == hash(b)` whenever the key-mode `$eq(a, b)` holds. Its seeds include a nullable
  record inside a list, `{a: i32} | {a: i64}`, a recursive record whose merged field type changes
  at depth, and an atom beside a `string | null` niche. Because the hash is never observable, the
  arm is a set of `@run` cases that reach all three hash sites (the probe, the resize's re-place and
  compaction): per seed, at least 9 fillers first, then each key-equal pair at its two reps, growth
  past a doubling (more than 16 live entries), then a `delete`, and every lookup, the size and the
  walk order pinned before and after (`tests/cases/maps/value-key-hash-seeds.vl`).
- The hash is never observable. A map walks in insertion order, and no user hash, comparator or
  custom `==` exists.
- A key type whose self pair `eqPairPlan` does not claim (answer -1) stays refused at the key
  annotation until the cut that claims it. Map and set keys wait on the map compare (Open
  questions).

## Gaps

- The hash derives its own projection (`KEY_OP_HASH_WIDE`) and key-mode `$eq` its own meet kind;
  `keyCanon` removes both.
- The checker's and the emitter's null-side tests are two producers of one rule (the emitter's
  also takes a `null`-unit place and an assignment into a never-filled `let x = null`); they become
  one when the null test is part of `eqPlan`. Two more read a spelling,
  `compiler/emit_plan_null.vl:binNulTestOf` (a `null` literal, not through parentheses) and
  `compiler/emit_mono.vl:monoDeadNullTest` (a `null` literal); each folds into `nulNameSide`.
- `compiler/wasmEmit.vl:emitListEqGCore`, `compiler/wasmEmit.vl:listEqTail` and
  `compiler/wasmEmit.vl:listEqXTail` still compare the pairs `$eq` does not claim: steps 2 and 3
  delete them.
- `compiler/ir_eq.vl:eqRepOfStorage` re-derives a rep from legacy storage `(kind, slot)`, reading
  an atom list as the `i32[]` it is stored as. It goes when legacy's compare callers do (steps 2
  and 3).
- The union compare ops, each with its legacy tail: `RUnionEq` (`compiler/wasmEmit.vl:unionUnionBoxesTail`),
  `RUnionStagedEq` and its `RUnionStage` park ops (which write a side before the other is held),
  `RUnionNumCrossEq`, `RUnionVariantEq` and `RNulNicheEq` (`compiler/ir_lower.vl:nulNicheEq`,
  `nulNicheEqHead`). They now take only the pairs `eqRepUnionClaimed` declines. Step 3's later
  cuts claim record and closure members, and delete these ops with their tails.
- An atom operand, plain or nullable, is not claimed (`eqRepUnionClaimed` declines an atom side,
  which `eqUnionSide` reads only for an element, a field or the atom-string `$eq`):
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
  variant row of a box `eqRepUnionClaimed` declines (`emitVariantFieldsEq`);
  `compiler/wasmEmit.vl:emitArmConcreteEq` restates the concrete-record compare for those union
  record arms. They go with the last declined record box; until then the walk takes no new
  caller, and the bridge sends every row `$eq` claims away from it. A record pair the claim
  declines compares by its declared fields there, with no concrete-record check, and
  `compiler/ir_build.vl:recValEq` builds a record pair's operands twice where the built pair is
  declined (once for the claim, once for legacy), until built types are the checked ones.
- `eqRecRow` reads `rowRep` through an installed function (`eqRowRepFn`) until the row's stored
  type has a home below the IR build.
- A fresh literal delivered to a narrower record type is built at the destination's row, so its
  extra fields are gone before the compare (the records mechanism's delivery, not this plan's).
- The atom-string `$eq` tests each interned id in turn, so its cost grows with the program's atom
  count; a jump table over the ids is its O(1) form, which step 3's atom-by-id cut brings with the
  atom operands it moves onto this `$eq`.
- The checker admits a compare over a literal-bearing union without the per-pair `numPairOpTy`
  the dispatch runs (`compiler/check_operators.vl:checkEqualityBinNode`'s literal-bearing arm), so a
  pair the emitter cannot type reaches it; removed when that arm reads `numPairOpTy` over
  `njPairSideTy`'s sides.
- `compiler/ir_build.vl:litSetNeg` converts a literal set's box to `i64` whatever its members;
  removed when it negates per member as the dispatch's negation does.
- `compiler/ir_eq.vl:eqRepNullSentinel` restates the boolean and atom niches' null values (2,
  -1), as `compiler/ir_build.vl:nulSentinelStore` does; the rep layer declares none.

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
