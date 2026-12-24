# Union arm layout (`union-arms`)

[Architecture](../README.md) › `union-arms`

**Status:** partial

**Invariant.** A union value's layout is a pure function of its type (a tag and payload box, a niche
discipline for a nullable, an interned atom for a string-literal union, an arm whose heap carries
its tag being its own box), `is` reads the tag, niche or atom first and the content where members
share it, and a union value delivered at another union type is retagged by a function of the two
types alone, since one box rep serves every union; a box of numbers delivered at a number is
converted at the member it holds, by a function of its type past its null test and the
destination's. A written value is stored at the member `writeMemberTy` names for it, and a read
after the write is narrowed to that member or wider. An arm of a `match` over literals narrows its
scrutinee by what its own test proves; the arm with no test, by what the other arms took, subtracted
from the scrutinee's type in the check that reads it. The `else` of an `is` test and every later arm of a
`match` over records hold the members the test leaves: it takes a member every value of which passes
(`tyTestMemberFit` answers covered), and a field whose type rests on a type parameter passes whole
only where the test spells that type.
A member the generic body's own check leaves in for that reason stays in every instance of the body
(`recTestTakes`), so the instance reads what its template was checked at.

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
   ref-element lists, maps and closure signatures take interned slot bands above those, a list's
   with what its slot's key hides of its elements (`compiler/emit_rep.vl:listLitMark`). A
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
   (`compiler/ir_deliver.vl:recIsOwnBox`, `compiler/ir_lower.vl:boxIsSelf`): a record arm or a string arm, which then takes no tag and no box; a value box
   is built at the site with its tag. Every other arm (a list, a map, a closure, a `v128`) sits
   in `$uBoxP`, `(sub $uBox (struct i32 anyref))`.
   Every box heap is immutable, so a box of constants is one module constant
   ([`ir-closed`](../ir-closed/README.md)).
6. **`is` reads the tag.** A box test reads field 0 and compares it to the arm's tag (the IR's
   `RTest`); a niche test is a null or sentinel compare; an atom test is an i32 compare. Members
   that share a tag are told apart by content ([`ir-closed`](../ir-closed/README.md), Type tests).
   The tag is read rather than a WasmGC `ref.test` on the arm's heap type because structurally
   identical arms share one heap type, which no type test can tell apart; where arms are distinct,
   `ref.test` saves nothing, since the narrowed read's cast follows either way. A receiver `X |
   null` tested at `X` is its null test, whichever box holds it
   (`compiler/nul_fn_test.vl:testsNonNull`, read by the `is` rung and the IR builder).

The rung a boxing site or a narrowed read takes is a function of the union's rep alone; the test an
`is` takes is a function of its operand's type and rep and the tested type.

7. **Retag between union types.** Every union shares the one box rep, so `string | i32` and
   `string | i64` are the same rep and a conversion keyed on reps sees nothing to do. The retag a
   box owes at another union type is `unionRetagOf(source type, destination type)`, as tag pairs:
   each scalar member the destination holds only widened or narrowed (a literal member counted as
   its base), each map member it holds only as another map stored as it, and each record arm it
   holds only under the rule's wider arm. The IR builder decides it once per value
   (`unionRetagged`), wherever the value is first converted or delivered at a closed union type:
   the source is the delivered node's checked type, the destination the delivery's declared type,
   and a type with a hole or type variable decides nothing. Where the checker recorded a box
   union at the value, that union is the destination, unless it is the source's own: then the
   delivery's declared type decides (`unionBankRetagOf`). The retag is an `RDeliver` node
   whose operation is a `DRebox`,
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
  `compiler/emit_union_atoms.vl:armStructRowsFold` (the struct rows of those arms onto that heap),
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
- A literal `match` arm's take: `compiler/check_match.vl:matchLower` writes it and
  `compiler/check_statements.vl:matchArmFacts` reads it at every later check. `matchLower` lowers a
  `match` only in a check that raised no lasting error in it (a never-matching `is` test ends as a
  warning), so every later check of a refused `match` finds the `match` and refuses it again.
- **Readers** (consume it): `compiler/emit_rep.vl:boxTagOfTy` (the tag a value boxes under),
  `compiler/ir_union.vl:unionArmOf` (one member's tag, payload rep and payload read, a record
  member's through `injectRecArm`, for a compare's `$eq`), `compiler/ir_eq.vl:eqArmTags`
  (every tag a record or list member of a box rides),
  `compiler/emit_bytes.vl:vidHeapStatic` (whether an arm's payload is read statically) and
  `compiler/emit_bytes.vl:boxPayloadAs` (the payload read at an arm heap),
  `compiler/emit_bytes.vl:armSelfBoxed` (the record-variant view of an id-carrying heap),
  `compiler/const_init.vl:constBoxInitHeap` (whether a box's bytes are a box of constants: an
  `$uBoxP`, or a value box that carries its tag),
  `compiler/ir_union.vl:injectRecArm` (the arm a record element enters),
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
  `narrow` write producer reads. An integer literal lands on the member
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
  types. Reader: `compiler/ir_build.vl:unionRetagged`, which builds `compiler/ir.vl:DRebox`.
- **Box-to-number producer**: `compiler/ir_build.vl:convertKindOf` (`CONVERT_NUMBOX`,
  `numBoxSrcTy`: a numeric union, or an integer-literal union over two bases, each member of which
  the destination holds exactly), building `compiler/ir.vl:DNumUnion` at that type's members;
  a box read past its null test is typed past it (`compiler/ir_build.vl:readNonNull`). Writer:
  `compiler/ir_lower.vl:deliverWrite`.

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
a widened type, or by a reader's own ranking. And a refusal of a `match` raised by one check of the
program and lost by the next. And a member kept past a test all its values pass, whether the test
names its type or some of its fields.

## Status

Partial. The layout is a function of the type; member choice is recomputed by its readers over the
delivered type rather than read from a record, and some conversions between disciplines are
refused. A later check at a wider type does not repeat a `match`'s exhaustiveness check. `subtractLeavesNothing`, which decides
that an `else` is dead, asks only for the member's own type, so a record test that takes every member
raises no finding. The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: union-arms$" tests/cases/known`.
