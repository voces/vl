# A record's row leads with every arm it is delivered at (`arm-lead`)

[Architecture](../README.md) › [Proposals](README.md) › `arm-lead`

**Status:** planned; steps 1 to 5 built

**Invariant.** For every record arm a box of shape `S` is delivered at, `S`'s row is that arm's
row or declares it on its supertype chain, or the box keeps `S`'s own tag and is read at that arm
by width.

**Spec:** decided by the **[planned]** width rules of [T3.4](../../spec/types.md#t3-4) and
[N2.2](../../spec/narrowing.md#n2-2) (a record with more fields fits a narrower pattern) and
[T4.6](../../spec/records.md#t4-6)'s two-layout slot; no new rule. `R` fits both `P1` and `P2`.
Moving those rules to built is the spec change [`is-width`](is-width.md) owes, with its spec
review.

## Prevents by construction

A union box delivered into another union whose arm its record's row does not extend, so the box
keeps a tag no arm of the destination reads, or is cast to a heap it is not.

## Interface

- **Producer of the deliveries:** the checker's box stamps at the template (`ctxTyStamp`,
  `recordBoxTy`), each instance's read as a term at its key by
  `compiler/inst_delivery.vl:instBoxDeliveriesInto`, which keeps each row's instance key, closed
  at each instance as `compiler/emit_plan_coerce.vl:boxRecordTyAt` closes them (`instTyOrSelf`)
  and read through `holeBoxTyAt`. A bare record boxed into a union is
  a row whose source is the record. The bank is filled before any row is minted, and it is the one
  producer of a delivery's destination, with two co-producers named in step 1.
- **Producer of the layout:** `compiler/emit_plan_arm_lead.vl:armLeadBuild`, from the bank alone: each
  record arm of each source, at the arm the destination's rule assigns it
  (`compiler/check_union_arm.vl:recArmOf`). A shape's lead is the widest of its arms whose fields
  include every other arm's fields with equal storage, or, for two arms with no widest, one arm
  through the other's reservation (`armLeadPairChain`, the arm of the lesser row id leading where
  either way chains): a function of the arm set, not of the order deliveries are met.
- **Readers:** `compiler/emit_plan_arm_lead.vl:rowFieldOrder` (field order, variant rows included),
  `compiler/emit_sections.vl:buildStructSupers` (the lead's row as supertype),
  `compiler/ir_build.vl:unionRetagged`, which decides each delivery at the bank's destination at
  its node through `compiler/ir_union.vl:unionBankRetagOf` and refuses where its own disagrees,
  and `compiler/ir_union.vl:unionRetagOf`'s record half
  (`compiler/emit_plan_union.vl:ruledArmOfRow`), which then finds a supertype chain or reads the
  arm by width. A reserved-slot chain is read by `compiler/emit_sections.vl:chainRowOf` and
  `resvRowsBuild`, and its slots' defaults by `compiler/emit_bytes.vl:fbResvDefault`, which accepts
  what `armLeadReservable` admits: a number, a boolean, or a nullable not stored boxed.

## How it would be built

A union's own record arm laid out in name order cannot lead with an arm it is delivered at, so `R`
in `R | string` would never lead with `P`: a box of `R | string` delivered into `P | string`
finds no supertype chain from `R`'s row to `P`'s heap, `unionRetagOf` writes no pair, and the box
keeps `R`'s tag (check-clean, silently wrong, and a cast trap where the box is retagged again). A
prefix layout works at any depth; depth is not the cause, field order is.

The build, one step each:

1. **One delivery bank (built).** The stamps are the one producer of a delivery's destination.
   `armLeadBuild` reads them, a union source expanded into its record arms, each (source, union)
   pair decided once. `unionRetagged` decides at the stamp at its node through `unionBankRetagOf`
   and refuses where the bank disagrees: where the stamp is missing (unless the source is of the
   destination's own type), or decides another retag or
   another ruled arm (`recArmOf`) for a record arm of the source than the IR's own destination.
   The two agree when they decide the same retag and the same ruled arm for each record arm of
   the source; `X` and `X | null`, an alias and its expansion, and member order are one box,
   since `null` is untagged and a literal member retags under its base. A stamp that is stale is
   fixed at the stamp producer, not refused at the delivery: a generic call's argument is boxed at
   the instance's closed parameter (`adoptArgLits`), a `??` the rewrite folds boxes its left
   operand where the `??` is delivered (`coalFoldsToLeft`, one test for both), and a null-hole
   fill that re-banks a returned `if` re-boxes its leaves (`fillJoinRebank`). A value retagged
   once is re-decided from its retagged type (`retagSrcTy`) and refuses where the bank disagrees.
   Two co-producers decide at the IR's destination, each removed by step 6: a union of bundle
   records the elaboration mints after the checker, and a stamp whose type is not held as a union
   box (a recursive record's `Node | null` field stored at the
   row's `Node | i32` once `Node` is an arm).

   **Ruling** (coordinator, 2026-12-06): the retag refuses only where the bank disagrees. Three
   exits return a record-armed box unretagged and stay open, since every pinned program that
   reaches one runs and refusing them is a clause-2 regression with no clause-1 defect behind it:
   - an open or hole type, decided at the closed stamp by step 6's one enumerator of deliveries;
   - no ruled arm, decided by the width set (`is-width`);
   - a ruled arm stored differently, step 5's fresh literal built at the destination's row, which
     step 4's own tag does not take (it takes a shape holding its ruled arm's fields alike).
2. **An order-free variant key (built).** `compiler/emit_variant_sig.vl:variantSig` is the row's
   field names in name order; `variantTagKey` is that signature and the first row equal to it field
   by field by name (storage
   and type), so a variant's tag key is its field-name set and field values, independent of the
   order `rowFieldOrder` picks. Storage stays out of `variantSig`, which the literal-field re-lay
   rungs (`compiler/emit_collect.vl:unifyMixedLitRepArms`) ask before they re-lay a literal
   field's storage. One predicate, `variantLaidOutAlike` (one name set in one order), gates every
   comparator that compares field `i` with field `i`,
   and each fails closed: a pair laid out in two orders counts as different. Each is an
   acceptance item:
   - the literal-tag fold in `compiler/emit_union_atoms.vl:buildVariantTwins`, through
     `compiler/emit_shape_rows.vl:variantLitPairKind`;
   - `compiler/emit_shape_rows.vl:repVariantSlotsTwin`'s literal rung;
   - `compiler/emit_collect.vl:unifyMixedLitRepArms`;
   - `compiler/emit_union_atoms.vl:variantUnrolledTwin`, through `variantFieldLayoutEq`;
   - `compiler/emit_map_twins.vl:variantDiscrimFieldNeeded`, which tests the field for a
     tag-mate laid out in another order;
   - `compiler/emit_collect.vl:variantFieldTysEq` (`assignTags`).

   `buildVariantTwins` asserts the converse: arms of one union under one tag share one heap.
3. **An arm may lead (built).** A shape's lead is the arm, among every arm its deliveries reach,
   whose fields hold every other arm's with equal storage (`armLeadPick`, `recFieldsHeldAlike`),
   the least row id among arms that hold each other; no such arm leaves the shape to step 4. The
   lead is then delivered at the arms it holds, to a fixed point, so its own row extends them and
   the chain from the shape to each arm holds by construction. Every pair of variants that share a
   heap or a tag
   shares one lead, chosen over the union of their arm sets (`armLeadMatesNote`): layout twins
   share a lead key (`repRowId` is coarser than `repCanonId`), and tag-mates with one field-name
   set in one union (a superset of tag-mates, since tags are assigned after layout), rolled and
   unrolled spellings of one type among them, pool their arms in one shared set, merged
   transitively across unions, and a declined lift declines the group. Where pooling misses a
   heap or tag pair, step 2's `variantLaidOutAlike` keeps the pair apart (no fold, no shared tag),
   and `buildVariantTwins`' converse assertion makes a miss in one union loud. The
   variant-row sites (`emit_collect.vl:collectShapeVariantFields` and the declared arm rows) lay
   out by `rowFieldOrder`, so a shape that is itself an arm leads with its widest arm like any
   other shape. `buildStructSupers` already declares arm rows as supertypes
   (`armSuperOf`). The variant table is laid out in that same order, so a variant's table index
   stays its heap field index: the one mapping from variant index to row field index is the
   identity, and no positional reader changes. The readers that compare two layouts keep working:
   - a struct row against a variant matches fields by name (`structIdxMatchesVariantIdx`,
     `structIdxConvertsToVariantIdx`), so field order does not enter;
   - two variants compared positionally share a heap or a tag, so they share one lead by this
     step's first sentence, and their orders agree; `variantRowsTagEqual` matches by name.

   This holds because a variant adopts its row's fields (`armAdopt` sets its field start to the
   row's, and `emit_collect.vl` asserts the row's fields match). A permutation every reader
   routes through was not taken: every positional variant-field reader (the `struct.get` of a
   variant's heap in `wasmEmit.vl`, the per-field accessors in `emit_atom_kinds.vl`) would become
   a call through it. A `flat` arm keeps its declaration order.
4. **No widest arm: a pair chain, else own tag, read by width (built).** A shape with two arms
   neither of which holds the other (`P1 = {k}` and `P2 = {j}` both taking `R = {j, k}`) leads
   with one through the other where the other can reserve its fields, as a lift does
   (`compiler/emit_plan_arm_lead.vl:armLeadPairChain`, under `armLeadChains`' terms: the shape is
   itself no union arm, the arms share no field name, each reserved field has a default, no other
   reservation or lead conflicts, and every lift into the reserving arm chains through it
   (`armLeadChainsCheck`), else the chain is declined). The shape being no arm keeps it out of
   the tag-mate pools, so two variants sharing a heap or tag never disagree on a chain.
   `P2`'s row reserves `P1`'s fields ahead of its own, so `P1 ← P2 ← R` is a supertype chain,
   `R`'s row extends both arms, and a box of `R` narrowed to either arm is that arm's record.
   A shape whose arms no row can extend, even by a chain, keeps its own tag in the destination box.
   `compiler/emit_plan_arm_lead.vl:armOwnBuild` decides it from the bank's (source, union) pairs: a
   shape with no widest arm (`armLeadNoWidest`) that a union row can hold as a member and whose
   fields hold its ruled arm's alike is an own-tag arm of every union it is delivered at, and of
   every union a box holding it is delivered at, to a fixed point. Tags are keyed by field-name set
   and values (`assignTags`), so the shape has one tag in every union that holds it. Its type joins
   the union row's members where the row is recorded (`compiler/emit_rep.vl:recordUnMemTys`), so
   the enumeration of a union's arm rows holds it: `compiler/ir_union.vl` reads it there for an
   injected record's arm and a retag, which keeps the tag, since the shape is an arm of both unions.
   Readers that must tell an own-tag member apart read `compiler/emit_rep.vl:armOwnAtRecv` at the
   union a read is stored at.

   Own-tag arms are keyed by the union's box, so a box read at the union, at `U | null`, or at an
   alias or reordering of it holds the same own-tag arms. Whether a narrowed read is a record of
   its arm is decided once, by `compiler/emit_rep.vl:ownTagFitsAt`: no, where the union the read
   is stored at holds an own-tag record its arm takes by width. Its consulters are
   `compiler/emit_local_scope.vl:narrowedStructArmVi` and `narrowedArmTyAt`,
   `compiler/emit_classify.vl:exprVariantIndex`'s read, and `compiler/ir_build_ref.vl:builtRecvTy`,
   which reads such a receiver at its stored union. So:
   - `is A` admits the tag: `compiler/emit_variant_sig.vl:crossTagFitRows` counts the own-tag arms
     among the cross-tag fits;
   - a narrowed read of a binding, and a write through it, take the tag dispatch over the arms in
     `A`'s set, as an un-narrowed shared read does (`ownTagHeldTys`); a narrowed field path
     (`h.p.k` under `h.p is A`) is refused;
   - box `==` compares per arm, so a shape and a narrower arm compare unequal, as at a prefix lead;
   - a delivery of the narrowed box where `A`'s record is owed (an argument, a binding, an element,
     a field or map value, a join, a return, `as A`) finds no record and is refused, never cast.

   That refusal is clause 2: the capability owed is a record that reads `A`'s fields off a wider
   record, which no prefix layout gives, even by a chain (the shape is itself a union arm, the
   arms share a field name, a reserved field has no default, a lift or lead conflicts with the
   reservation, or three or more arms). No conversion view of [`views`](views.md) gives it either, since every union
   shares one box rep.
5. **Loud, not silent (built).** The retag refuses at the delivery a box whose shape has a lead
   its row does not extend at the ruled arm (two arms that hold each other on separate rows, and a
   `flat` arm; a shape with no widest arm is step 4's):
   `ruledArmOfRow` answers -3 (the ruled arm is among the arms and the row extends none), the
   destination arm's fields are all in the source arm's row with equal storage
   (`fieldStorageEq`), and the source is an existing box. A storage difference or a fresh literal
   built at its destination row keeps today's path, which runs.
6. **One enumerator, and a stamp at every delivery (planned).** Each closes a co-producer or an
   open exit of step 1:
   - `instBoxDeliveriesInto` also emits the template stamp closed at each instance key that has
     no row of its own, so `armDeliveriesInto` and `boxRecordTyAt` read one closed destination;
   - the rewrite moves a `??` node's stamp onto the child it returns, one rule for every fold
     (left, `null ?? d`, a null-only `x?.f ?? d`), in place of `coalFoldsToLeft` asked at stamp
     time;
   - a delivery into a field, element or value typed by an arm is stamped at the arm's union, so
     no stamp at a union delivery has a type not held as a box;
   - the site that mints a bundle record stamps its delivery, so a union of bundle records is
     decided at the bank like any other.

A copy on delivery is not an option, and is not what `injectRecCopyArm` does. The checker
refuses delivering an existing record where a copy would be owed, and copies only a fresh literal
([records](../records/README.md) step 6). A write through either name after a width delivery is
seen through the other in every accepted spelling.

## How it is checked

- `compiler/ir_verify.vl:irVerify` asserts two things:
  - every `RBoxRetag`'s pairs are the ones the stamp at its node decides (rule 2, through
    `unionBankRetagOf`, so it catches a retag whose pairs are not the bank's, not a wrong
    decision, nor a retag a builder leaves out);
  - every record pair an `RBoxRetag` carries has `ruledArmOfRow >= 0`, unless its shape keeps its
    own tag by step 4.
- The acceptance cells below are pinned under `tests/cases/unions/`, with the positions the bank
  must cover:
  - argument, return, join and list element;
  - map value, nullable destination, generic pass-through and closure argument.

### Acceptance cells

Each prints the commented value once built.

```
type P = { k: i32 }
type Q = { j: i32, k: i32 }
type R = { j: i32, k: i32, m: i32 }
function sp(x: P | string) { if x is P { print(x.k) } else { print(x) } }
const q: Q | string = { j: 2, k: 1 }
sp(q)                                    // 1   (one level, non-prefix)
const r: R | string = { j: 2, k: 3, m: 4 }
sp(r)                                    // 3   (two levels)
function viaQ(x: Q | string): P | string { return x }
const r2: Q | string = r
sp(viaQ(r2))                             // 3   (three levels, through a return)
const w: P | string = if q is Q { r } else { "s" }
sp(w)                                    // 3   (a join)
const xs: (P | string)[] = [r]
sp(xs[0])                                // 3   (a list element)
const mp: {[string]: P | string} = Map()
mp["a"] = r
sp(mp["a"] ?? "none")                    // 3   (a map value)
function pass<T>(x: R | T): P | T { return x }
sp(pass(r))                              // 3   (a generic pass-through)
function spn(x: P | string | null) { if x is P { print(x.k) } else { print("s") } }
spn(r)                                   // 3   (a nullable destination)
function call(f: (x: R | string) => i32, v: R | string): i32 { return f(v) }
function spk(x: P | string): i32 { if x is P { return x.k } else { return -1 } }
print(call(spk, r))                      // 3   (a closure argument)
```

```
type P = { k: i32 }
type Q = { k: i32, z: i32 }
type R = { a: i32, k: i32, z: i32 }
function sp(x: P | string) { if x is P { print(x.k) } else { print("s") } }
function sq(x: Q | string) { if x is Q { print(x.z) } else { print("s") } }
const r: R | string = { a: 1, k: 2, z: 3 }
sp(r)                                    // 2   (comparable arms met narrowest first)
sq(r)                                    // 3
```

```
type P1 = { k: i32 }
type P2 = { j: i32 }
type R = { j: i32, k: i32 }
const rr: R = { j: 2, k: 5 }
function s1(x: P1 | string) { if x is P1 { print(x.k) } else { print("s1") } }
function s2(x: P2 | string) { if x is P2 { print(x.j) } else { print("s2") } }
s1(rr)                                   // 5   (no widest arm: P2 reserves k, R leads with P1 via P2)
s2(rr)                                   // 2
```

```
type P1 = { k: string }
type P2 = { j: string }
type R = { j: string, k: string }
const rr: R = { j: "2", k: "5" }
function s1(x: P1 | string) { if x is P1 { print(x.k) } else { print("s1") } }
function s2(x: P2 | string) { if x is P2 { print(x.j) } else { print("s2") } }
s1(rr)                                   // 5   (no slot holds a string: own tag, read by width)
s2(rr)                                   // 2
```

## Open questions

- Whether this becomes a `records` level-2 page on acceptance, since `rowFieldOrder` is a
  `records` producer.

- How a `flat` arm leads: it keeps its declaration order, while `rowFieldOrderAt` lays a shape
  out with its lead's fields in the lead's own row order, so a shape led by a `flat` arm, or a
  box delivered at one, finds no supertype chain.
- How two arms that hold each other on separate rows share a lead: they need one row, as layout
  twins share one, or the shape is step 4's.
