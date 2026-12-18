# Union arm layout (`union-arms`)

[Architecture](../README.md) › `union-arms`

**Status:** partial

**Invariant.** A union value's layout is a pure function of its type (a tag and payload box, a niche
discipline for a nullable, an interned atom for a string-literal union, an arm whose heap carries
its tag being its own box), `is` reads the tag, or the niche or atom that stands in its place, and a
union value delivered at another union type is retagged by a function of the two types alone, since
one box rep serves every union; a box of numbers delivered at a number is converted at the member it
holds, by a function of its type past its null test and the destination's. A written value is
stored at the member `writeMemberTy` names for it, and a read after the write is narrowed to that
member or wider.

## How it works

The fact is decided in the emitter, from the checked instance type alone, after
monomorphization. No reader re-derives it from a spelling.

1. **Classify the union.** `unionRepClassOfTy` runs one ordered ladder over a `TyUnion`: a
   string-literal set is the atom; its nullable is the atom niche; a union whose arms are all one
   type is that type (a record arm is the record itself); arms that all spell one list are that
   list; a numeric literal set is its base scalar; an arm still open has no rep; maps nothing can
   tell apart are their one map; anything else is a box. `rtOfUnion` builds the rep node from the
   class: an atom, a nullable, the member's own node, or a box with one arm per member, in member
   order.
2. **Nullable niches.** For `T | null`, `nulDisciplineOfTy(T)` picks the discipline: a nullable
   reference for strings, records, lists, maps and closures; an i32 sentinel for `boolean`; the
   atom sentinel for a string literal or literal set; a box for a numeric scalar or a tagged
   function id. It is an exhaustive `match` with no default, so a new primitive must declare its
   discipline. A type with no discipline answers "none", and its rep is `RUnsup`, never a guess.
   A doubled nullable is the single one, and two nullable types over one inner share one node.
3. **Literal atoms.** Each string literal is interned once per module to an i32 id
   (`internAtom`). A string-literal union is that i32, whatever its spelling, so `x is "a"` is an
   i32 compare. Inside a mixed box an atom rides as its member string under the string tag, which
   is why the box tag (`boxTagOfTy`) and the value's rep differ for a literal union. Comparing
   string-literal values must cost O(1) wherever they live, a field included, so the rep follows the
   member set rather than the spelling: an inline literal set is registered as a hidden alias and is
   the same atom as a declared one. Teaching each rep consumer a second rep for inline sets would
   spread one change over every site and leave cross-module and generic spellings to miss.
4. **Tags are module-wide.** `assignTags` ranks every record variant by its field signature
   (`variantTagKey`), so equal signatures share one tag and a record carries the same tag in every
   union that holds it; widening one union into another re-tags no record. Value atoms (scalars,
   `null`, scalar lists, closures) take fixed codes above the variant ranks (`scalarTagOfKind`);
   ref-element lists, maps and closure signatures take interned slot bands above those. A
   registered row's member columns stay in member order and are never deduplicated or reordered.
5. **The box, and arms that are their own box.** Every union's valtype is `(ref null $uBox)`,
   where `$uBox` is the tag-only root `(sub (struct i32))`. An arm whose heap carries its tag at
   field 0 (`compiler/emit_bytes.vl:vidHeapSet`) subtypes the root and is its own box: nothing
   wraps it, and a narrowed read is one `ref.cast` of the value itself where `vidHeapStatic`
   holds, else through `__box_payload__`. Two kinds of heap carry it. A union record's heap
   (`armSelfBoxed`), whose id `fbStructNewHead` writes; its fields are its record's struct row
   ([records](../records/README.md)), and a wider record delivered into the union is the same
   reference, as the arm's prefix subtype. And a value box, the one heap per scalar kind that
   holds a scalar wherever a reference must (`compiler/emit_rep.vl:vbHeapIdxOfKind`), `boolean`
   on its own: its id is its kind's fixed tag, the tag every boxing site pushes ahead of the value
   (`compiler/wasmEmit.vl:atomArmBoxTail`), so a number or `boolean` in a mixed union is one
   allocation. And, where a box of the module holds a value under the string kind's tag, the
   string heap: its id is that tag, written by `fbStructNewHead` ahead of every string build
   (`rawOp`'s `struct.new` included), so every string of such a program carries it, a field
   write per string bought back at each boxing. A boxing site asks one question of an arm,
   whether its value is a reference already built at a heap that carries the arm's tag
   (`boxPlanSelf`): a record arm or a string arm, which then takes no tag and no box; a value box
   is built at the site with its tag. Every other arm (a list, a map, a closure, a `v128`) sits
   in `$uBoxP`, `(sub $uBox (struct i32 anyref))`.
   Every box heap is immutable, so a box of constants is one module constant
   ([`ir-closed`](../ir-closed/README.md)).
6. **`is` reads the tag.** A box test reads field 0 and compares it to the arm's tag (the IR's
   `RTest`); a niche test is a null or sentinel compare; an atom test is an i32 compare. Arms whose
   value sets overlap (a literal set beside `string`) cannot be told apart by one tag, so that
   test adds a membership compare on the payload. The tag is read rather than a WasmGC `ref.test` on
   the arm's heap type because structurally identical arms share one heap type, which no type test
   can tell apart; where arms are distinct, `ref.test` saves nothing, since the narrowed read's cast
   follows either way. A receiver `X | null` tested at `X` is its null test, whichever box holds
   it (`compiler/nul_fn_test.vl:testsNonNull`, read by the `is` rung and the IR builder).

The rung an `is`, a boxing site or a narrowed read takes is a function of the union's rep alone.

7. **Retag between union types.** Every union shares the one box rep, so `string | i32` and
   `string | i64` are the same rep and a conversion keyed on reps sees nothing to do. The retag a
   box owes at another union type is `unionRetagOf(source type, destination type)`, as tag pairs:
   each scalar member the destination holds only widened or narrowed (a literal member counted as
   its base), each map member it holds only as another map stored as it, and each record arm it
   holds only under the rule's wider arm. The IR builder decides it once per value
   (`unionRetagged`), wherever the value is first converted or delivered at a closed union type:
   the source is the delivered node's checked type, the destination the delivery's declared type,
   and a type with a hole or type variable decides nothing. The retag is an `RBoxRetag` node,
   lowered by `boxRetagPairs`.

A union row's identity is its literal-preserving type key, not its rep canon id, because literals
decide dispatch: a union whose arms differ only in literal-set fields needs `is` to tell them apart,
while the canon id folds a literal to its base scalar and would merge it with a different union.
Records of one canonical shape (`repCanonId`: a one-literal field keyed as its base, a literal set
kept) are one layout family; a literal-set field is stored at the join of its twins' field types,
the family's and its same-tag union partners', so a family has one layout and partners meet on one
rep. Converting at the
narrowing would miss writes through aliases, since a record is shared, not copied; dispatching at
every narrowed consumer would multiply the positions to wire. A record literal
written into an un-annotated map and read into a union-typed place is built at that union's arm, as
a `const` bound to it is, because the checker already accepts the spelling; reads at two disagreeing
arms are refused at check, never resolved by a pick.

**Precondition.** Every union the checker admits has members of distinct representations, or `is`
could not read them apart: a brand is erased to its base (spec T10.2). The checker refuses one where
it is written, where a generic's template spells it at a call or an instance key
([`inst`](../inst/README.md)), and, for a union a join mints (an `if` or `match` value, a list
literal, `??`, an inferred result), where the program binds it (a declaration, a parameter, a
function's type, a called instance's binding) or reads its tag (`is`, `match`, `as`). A union only
an intermediate expression carries is not judged: a literal there may adopt its destination's
member, and the union then never holds a value.

## Interface

- **Producers** (write the fact): `compiler/emit_rep.vl:unionRepClassOfTy` (the layout class),
  `compiler/emit_bytes.vl:vidHeapSet` (a heap that carries its tag) and
  `compiler/emit_bytes.vl:fbStructNewHead` (the writer of a record heap's and the string heap's
  id; a value box's id is the kind tag its boxing site pushes, `scalarTagOfKind`),
  `compiler/emit_rep.vl:rtOfUnion` (the rep node), `compiler/check_ty_rep.vl:nulDisciplineOfTy`
  (niches), `compiler/emit_lit_atoms.vl:internAtom` (atom ids),
  `compiler/emit_collect.vl:assignTags` (variant tags), `compiler/emit_rep.vl:scalarTagOfKind`
  (atom tags), `compiler/emit_union_atoms.vl:buildVariantTwins` (same-layout arms onto one heap),
  `compiler/emit_collect.vl:unifyMixedLitRepArms` (a literal-set field's storage, atom or string,
  on every arm of its layout family and its same-tag union partners) and
  `compiler/emit_shape_rows.vl:famRelayField` (the family's string sink, read back by
  `compiler/emit_shape_rows.vl:famRelayHas`).
- **Admission** (the checker's precondition on the fact), one site per territory: a written union,
  `compiler/check_relate_core.vl:annUnionInnerTy` and the union declaration route in
  `compiler/check_relate_core.vl`; a generic's template union, at each instance key
  `compiler/check_call_brands.vl:brandKeyMark`; a minted union a node binds or tests,
  `compiler/check_call_brands.vl:joinBrandUnionsJudge` from `compiler/check_pins.vl:checkProgram`,
  which reports only a clash no other site reported.
- **Readers** (consume it): `compiler/emit_rep.vl:boxTagOfTy` (the tag a value boxes under),
  `compiler/ir_union.vl:unionArmOf` (one member's tag, payload rep and payload read, a record
  member's through `injectRecArm`, for a compare's `$eq`) and `unionRecArmsNamed` (whether a
  member names every record arm),
  `compiler/emit_bytes.vl:vidHeapStatic` (whether an arm's payload is read statically) and
  `compiler/wasmEmit.vl:boxPayloadAs` (the payload read at an arm heap),
  `compiler/wasmEmit.vl:armSelfBoxed` (the record-variant view of an id-carrying heap),
  `compiler/const_init.vl:constBoxInitHeap` (whether a box's bytes are a box of constants: an
  `$uBoxP`, or a value box that carries its tag),
  `compiler/wasmEmit.vl:armElemRowOf` (the arm a per-arm read's element enters, through
  `compiler/ir_union.vl:injectRecArm` for a record),
  `compiler/ir.vl:RTest` (the IR's tag compare).
- **Member choice** (which member a value lands in, spec T3.1): the checker's, recomputed by
  each reader over the delivered type. Every delivery into a union takes its member from the
  one chooser, over the value's delivered type, whose number is the column its innermost join
  wrote. A list literal's member is the one its elements select through that chooser
  (`compiler/check_fit_rules.vl:listLitChoice`: the only list member it fits, else the one its own
  type is, else the one every element lands its element type on; where it fits none by its
  elements, the only one it adapts into, else the only one whose element range holds its integer
  literals, `compiler/check_literals.vl:intLitHeldBy`), refused where several fit and none is selected;
  `listLitUnionArm`, `listLitMemberOf` and `compiler/check_assignable.vl`'s `assignableArrLitUnion`
  and `listArmOfUnionFit` read it, and none falls back to declaration order. A function value
  takes the one function member its type converts to (`compiler/check_assignable.vl:fnUnionArmChoice`);
  the elaboration binds a delivery's function value, a generic call's hand-back included, at the
  member `writeMemberTy` names over its delivered type (`compiler/check_relate_core.vl:writeLandTy`), which
  agrees with `fnUnionArmChoice` on a typed function value; a closure boxed into a union is tagged at
  that member too, and an `===` against the box reads the same one
  (`compiler/check_relate_core.vl:writeFnArmTy`). The function members those readers choose among are
  the union's taken as a set, a nested union's included (`compiler/check_types.vl:unionFnMembers`). A trial of an open function at a member it does not fit
  binds nothing (`compiler/check_relate_core.vl:genericFnAssignable` rolls its pins back).
  A lambda literal's un-annotated parameters are typed, once its annotated ones resolve, from the
  one member its annotated parameters and annotated result select
  (`compiler/check_fn_decl.vl:lamParamsFromArm`, over `compiler/check_fit_rules.vl:fnArmsTaking`); where several fit and a
  parameter is left a hole it is refused (T8.3), at every delivery.
  For any other written value it is `compiler/check_relate_core.vl:writeMemberTy`, which the
  [narrow](../proposals/narrow.md) write producer reads. An integer literal lands on the member
  holding it before any widening, a nested or literal union included (`memberHoldsTy`). The scalar
  store reads it (`compiler/emit_plan_union.vl:writtenNumMemberKind`), and so does the narrowing
  after a write (`compiler/check_narrow_flow.vl:writtenValueNarrowTy`). A join handed a union
  destination directly, or a list literal its element, takes that type when an arm lands on
  another member than the arms' joined number (`compiler/check_fit_rules.vl:armLandsApart`, read by
  `joinWidensAMember` for `litJoinOf` and `listElemsTakeWant`), or when an arm is itself an `if`,
  `match` or `??` typed the destination union where a literal tail takes the join's number there
  (`armJoinAtUnion`, `joinNumTakenAt`), so each arm is delivered alone; a
  join inside it keeps the number its hoisted twin has, and a list with a spread reads it as one
  without. The same test keeps such a join from adopting an arm at a float join or reverting an
  inner `f32` one (`joinArmsDeliveredAlone`, `litArmDeliveredAlone`); a `??` handed a union
  destination leaves its number-literal default to the join
  (`compiler/check_operators.vl:coalDefaultAlone`), so a literal
  arm keeps its own type, and the box lands it on its literal
  member only where the checker kept that type. Whether an arm is a number literal is
  `numLitTailsOnly` over its value tails. A literal tail beside a typed arm takes its innermost
  join's number (T3.6), which that join writes once, with no regard to any destination, into
  `compiler/check_tp_join.vl:joinNumAt` (`joinNumSet`, keyed by the writing join, so an enclosing
  join never rewrites it): `joinNumWrite` from `litJoinOf`, `listElemsTakeWant`, a list's and a
  spread's element join and `floatLitJoinOf`, and the `if` float join's re-typing
  (`joinFloatLitTails`). The number is the float join of the tails, else the one integer type wider
  than `i32` every typed tail is, counted through inner joins, blocks and `??` (`joinTailsOf`) at
  the one number each delivers (`numberPartOf`). Whether a tail takes it at a destination is one
  reader, `joinNumTaken`: not at that number itself, nor onto a union holding the literal
  (`litOnOwnMember`, T3.1). Every delivery reads it: a list element's adoption, the arm record
  (`adoptJoinArmAt`), a tail's adoption (`adoptTailAt`), the join's own literal walk
  (`numLitAdoptJoin`), a numeric destination (`numLitAdoptDst`) and the scalar store
  (`writtenNumMemberKind`). An `if` and a `match` keep
  an inner join's `f32` arm by one test (`joinKeepsArmF32`). A radix literal's value is read at the width
  `compiler/check_num_lits.vl:dstIntWidth` gives its destination, a literal member wider than
  `i32` being a 64-bit place: `radixLitAdoptDst` pins it there before the join reads its arms
  (`rootWantPinned`), and `litTyOfExpr` reads the pinned width (`litWide64Of`), so `0xFFFFFFFF`
  is the member `4294967295`. A `match` pattern is pinned in the scrutinee's context the same way
  (`compiler/check_match.vl:checkIntSetArmLit`, `compiler/check_match.vl:matchValPatCover`), and
  names the member of its digits read at `dstIntWidth` of the scrutinee
  (`compiler/check_match.vl:matchIntPatKey`), a function of the two alone. A `const` number pattern
  is a read of the `const` (`compiler/typecheck.vl:checkIdentNode`), which an unannotated literal
  `const` makes its literal (`compiler/check_num_lit_state.vl:lbiInlineLit`), so the pattern is the
  bare literal and reads the scrutinee's context; an annotated `const` is its binding's value.
- **Retag producer**: `compiler/ir_union.vl:unionRetagOf`, the retag a box owes between two union
  types. Reader: `compiler/ir_build.vl:unionRetagged`, which builds `compiler/ir.vl:RBoxRetag`;
  writer: `compiler/wasmEmit.vl:boxRetagPairs`, shared with a `readonly` list's element retag.
- **Box-to-number producer**: `compiler/ir_build.vl:convertKindOf` (`CONVERT_NUMBOX`,
  `numBoxSrcTy`: a numeric union, or an integer-literal union over two bases, each member of which
  the destination holds exactly), building `compiler/ir.vl:RNumUnionConvert` at that type's members;
  a box read past its null test is typed past it (`compiler/ir_build.vl:readNonNull`). Writer:
  `compiler/wasmEmit.vl:numUnionConvertTail`.

## Entry points

- `compiler/emit_rep.vl:unionRepClassOfTy`: the one ladder that decides a union's layout class.
- `compiler/check_ty_rep.vl:nulDisciplineOfTy`: the niche discipline of a nullable, exhaustive over types.
- `compiler/emit_collect.vl:assignTags`: the module-wide tag of every record variant.
- `compiler/emit_rep.vl:scalarTagOfKind`: the one home of the atom-kind to tag table.
- `compiler/emit_bytes.vl:vidHeapSet`: an arm heap that carries its tag, a record's, a value
  box's or the string heap's, and so is its own box; `fbStructNewHead` writes a record heap's and
  the string heap's id, and a value box's is the kind tag its boxing site pushes. A `struct.new`
  of an id-carrying heap with no head before it is an internal error, not a module.
- `compiler/ir.vl:RTest`: the IR node that compares a box's tag.
- `compiler/ir_union.vl:unionRetagOf`: the retag between two union types, from the type pair.
- `compiler/check_types.vl:unionFnMembers`: a union's function members as a set, nested unions included.

## How it is checked

- `scripts/box-direct-check.vl` (an instrument): run over a built module, it traps where a direct
  `$uBoxP` wrap holds a payload that is its own box, a value box or a string included. A boxing site whose tag
  and value-box kind differ is not checked; it fails as a cast trap at the first narrowed read.
- `compiler/emit_bytes.vl:fbStructNew`: a `struct.new` of an id-carrying heap with no open head
  is an internal error, the heads balanced per function body; a value box is exempt, its id being
  its boxing site's tag (`vidBuiltAtBox`).
- `compiler/ir_verify.vl:irVerify`: closed reps and rep agreement on every definition, so a boxed
  value and its narrowed read must agree on the union's rep; a break is an internal error at the
  unit.
- `scripts/rep-fuzz-check.vl` (a gate row): rep-composition fuzz over union shapes, with only loud
  refusals baselineable.
- The union capability matrices under `scripts/capability-probes/matrix/`, and the pinned programs
  in `tests/cases/unions/` and `tests/cases/literal-unions/`.
- The exhaustive `match` in `nulDisciplineOfTy` fails the self-compile when a type variant has no
  discipline.

## Prevents by construction

Two sites disagreeing on how a value of one union type is laid out, or on which tag one arm carries,
or an arm heap whose id disagrees with the tag it is read under; and a delivery
between two union types that one owner of the retag covers and another misses, so the box keeps a
tag the destination reads as a different member; and a union whose members share one representation
held by a binding or a tag read the checker admits; and a box of numbers delivered at a number that
one delivery site converts and another refuses. And a store and the narrowed read after it disagreeing on which
member a written value landed in; and a value delivered as a join arm or a list element landing on
another member than the same value delivered alone. And a member chosen by declaration order, by
a widened type, or by a reader's own ranking.

## Status and gaps

Partial: the layout is a function of the type, but how a site reads it is not yet a function of
the rep, and several conversions between disciplines are missing.

- Member choice is recomputed by its readers (`writeLandTy`, `writtenNumMemberKind`, `writeFnArmTy`,
  `writtenValueNarrowTy`), not read from a record. Removed when the check records the member on the
  delivery node and every reader reads it.
- Six readers of a union's function members still read its direct members, so they miss a
  nested union's (`fvaUnionArm`, `ftFnUnion`, the two `compiler/check_identity.vl` loops,
  `isFnArmNote`, `fvaFnArmsDiffer`). Removed when every reader enumerates function members
  through `compiler/check_types.vl:unionFnMembers`.
- A root join whose arms join to a numeric union (`f32` beside `f64`) is not delivered arm by arm,
  since `joinWidensAMember` compares arms with the join only where the join is one number; and the
  float join's number is taken from a typed float tail before the join is typed
  (`joinArmsDeliveredAlone`). Removed when every root join delivers per arm whatever its type.
- A list literal's own element join reads its destination only when its typed elements do not
  part (`compiler/check_fit_rules.vl:listJoinApart`) and before no type-parameter join
  (`numLitListParamJoin`); its per-element delivery takes the join's number only when the join is
  one number (`litArmTakesNumber`), so not beside a non-number element nor a nullable one.
  Removed when the destination read precedes every own-join step.
- A bare radix literal element or field is pinned at its destination's width only where that
  destination is a union (`compiler/check_fit_rules.vl:unionPlace`); elsewhere the element-wise
  delivery pins it, and pinning it here too refuses `tests/cases/std/array-sorted.vl` at emit.
  Removed when the element-wise delivery and `radixLitAdoptDst` are one pin.
- A radix literal in an inner join is read at `i32`, not at a wide literal member, since the inner
  join is typed before the root delivers it (a float- or string-joined root alike). Removed when a
  nested join's leaves are read at their hoisted twin's width as one decision.
- The plain-integer arm check and the prefer-match hint key a radix pattern by its digits' value
  (`compiler/check_match.vl:checkIntArmLit`, `compiler/check_match.vl:matchLitPatAdmits`), so over
  `i32` the redundancy warning misses `0xFFFFFFFF` after `-1`. Removed when both read
  `matchIntPatKey`.
- A spread of a list whose elements are boxed at another union than the target's has no
  element retag (`array spread boxed`). Removed when the spread copies each element through
  `unionRetagOf`, as a list conversion does.
- The scalar store reads `writeMemberTy` only where it names a number member; a retag between
  union types and a hole's box re-derive the member (`compiler/emit_rep.vl:boxWidenAtomFor`,
  `compiler/ir_build.vl:boxWidenPlanOfRep`, `numNearestOf`), and an integer literal widened to its
  member is built at that kind by its spelling (`holeBox("lit", …)`), a constant for a global.
  Removed when the legacy plan ladder (U5–U9) goes and every store reads the member.
- A write of an integer literal member beside a number member narrows the place to its declared
  type past its null, not the literal member, since a narrowing to one literal refuses a
  later `match` arm for another: `let x: 1 | 2 | f64 = 2.5; x = 2; match x { 1 => … }` is refused
  with "match pattern `1` is not a member of 2" (spec N4.1's Status). Removed when a `match` arm is judged against the
  declared type.
- A record arm's payload read is decided twice: `compiler/wasmEmit.vl:boxPayloadAs` (with the
  `vidHeapStatic` fast path) and `compiler/ir_union.vl:unionArmOf`'s `uaRead`, both from
  `vidHeapIs`; they agree because the run-time payload test answers wherever a static read would.
  A scalar arm's read is the same pair, and `compiler/ir_helper.vl:eqArmPayload` reads a scalar
  arm's payload itself, the value box cast from the union value, past `uaRead`. Removed by one
  `armPayloadRead(h)` that `boxPayloadAs`, `unionArmOf` and `eqArmPayload` all read, for every
  arm heap.
- A list-union walk's element box (`compiler/wasmEmit.vl:armRowBoxClose`) builds its value box
  itself, its tag and box read by two classifiers that agree; removed by its row carrying the
  element's kind to `atomArmBoxTail`.
- A list or map arm stays in `$uBoxP`: one list or map heap can hold several arms' values (a ref
  list per element row is shared across element types), so its id is not one tag. Removed by
  keying a list or map heap by the arm's tag where a union holds it, a value of it delivered at
  another arm's tag wrapped as a wider record keeps its own id.
- A string boxing site `boxPlanSelf` does not reach still wraps the string in `$uBoxP`
  (`boxNewDirect`) or hands it to `__box_new__`, so the string heap is marked split
  (`compiler/emit_bytes.vl:vidHeapUnstatic`) and every string-arm read goes through
  `__box_payload__`; removed when every string boxing site asks `boxPlanSelf`, and then
  `vidHeapUnstatic(sTy())` is deleted.
- A `v128` arm stays in `$uBoxP` around its value box; removed by giving its value box its tag
  as the other scalar kinds have.
- A module-scope union constant a const expression wraps sets `vidConstBoxed`, which turns static
  arm reads off module-wide; removed by a const-expression site building an id-carrying heap
  directly.
- A union an instance mints where no key judgement closes its parameters reaches the emitter (the
  [`inst`](../inst/README.md) gaps); removed with them. A union one instance's key binds and another
  instance's template spells is reported at both calls; removed when the call-time and key-time
  judgements are one.
- The binding-and-tag-read judgement skips a clash another site already reported by matching the
  reported message, not the clashing pair; it only ever suppresses a second report of a program
  already refused. Removed when each decider records the pair it refused.

- Legacy: a tag-tested cast to a target whose arms are several tags returns the box as it stands
  (`compiler/wasmEmit.vl:emitAsUnionTail`), right only at a box rep. At a `T | null` niche the IR
  reads the kept box out through the niche read narrowed locals take (`compiler/ir.vl:RNicheRead`,
  kind `compiler/emit_classify.vl:nicheKindOfTy`), which has no record or list-of-records niche; `as?`
  keeps its own per-kind ladder (`compiler/wasmEmit.vl:emitAsUnionOpt`). Removed when one
  box-to-niche conversion in `compiler/ir_build.vl:irConvert` serves the cast, the narrowed read and
  `as?`.
- Legacy: `compiler/ir_build.vl:widenTo`'s box arm, `asNumUnion` and the literal-set negation build
  `RNumUnionConvert` from the node's members (`njMembersOf`, `nuTy` -1); removed when they deliver
  through `irConvert` and pass their type. A box of numbers delivered at a float whose union
  registered no float value box is refused (`atomPayloadTail`, "union atom has no value box"), the
  box-allocation gap below.
- Legacy: a narrowed read of a nullable reference past its null is legacy's recover, counted per
  read (`compiler/ir_build.vl:nullNarrowArmOf`'s "plain" and "held", a global's `ggNn`, a capture's
  `captureRecover`); a scalar's box is `readNonNull`'s. Removed by the unboxing design's U5–U9
  with the plan ladders below.
- Legacy: plan ladders choose the `is` rung, the boxing arm and the narrowed read per node, asked by
  the IR builder and the legacy writers (`compiler/emit_plan_union.vl:isArmOf`,
  `compiler/emit_plan_union.vl:holeBoxPlanOf`); removed by the unboxing design's U5–U9.
- Legacy: the union registry mints a row beside a name key, so the type key is not the only
  identity; removed by the registry-by-type step that deletes the name-keyed readers.
- Legacy: a value union's row is registered only where a collect site names it
  (`compiler/emit_collect.vl:collectU`: a declaration, an annotation, an inferred binding, return
  or join, an operator's or a call's minted union), and the union box is allocated only when a row
  exists, so a box writer reached with none writes an unallocated index; removed when box
  allocation is keyed by type.
- Legacy: the IR builder's direct-call fallback hands back the callee's result at its own rep,
  converting it only where the call is typed at a union the result is one member of
  (`compiler/ir_build.vl`'s Call case); a scalar widening is left to the consumer.
- Legacy: a list of union boxes delivered as a `readonly` list takes its element retag from the
  checker's rows (`compiler/check_retag_rows.vl:recordListWidenRetag`), and a record field read at
  a narrowed union rebuilds its box by its own type pair (`compiler/wasmEmit.vl:structUnionBoxTail`);
  removed by routing both through `unionRetagOf`.
- The closure-argument delivery's destination is the parameter rep's own type
  (`compiler/ir_build.vl:directCallAt`'s closure path, `repTyOf`), not the parameter's declared
  type, one reader of `repTyOf`'s first-minter type (`ir-closed`); removed when the call
  key's parameter type is read there.
- A record arm whose row holds its ruled arm's fields alike but does not begin with them is
  refused at the delivery (proposal [`arm-lead`](../proposals/arm-lead.md) step 5), until the arm's
  row leads with that arm; where storage differs the box keeps today's path.
- Arms whose value sets overlap need a payload membership test, which each rung must carry for
  itself.
- Distinct arm types that resolve to one heap type collide inside one box.
- No conversion rung exists between every pair of disciplines (an atom niche delivered into a box
  that holds a string).
- A temporary narrowed out of a box payload can lack the shape row its type names.
- A wider record joined beside another arm's literal can name a heap type no row interned.
- A member read or compare of a literal-set field takes its rep from the field's type, not from its
  family's storage (`compiler/ir_build.vl:atomToStr`, and the string-operand coercion), so a
  narrowed read of a field its family stores at the string is refused; removed by reading the
  field's storage from its row.
- A per-arm read over a union of lists re-reads its receiver after its index
  (`compiler/emit_classify.vl:armSiteReads`), so an index that writes its own receiver has no order
  the lowering keeps; removed when such a read reads its receiver once, ahead of the index.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- niches: from `docs/internals/unboxed-union-rep-design.md` and `docs/internals/overlapping-arm-defects.md`
- literal-atoms: from `docs/internals/litunion-compact-rep-design.md`
- record-arms: from `docs/internals/union-registry-by-type.md` and `docs/internals/tagged-variants-study-2026-11.md`
- unboxing: from `docs/internals/union-unboxing-design-2026-11.md`
