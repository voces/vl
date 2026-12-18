# Record `is` by width (`is-width`)

[Architecture](../README.md) › [Proposals](README.md) › `is-width`

**Status:** building. Built: the producer, the checker's readers, and over a box the run-time tag
test; for brands, the relation and the decided rungs' veto. Step 3, below, lists what stays
bounded: `match` and `as` over a
union mixing covered arms with the one a field test admits, a record brand beside a
same-representation record at the run-time tag ladder, and the known-arm refusal of an `is` at an
instance and of a disjoint target.

**Invariant.** `x is A` over records answers from one set per pattern `A`, keyed by runtime tag:
every module variant assignable to `A` (width included), plus each whose fields only meet `A`'s
(a literal set, or a nested record in its set), in by a field test. The static answer is that set
read at a statically known tag, and the test, narrowing, `as`, `match` coverage, the arm hint
and [`arm-lead`](arm-lead.md)'s own-tag boxes all read it. For a pattern of any kind, a member of the same structure that the
pattern delivers to but that does not deliver to the pattern (a read-only view of it, T6.2)
narrows to itself, never to the pattern. A list pattern `A[]` covers a list member whose element
`A` covers and that stores `A`'s fields alike, and the then arm keeps that member's own type.

**Invariant (literal sets).** Whether `x is L`, for an integer literal set `L`, holds for a member
is `numLitByValueMembers` over `x`'s type at the test, at an instance as at the template, whatever
storage the value arrives in.

**Invariant (lists stored apart).** `xs is L[]`, through any number of list layers, over a list whose element storage
differs from `L`'s base (another numeric or packed width, a float, or strings against a literal
set) answers by a loop over every element read at its stored width, wherever it is reached: a list
layer, a union arm, a record field or a map value. `listArmFitAcrossReps` is the one producer: it peels the layers both types share and
names the fit at the innermost list. Its readers are the member fit, the shape check, the union-arm
plan with its arm-tag test, the list-fit lowering, and the narrowing, whose then arm keeps each
union member that may pass at its own type. Through a record field, a map value or a union
element the producer is read by `tyFitKind` (so by every reader of the field fit, the union-arm
plans included) and by the member fit's element rule, and the check mints the content loop
(`contentFitBuild`) that answers a list or map whose elements only partly fit; a `null` beside a
container in the tested type splits at check into `x is null || x is X`; a union operand with
one container member the test partly fits, the others fitting nothing, reads that member's
contents behind its own `is`, and an operand a write narrowed to the container is read at the
storage it holds (`contentFitBuild`'s `storeTy`). `partFitArmOf` is the one selector of that
member, for a record arm and a container arm alike; the check and the narrowing both read it
(`partArmThenOf`), so the then arm keeps a member stored apart from the pattern at its own type
and narrows a member stored alike to the pattern, save a JSON tree, whose deep walk reads at the
pattern. Beside container members the test covers, the content loop reads the one it partly fits
where that member stores like the pattern or apart only by a null in the same slot (a reference
or a niche scalar), so a covered member passes by its tag and the then arm reads at the pattern.
A list whose literal-set leaf is not a scalar
(a nullable or union-boxed element) is read by the content loop, not the list-fit lowering;
`listBoxedLeafFit` is the one partition both lowerings read.
A test the content loop answers needs no tag to tell two
maps stored alike apart. At a generic instance the same chain mints the check at the key
([inst](../inst/README.md), "A test the contents decide at the key"). Gaps: a union with two
members the test partly fits, or one it covers beside one it partly fits stored apart or beside
one it never fits, which is not read; a
container the operand partly fits beside a non-null kind, which is not split; a then arm read at
the pattern over a member stored apart, which needs a view; and a `match` arm or an `as` over a
map pair stored alike, still refused as twins.

**Invariant (known arm).** Over a closed operand, `is T`, `as T` and a `match` pattern `T` are
refused at check wherever a record member of `T`, not kept apart by a brand, names every field of
some record arm of the operand's flow or declared type and more, and no such arm names each of its
fields (N2.2, E8.6). The declared type is the holder's own storage type, so a copy holds its
inferred one. A target within an arm, narrower included, is tested by value. The scope is record
targets that contain every field of some arm: a target that contains no arm's fields (disjoint, or
overlapping one without containing it) and a list or map element test are outside it, so the same
overlapping target is refused once an arm with fewer fields joins the union.

**Invariant (brands).** For every operand member and tested type whose nominal brands differ at a
position both share, `x is T` answers false for that member, at an instance as where written
(T10.2).

## Prevents by construction

An `is`, an `as`, a narrowing and a `match` that disagree about which arms are `A`; and a
narrowing that lets a place do what its own type forbids, such as a write through a read-only view. A
value that crosses a brand through `is` at an instance, where the written-out test refuses it.
An integer literal-set test answered by a value's storage type or a box's declared arms rather
than the operand's type at the test. A test of a value held at a storage apart from the
pattern, answered by its static type rather than its contents, at any position it is reached
through. A record test or cast
answered by a stored tag for a target that widens an arm (partial: an `is`
over a hole or type-parameter operand at its instance, and a disjoint target, are not refused).

## Interface

- **Producer:** `isArmSet(A)`, read as its membership `compiler/check_relate_core.vl:isArmSetFit(A, m)`
  (covered, by a field test, or out). It is `tyTestMemberFit`'s record rung, and the readers that
  can go through `tyTestMemberFit` do, so its pair memo caches it per (arm, pattern), never per
  operand. The emitter's set test reads each pattern's rows through the bank
  `compiler/check_relate_core.vl:armSetRowsOf`, keyed per pattern and indexed by the pattern's first
  field, since a row in the set declares every field of the pattern. The static per-operand answer is a reader of it, the set read at each of the operand's
  statically known arms. A lone record operand is a one-arm union. The stored arm it is read
  against comes from `compiler/check_union_arm.vl:recArmOf`, the delivered-at arm choice, which is
  unchanged.
- **Brand producer:** `compiler/check_narrow_flow.vl:isTestBrandApart`, its leaf comparison
  `tyBrandsDiffer`, which walks every position both types share and ends a recursive type at its
  cycle. Read by `isTestMemberAnswer` as its brand rung and
  by `compiler/emit_plan_union.vl:isPreArmOf`, whose `apart` rung answers "never" before any other.
- **Meet producer:** `compiler/check_narrow_flow.vl:isTestMeetOf`, the type a test is banked at,
  after the members the relation rules out are dropped. Read by the narrowing, the checker's
  verdict, `match`, and the instance path (`compiler/inst_is.vl`). The narrowing's face still
  meets the unpruned pattern (`isNarrowMeetOf`), so it can be wider than what reaches it.
- **By-value producer:** `compiler/tyquery.vl:numLitByValueMembers`, the members of an operand
  that test an integer literal set by value and keep their own type where it holds (T3.3). Read by
  the narrowing (`compiler/check_narrow_flow.vl:numLitValueHolders`), the cast
  (`compiler/check_operators.vl:castLitSetArm`), the never-true refusal (`tyTestApart`), the
  emitter's box compare (`compiler/wasmEmit.vl:unionLitIsPlanOf`, one tag and payload compare per
  member, through `compiler/emit_plan_union.vl:numLitByValueAtTest`), and the emitter's `never` rung
  (`compiler/emit_plan_union.vl:numLitDeclNever`): an instance keyed by a scalar argument's storage
  answers by the members its operand's type at the test (T3.3) tests by value, not by the storage
  type. That type is the narrowing's own input (`compiler/check_narrow_flow.vl:isTestCurTyOf`),
  banked on the `is` node by the template's check and read where it is closed
  (`compiler/check_list_union.vl:isObjTyAtClosedOf`), else the storage; `isTestMemberAnswer` answers "may" per member pair, a superset of it.
  Co-producers that still decide by-value-ness from an instance type: the unboxed compare's width
  ladder (`compiler/emit_plan_union.vl:numIsPlanOf`, at `isNumRecvBaseName`'s instance width,
  vetoed by the `never` rung) and `isPreArmOf`'s `emFloatIntLitTest` over the instance type. Both
  go when the emitter reads the instance's type at the test (INST I3). A member narrower than the
  set's type holds none of its literals out of the member's range; the box compare drops that arm
  (`compiler/emit_plan_union.vl:litIsLaksAt`), while the producer still names it.
- **Type at the test:** `compiler/check_list_union.vl:isObjTyAtClosedOf` is also the operand of
  an instance's `is` whose operand has no narrowing of its own, for any target
  (`compiler/emit_elab.vl:elabIsReadGo`), so a then-arm read is typed as the compare answers.
- **Readers:**
  - the `is` answer and its constant fold (`compiler/check_narrow_flow.vl:isTestMemberAnswer`),
    which the emitter's `fits` rung reads as a veto (`compiler/emit_plan_union.vl:isPreArmOf`);
  - the tested members, banked on the `is` node and read by both arms' narrowing
    (`compiler/check_fit_rules.vl:tyTestMeet`, `compiler/check_narrow_flow.vl:collectElseNarrows`,
    `compiler/check_fit_rules.vl:recIsFitsAcrossTags`); for a pattern of any kind `tyTestMeet` keeps
    each covered member the pattern does not deliver to as itself: a wider record, a list of
    them, a read-only view (`compiler/check_relate_core.vl:tyReadViewOf`);
  - the known-arm refusal (`compiler/check_operators.vl:armlessTargetRefused`), read by `is` and
    `as`; a `match` pattern reads the arms through `compiler/check_match.vl:matchPatCover`, with its
    own message;
  - `as` (`compiler/check_operators.vl:castRecordFitAt`);
  - the field test for an arm in the set by its literal fields
    (`compiler/check_annot_resolve.vl:recFieldFitBuild`, `compiler/check_annot_resolve.vl:recPartFitArm`,
    `compiler/check_fit_rules.vl:recFitNarrowedFields`);
  - the never-true refusal and the vacuity notes (`compiler/check_relate_core.vl:tyTestApart`),
    true where any member of the pattern may fit (T3.4, `tyTestMayFit`);
  - a tested union mixing a record with another kind, split into one test per kind
    (`compiler/check_annot_resolve.vl:litSetSplitBuild`);
  - `match` coverage (`compiler/check_match.vl:matchPatCover`);
  - the contained-arm hint (`compiler/check_fit_rules.vl:recArmContains`);
  - a field's values meeting a record field (`compiler/check_relate_core.vl:tyFitKind`);
  - a list of records whose elements are each covered and store the pattern's fields alike
    (`compiler/check_relate_core.vl:listElemCovered`, `tyRecOrRecList`);
  - the emitter's rung and arm tests (`compiler/emit_plan_union.vl:isArmOf`,
    `compiler/emit_value_sites.vl:exactUnionLacksTwin`, `compiler/wasmEmit.vl:variantIsArmOf`,
    `compiler/emit_plan_union.vl:variantRowArmOf`, `compiler/emit_variant_sig.vl:crossTagFitRows`,
    `compiler/emit_variant_sig.vl:recvCanHold`, `compiler/emit_plan_union.vl:recNeverFitsArm`,
    and the `pin` rung's `compiler/emit_plan_union.vl:isPinUnrelated`).

## How it would be built

`tyTestMemberFit`'s record rung is `isArmSet`, and `tyTestMemberFit` and `isTestMemberAnswer` are
both views of it, so neither keeps a record branch of its own and no third producer appears.

A tested union mixing kinds is the disjunction of one test per kind (T3.4), minted by
`compiler/check_annot_resolve.vl:litSetSplitBuild`, so its record part reads the set through the
record rung and no rung takes a mixed pattern.

**Brands.** A tested brand is judged whole before its shape is split, then each member of a tested
union or nullable, then the leaf pair at every shared position; a `null` member is out of a
tested type that bears no null. The meet the test is banked at
(`compiler/check_narrow_flow.vl:isTestMeetOf`) first drops each member of a tested union or
nullable that the relation says no operand member can be, so every reader tests only the members
left, and a brand nested in a dropped member is not read as its base. The emitter's `apart` rung decides
on that fact before its other rungs, which keep their own structural tests; `fits`, whose cover
test does not see a brand beside its base across a tested union, also vetoes on the relation.
A brand is never a literal type's base, so no literal-meet rung
(`compiler/check_fit_rules.vl:litBaseMeetTy`) equates a literal's base with a tested brand.
Each reader asks the set. The delivered-at arm choice still decides which arm a value is stored as
when it fits more than one, and `is` reads that stored arm's membership in the set.

The contained-arm hint changes meaning. Where every arm of the operand is in the set, `is A` is
always true and the hint says so. Where only some are, it names the arms the test admits.

A test whose members are each in or out of the set (`compiler/check_fit_rules.vl:tyTestMeet`)
tests the members in it, in the then arm and the else arm alike, so the else of `is A` over
`A | B` holds neither arm.

**A downward test** (static record `A`, tested against a wider `B`) is statically never on a lone
record operand. `is` reads the box's tag, never the heap row; where the stored arm is statically
known, that tag is a constant and the answer folds, so a template and each of its instances
answer alike. A record stored at `A` may be a wider record's reference as a prefix subtype, but no
reader may ask the heap row which. Over a union, the test is the tag's membership in `B`'s set,
one tag comparison per tag in the set the box can hold.

**Over a box, the tag test reads the set.** `compiler/emit_variant_sig.vl:crossTagFitRows` takes
every row in the pattern's set under a tag other than its own, covered (its tag alone) or in by a
field test, and the tested row itself is field-tested when it is only partly in the set
(`compiler/emit_plan_union.vl:variantRowArmOf`, `compiler/wasmEmit.vl:variantRowChainTail`,
`compiler/emit_plan_union.vl:isVariantTagPlain`, each asking `isArmSetKind`). A row whose tag
is shared with a row out of the set is told apart by its discriminant before its field test. A
tested record with no row of its own is tested at its set's rows the box holds
(`compiler/emit_plan_union.vl:testedCrossRowsAt`, `variantRowChainTail` at no own row), and an
instance's operand whose member fits the pattern is no twin of it
(`compiler/emit_value_sites.vl:exactUnionLacksTwin` asks `isArmSetKind`). The checker's mirror,
`compiler/check_fit_rules.vl:recIsFitsAcrossTags`, keeps the operand's type in the then arm for
the same rows. A template and each instance over a box answer alike.

**Step 3.** These stay bounded, each with the run-time test it waits on:
- an operand whose type at the test is open (a hole or type-parameter operand narrowed by flow)
  answers an integer literal-set test by its storage, a box's members, so an `i64` in an
  `i32 | i64 | f64` narrowed past `is i32` is not compared by value there. It goes when the
  instance re-check banks its own type at the test (INST I3);
- the known-arm refusal reads the operand at the template, so `is` over a hole or a type
  parameter is not refused at an instance whose operand a target widens, and answers by the tag; a
  cast is refused there. It goes when the instance re-check reaches the `is` node;
- a record target only the operand's declared type names, held at a narrower flow type, is admitted
  by the known-arm refusal, and `is` runs, but `as` has no lowering for it and is refused as a
  non-number cast; it goes when the cast reads the declared arms;
- a cast at an instance of a template whose operand was open is refused at that instance's check
  (`compiler/check_operators.vl:castInstArmAt`) wherever the shared node's lowering does not
  decide a member of the instance's operand: a member in the target only by value where the
  operand's layout has no value test, or a covered member other than the target's own under a
  box's tag test. The instance shares the template's node and its recorded arm (an `inst`
  invariant the instance cannot meet without a rewrite), and the member-wise test is written only
  where the operand is annotated; it runs when the cast is rewritten to its `is` test at the
  template. The layout is read from `compiler/check_ty_rep.vl:tyHeldInValueBox`, whose nullable
  half is `nulDisciplineOfTy` (the emitter's own), and the value test from `tyLitTargetByValue`,
  which the emitter's `asExprBoxToLitUnion` reads too. Its union half reads `isValueUnionBox`, the
  box rung of `compiler/emit_rep.vl:unionRepClassOfTy`, without the same-arms and open-member rungs
  before it, which need the emitter's declaration positions; it joins that ladder when
  `unionRepClassOfTy` moves checker-side;
- a member whose read-only marks differ from the pattern's in both directions (one field marked in
  each) is no view, since neither delivers to the other, so the test narrows it to the pattern and
  a write through its read-only side runs;
- a read-only view the pattern covers is covered for the test, the then-arm's narrowing, `match`
  coverage and `as`, but the else arm's residual (`compiler/check_relate_core.vl:subtractTy`,
  matching by `sameVariantTy`) keeps it, so the else side, and a later `match` arm, still hold the
  view;
- `isTestMemberAnswer` answers "no" for a member the pattern widens (a downward test), as an
  unboxed record's row does: a downward test is not yet never, since a flow join may name a
  narrower arm than the box holds;
- a list whose element is a union or nullable of records (`({ a, b } | null)[] is ({ a } | null)[]`)
  and a map of wider records (`{[string]: { a, b }} is {[string]: { a }}`) are not covered
  (`listElemCovered` reads a record element, through nested lists, only), so the test answers
  false; where the pattern names such a list in a union, the then arm reads the pattern and a
  write the operand forbids is refused at emit, not at check;
- a union holding the one arm a field test admits beside covered arms has no tested-members
  answer (`tyTestMeet` and `recPartFitArm` decline the mix), so `match A` over it is refused at
  check, `as A` is refused, and a hole instance reading one of `A`'s fields there is refused at
  emit; its `is A` runs by the tag test above;
- the minted field test (`recPartFitBuild`, and `as`'s `castPartFitAt`) takes only an arm of
  `A`'s own field-name set: over an arm of another one, `is A` runs by the emitter's set test
  where the box holds a row of `A`'s set, whether or not `A` has a row, and is refused at emit
  where it holds none, and `match A` and `as A` are refused;
- a tested union mixing a record with another kind is split only at a closed operand's check: a
  hole operand still reaches the variant rung, which takes only all-record tests
  (`testedRecordMembers`), and the arm's narrowing to the mixed pattern is not read through the set
  by a field read; a list member is not split, since the split's `$ls` copy is decided
  apart by its list element fact;
- the run-time tag ladder over a union operand holding a structural supertype of a record brand's
  base with the brand's representation reads both members at one tag, so that member holds as the
  brand;
- the narrowing's face meets the pattern as written, not the members the relation leaves: a
  record member pruned to alone faces as kept where the written union faced as fields, so the
  face reads the pruned meet only once its case choice agrees for both;
- the decided rungs keep their own tests (`tyUnionCovers`, the pin tests) after the brand rung,
  since the relation is not yet a sound decider for an empty list, a function set or an `i64`
  literal set; and `compiler/emit_plan_union.vl:monoStaticIsResult` decides by its own equality
  arms (`tySameSet`, `tySameSpelled`).

**Spec rules it changes:** T3.4 (`is` on records; its open question on wider records is
answered), N2.2 (narrowing by a record pattern), S7.4 (a type pattern narrows to every arm in its
set) and S7.7 (a wider arm after a pattern that covers it is a covered arm and warns). The change
that builds it takes the spec review with those rules edited in place.

## Open questions

- How a join that is transparent to delivery interacts with the delivered-at arm choice, where
  the join's static type names no arm of the union.
