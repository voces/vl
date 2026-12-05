# Record `is` by width (`is-width`)

[Architecture](../README.md) › [Proposals](README.md) › `is-width`

**Status:** planned

**Invariant.** `x is A` over records holds exactly when the record type of the stored value is
assignable to `A`, width included. Over a union it is one static set, the arms assignable to `A`,
and every reader asks that set: the test, narrowing, exhaustiveness and the arm hint.

## Prevents by construction

A test, a narrowing and a `match` that disagree about which arms are `A`. Today the test is
exact-field while assignability is by width, so a value assignable to `A` can fail `is A`.

## Interface

- **Producer:** `isArmSet(u, A)`, the arms of union `u` (nested unions and `| null` flattened)
  whose record type is assignable to `A`, memoized per pair. For a lone record operand it is one
  arm or none. A literal field narrows as it does today: an arm whose field only meets `A`'s
  literal set is in the set with a run-time field test, and one disjoint from it is out.
- **Readers:**
  - the `is` answer (`compiler/check_narrow_flow.vl:isTestMemberAnswer`'s record branch);
  - narrowing: the then-branch is the set, the else-branch is `u` minus the arms wholly in it;
  - `match` exhaustiveness and pattern membership: a pattern `A` covers every arm in its set;
  - the contained-arm hint;
  - the emitter's `is` rung, which lowers the set to a test of the stored arm's tag.

## How it would be built

Today each reader re-derives the record rule from field names, so changing the `is` answer alone
moves no program: the narrowing fit (`compiler/check_relate_core.vl:tyTestMemberFitGo`), the
contained-arm hint (`compiler/check_fit_rules.vl:recArmContains`), the cross-tag fit
(`compiler/check_fit_rules.vl:recIsFitsAcrossTags`) and the emitter's arm tests
(`compiler/emit_variant_sig.vl:crossTagFitRows`, `compiler/emit_variant_sig.vl:recvCanHold`,
`compiler/wasmEmit.vl:recNeverFitsArm`) each keep their own. The set replaces all of them and the
exact-field gate in `compiler/check_narrow_flow.vl:isTestMemberAnswer`'s record branch, so no
reader keeps a record rule of its own. The delivered-at arm choice stays (DECISIONS.md, "A record
that fits no arm of its union exactly takes the arm it was delivered at"): it decides which arm a
value is stored as when it fits more than one, and `is` reads that stored arm's membership in the
set.
The contained-arm hint changes meaning: where every arm of `u` is in the set, `is A` is always
true and the hint says so. Where only some are, it names the arms the test admits.

**A downward test** (static record `A`, tested against a wider `B`) is statically never on a lone
record operand. A value stored at `A` holds only `A`'s fields, and values carry no tag
(DECISIONS.md, "`is` tests whether the value fits the type"), so nothing at run time can be a `B`.
Over a union it is the set, `B`'s assignable arms, read from the stored arm. A run-time structural
test (`ref.test` against `B`'s struct) is not used: VL's record layout does not make a wider record
a subtype of a narrower one's heap type, and a tag membership test costs one comparison per arm in
the set.

**Spec rules it changes:** T3.4 (`is` on records; its open question on wider records is answered),
N2.2 (narrowing by a record pattern), S7.4 (a type pattern narrows to every arm in its set) and S7.7
(a wider arm after a pattern that covers it is a covered arm and warns). The change that builds it
takes the spec review with those rules edited in place.

## Open questions

- How a join that is transparent to delivery interacts with the delivered-at arm choice, where
  the join's static type names no arm of the union.
