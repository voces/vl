# Record `is` by width (`is-width`)

[Architecture](../README.md) › [Proposals](README.md) › `is-width`

**Status:** building. Step 1, the producer and the checker readers, is built; step 2 moves the
emitter readers off same-field-name peers onto the set.

**Invariant.** `x is A` over records answers from one set per pattern `A`, keyed by runtime tag:
every module variant assignable to `A` (width included), plus each whose fields only meet `A`'s
literal sets, in by a field test. The static answer is that set read at a statically known tag,
and the test, narrowing, `as`, `match` coverage, the arm hint and [`arm-lead`](arm-lead.md)'s
own-tag boxes all read it.

## Prevents by construction

An `is`, an `as`, a narrowing and a `match` that disagree about which arms are `A`.

## Interface

- **Producer:** `isArmSet(A)`, read as its membership `compiler/check_relate_core.vl:isArmSetFit(A, m)`
  (covered, by a field test, or out), `tyTestMemberFit`'s record rung, cached per (pattern, arm)
  pair in `tyTestMemberFit`'s memo, never per operand. The static per-operand answer is a reader of it, the set read at each of the operand's statically
  known arms. A lone record operand is a one-arm union. The stored
  arm it is read against comes from `compiler/check_union_arm.vl:recArmOf`, the delivered-at arm
  choice, which is unchanged.
- **Readers:**
  - the `is` answer and its constant fold (`compiler/check_narrow_flow.vl:isTestMemberAnswer`,
    which the emitter also reads);
  - narrowing and the then-branch meet (`compiler/check_fit_rules.vl:tyTestMeet`,
    `compiler/check_type_shape.vl:recNeverFits`, `compiler/check_fit_rules.vl:recIsFitsAcrossTags`);
  - `as` (`compiler/check_operators.vl:castRecordFitAt`);
  - the field test for an arm in the set by its literal fields
    (`compiler/check_annot_resolve.vl:recFieldFitBuild`);
  - the never-true refusal and the vacuity notes (`compiler/check_relate_core.vl:tyTestApart`);
  - `match` coverage (`compiler/check_match.vl:matchPatCover`);
  - the contained-arm hint (`compiler/check_fit_rules.vl:recArmContains`);
  - the emitter's rung and arm tests (`compiler/emit_plan_union.vl:isArmOf`,
    `compiler/wasmEmit.vl:variantRowArmOf`, `compiler/emit_variant_sig.vl:crossTagFitRows`,
    `compiler/wasmEmit.vl:recNeverFitsArm`).

## How it would be built

Two functions held the exact-field rule, and every reader above reached it through them: one
required the same field names, the other gated on the field signature both ways. Changing the
`is` answer alone therefore moved no program. The change rebuilds `tyTestMemberFit`'s record rung
on assignability as `isArmSet`, deletes those two gates, and makes `tyTestMemberFit` and
`isTestMemberAnswer` both views of the set, so neither keeps a record branch of its own and no
third producer appears. Each reader then asks the set. The delivered-at arm choice still decides
which arm a value is stored as when it fits more than one, and `is` reads that stored arm's
membership in the set.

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

**Spec rules it changes:** T3.4 (`is` on records; its open question on wider records is
answered), N2.2 (narrowing by a record pattern), S7.4 (a type pattern narrows to every arm in its
set) and S7.7 (a wider arm after a pattern that covers it is a covered arm and warns). The change
that builds it takes the spec review with those rules edited in place.

## Open questions

- How a join that is transparent to delivery interacts with the delivered-at arm choice, where
  the join's static type names no arm of the union.
