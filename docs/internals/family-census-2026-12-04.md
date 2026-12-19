# Family census of the open inventory, 2026-12-04

**Brief (coordinator, 2026-12-04):** solve soundness by construction, not row by row. Map every
open row to the plan step that would close it by construction (review §5.1,
[soundness-architecture-review-2026-11-30.md](soundness-architecture-review-2026-11-30.md)), and
name the mechanisms no step provides. Census by PREDICT-1.

This is a dated snapshot. Rows now name their mechanism on a `Mechanism:` line (ids in
[`docs/architecture/`](../architecture/README.md)), and the per-mechanism figures come from
`vl run scripts/inventory/ls.vl -- --status open --by-mechanism`.

## 0. Result

| | rows |
| --- | --: |
| open rows (`ls.vl --status open`, both inventories; `inventory-2` has none open) | **262** |
| no longer reproduce (§4) | **2** |
| closed by construction by a §5.1 step | **181** |
| no §5.1 step closes them | **75** |
| not architecture (F6 prices, F7 tooling) | **4** |

Rows closed by each step:

| step | rows | clause-1 rows among them |
| --- | --: | --- |
| FNREP R2 (one class rep for function places) | 85 | D18055, D18056, D18057, D18059, D18071, D18072 |
| FNREP R3 (delete the late decision) | 6 | |
| INST I2 (declared generics by substitution) | 16 | D18455 |
| INST I3 (hole functions by substitution) | 28 | D18472 |
| L2 (hole parameters by constraint scheme) | 22 | D18450 |
| BUILT / VERIFY | 15 | D18449 |
| UNION | 4 | D18471 |
| STACK | 2 | D18448 |
| TOTAL (a missing lowering arm is the whole story) | 2 | |
| ORACLE | 1 | |
| **total** | **181** | 13 |

The 75 rows that no step closes fall into 11 soundness/capability mechanisms (58 rows) and one
diagnostics group (17 rows). Five of the 58 (M4, equality) are covered by the coordinator's
2026-12-04 `RValEq` ruling, which is not a §5.1 lane. **The largest unowned clause-1 population is
M3, the unwritten-list element fact: 13 rows, 9 of them clause 1** (8 wrong values, 1 compiler trap).

| missing mechanism | rows | clause 1 | nearest step it extends |
| --- | --: | --: | --- |
| M3 unwritten-list element fact (list-allocation classes) | 13 | 9 | INST §4.2 "none yet" (type half); the flow half is new |
| M1 check-time function place classes | 11 | 0 | FNREP's class analysis, at check, on types |
| M5 structural operation admission `supports(ty, op)` | 8 | 0 | none (F8 has no design) |
| M6 conversion views over stored-apart values | 8 | 0 | BUILT (arrows, element views) and UNION (per-site arm view) |
| M4 equality as one derived plan | 5 | 1 | ruled 2026-12-04 (`RValEq`, ISSUES-8), not in §5.1 |
| M7 solved types for every un-annotated place | 4 | 0 | L2's scheme, extended beyond hole parameters |
| M2 reaching-write narrowing at check | 3 | 0 | none |
| M8 comparison operands as a literal-adoption position | 2 | 1 | BUILT B1 |
| M10 one join and one contextual-typing rule | 2 | 0 | none |
| M9 exact constant trees evaluated at the destination | 1 | 1 | none |
| M11 write-reachability for narrowed deliveries | 1 | 0 | FNREP place classes + `ir_effect` |
| diagnostics (contract-named refusals, error-origin cascades, parser rulings, one build item) | 17 | 0 | not soundness |

## 1. Method and limits

- **Population.** `vl run scripts/inventory/ls.vl -- --status open docs/internals/inventory
  docs/internals/inventory-2`: 262 of 6,498 rows. **[ran]**
- **Reproduction.** `check-filed-witnesses.vl --strict` over all 262 on a seed self-compiled from
  `compiler/*.vl` at this base (provenance match): 260 as filed, 2 MOVED, 16 output-checked
  against `Want`, 0 mismatch. **[ran]**
- **Classification.** Every row was read in full, not sampled. Five readers took about 52 rows
  each, and each row was classified by its own Mechanism and Ablation sections, never by its
  message (rules-census.md, "A validator sentence is not a mechanism").
  - Each row has one primary step. A secondary step is named in its mechanism line where it
    matters.
  - A filed `Family:` line was kept unless the ablation contradicted it. 18 were changed, and the
    appendix shows the family used.
  - 139 rows carried no Family line, so they were assigned one. Family counts over the 262:
    F1a 8, F1b 53, F1c 62, F2 52, F4 2, F5 15, F6 1, F7 4, F8 65.
- **Not re-ablated.** No row was re-ablated for this census: the classification rests on each
  row's filed ablation. PREDICT-1 spot-checked nine rows against their headers.
  - Ablation counts here are counts of rows whose filed ablation was read.
  - Message counts appear nowhere.
- **Judgement calls**, listed so a lane can dispute them:
  - **FNREP R4.** Check-time "cannot choose … not yet built" refusals that are R4's storage half
    are filed under R2 or R3 by family, since R4 deletes rather than closes.
  - **D18020 is under I3**, not I2 as review §6 has it. Its remaining clause-2 problem is D18002's
    per-call binding.
  - **D3931 is under I2.** Its encloser is a declared `<T>`.
  - **D4081 and D4262 are under BUILT** as the step a reversal of their contract refusal would
    need.

## 2. What closes by a planned step

- **FNREP R2 is the single largest lever: 85 rows, a third of the open inventory.** Most are F1b
  and F1c: a delivery position or holder with no storage conversion, or a place called at two
  signatures that needs a Bundle.
  - Its 6 clause-1 rows (three invalid modules, two traps, one wrong value) are the strongest case
    for starting R1 now.
  - The census confirms the review's claim at four times its window.
- **INST (44) and L2 (22).** These are the template-versus-instance population and the hole
  parameter population. The split follows the review: I2 for declared `<T>`, I3 for hole
  functions, and L2 where the hole parameter's own type is the open fact.
- **BUILT/VERIFY (15).** Most are the adopted-record-row family: a value is built at an adopted
  `Circle` row while the instance types it at `K` (D18335, D18346–D18348, D18354).
- **UNION (4), STACK (2), TOTAL (2), ORACLE (1)** are small. The UNION rows include D18471 (a
  trap) and D18466, both from PREDICT-1's round 2.

## 3. Missing mechanisms

Each paragraph names the one fact, who decides it, who reads it, and what it would delete. Rows
are in the appendix under the same label.

**M3. The unwritten-list element fact: list-allocation classes (13 rows, 9 clause 1).**
- **The one fact.** `elemOf(listClass)`. For each class of list allocations joined by moves
  (alias, copy, field, element, return, argument, capture), it is either "none yet" (no write
  reaches the class anywhere in the program) or the joined written element type.
- **Who decides.** One whole-program pass, unifying allocation sites the way FNREP unifies
  function places, with writes as members. "None yet" is a real `TyId`.
- **Who reads.** `is K[]`, defaulting, loop-variable binding, hole joins and capture typing.
- **Deletes.**
  - `listLitIsFixed`, `listLitIsOpen` and `listTestReturnOpen`;
  - the runtime open mark and its capacity encoding;
  - `defaultReadOnlyContainer`'s eager settle;
  - the read and escape whitelists that each recent row extended (D18423 holder, D18437 alias,
    D18438 context, D18439 reassignment, D18441 `for`).
- **Status.** INST §4.2 owns the type half ("none yet" as an element type). The flow half, "is
  this class ever written", is owned by no lane, and every row in this cluster is a hole in a
  hand-built approximation of it. This is the census's first recommendation: give M3 an owner
  and build it as the second client of FNREP's class analysis.

**M1. Check-time function place classes (11 rows).**
- **The one fact.** `placeSig(class)` / `setOf(place)`. For each class of function-holding places
  (slots, fields, elements, re-pointed `let`s, call results, inferred returns, captured cells), it
  is the set of functions that can reach the place and their write effects. It is joined at every
  move, as FNREP does, but on types.
- **Who decides.** The check.
- **Who reads.** The slot, set, choice and `let` judges; the sharing check's freshness question;
  call result typing (the join of each member's result); and the write-effect summary of a call
  through a held function.
- **Deletes.**
  - `holeSlot*` lifts and judges;
  - `holeLetJudge`'s capture deferral;
  - `cwFvAddValue`'s value-shape whitelist;
  - the "must return one type" refusal.
- **Status.** FNREP is planned for emit only, and D18300 records that an emit-time decision cannot
  replace a check-time refusal. **This needs a ruling:** does FNREP's class analysis also run,
  type-only, at check, or is the set ruled a type fact rather than storage? This is the review's
  open STORE-versus-FNREP conflict (§5.1, "One conflict…") restated with 11 rows of evidence.

**M5. Structural operation admission, `supports(ty, op)` (8 rows).**
- **The one fact.** One structural relation, computed once from a type's shape and stored form,
  that answers whether an operation is defined:
  - a union is equatable iff its members are;
  - an operation over a union is defined iff it is defined on every member's base type, where a
    literal member's base is its primitive and built-ins count;
  - any hashable `K` keys a collection, decided per instance;
  - a nullable widening of a record field is a delivery, not a layout join.
- **Who reads.** Every checker admission site.
- **Deletes.** The per-kind tables:
  - `isEquatable`'s cases and the key-type gate;
  - the list/map-only member arms;
  - `tplUnionRendersTy`'s walk and the `as%` scalar path;
  - the index and `for` arms' own softening.
- **Status.** No step touches checker semantics.

**M6. Conversion views over stored-apart values (8 rows).**
- **The problem.** A value is built and stored at one row, then read or delivered at a type laid
  out at another: a joined result, a wider record, a union arm whose heap cannot extend the
  shape, or an `is K[]` arm over a list stored apart. The aliasing ruling forbids a copy.
- **The one fact.** The delivery relation's `irConvert(repOf(built), repOf(place))`, extended to:
  - an arrow arm (a result-converting adapter);
  - a read-only or write-back view over a stored list or record row (offsets by field name;
    string-to-atom per element);
  - a per-site arm view where a union arm cannot extend a shape's heap.
- **Deletes.**
  - the reserved-slot chain (`armLeadChains`, `vidResvSet`) and its four refusal conditions;
  - `rcwErr`'s function-literal refusal;
  - `recCbTakesBuild`;
  - `pushArmElemReadFact`'s numeric-only restriction.
- **Status.** This extends BUILT (whose relation covers single moves of non-function values) and
  UNION (the follow-up the 2026-12-02 ruling named). D16706 first needs ruling (b)'s depth.

**M4. Equality as one derived plan (5 rows, 1 clause 1).**
- **The one fact.** `eqPlan(ty)`: either "not equatable, because X" or one helper per (type, rep).
- **How it is computed.** One memoized recursive walk with a seen set and no depth bound.
- **Who reads.** The checker refuses only from the plan. The emitter only calls the plan's helper,
  reserved before its body, so recursion goes through a call.
- **What it closes.** The compiler trap on a recursive tagged union (D18461) and the two
  checker/emitter disagreements (D18480 operand shape, D18481 depth bound).
- **Status.** This is the coordinator's 2026-12-04 ruling "Equality is one IR op lowered by
  recursion on the operands' reps" (ISSUES-8). It is a planned step that is not in §5.1, and it
  should be added to the lane table.

**M7. Solved types for every un-annotated place (4 rows).**
- **The one fact.** An un-annotated local, field or module binding, or an open `Map()` or `[]`
  element, has a type variable. It is solved from all of its deliveries and writes, in a
  whole-module pass, before narrowing or any reader is judged.
- **Deletes.**
  - "first destination wins" adaptation;
  - narrowings computed on an open type (D18477);
  - declaration-order dependence (D18167, `progCheckCalleeFirst`'s special cases);
  - the numeric-versus-null widening asymmetry (D16650, which needs a "writes widen" ruling first).
- **Status.** This is L2's constraint scheme extended from hole parameters to every un-annotated
  place.

**M2. Reaching-write narrowing at check (3 rows).**
- **The one fact.** `reach(read)`: the writes that reach a read of a re-pointed binding, computed
  by a reaching-definitions pass over the function body before calls are typed.
- **Deletes.**
  - D15956's named-generic-only narrowing;
  - `setMemberUnchecked`'s order dependence;
  - `fsbRecheckCalls`' re-asking of dead members.
- **Status.** STACK gives the IR this shape, but too late for a check-time typing question.

**M8. Comparison operands as a delivery (2 rows, 1 clause 1).**
- **The one fact.** `==` and `!=` are a symmetric delivery: a fresh-literal operand adopts the
  other operand's type through the same relation as a binding.
- **What it closes.** D18462 (f32 record, wrong value) and D18469 (`u8[]`).
- **Status.** This is a one-position extension of BUILT B1's delivery relation.

**M10. One value join and one contextual-typing rule (2 rows).**
- `??`, the value `if` and match arms share one covariant join, including function results
  (D17912).
- A literal checked against a union picks its arm by discriminant before widening, even when the
  arm holds an open type parameter (D17032).
- Checker semantics; no step.

**M9. Exact constant trees evaluated at the destination (1 row, clause 1).**
- **The one fact.** A named const's value is its exact tree. Admission at a width evaluates the
  tree at that width, and folding inlines the tree (D18473).
- **Deletes.** `cexF32LexAt` and `cexF32LexCopy`'s literal-only side channel.
- **Status.** D18472 is the same fact read in an instance (filed under I3).

**M11. Write-reachability for narrowed deliveries (1 row).**
- **The one fact.** `writtenAfter(place, at)`, from `ir_effect` plus FNREP's place classes.
- **What it does.** It replaces the blanket refusals of a narrowed delivery when no write follows
  (D14827).

**Diagnostics (17 rows).** These are not soundness:
- contract-named refusals rendered from (contract, operands, node) (6);
- error-origin cascade suppression (5);
- parser rulings (3);
- refusal reason propagation (1) and wording (1);
- one build item, whole-record in-place store (1).

The nearest planned piece is TOTAL's refusal-template ratchet, which covers emit templates only.

## 4. Rows that no longer reproduce

| row | filed | today |
| --- | --- | --- |
| [D18412](inventory/archive.md) | check-clean silently wrong | runs |
| [D18435](inventory/archive.md) | check-clean silently wrong | runs |

Both are M3 rows (the unwritten-list open proof). They are excluded from every count above.
Their owner should re-grade them; this census does not close rows.

## 5. Recommendations

1. **Give M3 an owner.** Its 13 rows include 9 clause-1 bugs. Build it on FNREP's class
   analysis, so R1's unification is written once and serves function places and list
   allocations alike.
2. **Rule M1** (FNREP's class analysis at check, type-only). It decides 11 rows, and it is the
   review's unresolved STORE-versus-FNREP question with evidence attached.
3. **Add the equality step (M4) to §5.1** and fold M8 into BUILT B1's position list.
4. **Scope two extensions in writing:** L2's scheme to every un-annotated place (M7), and BUILT
   and UNION to views (M6).
5. **M5 is the one wholly new checker mechanism of size.** It should have a design note before
   any of its 8 rows is fixed one at a time.

## Appendix: every open row by step

The mechanism line is the classifier's one-line reading of the row. The row file is the authority.

### FNREP-R2 (85)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D12218](inventory/archive.md) | emit | F1c | fn_split stops splitting a parameter called at two types once it is also read as a value |
| [D12230](inventory/archive.md) | emit | F1c | Capture-cell read stored in a list reaching a hole parameter has no mono pin path |
| [D12233](inventory/D12233.md) | emit | F1c | Mono walks an alias chain back to the hole lambda and stops at 64 links (L2 secondary) |
| [D14401](inventory/D14401.md) | emit | F1c | Map value row holding a generic used at two instances has no single closed slot type |
| [D14437](inventory/D14437.md) | emit | F1b | List of a set delivered whole to a closed function-list type takes the first closed pin (Bundle) |
| [D15776](inventory/D15776.md) | emit | F1c | const choice also called directly stays one closure; both calls it at two signatures (Bundle) |
| [D16079](inventory/archive.md) | emit | F1c | Lambda's result is a generic read at two parameter lists; needs a set of two instances (L2 secondary) |
| [D16144](inventory/archive.md) | emit | F1b | Two lists, one tagged one closures, joined through one parameter; half reaches the value floor unpinned |
| [D16203](inventory/D16203.md) | emit | F1c | Record holding a fresh Map reaching its binding through a call or list gets no slot fact |
| [D16213](inventory/archive.md) | emit | F1b | One template literal stored at two sets, one per instance, but rep stamp is per node (BUILT secondary) |
| [D16214](inventory/archive.md) | emit | F1b | Alias's set is the parameter's join; a literal naming a function outside the set gets no store fact |
| [D16220](inventory/archive.md) | emit | F1b | Literals pin inc0 and half at two closure signatures while q's join holds both |
| [D16240](inventory/archive.md) | emit | F1b | Written source binding re-typed to the holder's set only when the write is its sole read |
| [D16241](inventory/archive.md) | emit | F1b | Sole-read rule only re-types a source read in its declaring function |
| [D16243](inventory/archive.md) | emit | F1b | List literal written into a record field built at its own row, not the widened field's |
| [D16336](inventory/D16336.md) | check | F1b | One generic value handed through hole callee k used at two signatures |
| [D16840](inventory/archive.md) | emit | F1c | Maker call's lambda reaching an uncalled hole/generic parameter stays open (INST-I3 secondary) |
| [D16849](inventory/archive.md) | emit | F1c | Unread binding's class has no call so no signature; members emitted as values hit the value floor |
| [D16881](inventory/D16881.md) | emit | F1c | Set whose members return different types held at one signature; per-member dispatch not built |
| [D16933](inventory/archive.md) | emit | F1c | Generic's read flowing into a closure bound to a const never reaches the call that fixes its instance |
| [D16934](inventory/archive.md) | emit | F1c | Top-level value read takes one instance from its call; direct call at another type leaves the read with none |
| [D16938](inventory/D16938.md) | emit | F1c | Uncalled hole function stored in a map-of-maps record closed at the i32 default |
| [D17007](inventory/archive.md) | emit | F1c | Un-annotated map of records with function fields has no closed value-slot type at the store (L2 secondary) |
| [D17008](inventory/archive.md) | emit | F1b | Record re-pointed into a nested field is built at the held binding's rep one level deep only (per-depth arm) |
| [D17012](inventory/archive.md) | check | F1c | Set handed back by generic <V> helper loses its tag route; check's storage rule (R4 half) refuses |
| [D17013](inventory/D17013.md) | emit | F1b | Annotated closed lambda pushed into a tagged set with differing results leaves the set as closures |
| [D17015](inventory/D17015.md) | emit | F1b | Tag decision builds Map() at id rep while the record row takes closure rep: two storage producers |
| [D17019](inventory/archive.md) | emit | F1c | Elaboration closes hole parameter as closure while mono's set path hands a direct id: two deciders |
| [D17620](inventory/archive.md) | check | F1c | Bundle parameter read back out of a closure result loses its key (L2 secondary) |
| [D17669](inventory/archive.md) | emit | F1b | ?? join drops the default's set; tag decision refuses to re-plan the map holder |
| [D17773](inventory/archive.md) | emit | F1b | Tagged-set map and closure-set map close in mono to one map type in one field after the last tag decision |
| [D17860](inventory/archive.md) | emit | F1c | Written let of a hole function parameter not followed by per-call instancing; needs a bundle (L2 secondary) |
| [D17861](inventory/archive.md) | emit | F1c | Binding written from two generic function values called at two types needs a Bundle (INST-I2 secondary) |
| [D17866](inventory/archive.md) | emit | F1b | Tagged set's nullable id read from a list element must become a nullable closure; per-position conversion missing |
| [D17867](inventory/archive.md) | emit | F1b | Set member joined with null passed as argument not delivered as nullable id (UNION secondary) |
| [D17868](inventory/archive.md) | emit | F1b | let x = null later written with a set member; call lowered as a call of a non-existent declaration |
| [D17872](inventory/archive.md) | emit | F1b | Hole parameter given a set member and null joins to F-or-null; tag dispatch through narrowed value has no result rep |
| [D17873](inventory/archive.md) | check | F1c | Set through two pass-through hole identity calls loses tag route; check's one-result storage rule refuses (R4) |
| [D17890](inventory/archive.md) | emit | F1b | One-member closure set read through a record call's map called as a non-declaration: Direct vs closure disagree |
| [D17895](inventory/archive.md) | check | F1c | sbThroughNote follows only const copies of a generic hand-back, not elements or written lets |
| [D17903](inventory/archive.md) | emit | F1b | Closure from a maker's field stored into a tagged-set binding needs closure-to-closure conversion |
| [D17908](inventory/archive.md) | emit | F1c | Choice read only by an is test reaches no pinning call; built as one closure un-annotated members cannot be (L2 secondary) |
| [D17920](inventory/archive.md) | emit | F1c | ftOwnTyParamJoins treats only a direct parameter hand-back as returning T |
| [D17924](inventory/archive.md) | emit | F1b | Returned let whose nested list of functions is rewritten widens the set; no list-of-ids conversion |
| [D17927](inventory/D17927.md) | emit | F1c | Union of i32 and a hole-function set passed to a hole function: no instance key or rep for a set inside a union (UNION secondary) |
| [D17933](inventory/archive.md) | emit | F1c | Shared type parameter bound to a function set gives mono no instance key; storage is part of the key |
| [D17941](inventory/archive.md) | emit | F1b | Set members call the record argument's field at two signatures; literal needs two closure reps |
| [D17964](inventory/archive.md) | check | F1c | Set-call arms hand back records holding the argument at two signatures; needs a Bundle class |
| [D17989](inventory/D17989.md) | emit | F1b | Record literal field holding a hole maker's function record has an open checked type; no row minted (BUILT secondary) |
| [D18023](inventory/archive.md) | emit | F1c | Runtime-chosen arm's result record holds the argument at (i32) or (f64); needs a Bundle |
| [D18030](inventory/archive.md) | emit | F1c | Set call checked in take's template re-checked only by the instance; returned generic never pinned (INST-I3 secondary) |
| [D18034](inventory/archive.md) | emit | F1c | List read passed to take typed in take's instance as an open function; IR has no route |
| [D18035](inventory/archive.md) | emit | F1c | Alias of a captured cell placed in a list passed on: element type decided in the callee's instance (L2 secondary) |
| [D18039](inventory/archive.md) | emit | F1b | One-field maker's field built as closure, two-field as set ids; eta adapter's id parameter meets a closure (storage chosen by field count) |
| [D18049](inventory/archive.md) | emit | F1c | Generic handed back through a hole parameter held at two signatures; holder escapes as result; needs Bundle (R3 secondary) |
| [D18055](inventory/archive.md) | invalid | F1c | Capture cell holds a closure but lambda's inferred result emitted at the set's tag rep: two deciders |
| [D18056](inventory/archive.md) | trap | F1b | Open closure built from one member instance; each read retags to its own signature; needs Bundle |
| [D18057](inventory/archive.md) | wrong | F1a | Incomplete source trace of a written let keeps the initialiser's set; check set, IR storage and fnTagArms are three deciders (R3 secondary) |
| [D18058](inventory/archive.md) | emit | F1c | Hole parameter written from a closure handed on at two signatures needs per-signature instance or Bundle |
| [D18059](inventory/archive.md) | invalid | F1b | Record field holds a hole function in one instance and a generic in the other; read at a row the argument is not built at (BUILT secondary) |
| [D18063](inventory/archive.md) | emit | F1a | ?? join's set {inc0, half} results split; late decision leaves a closure set built at one member's signature |
| [D18071](inventory/archive.md) | trap | F1b | Function written into a place seeded from the caller's tagged set lands outside the set; dispatch reaches unreachable |
| [D18072](inventory/archive.md) | invalid | F1b | Lambda written into a hole parameter built as a closure; in the tag instance the store isn't converted to the slot's id |
| [D18097](inventory/archive.md) | emit | F1b | Record literal field typed at the literal's singleton set; write through a hole parameter adds dbl (field storage) |
| [D18102](inventory/archive.md) | emit | F1b | ?? tag-set rules admit a nested map-read default without seeing [dbl] flows in |
| [D18111](inventory/D18111.md) | emit | F1c | Bundle result-member fact follows a for over the map head but not a copied list |
| [D18124](inventory/archive.md) | emit | F1c | Generic read off a hole parameter's element held in a list at two signatures; needs Bundle (INST-I3 secondary) |
| [D18136](inventory/archive.md) | emit | F1b | Hole function copied into fresh record holders called at two signatures; needs Bundle |
| [D18263](inventory/D18263.md) | emit | F1b | length/delete/clear on a map whose slot holds a bundle record read construction as a bundle pick |
| [D18271](inventory/D18271.md) | emit | F1b | Function list element typed by its first member; instance refuses rather than widen |
| [D18281](inventory/archive.md) | emit | F1c | Mono's list pin types a list of functions at one type; lambda literal has no name to rewrite; needs Bundle |
| [D18284](inventory/D18284.md) | pin | F1c | Call through a generic's list element lowers at pick's signature; only the S5 slot judge prevents a trap |
| [D18286](inventory/archive.md) | emit | F1b | Parameter g and the element it's stored into held at two closure storages; no adapter |
| [D18289](inventory/archive.md) | emit | F1b | Lambda written through a hole parameter over a record field of the caller's closed set has no field storage |
| [D18331](inventory/archive.md) | emit | F1b | Generic named as a value inside a generic body, delivered at a wider-result signature, gets no per-instance adapter |
| [D18351](inventory/archive.md) | emit | F1c | Hole functions with differing results stored as a map value; map value row and list elements not one class (secondary L2) |
| [D18362](inventory/archive.md) | emit | F1b | Store between two lambda sets' lists needs element-wise rep conversion; unification makes them one class |
| [D18375](inventory/D18375.md) | emit | F1b | Mono's reassigned-binding signature check counts a record literal's own type and declared R as two argument types (secondary BUILT) |
| [D18384](inventory/archive.md) | emit | F1b | One binding filled by two maker calls holds two one-member sets; no step widens the binding's set |
| [D18417](inventory/archive.md) | emit | F1b | Two literals share a struct row whose function field joins two hole instances' types into a type with no rep; row final before FNREP |
| [D18426](inventory/archive.md) | emit | F1b | Field class called at two signatures across a writer's two instances; needs a Bundle rep |
| [D18442](inventory/archive.md) | emit | F1b | Record field class mixes a writer's lambda with a function id from the literal |
| [D18465](inventory/archive.md) | emit | F1b | Slot needs per-instance reps at two types while ??/capture/=== forces one closure signature (Bundle) |
| [D18467](inventory/D18467.md) | emit | F1b | Emitter treats a const bound to a lambda as that lambda, ignoring the declared function-union type (BUILT secondary) |
| [D18478](inventory/archive.md) | emit | F1c | Syntactic fnValuePlain classifier rejects call/index/?? callbacks; signature never interned (TOTAL secondary) |

### FNREP-R3 (6)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D15483](inventory/D15483.md) | emit | F1a | Late demand counted by the gate comes from deciding instances after elabRun |
| [D17888](inventory/archive.md) | check | F1a | Two choices of one member set tag-decided together across functions; check's storage rule (R4) |
| [D17928](inventory/archive.md) | emit | F1a | Map left as an open leaf; closing it makes mono demand member instances after elabRun (late demands) |
| [D18031](inventory/archive.md) | emit | F1a | Late decision's place walk does not count a written binding as holder of a stored element |
| [D18033](inventory/D18033.md) | emit | F1a | ftSetCallValuesOk revisits mutually recursive set pairs and refuses |
| [D18160](inventory/archive.md) | check | F1a | Build keys an instance under one storage decision and ends with another; internal error from the late decision |

### INST-I2 (16)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D1856](inventory/D1856.md) | check | F2 | Rest parameter's synthesized ArrayLit pins through a channel bypassing element grouping; key is a rendered type name |
| [D2833](inventory/archive.md) | check | F2 | Apart join of T[] and string[] in an instance built as a union only at bound/passed positions |
| [D3931](inventory/archive.md) | emit | F2 | Adapter lambda's parameter $fp0: T has no per-instance type in elabNodeTyAt (declared <T> encloser) |
| [D16697](inventory/D16697.md) | check | F2 | Call-site re-check of a generic body at T=string types the spread element at the call's T |
| [D16984](inventory/D16984.md) | pin | F8 | Open list element settled at i32 default after a typed read; "none yet" rule closes the ordering |
| [D17886](inventory/archive.md) | emit | F2 | Binding annotated with type parameter F not typed per instance at the generic value it holds (FNREP Bundle secondary) |
| [D18120](inventory/D18120.md) | emit | F2 | Elaboration's instance binding substituted by name; nested generic's own T reads the encloser's binding |
| [D18148](inventory/D18148.md) | emit | F2 | Unwritten [] forwarded through a hole parameter to V[] binds V to an open element |
| [D18180](inventory/archive.md) | emit | F2 | Record literal's nodeTyIx stamped per instance on the template node; emit readers read it with no frame |
| [D18201](inventory/D18201.md) | emit | F2 | Unconstrained type parameter left open in the instance instead of closing at never |
| [D18321](inventory/D18321.md) | emit | F2 | An empty Map() lambda result binds no T; the "none yet" element type is not a real type in the instance key |
| [D18322](inventory/D18322.md) | emit | F2 | Un-annotated lambda's record result at an explicit <string> instance is not re-typed by substitution (secondary BUILT) |
| [D18368](inventory/archive.md) | check | F2 | Std render arm calls minted at the elaboration's instance re-check carry no instance key |
| [D18398](inventory/D18398.md) | emit | F2 | Unwritten [] and a written list bind one type parameter; vacuous is pins X at string[] (empty-list is group) |
| [D18432](inventory/D18432.md) | check | F2 | Generic instance typed at each argument's literal type with an open _[] field; no "none yet" element type joins them |
| [D18455](inventory/archive.md) | invalid | F2 | Two Map() arguments with no value type bind one type parameter; instance's map layout mismatches (empty-collection group) |

### INST-I3 (28)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D3230](inventory/D3230.md) | check | F2 | Nullable function field call refused directly but runs in a hole instance; awaits D3197 ruling |
| [D5472](inventory/D5472.md) | check | F2 | Literal {x:1, ys:[]} in a hole body has one type row shared by both instances |
| [D14888](inventory/D14888.md) | emit | F1c | Inside each instance of g, fw(lam) needs a key per instance; mono finds no pin (L2 secondary) |
| [D14943](inventory/D14943.md) | check | F2 | slotLetDecl reads a stale node id from a split/clone pass; masked by a correct check reject |
| [D16854](inventory/archive.md) | emit | F1c | id instanced at several shapes leaves the inline read's parameter open (FNREP-R2 secondary) |
| [D16923](inventory/archive.md) | emit | F1c | Maker lambda instance keyed by parameter list only; key needs the result too |
| [D16926](inventory/D16926.md) | emit | F2 | Per-signature instance of the maker's lambda keeps inner call inc0(a) unresolved |
| [D16976](inventory/archive.md) | check | F2 | Elaboration types a hole template's allocation from the template node; second instance gets the first's rep (L2 S4 secondary) |
| [D17016](inventory/D17016.md) | check | F2 | Instance reads keys/values node at template's list type, not the pin's union of lists |
| [D17916](inventory/D17916.md) | emit | F1c | Map-taking hole function also taken as a value interns a stale instance key (L2 secondary) |
| [D18002](inventory/archive.md) | check | F2 | Empty list literal passed straight to a hole parameter shares one instance key with the fixed call |
| [D18010](inventory/D18010.md) | emit | F2 | Empty literal lowered as an empty-list fit shadow at one rep is read by a nested is at another rep |
| [D18020](inventory/archive.md) | check | F2 | Empty literal sharing an instance with an annotated f64[] makes one instance answer two list tests |
| [D18070](inventory/archive.md) | check | F2 | Maker lambda instance key right but vtKindOfParam reads the template, not the instance binding |
| [D18098](inventory/archive.md) | check | F2 | Maker's return [] is one row for every call; readers take the allocation's template row |
| [D18101](inventory/archive.md) | check | F2 | Callee's allocation reached through one call node shared by the caller's instances; mono reads the template row |
| [D18155](inventory/D18155.md) | emit | F2 | In the arrow function's instance, is f64[] on a captured unwritten module list finds no list type (empty-list is per instance) |
| [D18370](inventory/archive.md) | emit | F1c | Lambda member of a tagged set instanced only at its open record argument, never the call's closed type (secondary FNREP-R2) |
| [D18371](inventory/D18371.md) | emit | F1c | Inline list-literal lambda's instance keyed only at the open record argument |
| [D18373](inventory/archive.md) | emit | F1c | No elaboration fact for a call in callee position, so cloCallSigKey reads the curried inner lambda's open node type |
| [D18422](inventory/D18422.md) | emit | F2 | Mono clones a hole encloser with no provenance for the nested dead lambda |
| [D18429](inventory/D18429.md) | emit | F2 | Nested-function spelling of D18422: mono's encloser clone lowers an uncalled nested function's call with no provenance |
| [D18430](inventory/archive.md) | emit | F2 | Lambda escaping a hole maker emitted from a mono clone with no keyed default or provenance (secondary FNREP-R2) |
| [D18431](inventory/archive.md) | emit | F2 | Tagged set's arm built at a second instance records no link to its dispatching call (secondary FNREP-R2) |
| [D18463](inventory/archive.md) | emit | F2 | Hole instance result rep unresolved where a recursive call joins a literal arm under an == 0 guard; return from re-check not substitution (L2 secondary) |
| [D18472](inventory/archive.md) | wrong | F2 | Radix-literal tree's width fixed at template check (i32), not per instance |
| [D18474](inventory/archive.md) | check | F2 | Instance re-check walks the block in order without D18164's hoisting |
| [D18479](inventory/archive.md) | emit | F2 | Hole instance return join of i32[]/f64[] takes a numeric promotion; instance typing should be the template's |

### L2 (22)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D4151](inventory/D4151.md) | check | F2 | Hole parameter instantiated at the argument's string[] instead of solved from its delivery bound J |
| [D15332](inventory/D15332.md) | check | F1c | Value-if join's field stays the hole function; checker does not pin it at the closed destination |
| [D16564](inventory/D16564.md) | check | F8 | Only uses of the result bind a type parameter only a function-typed result names |
| [D17921](inventory/archive.md) | emit | F1c | Nested record literal passed to a hole parameter: inner row read at a field type still an inference hole |
| [D18007](inventory/archive.md) | emit | F1c | Inline record literal with if-of-hole-function-or-null field mints its own row with storage _ (BUILT secondary) |
| [D18009](inventory/D18009.md) | emit | F1c | Lambda handed back by set members closed only by the call inside take's instance (INST-I3 secondary) |
| [D18082](inventory/D18082.md) | check | F1c | Uncalled hole function stub type () => void; stub precondition does not reach the list-element place |
| [D18084](inventory/archive.md) | check | F2 | Unwritten list's element settles at default i32 before indexOf's argument can bound it (read side of none-yet) |
| [D18135](inventory/D18135.md) | check | F2 | Index store fixes an un-annotated map's value type at its first generic write while .set leaves it to delivery |
| [D18138](inventory/archive.md) | emit | F1c | holeBindDeliveries lists only named bindings and plain arguments; store/push/unread field leaves hole field open (FNREP-R2 secondary) |
| [D18161](inventory/archive.md) | check | F2 | Escaping lambda's own parameter hole shared by every maker call; needs per-call scheme copy (INST-I3 secondary) |
| [D18205](inventory/archive.md) | check | F2 | ?.f() over a join of a hole parameter and a record judged on the template's gradual view |
| [D18220](inventory/archive.md) | check | F1c | Uncalled hole parameter stub-keyed as () => void; keying doesn't follow a write's value called elsewhere |
| [D18288](inventory/archive.md) | emit | F1c | holeDemandOk is impure: pins the field's function, so a later lambda written over it is refused |
| [D18326](inventory/archive.md) | emit | F2 | A lambda reaching a generic through a hole parameter with other uses gets no expected type, so T binds at the lambda's narrower result |
| [D18374](inventory/D18374.md) | emit | F1c | Reassigned curried lambda binding's inner parameters stay open (secondary FNREP-R2) |
| [D18383](inventory/D18383.md) | emit | F1c | Maker instance keyed ?give.0=() => void: an annotated list destination's element type does not solve the hole parameter (secondary INST-I3) |
| [D18450](inventory/archive.md) | trap | F2 | mfrLitsVal's hole-parameter walk recurses on a self-read r = {a: r.a}; a constraint scheme needs no walk |
| [D18464](inventory/archive.md) | emit | F1c | Escaping hole lambda's parameter typed only through a captured hole on the operator's left (FNREP-R2 secondary) |
| [D18468](inventory/archive.md) | check | F2 | checkIndexHole records an i32-index demand because assignable(hole,i32) holds for an open key |
| [D18475](inventory/D18475.md) | emit | F1c | Uncalled hole lambda the stub gate cannot name falls back to i32 default |
| [D18476](inventory/D18476.md) | check | F2 | Hole body demand records the literal key at base type string; invariant {[K]: i32} argument fails |

### BUILT/VERIFY (15)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D4081](inventory/D4081.md) | check | F5 | is B then-arm not narrowed (atom vs string literal-set field); refused by contract; reversal needs BUILT |
| [D4262](inventory/D4262.md) | check | F5 | is B over overlapping record arms keeps A-or-B; refused by contract; reversal needs a converting delivery |
| [D16446](inventory/D16446.md) | check | F1b | List rows keyed by spelling not rep identity; copy row has no collected row under an annotated destination |
| [D16930](inventory/archive.md) | check | F5 | Per-arm union-of-lists element reads override node types but structIndexOfExpr reads receiver slot without it (UNION secondary) |
| [D17869](inventory/archive.md) | emit | F1b | Closure coerced into an annotated nullable-closure global not lowered at the global-initializer position (TOTAL secondary) |
| [D17874](inventory/D17874.md) | check | F2 | Generic maker's literal carries one built-record stamp per node but body lowered per instance (INST-I2 secondary) |
| [D17887](inventory/D17887.md) | emit | F2 | Hole function instance keyed at the container argument's checker type, not the record its stores build |
| [D18109](inventory/D18109.md) | emit | F1b | Held map's values() copy built at slot's wider row while consumers declare the checked row; no two-type conversion |
| [D18324](inventory/D18324.md) | emit | F2 | Fresh record through a generic's list element delivered at {x: i32} to V; adoption decided per position (secondary INST-I2) |
| [D18335](inventory/D18335.md) | emit | F1b | Holder [a] built at adopted Circle rep while instance signature types T[] at K's rep; built-at stamp beside the type |
| [D18346](inventory/archive.md) | emit | F1b | Header pins xs[0] at adopted Circle but lambda result typed T at K's rep (secondary INST-I3) |
| [D18347](inventory/archive.md) | emit | F2 | first's instance keyed from elaboration's K[] while header built xs at adopted Circle[] |
| [D18348](inventory/archive.md) | emit | F2 | Record compare for == chosen from elaboration's K while header pinned loop var at adopted Circle |
| [D18354](inventory/D18354.md) | emit | F1b | Binding takes a generic call's result at its checked type while instance returns it at the adopted record's rep |
| [D18449](inventory/archive.md) | invalid | F1c | Untraced: function-typed lambda signatures beside a generic instanced at a function type give a module type mismatch (secondary INST-I2) |

### UNION (4)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D18208](inventory/D18208.md) | emit | F5 | Un-annotated wider record joined beside another arm's literal gets a never-interned ref valtype |
| [D18273](inventory/D18273.md) | emit | F5 | All-lists union rewrite folds a Set list and a boolean-map list into one heap (heap-identity collision) |
| [D18466](inventory/D18466.md) | emit | F5 | No box-ladder rung converts an atom-niche K-or-null into a tagged box holding string |
| [D18471](inventory/archive.md) | trap | F5 | Narrowed M-or-null temporary from a box payload has no map-shape slot; cast to default map struct (BUILT secondary) |

### STACK (2)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D18060](inventory/archive.md) | emit | F4 | Map-compare arm takes its other operand only as var/immediate/single temp; valued if not staged |
| [D18448](inventory/archive.md) | wrong | F4 | Join-valued callee held while the argument evaluates more join callees; staging reaches the wrong callee |

### TOTAL (2)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D18154](inventory/D18154.md) | emit | F5 | IR map get has no arm for an in-place read narrowed to a list member (bound-first runs) |
| [D18207](inventory/archive.md) | emit | F5 | is lowering has no arm for a type that is no union arm but extends one arm's heap |

### ORACLE (1)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D2308](inventory/D2308.md) | tool | F7 | Rep fuzzer's leaf alphabet has no u8[] container leaf |

### M1 (11)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D2101](inventory/D2101.md) | check | F8 | Checker cannot see a write effect for a function value held in a list or field (needs read-only bounds, ruled D-Q4(c)) |
| [D3470](inventory/D3470.md) | check | F8 | Closure capturing a narrowed list cell freezes the narrowed type; invalidation rule not applied as for bare names |
| [D5018](inventory/D5018.md) | check | F8 | Call through a function binding from a list/field/call result charged "writes anything" |
| [D15197](inventory/archive.md) | check | F8 | Hole-slot judge allows a set with different results only where a per-position lift recorded the set |
| [D16095](inventory/D16095.md) | check | F8 | holeLetJudge types a set call with differing results only when every member is capture-free |
| [D16453](inventory/D16453.md) | check | F8 | Bound if of function records, returned, judged by writes at one call type; not marked a join |
| [D16836](inventory/D16836.md) | check | F8 | Hole-slot judge lifts a list of lists' function-field set only where literals build every level |
| [D16860](inventory/D16860.md) | check | F8 | Field in a list element read through a hole parameter judged unlifted |
| [D18300](inventory/D18300.md) | pin | F1c | Slot-write and set judges enforce one signature per written place at check time, and nothing visible to the checker names a written place's function signature; FNREP decides only at emit |
| [D18328](inventory/D18328.md) | check | F1c | Sharing check of an eta adapter's result cannot name the set of functions a holder may hold |
| [D18353](inventory/D18353.md) | check | F1c | Slot judge checks list elements returned through an inferred return without seeing the annotated destination's signature |

### M2 (3)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D16096](inventory/D16096.md) | check | F8 | Call typed before a later-written lambda is checked cannot read it; set re-asked out of flow order |
| [D16180](inventory/D16180.md) | check | F8 | Read of a re-pointed let narrows to its latest write only for named generics |
| [D16552](inventory/D16552.md) | check | F8 | Re-pointed read handed to a hole parameter keeps the whole set; needs the writes that reach the read |

### M3 (13)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D18040](inventory/archive.md) | check | F2 | One unwritten list delivered as f64[] and string[]; pin phase allows one fixed element per list |
| [D18396](inventory/archive.md) | emit | F8 | Capture of an un-annotated binding of a narrowed unwritten list has no closed element type at the env |
| [D18423](inventory/D18423.md) | wrong | F8 | Fixed mark cannot see a write reaching the list through a holder, return or element |
| [D18425](inventory/D18425.md) | check | F8 | Read-only copy settles the shared open list row at the default before a later wider write |
| [D18428](inventory/D18428.md) | wrong | F8 | A write under a narrowing proves nothing to the one-bit fixed mark |
| [D18434](inventory/D18434.md) | wrong | F8 | Runtime open mark read from a depth-1 list's capacity, which packed u8 and nullable reps don't carry |
| [D18437](inventory/archive.md) | wrong | F8 | Open proof resolves a call's function by name only; a const alias counts as escaping |
| [D18438](inventory/archive.md) | wrong | F8 | Open proof is context-insensitive: one written call result un-proves every call's literal |
| [D18439](inventory/archive.md) | wrong | F8 | Open proof treats reassignment of the binding as a possible write |
| [D18441](inventory/archive.md) | wrong | F8 | Open proof does not count a for walk's iterable as a read |
| [D18447](inventory/archive.md) | trap | F8 | Valued-if hole join asks tyAt about the open element of an unwritten list; none-yet is not a real type |
| [D18451](inventory/archive.md) | wrong | F8 | Unwritten list bound first with A fixed by a sibling loses its open mark |
| [D18452](inventory/D18452.md) | check | F8 | Inner loop variable over the read-only default element of [[]] gets no binding |

### M4 (5)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D18436](inventory/D18436.md) | check | F8 | ==over a list whose element is a nullable list: eqCmpKindOfArrayElem has no nullable-list arm; parked against RValEq step 1 |
| [D18461](inventory/archive.md) | trap | F5 | Structural == over a recursive tagged union inlined arm by arm with no helper or cycle cut-off |
| [D18480](inventory/D18480.md) | emit | F8 | isEquatable gate runs only on record/list left operands while the emitter ladder walks nullable records: two walks |
| [D18481](inventory/D18481.md) | emit | F8 | tyCanHoldMap(ty,8) depth-bounded vs unbounded emitter equality walk: two producers |
| [D18482](inventory/archive.md) | emit | F5 | Union-atom compare kinds have no list-of-references arm |

### M5 (8)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D18054](inventory/archive.md) | check | F8 | Map/Set key gate admits keys by spelling; a type parameter or float key refused before any instance binds it |
| [D18147](inventory/D18147.md) | check | F8 | isEquatable refuses every non-literal union by kind though a one-list union is stored as that list |
| [D18179](inventory/D18179.md) | check | F8 | Per-arm member dispatch over a union exists only for list-list and map-map; Set or mixed-kind falls to record path |
| [D18214](inventory/D18214.md) | check | F8 | Non-null to nullable field widening of an existing record judged as a layout join and refused |
| [D18483](inventory/archive.md) | check | F8 | Index/for/string-method checks test literal-union members as literal types, not softened to string |
| [D18484](inventory/archive.md) | check | F8 | tplUnionRendersTy tests members with isStringTy without softening literals |
| [D18486](inventory/D18486.md) | check | F8 | Union member access asks every member to be an object with the field; built-in .length on string unseen |
| [D18487](inventory/archive.md) | check | F8 | as% arm sends a union operand down the scalar path, not lifting over integer members |

### M6 (8)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D12454](inventory/D12454.md) | emit | F1b | Lambda's joined record result built at its own row, read through a generic at another row; no result adapter |
| [D16331](inventory/D16331.md) | check | F1b | Lambda reaching a wider function type through an inferred result built at its own result record; no adapter |
| [D16706](inventory/D16706.md) | check | F8 | recNestedWidthPair admits only record fields; list field with wider element waits on ruling (b) |
| [D16786](inventory/D16786.md) | check | F1b | List stored at row J read by a callback annotated at a narrower record; layouts not derived from the build |
| [D17003](inventory/D17003.md) | check | F5 | is S[] arm over a string[] list has no per-element string-to-atom conversion at the arm's read |
| [D17004](inventory/D17004.md) | check | F5 | is K[] arm over a W[] list stored apart needs a converting record view; none built |
| [D18103](inventory/archive.md) | emit | F5 | C keeps one layout as an arm of C-or-A, cannot extend A heap when widened into A-or-B; per-site view missing |
| [D18106](inventory/D18106.md) | emit | F5 | One aliased record lifted to two union arms needs a row subtype of both heaps; reserved-slot chain cannot lay it out |

### M7 (4)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D4150](inventory/D4150.md) | check | F8 | Un-annotated literal list binding not retyped by its delivery to a recursive-alias J[] destination |
| [D16650](inventory/D16650.md) | check | F8 | Un-annotated place takes its type from its initialiser; later null write checked against it |
| [D18167](inventory/D18167.md) | check | F8 | Callee-first check order checks a function reading a module list before later top-level code pins the element |
| [D18477](inventory/D18477.md) | check | F8 | Un-annotated Map() value type closes only at a later .set; join narrowing computed on the open type, never re-derived |

### M8 (2)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D18462](inventory/archive.md) | wrong | F8 | Record-literal == operand does not adopt the other operand's f32 field type |
| [D18469](inventory/D18469.md) | check | F8 | List-literal == operand stays i32[] instead of adopting u8[] |

### M9 (1)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D18473](inventory/archive.md) | wrong | F8 | f32 re-evaluation of exact constant trees covers literal-spelled trees only, not a named const's tree |

### M10 (2)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D17032](inventory/archive.md) | check | F8 | Record literal's expected type (generic union with an open type-parameter arm) is dropped; discriminant widens |
| [D17912](inventory/D17912.md) | check | F8 | ?? joins two closed functions with differing results via coalJoinTys (sets only), no join trigger unlike value if |

### M11 (1)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D14827](inventory/D14827.md) | check | F8 | Delivery narrowed by is refused for fear of a later write through the wider type; no write-reachability analysis |

### DIAG (17)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D2540](inventory/D2540.md) | check | F8 | checkForInNode's TyObj arm prints one canned sentence for every struct |
| [D3270](inventory/D3270.md) | check | F8 | parseMethodMemberTail reads a method member's argument list with parseTypeName only; awaits grammar ruling |
| [D3321](inventory/D3321.md) | check | F8 | A literal const re-raises a width error at every read |
| [D3409](inventory/D3409.md) | check | F8 | Same-line ( continues the preceding expression as a call; unruled grammar question |
| [D3471](inventory/D3471.md) | check | F8 | Index arm grades the key before asking whether a nullable receiver is indexable; wrong sentence leads |
| [D3482](inventory/D3482.md) | check | F8 | Refusal by design but list-element spelling refuses the whole assignment instead of naming the inexact constant |
| [D3642](inventory/D3642.md) | check | F8 | Build item: no statement overwrites every field of an existing record in place |
| [D3771](inventory/D3771.md) | check | F8 | finishInferredReturn can't tell a diagnosed error type from a silent cycle TY_ERR; echoes "cannot infer" |
| [D3819](inventory/D3819.md) | check | F8 | Argument mismatch helpers lack the call node so cannot name the imported overload candidate |
| [D3983](inventory/D3983.md) | check | F8 | Function body binds a nested fn and a let by a different path than module scope; no "redeclared" |
| [D3984](inventory/D3984.md) | check | F8 | Parse recovery for a misspelt downTo consumes the wrong token |
| [D4053](inventory/D4053.md) | check | F8 | Newtype brand crossing refused through the lossy-numeric sentence with placeholder x |
| [D4060](inventory/D4060.md) | check | F8 | Failed lambda body's error type flows into conversion and return inference, adding cascade errors |
| [D4193](inventory/D4193.md) | check | F8 | Null-only-literal refusal fires on a literal already refused for another error |
| [D4985](inventory/D4985.md) | check | F8 | Undeclared callee treated as an intrinsic; spurious narrowing kill cascades |
| [D18113](inventory/D18113.md) | check | F8 | binCstrsHold judges a failing operator demand as a boolean; generic sentence replaces the demand's own text |
| [D18338](inventory/D18338.md) | pin | F8 | Owed refusal; only its sentence is open (redeclared d names neither rule nor fix) |

### NOT-ARCH (4)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D1666](inventory/D1666.md) | tool | F7 | Umbrella measurement of emit refusal sites; subsumed by TOTAL's refusal-template ratchet |
| [D16862](inventory/D16862.md) | tool | F7 | Diagnostic has no related-location field; body site dropped across modules |
| [D16990](inventory/D16990.md) | tool | F7 | Pinned empty map's mismatch site lacks the pin's origin |
| [D18460](inventory/archive.md) | wrong | F6 | Map walk resync emitted only when the module has .delete; .clear() not counted |

### MOVED (2)

| row | outcome | family | mechanism (one line, from the row's own Mechanism/Ablation) |
| --- | --- | --- | --- |
| [D18412](inventory/archive.md) | wrong | F2 | Whether a forwarded unwritten [] stays unwritten is a syntactic alias proof; a closure capture breaks it |
| [D18435](inventory/archive.md) | wrong | F8 | An && operand decides the instance's never as a constant before the open-mark rung is read |
