# A record's row leads with every arm it is delivered at (`arm-lead`)

[Architecture](../README.md) › [Proposals](README.md) › `arm-lead`

**Status:** planned

**Invariant.** A record shape's rows lead with the arm every delivery of the shape is boxed under,
whether the record is delivered bare or as an arm of a union box retagged into another union; a
shape no single field order can lead for all its arms is read at each arm through a per-site
view, never a copy, and never a refusal the design does not owe.

## Prevents by construction

A union box retagged into another union whose ruled arm its record's row does not extend, so the
box keeps a tag no arm of the destination reads and `is` answers false for every arm.

## Interface

- **Producer:** `compiler/emit_arm_lead.vl:armLeadNote`, the one lead-arm fact
  ([records](../records/README.md) step 2), fed from one list of record deliveries:
  - a bare record boxed into a union (`compiler/emit_arm_set.vl:armDeliveriesInto`, today's only
    source);
  - each record arm of a union delivered into another union, at the arm the destination holds it
    under (`compiler/ir_union.vl:unionRetagOf`'s record half,
    `compiler/emit_plan_union.vl:wideRetagPairsOfTy`), read from the checker's delivery queue
    (`compiler/check_rec_rows.vl:recPend`) before any row is minted, so the IR's retag and the
    lead read the same type pairs.
- **Readers:** `compiler/emit_arm_lead.vl:rowFieldOrder` (field order),
  `compiler/emit_sections.vl:buildStructSupers` (the arm's row becomes the declared supertype),
  `compiler/emit_plan_union.vl:ruledArmOfRow` (the retag pair, which then exists), and for an
  incomparable shape the per-site union-arm view of [`views`](views.md).

## How it would be built

Today a shape leads with an arm only where a bare record of it is boxed into a union. Three
gaps follow:

1. **A union's own record arm keeps name order** (`armLeadSettle`'s cause 3). Its variant row is
   its arm identity, so `R` in `R | string` never leads with `P`. A box of `R | string` delivered
   into `P | string` then finds no supertype chain from `R`'s row to `P`'s heap
   (`ruledArmOfRow` returns -1), `unionRetagOf` writes no pair, and the box keeps `R`'s tag:
   check-clean, silently wrong, and a trap (cast failure) once the box is retagged again. A prefix layout (`{k}`, `{k, m}`, `{k, m, n}`) works at any
   depth; depth is not the cause, field order is.
2. **Union-to-union deliveries feed no lead.** Only `armDeliveriesInto`'s box nodes do.
3. **Two incomparable arms** (cause 1: `P1 = {k}` and `P2 = {j}`, both taking `R = {j, k}`)
   leave the shape with no lead, and a delivery that needs one is a loud `box ladder` refusal.

The build, one step each:

- **Step 0, loud first.** `wideRetagPairsOfTy` refuses, at the delivery, an arm whose ruled arm
  its row does not extend, instead of writing no pair. That turns gap 1's silent value into a
  named refusal while steps 1 and 2 land. It is a clause-2 debt, never a clause-1 one.
- **Step 1, one delivery list.** `armLeadBuild` reads every record delivery the checker queued:
  bare boxes as today, plus each (source union, destination union) pair, expanded into its
  record arms with the arm the destination's rule assigns (`recArmOf`). That is the same rule
  `unionRetagOf` applies, so the lead and the retag cannot disagree.
- **Step 2, an arm may lead.** A shape that is itself an arm leads with a narrower arm like any
  other. Tags are ranked by field signature (`variantTagKey`), not by order, so no tag moves. A
  variant row's field order then follows `rowFieldOrder`, and `buildStructSupers` already
  declares arm rows as supertypes (`armSuperOf`).
- **Step 3, incomparable arms go through a view.** A shape asked to lead two arms no order
  serves keeps its first lead. Each other arm reads it through the per-site union-arm view of
  [`views`](views.md): a field-index accessor at that arm's site, not a `ref.cast` to the arm's
  heap. Until `views` is built, gap 3 stays the loud refusal it is today.

A copy on delivery is not an option, and is not what `injectRecCopyArm` does. The checker
refuses delivering an existing record where a copy would be owed, and copies only a fresh
literal ([records](../records/README.md) step 6). Probed: writing through either name after a
width delivery is seen through the other in every accepted spelling, and the widening spellings
that would need a copy are check errors naming the fix.

### Population

Census over `tests/cases` (10,691 programs), with a side-built compiler that flags each case:

- **9 programs** reach a union-to-union delivery whose record arm has no ruled-arm row to retag
  under. All 9 run as pinned, because their arms are stored apart and read by field name, never
  `is`-tested at the missing arm.
- **6 programs** have a shape asked to lead two incomparable arms (cause 1). All 6 run as pinned.

None of the 15 prints a wrong value. The silent spelling (a box of a non-prefix wider arm,
then `is`) is absent from the corpus.

### Acceptance cells

Each prints the commented value once built. Today the first block prints nothing for its first
calls and then traps with a cast failure at the three-level delivery. The second block is a loud
`box ladder` refusal.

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
```

```
type P1 = { k: i32 }
type P2 = { j: i32 }
type R = { j: i32, k: i32 }
const rr: R = { j: 2, k: 5 }
function s1(x: P1 | string) { if x is P1 { print(x.k) } else { print("s1") } }
function s2(x: P2 | string) { if x is P2 { print(x.j) } else { print("s2") } }
s1(rr)                                   // 5   (incomparable arms; step 3)
s2(rr)                                   // 2
```

## Open questions

- Whether step 2 may change an arm's variant-row field order when its twin
  (`buildVariantTwins`) shares the heap with a shape that leads differently, or whether twins
  split.
- Whether step 3's view reads every incomparable arm, or only those after the first lead in a
  fixed order (declaration order of the arms is the candidate, as it is deterministic).
