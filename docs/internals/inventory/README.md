<!-- inventory-split: source docs/internals/silent-class-inventory.md -->

# Silent-class inventory — one file per row

`D<id>.md` per row; [`TEMPLATE.md`](TEMPLATE.md) is what a new one starts from. The prose
that used to sit around the rows is at the bottom of this file, verbatim, as it stood when
`docs/internals/silent-class-inventory.md` was split into one file per row.

## How to file a row

1. `vl run scripts/inventory/ls.vl -- --next` prints the lowest unclaimed id, skipping every
   range held in [`reserved/`](reserved/README.md) — but CLAIM A BLOCK FIRST with
   `--reserve D<lo>-D<hi> <holder> [<note>]`, which writes `reserved/D<lo>-D<hi>.md`. Two agents running `--next` one second apart
   get the same answer, and that is how D976 and D978 were each minted twice in one day.
2. `cp TEMPLATE.md D<id>.md` and fill it in. The heading id must equal the file's stem;
   the deno test refuses two files claiming one id.
3. The status line is the FIRST `**bold**` line and must name an outcome from the grader's
   vocabulary — `TEMPLATE.md` lists all twelve. It is what `ls.vl --status` reports, so a
   title reading `[CLOSED …]` over a live status line is a contradiction it will show.
4. `Repro:` then a 4-space-indented program that is the row's OWN witness, never a
   paraphrase. `vl run scripts/check-filed-witnesses.vl -- --strict docs/internals/inventory`
   runs every row's; `deno task test` checks the structure in ~15ms.
5. Closing a row EDITS ITS FILE — status line, and a `#### The close` under the mechanism.
   Nothing else in the directory changes, which is the point of the split: two PRs closing
   two rows now touch two files instead of colliding in one file's tail.

## Which rows are open

    vl run scripts/inventory/ls.vl -- --status open      # the rows that do not run
    vl run scripts/inventory/ls.vl -- --status silent    # check-clean invalid wasm, wrong value
    vl run scripts/inventory/ls.vl -- --tail 10          # the most recently minted ids

## D-number reservations

Held in [`reserved/`](reserved/README.md), one file per range, created by `ls.vl --reserve`
and deleted by `--release` — one home, not two, and no shared list for two lanes to conflict on. A reservation that lives in an agent's memory instead of a file is how two ids got
minted twice on 2026-09-01. Check the id against MASTER, not your branch.

<!-- inventory-split: relocated prose follows -->

# Silent-class inventory — a measured rebuild of the queue

> **D-NUMBER RESERVATIONS** (blocks of 20, claimed HERE before minting — a reservation
> that lives in an agent's memory instead of this file is how D976/D978 each got minted
> twice on 2026-09-01):
> RESERVED D981–D1000 — the compile-goal session (vl-de). D981 grandfathered to the
> tooling session inside this block.
> RESERVED D1001–D1020 — the tooling session (vl-b7).
> RESERVED D1063 — the D1002/D1005 generic-member-dispatch session. Minted after
> checking master's live maximum (D1062): D1043 was already taken there while this
> worktree's base still ended at D1042, which is exactly the collision this block exists
> to stop — so check the id against MASTER, not against your own branch.
> RESERVED D1242–D1244 — the position-matrix findings session (vl-b7f). The brief said
> D1240–D1242; `git grep -nE 'D124[0-2]\b'` on the merged tree found D1240 and D1241
> already minted, and `scripts/inventory/ls.vl --next` answered D1242, so the block moved
> up by two. Three ids, not a block of 20, because three is what was minted.
> RESERVED D1474–D1476 — the day-one sampler session. `ls.py --next` answered D1474 on
> master `cdfdc14e` and a grep of the tree found no higher id. Three ids, minted: two
> filed here, the third left for the sampler's next run.
> RESERVED D1251–D1253 — the follow-on session (vl-b7v): the three defects #2420's agent
> found and could not file, plus the `block_*` position family D1244 asked the harness
> for. `ls.py --next` answered D1251 and a sweep of every live worktree's inventory put
> the tree-wide maximum at D1250, so the block starts there. Three ids again, minted.

Every row below was produced by generating a program, running it, and grading the **run
value** against an expectation computed independently of the compiler. Nothing here is
inherited from an earlier filing. Where an earlier filing is contradicted, the
contradiction is stated in "Not a defect".

The sweep was reproducible (its Python since deleted): `scripts/silent-sweep/gen.py` (main grid), `genorder.py`
(declaration-order grid), `sabotage.py` (grader proof), `sweep.sh` (bounded runner, four
concurrent `vl` invocations), `grade.vl` (classifier), `counts.py` / `pivot.py` (tallies).

---

## RE-MEASURED 2026-08-25 — READ THIS BEFORE SCHEDULING FROM ANY ROW BELOW

The whole sweep was regenerated and re-run against master `fb7900e7`, and the grader was
re-validated first (`sabotage.py` → 12 wrong_value / 8 wrong_evalcount / 6 trap / 4
correct, exactly as published). **The queue below is substantially stale, in one
direction: fixed rows still read as live.**

| | as filed | 2026-08-25 | end of 2026-08-25 |
|---|---|---|---|
| check-clean **silently wrong value** | 2 | **0** | **0** |
| check-clean **wrong evaluation count** | 4 | **0** | **0** |
| **compiler trap** (no diagnostic, no module) | 4 | **0** | **0** |
| check-clean **invalid wasm** | 97 | **23** | **0** |
| **SILENT TOTAL** | **107** / 9,345 (1.14%) | **23** / 9,126 (0.25%) | **0** / 9,126 |

The third column is after the day's four fixes (#1921 closure slot reps, #1922 D16, #1924
D7, and D6); the before/after for the last two is the table in "SILENT TOTAL 6 → 0" below.

Declaration-order grid: **0 silent** (was D1's family). The two categories that produce a
WRONG ANSWER rather than a failure are now **zero** — every survivor is invalid wasm, which
is loud at load.

*(Cell counts differ because the generator now skips more unreachable combinations, so this
is not a cell-for-cell delta.)*

**Per-row verdict, from `scripts/check-filed-witnesses.vl` — which runs each row's OWN filed
repro rather than a paraphrase:**

| row | filed | today |
|---|---|---|
| D1 D2 D3 D4 D5 D8 D10 D11 | various | **runs — CLOSED** |
| D16 D7 D6 | check-clean invalid wasm | **runs — CLOSED 2026-08-25** (below) |
| D17 D18 | check-clean invalid wasm | **runs — CLOSED 2026-08-25** (below; one root, one change) |
| D14 | loud emit reject | **runs — CLOSED 2026-08-25** (below) |
| D9 | loud emit reject | **runs — CLOSED 2026-08-25** (below; 144 cells, `loud emit reject → correct`, nothing moved the other way) |
| D13 | loud emit reject | **runs — CLOSED 2026-08-25** (below, with the literal-union boundary class) |
| D12 D15 | loud emit reject | **runs — CLOSED 2026-08-25** (below; two roots, not one — grouped only as diagnostic-quality work of the same size) |
| D19 | check-clean invalid wasm (mis-graded; it LOADS then traps) | **runs — CLOSED 2026-08-26** (below, with the scope axis that measured the whole class: 38 silent cells, all module scope) |
| D20 | loud emit reject | **NEW 2026-08-25** — filed while closing D14. Its `capture` leg WAS D9 and is closed; **264 cells remain** at `loopvar` + `mapval`, and the repro is re-filed on `loopvar`. Three legs, three sites — proven by D9's fix reaching exactly one |
| D21 | loud emit reject | **NEW 2026-08-25** — filed while closing D9: the one capture BINDING FORM its fix does not reach (an un-annotated local), 168 of a 728-cell population, flat across every rep |
| D22 D23 D24 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; the `nulvariant` CALL-BOUNDARY class. THREE roots at three layers, separated by an ABLATION and not by argument — a missing BOX, a misplaced one failing in the opposite direction at the same seam, and the monomorphizer's pin a whole layer earlier) |
| D25 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; the ruling is in `docs/architecture/inst/README.md`. The row named ONE cell and a 187-cell grid found **53**: neither filed option won — the argument-node channel moved 6 cells loud→silent, the annotation channel left 8. Two rungs, 0 silent) |
| D26 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; NOT the heap-type twin the filing named. `letInitReboxesToVariant` read a VARIANT index through the STRUCT table, and its `< sHeapIdx.length` test was a BOUNDS check standing in for a namespace check — it only ever declined while the struct table was EMPTY. Guard retired; 32 of 240 grid cells moved, all forward, and 1,832 corpus files emit byte-identically) |
| D27 D28 D29 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; ONE root — `fnAssignKindGuard`, a five-entry decline list whose `null` restored the caller's `i32` default. Four of its five recorded reasons were false and the fifth named a condition that was already available. The guard is deleted; 220 cells of three grids moved, every one forward) |
| D30 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; the call site was asking a DIFFERENT question than the callee and now asks the callee's own — `fnRetMapShapeAt` → `inferredRetMapSlot`. The recursion the row filed as a blocker is GUARDED, not avoided: its unguarded symptom is a compiler HANG, not a trap, and the answer on re-entry is the checker's recorded type rather than the mono map, which is what keeps the self-referential case fixed too. 1,215 grid cells, 383 moved, none backward) |
| D32 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; `rlElemStructRow`'s canon-key rung declines for a name the variant table claims — the exact complement of the gate `exprVariantIndex`'s `Index` arm had carried all along. 140 of 480 grid cells moved, none backward) |
| D33 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; the SAME complement one rung up and read through the ARENA rather than the NAME table. `shapeNominalOfTy` had four rungs and only ONE was nominal by construction; `variantRowOfTy` — arm-DECLARATION identity — was written, correct, and unasked, so two STRUCTURAL field-set scans decided a nominal question and a layout twin is claimed by both. 34 of 360 grid cells moved, 28 from silent and **6 from LOUD** — `std:array`'s last live carve-out, retired by the same predicate — and 0 backward) |
| D34 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; the mv layer holds only a RENDER of the value type, and `tyToEmitName` spells a declared arm `{r:i32}` — so #1942's NAME gate cannot fire and #1944's `variantRowOfTy` correctly declines a re-resolved render. The fix CARRIES the nominal channel from the annotation node as an ARM-ONLY hint; everything downstream was a pairing whose STRUCT half already existed, `exprNullableVariant`'s missing map rung included. 36 of 300 grid cells moved, 30 to `runs` and 6 silent→LOUD, 0 backward. The filed read-dependence was mis-attributed and the retirement says how) |
| D35 | check-clean invalid wasm | **NEW 2026-08-26** — filed from D33's grid, and it is `std:array`'s ONE live carve-out: a `needle: T` at a LIST type whose element is a struct. The same `==` written DIRECTLY is a LOUD checker error, so the refusal is LOST in the instantiation rather than missing. All four `needle` exports; no union, no twin |
| D36 D38 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; ONE root, and the grid is what says so. Three classifiers that must agree ARM FOR ARM each carried their own un-gated `objVariantName` field-set scan, so an ANONYMOUS `{r: n}` matched a union arm structurally and the arms WIDENED it to the whole union — a kind-2 BOX list under a reader that unboxes. `arrLitBoxElemName`, which asks the ARENA whether the CHECKER recorded a union element, was written for `collectU` and had no caller on this path. 37 of 900 grid cells moved, 28 from silent and 9 from LOUD, none backward) |
| D39 D40 D41 | check-clean invalid wasm (D40: loud after #1948) | **runs — CLOSED 2026-08-26** (below; THREE INDEPENDENT ROOTS, and an ABLATION is what says so rather than the resemblance — one compiler per candidate fix over one 480-cell grid, moved sets PAIRWISE DISJOINT: the alias hop 40, the array-element rung 60, the return-annotation pin 16, and 12 more needing TWO of them. D41's root is a lookup that stops one hop short in a pass where no local is collected yet; D40's is a first-element SYNTAX probe with no arena rung, so an IDENT or CALL element fell to the i32 list; D39's is the ONE row in this family whose complement was NOT already written — an anonymous shape's two nominal claimants are separated only by the CONTEXT, so the return annotation had to be CARRIED to the local rather than re-derived. 132 of 480 cells moved, 0 backward; silent 63 → 20 and loud 137 → 52) |
| D65 D66 | loud emit reject / check-clean invalid wasm | **CLOSED 2026-08-26 by D40's fix, one commit after they were filed** (below; D65's own row says what was owed — *"the channel is the checker's recorded type on the array-literal node (`arrLitArenaElemRow`, which already exists), not a spelling"* — and that is `arrLitNominalElemName`. D66 moves silent → LOUD and stops being a `std:array` carve-out, because its direct spelling is the SAME refusal) |
| D51 D52 D53 | — | **NEW 2026-08-26** — three rows the D39/D40/D41 grid produced. D51: an un-annotated function returning a bare struct-shaped local with no `sNames` row is `emitProgram: ref valtype with no interned shape` — the returned-local rung has a struct arm and no VARIANT fall-through (34 of the grid's 72 residue cells, LOUD on master and branch, and 4 of them moved silent → loud in this change). D52: a local ANNOTATED at a union ARM, returned from an un-annotated function beside an exact layout TWIN — check-clean invalid wasm, 16 of the 20 remaining silent cells, and it is the new `INVALID_MODULE_SRC`. D53: an INLINE-SHAPE parameter in a program that also declares a struct of that layout is `emitProgram: ref valtype with no interned shape` — LOUD on both, and unrelated to the rows above |
| D37 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; ONE ARM, and its complement is three lines up in the same function — `monoStructAnnName` has had both a BARE and a LIST rung since it was written, and D23's union-arm arm took only the bare one, so `Circle[]` had no home and the cascade's `"i32"` catch-all claimed it. The filed "EMPTY seed" axis is REFUTED by its own cross product: the trigger is the ANNOTATION, flat across empty / literal / call-result seeds and absent from both un-annotated ones. 12 of 120 grid cells moved, all to `runs`) |
| D47 D48 D49 D50 | — | **NEW 2026-08-26** — four rows the D34/D37 grids and the census produced (renumbered from D39-D47 when #1945 landed first and took those three). D47: the INLINE map-annotation spelling of an arm-valued map keeps the LOUD `-3` floor while the ALIAS spelling now lowers. D48: an arm-valued map and a layout-TWIN struct-valued map in ONE program share a single mv slot (silent, master and branch). D49: `type C = Circle[]` — the array-ALIAS spelling of an arm-element list — is check-clean invalid wasm where the direct `Circle[]` spelling runs (silent, master and branch) — **CLOSED 2026-08-26**, see its own line below. D50: a `for` loop over an arm-valued container binds no variant loop var — LOUD on both, list and map spellings alike |
| D49 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; the complement is a RENDERER, not a predicate. `singleAliasMemberTyIx`'s array arm was gated on `arrSpineIsScalar`, whose own header says it is "the exact condition under which `tyToEmitName` renders the type name-faithfully" — a property of the renderer. `tyToNominalName` is that renderer's name-faithful twin, already written, already documented correct, and with **no consumer in emitted output at all**. 240 of 910 grid cells moved, 44 out of silent (22 to `runs`, 22 to LOUD) and 174 loud→`runs`; **0 `correct` cells moved anywhere**, and every one of the 218 is an ALIAS cell — no `direct` / `inline` / `inferred` cell moves. Ten cells go LOUD→silent and all ten land EXACTLY on their alias-free control's MASTER verdict, which is the alias ceasing to be a dialect rather than acquiring one; the two shapes they land in are filed as D63 and D64) |
| D48 | check-clean invalid wasm | **STILL OPEN 2026-08-26** — re-measured, and its witness module is **byte-identical** under this change. One candidate fix was built and REFUTED by ablation (below): parity at the slot-identity FIND separates the two slots and the downstream heap wiring does not follow — the failure moves from `mkD` to `mkC` and a two-ARM control that runs on master becomes invalid wasm. A sibling one container over is filed as D64 |
| D47 D50 | loud emit reject | **runs — CLOSED 2026-08-26** (below; TWO ROOTS, and the ablation says so — one compiler per candidate over one 1,024-cell grid, moved sets **PAIRWISE DISJOINT** at the outcome level (D50 160, D47 180, intersection **0**) with **34 further cells needing BOTH**, every one of them a `mapval` x `for`-in. D50's complement was already written as two REFUSALS, one per container, in `forInRefArrayStructIdx`; D47 is D-ALIASMAP — the INLINE spelling hands the mv layer the arm's NAME and the ALIAS hands it `tyToEmitName`'s structural render, so the two key different rungs and only one resolves. 374 of 1,024 cells moved, **365 to `runs`**, **0 `correct` cells moved anywhere**; 9 go LOUD→silent and every one has a ONE-AXIS control already holding that exact verdict on master. **THE TRADE, NAMED RATHER THAN ABSORBED.** This change moves 365 cells to `runs` and takes
the SILENT total from 9 to 18, i.e. the inventory from three silent rows to five. Both are
true and the second is movement against the metric that matters most, so it was measured
rather than argued: **holding those 9 loud was built as its own compiler and REFUSED by the
grid.** A floor on the shape costs 28 working programs, 6 of them `correct` on master today,
and still leaks 4 of the 9 — the numbers and the reason are on D93. D94's is not separable
at all: its `index` sibling reaches the same defect on master with no `for` in the program,
so D50's rung was masking that row rather than guarding it. Parity does not by itself say
which direction to converge; what says it here is that every available floor is a bigger
dialect (an unused `type Dot = {r:i32}` deciding whether a program compiles) than the one it
removes.

**ARM-NESS IS NO LONGER OBSERVABLE AT ANY COORDINATE THAT HAS AN ARM-FREE CONTROL** — the
grid's cleanest statement of the result. Graded against the `plain` leg coordinate by
coordinate (same container / spelling / construct / pairing / order, `Circle` simply not a
union member): on master the three arm legs differ from their control on **93 / 84 / 93** of
their 192 shared coordinates; on the branch, **0 / 0 / 0**. The `plain` leg itself is
UNCHANGED (171 `correct` / 21 loud / 0 silent, master and branch), which is the negative
control — and stronger than outcome parity: all **171** of its cells that emit a module at
all are **BYTE-IDENTICAL** under master and the branch (0 differ; the other 21 emit no module
on either side, and are the container limits `nested arrays are not supported` and the
nested-map `for`-in). A program with no union arm in it compiles to the same bytes it did.
Every residual failure sits at one of the 128 pairing=1 coordinates that have no
arm-free control by construction — a layout twin has to be declared for them to exist at all
— i.e. exactly D93/D94's territory. The composition is invisible to an outcome-class grader
and a MESSAGE diff is what exposes it: D47 alone leaves those 34 cells in the same column, and their message changes from `unsupported map value type` to D50's own `field access receiver is not a struct` / `field access but no struct type declared` — the set of message-movers-that-FULL-makes-`correct` is SET-IDENTICAL to the 34) |
| D88 D100 | check-clean invalid wasm / loud emit reject | **runs — CLOSED 2026-08-26** (below; TWO roots, and the ablation says so — 24 cells and 18 cells, pairwise intersection **0**, and the union of the singles is SET-IDENTICAL to the full branch on a 2,850-cell grid. Both fixes are a complement that was already written. D88: `monoArgTyName` pinned a generic's parameter from `nodeTyMapName`, whose renderer spells a declared union ARM STRUCTURALLY, so the clone's annotation named a fresh anonymous arena index and `collectA` minted a SECOND mv slot for one map; `shapeNominalOfTy` already recurses through `TyArray` for a LIST element and the MAP was the one container it never grew. D100: filed as D39's CHANNEL case, and the measurement its own row named and did not take REFUTES that — `repStructSlotsTwin(Circle, Dot)` is 1, so the two "claimants" are ONE heap type and `repSlotOfTy`'s bridge was asking for a unique ROW where soundness needs a unique HEAP TYPE. **The 9,450-cell D52 grid goes 50 silent → 0**, the first time that population has been empty; the 3,144-cell D75/D82 grid moves 0 cells; corpus byte-identical bar the two graduated fixtures) |
| D93 D94 | ~~check-clean invalid wasm~~ **CLOSED 2026-08-27** | **NEW 2026-08-26** — two rows the D47/D50 grid produced, both PRE-EXISTING on master and both the layout-twin collapse one container further out than D48/D64 reached. D93: a NESTED arm-valued map (`{[string]: {[string]: Circle}}`) beside its layout twin — silent on master at the ALIAS spelling, and D47's convergence brings the other three spellings to the same verdict. D94: a struct literal bound with NO annotation, beside two layout-twin declared rows whose FIELD elements differ in arm-ness — silent on master at 5 of its 6 cells |
| D31 | check-clean invalid wasm | **runs — CLOSED 2026-08-26** (below; filed while closing D25, whose fix routes a corpus control onto it. A call ARGUMENT inherited the enclosing RETURN's nullable expectation — `expCtxHere()` snapshots the ambient seeds and the four nullable ones were never cleared. NO generics anywhere) |
| D52 D66 | check-clean invalid wasm / loud emit reject | **runs — CLOSED 2026-08-26** (below; D52 is D39's seam read from the other end and it needed NO channel — the annotation is on the LOCAL, `criRetLocalLet` already hands the result-valtype pass that binding, and `letAnnVariantIdx` was written, exported and documented correct with no caller on this path. What was missing is the ROUTE: `fRetKind` had no inferred `"variant"` tier and `emitOneFuncType`'s inferred `infSlot` ladder had no `variant` arm — the three items D51's row predicted in writing. A FOURTH edit was needed and the disassembly is what found it: with only the functype corrected, `mk` validated and the CALLER did not (`struct.get 0 0` over a `(ref 1)` receiver), so the engine's message moved function and changed one word. 180 of a 9,450-cell grid moved, 0 backward — 84 silent → runs and 96 loud → runs; silent 200 → 116. Corpus: 1,850 of 1,851 co-emitted files byte-identical, the one difference being D52's own pin. D66 rides the same rung and its filed asymmetry — "annotate the CALLBACK'S RETURN; annotating the local does not" — is retired) |
| D111 D117 | loud emit reject | **runs — CLOSED 2026-08-27** (below; TWO roots and THREE edits, and the ablation says so — one compiler per candidate over one 1,710-cell grid, all three pairwise intersections **0**. Both roots are a complement already written and never called at the sibling rung. D111 needs TWO of the edits and the ORDER is measured: `letAnnIsUninternedShape`'s D53 bridge ALONE moves 16 cells to `runs` and **8 BACKWARD to check-clean invalid wasm**, because the lifted guard makes the binding a struct local whose row disagrees with the pin `monoAnnPinName` mints — that ladder had a `{…}[]` ELEMENT rung and no BARE inline-shape rung, so the argument fell to the `"i32"` catch-all. Disassembled: with the guard alone the instance is `(func (param i32) (result i32))` and `mk` `return_call`s into it from a `(result (ref 0))` frame. The pin rung alone moves 8 (`ann2` x `global` x `gen`, a MODULE-SCOPE binding where the `LetDecl`-local guard never fires). **The union of the three singles' moved sets IS set-identical to the full branch's (8 + 24 + 40 = 72) — the composition is a DIRECTION, not a cell count**, and that is the thing a union check does not say on its own: the full branch disagrees with the guard-alone compiler on exactly the 8 cells that compiler sends to `invalid_wasm`, every one of them `ann1` x `local` x `gen`. D117: `recordElemRepArrayLit` sits ABOVE `assignableExpr`'s `assignable` short-circuit precisely because a niche-element literal is covariantly assignable, and it already descends into an ObjLit's FIELD values — the ARRAY destination never grew the matching ELEMENT-wise descent, so an inner `[null]` kept its self-inferred `null[]` and every niche seed in the null-rep table stayed empty. 40 cells, and it is the three NICHES only: `(i32 | null)[][]` and `(S | null)[][]` already ran. **72 of 1,710 cells moved, all `loud emit reject` → `runs`, 0 backward, 0 same-class MESSAGE moves, 0 `runs`→`runs` value moves.** The 9,450-cell D52 grid moves **196 more cells to `runs`, 0 backward**, and keeps its silent population at 0; the 3,144-cell D75/D81/D82 grid moves **0** cells and 0 messages, so the change is inert where it is not the answer. **Every number here is the RE-MEASUREMENT on merged master `e67347aa`** — all five ablation compilers rebuilt on that base, not carried over from `7b600b57`; #1960 moves none of these 1,710 cells, and stripping all three patches out of the merged tree reproduces `e67347aa` BYTE-IDENTICALLY, which is what says the three are the whole compiler delta) |
| D123 D124 | check-clean invalid wasm | **runs — CLOSED 2026-08-27** (below; TWO roots and THREE edits, and an ABLATION says so where the resemblance could not — both rows are "one map layout, two mv slots", and their moved sets are disjoint on BOTH grids. D124's peel moves 49 of the 1,114 D112 cells and 0 of the 2,850 D88 cells; D123's pair moves 56 D88 cells and 0 D112 cells; pairwise intersection 0 each way and the union set-identical to the branch. **The ablation baseline is PROVEN rather than assumed**: stripping all three candidates out of the branch reproduces merged master `89d01c97` byte-for-byte at 1,452,441 bytes, and every number here is re-measured on that base with all five ablation compilers rebuilt on it — 0 cells differ from the pre-merge measurement, so #1962 moves none of this population. D124 is the rule already written in `nulRefMapValInnerOf`'s own header — a niche-nullable value shares its vals rep "and the heap dedup" with the non-null twin, and the mint honoured the first half while `repMapValSlotsTwin` keyed on an arena canon id that a `TyNullable` cannot share. **D123's TITLE AND REPRO ARE RE-FILED**: the filed mechanism (a missing `TyMap` rung in `shapeNominalOfTy`) explains none of its 100 cells — the mint never reaches a nominal question, `armTy=58 vrow=-1` — and the row's own witness turned out to be in the OTHER half of its population, now D139. What D123 is: `repMapValSlotsTwin`'s kind-1 arm asked D34's arm-identity PROXY for a question `rlSlotsLayoutTwin` answers directly one branch down, and then the value-row columns had to follow the merge through `mvCanonRepOf`. Comparator alone 8 cells, value-row read alone 0 (and 0 corpus bytes), together 56 — a COMPOSITION. The PAIRING axis is what sized the second rung: each cell passed alone and two in one file did not. 0 backward and 0 to a silent class on either grid; the 9,450-cell D52 and 3,144-cell D75/D81/D82 grids each move 0 and stay at 0 silent) |
| D139 | check-clean invalid wasm | **runs — CLOSED 2026-08-27** (below; ONE root, ONE caller. The channel diagnosis is CONFIRMED and the row's guess about the fix is REFUTED: the deciding annotation is a context an existing carrier already delivers — D81's `synthDstPinAnns` — and that pass walked `fnStmts` only, so a MODULE-scope binding never reached it. Probed at the mint, the module-scope program and its running function-scope sibling intern the SAME two mv slots over the SAME two ref-list rows and emit byte-identical type sections; the one column that differs is `letMapShapeOf`'s input, `letType=37` against `letType=-1`. The two heaps stay two — merging them is still wrong and `rlSlotsLayoutTwin` still declines. **Its own 36-cell binding-storage-class grid moves 3 (1 silent → runs, 2 loud → runs), 0 backward**; the D88/D100 and D112 grids move **0**, which is the finding rather than a null result — every cell of both builds the map as a function LOCAL, so neither could ever see this row. D52 (9,450), D75/D81/D82 (3,144), D111/D117 (1,710) and D131 (1,732) all re-graded: 0 moved, 0 backward, 0 silent. **The ablation base is PROVEN**: stripping the change out of the branch reproduces `54780e0b` byte-for-byte at 1,452,568 bytes. THREE MORE CANDIDATES WERE BUILT AND MEASURED AND ARE NOT IN THE COMMIT — see D156) |
| D155 | check-clean invalid wasm | **runs — CLOSED 2026-08-27** (below; ONE root, and the channel is D139's with the destination one SCOPE out rather than one hop. `mkm`'s result is un-annotated, so `dstPinRetDest` never runs and the four legs find nothing inside `mkm`: probed, `DPA let=18 name=c ret=-1 n=0` — not a WRONG destination, NO destination. The fix is one rung (`dstPinCalleeRetLet`: an ordinary call to an UN-ANNOTATED callee is transparent to the binding it hands back) plus `dstPinCallerDests`, the same `dstPinScan` over every OTHER function body and the module, gated on the binding being its own function's tail value — a DECLARED result answers -1 and is not a hop. **Its own 36-cell grid moves 3, all forward (1 silent→runs, 2 loud→runs), 0 backward**, plus 1 same-class MESSAGE move that is D163 showing through. **All six earlier grids re-graded at 0**: D52 (9,450), D75/D81/D82 (3,144), D88/D100 (2,850), D111/D117 (1,710), D131 (1,732), D112 (1,114). **The ablation base is PROVEN**: stripping all three candidates reproduces `1559d80c` byte-for-byte at 1,452,766. TWO MORE CANDIDATES (C1, C2) WERE BUILT AND MEASURED AND ARE NOT IN THE COMMIT — see D157: together they make that row's pin fire with the right name and still move 0 cells) |
| D156 D157 D158 D163 | check-clean invalid wasm | **NEW 2026-08-27** — D139's residue, split by MEASUREMENT rather than by resemblance: its filing lumped 44 D88 cells and 12 D112 cells under one row and the fix moved none of them. **D156 a NESTED arm-valued map — HALF-CLOSED 2026-08-27, its UNCONTESTED half (no declared layout twin) is `runs` and its contested half is D171**; D157 (the SPECIMEN) an element-preserving LIST conduit between the binding and its destination — RE-FILED with TWO roots, and "std" was the generator's spelling rather than the axis (a hand-written `rv<T>(xs: T[]): T[]` fails identically); **D158 the deciding annotation at the READ site — OPEN, ABLATED away from D156 as a second root, and the axis it needs now has a grid of its own (`scripts/silent-sweep/d156/`, 1,188 cells)**; **D163** the second root under D157 and the whole of 4 more cells — a LIST LITERAL keys its element row off the CHECKER's structural record, so an exact layout twin claims it through the struct table while the element expression's committed rep is the arm's |
| D171 D172 D173 | check-clean invalid wasm | **NEW 2026-08-27** — filed out of D156's ablation, and D156's own prescribed ORDER ("close the kind-6 twin first, then land the peel") is **REFUTED** by it: the arm/twin conflation the twin question would remove is LOAD-BEARING for every chain the pin cannot complete, so removing it first moves cells BACKWARD. Three rungs, three compilers, each measured alone. D171 the CONTESTED half of the peel (a half-pinned chain is worse than an un-pinned one); D172 an mv slot minted AFTER `mAssignTypeIndices`, so `mvMapTypeIdx` stays 0 and the map's `struct.new` names heap type 0; D173 the ref-list ELEMENT key conflating a union ARM with its declared layout twin one container out |
| D131 | ~~check-clean invalid wasm~~ **CLOSED 2026-08-27** | **runs — CLOSED 2026-08-27** (below; TWO roots, and the ablation says so — 120 cells and 240 cells on one 1,732-cell confirmation grid, pairwise intersection **0**, union SET-IDENTICAL to the full branch's 360, and every one of the 360 moves to `runs`. **The axis the row's four controls did NOT separate is the RECEIVER's storage class**: a PARAM, a module GLOBAL and a CALL result as the receiver of the same field read all RUN on master, and only a LOCAL does not — `exprNullableStruct`'s Member arm already classifies a code-15 read as the `(ref null $S)` it is, but resolves the receiver through `structIndexOfExpr`, whose Ident arm reads `declaredStructIndex`, a table `buildLocals` fills long after the GLOBAL return pass. Root two is the row's own SECOND sentence and it is receiver-BLIND: the RETURN is a kind-9 use site and the only one that never grew the `ref.as_non_null` a field access, a call ARGUMENT, an annotated `let` initializer and a nested-struct field STORE all emit — its control has no field read at all (`function pick(p: Circle | null, d: Circle): Circle { if p != null { return p } return d }` is check-clean invalid wasm on master). The whole 24-cell D111/D117 residue closes, under root ONE alone. D52's 9,450 cells and D87's 3,144 move **0**; corpus 2,312 files, **2** differ and both are the fixtures this change adds) |

| D181 | ~~check-clean invalid wasm~~ **CLOSED 2026-08-27** | **runs — CLOSED 2026-08-27** (below; the census's LARGEST single rescue family — 2,254 silent coordinates whose only one-step rescue is `claim=0`, all at `cont=list_of_map` — and **the row's own title is refuted**: the claimant COUNT is not the ingredient, an ARRAY-OF-MAP ALIAS BODY is, and the alias must be USED at a binding nobody READS for the failure to be silent rather than loud. ONE root, PATTERN ONE (the complement was already written): `singleAliasMemberTyIx`'s `TyArray` arm had a leaf test for a `TyPrim` and one for a declared struct and none for a MAP, so `collectU` minted the alias a one-variant union ROW and `isUName` claimed every alias-annotated cell for the `{tag, anyref}` box while the initializer lowered a list wrapper. The heap probe says no key and no channel were needed — the cell took the union box and the value the i32-list catch-all, and NEITHER was the list-of-map wrapper, so there was no pair of legitimate heaps to keep apart. A new 1,200-cell grid crosses `claim` with `annpat`, the axis the census holds constant across the whole family (`scripts/silent-sweep/d181/`): **592 move, all `check-clean invalid wasm` → `runs`, 0 backward, both loud columns unchanged**, silent 658 → 66, and the alias axis becomes INERT — 0 of 800 `claim>0`-vs-`claim=0` twin pairs differ afterwards, in message as well as class, against 592 before. A second candidate (the nominal render for a declared-struct map value) moves **0 cells on that grid** and is load-bearing on the 1,088-cell alias-vs-inline twin table, where the claim alone is +446 / **−3** and the pair is +447 / **0**; it is filed as D187. **The whole 250,238-cell census re-graded on both legs of merged master `e04b1567`: silent 15,183 → 10,701, all 4,482 moved cells `check-clean invalid wasm` → `runs`, 0 backward, both loud columns identical to the cell in every block — and all 2,254 cells of the `claim` family close, as do all 1,430 of `claim,cont`.**) |
| D187 D188 D189 | — | **NEW 2026-08-27** — filed out of D181's ablation and its census re-grade. **D187** a REFUTATION PIN: the array-of-map alias must render NOMINALLY, and the candidate it refuses (claim the map leaf, leave the renderer alone) was BUILT — it moves 0 cells on the 1,200-cell grid, and dropping it turns 3 twin-table cells from `runs` into a loud emit reject. **D188** the FOURTH array-spine leaf kind, an inline object shape, LOUD in all four positions where the direct spelling runs and at parity between master and the branch — with no silent form at all, because the assignability check refuses the empty literal before any emitter sees it. **D189** the `claim` axis firing FOR REAL — a second binding of the same list-of-map layout over a union arm with a declared twin, no alias anywhere — filed live off the `1e81b0f3` measurement and CLOSED BY #1969 before this branch could merge, so it ships as the REFUTATION PIN both fixes must hold |

**THE LARGEST REMAINING FAMILY WAS NOT IN THIS DOCUMENT — AND IT IS NOW CLOSED. SILENT
TOTAL 23 → 6.** 17 of the 23 were one unfiled shape, and the note that filed it named it
wrongly: it is NOT a nullable closure. `(i32) => i32 | null` binds the `|` INTO THE RETURN,
so every one of those cells carried a function RETURNING `i32 | null` — the parenthesised
nullable closure `((i32) => i32) | null` narrows and calls correctly at all seven positions
and always did (see §4d, whose 54-cell "probe error" is the loud half of the same spelling).

The real defect was rep invariance at a function SLOT. `v is (i32) => i32` over a
`v: (i32) => (i32 | null)` was gated on `assignable(tested, receiver)`, which accepts by
return covariance; the THEN branch then bound `v` at the unboxed-result type while the value
repped boxed, and the call emitted a `call_indirect` whose `(ref $box)` result met `print`'s
`i32` parameter. A closure carries no runtime type tag, so the narrow could never have been
true in the first place. `fnSlotAssignable` now enforces the invariance its own header had
stated since the numeric pair (`() => i32` must not reach a `() => i64` slot), and the same
rung closed three ASSIGNMENT-side twins that were `vl check`-clean `indirect call type
mismatch` traps: a named `(i32) => i32` into a `(i32) => (i32 | null)` parameter, the
`string` / `string | null` pair, and `(i32) => K0` into `(i32) => string`.

Measured before/after on the same 322 closure cells, same harness: silent 17 → 0, `correct`
unchanged at 43. The surviving 6 are D6 (4 cells, numeric-litunion map value at `mapget`)
and D7's family (2). **D7 IS NOW CLOSED TOO — SILENT TOTAL 6 → 4**, re-measured on the same
9,126 + 219 cells with the grader re-validated first: main grid `correct` 6,897 /
invalid_wasm 4, order grid 0 silent, and the 4 are exactly D6's `rep=numlit pos=mapget`
cells (c08730-c08733). D7's own two cells (c08570 / c08571) grade `correct` with the
evaluation-count oracle at 1. Pins: `tests/cases/closures/error-is-functype-slot-rep-reject.vl`,
`error-fn-slot-rep-differs-reject.vl`, and — for the shape the cells were aimed at —
`nullable-closure-is-narrow-positions.vl`.

## SILENT TOTAL 6 → 0 (2026-08-25, D7 and D6 closed)

**THE SWEEP IS AT ZERO.** Every run below is the same 9,126 cells and the same harness; the
grader was re-validated against the final compiler first (`sabotage.py` → 12 wrong_value /
8 wrong_evalcount / 6 trap / 4 correct, exactly as published).

| | `c31e9fae` | D6 alone | merged (D7 #1924 + D6) | + D14 |
|---|---|---|---|---|
| correct | 6,895 | 6,907 | **6,909** | **7,083** |
| check-clean invalid wasm | 6 | 2 | **0** | **0** |
| loud check reject | 1,199 | 1,199 | 1,199 | 1,199 |
| loud emit reject | 1,026 | 1,018 | **1,018** | **844** |
| **SILENT TOTAL** | **6** | **2** | **0** | **0** |

The `+ D14` column is a real re-run of the same 9,126 cells on the closing branch, with its
own baseline re-run on the same tree (which reproduced the `merged` column exactly). Cell for
cell, **174 cells moved, every one `loud_emit_reject → correct`, all of them `list_f32`** —
see D14 below.

Cell-by-cell against `c31e9fae`, **14 cells moved and every one of them improved** — 6
`invalid_wasm → correct` and 8 `loud_emit_reject → correct`. Nothing moved the other way,
in either change:

| cells | rep · position · construct | was | now |
|---|---|---|---|
| `c08570` `c08571` | `string` · `elem_place` · `??` | invalid wasm | correct (D7) |
| `c08730`–`c08733` | `numlit` · `mapget` · `!= null` / `== null`-else | invalid wasm | correct (D6) |
| `c08734` `c08735` `c08738` `c08739` | `numlit` · `mapget` · `is` / `??` | loud emit reject | correct (D6) |
| `c02568` `c02569` `c02572` `c02573` | `numlit` · `mapval` · `is` / `??` | loud emit reject | correct (D6) |

The two changes are disjoint in both the cells they move and the files they touch (D7 is
`wasmEmit.vl`'s list-index `??`; D6 is `emit_classify.vl` / `emit_collect.vl`'s map read),
and the merged run is a real re-run on the rebased tree rather than an addition of two
deltas.

**A WARNING ABOUT MEASURING THE BASELINE — IT COST TWO WRONG SWEEPS IN ONE SESSION.** The
host cached a compiled seed as `build/vl-compiler.wasm.<hash>.cwasm` NEXT TO the seed (it now
lives in the seed cache, `vl seed --cache-dir`), and
**a SYMLINKED seed is not re-keyed when you retarget the link**: point the symlink at a
different seed and the run silently reuses the cached module for the previous target.
Proven both ways — with the symlink moved to the OLD seed and the NEW seed's `.cwasm` still
present the sweep behaved as the new compiler; `rm` the `.cwasm` files and the identical
setup behaved as the old one.

**THE PRECONDITION IS THE SYMLINK, and the original wording here omitted it — re-measured
2026-08-25 because an unconditional claim would make every `cp`-based A/B look untrustworthy.**
Overwriting a real FILE re-keys correctly, both at an arbitrary path and at
`build/vl-compiler.wasm` itself: `cp <old-seed> build/vl-compiler.wasm` then re-running the
D6 repro reproduces the defect, and copying the fixed seed back makes it pass again, with no
`rm` of any `.cwasm`. Retargeting a SYMLINK over the same two seeds keeps answering as the
first target. So `cp` is safe and `ln -sfn` is not — which is worth knowing precisely,
because the safe method is the cheaper one.

Both failures were quiet and both looked like results. The first "before" sweep reported
SILENT 2 — *no change at all* — and the first post-rebase "after" sweep reported SILENT 6,
i.e. the change had vanished. Each is a plausible number; neither is a crash. **Run each
side from a SEPARATE root with its own `build/` holding a real COPY of that seed**, and
sanity-probe one known cell (`runcell.sh` on the cell the fix targets) before spending
twenty minutes on 9,126.

**Do not re-derive this by hand.** `vl run scripts/check-filed-witnesses.vl -- <doc>` runs
every filed repro and prints which have moved; it exits non-zero when any row no longer
behaves as filed. Prose cannot be re-run — that is why eight rows sat here as live work
after they were fixed.

---

## THE SCOPE AXIS (2026-08-26) — module scope was an unmeasured storage class, and it held 38 silent cells

**The whole grid had only ever executed inside a function.** `ALIAS_POSITIONS` carried a
`global` entry, so the grid varied where a binding SITS; the reading statements were always
wrapped in `function reader() { … }` and called. Two independent rows pointed at that gap
from opposite directions — D19 (a module-scope map miss that TRAPS, where the identical seven
lines inside a function print `1` / `absent`) and D20's residual (a module-scope list-valued
map read that is loud, and loud for its NON-nullable control too). Neither is a nullability
finding; both turn on the storage class of the executing body.

`gen.py` now takes a `--scopes` axis crossed with rep × nullability × position × construct ×
runtime input. `scope=fn` emits exactly what it always did; `scope=mod` emits the same
statements at module top level, with no enclosing function and no call.

**THE PAIRED RESULT, which is the only number that answers the question.** A module-scope
grid's absolute silent count means nothing on its own, because its population is not the
function-scope one. `scripts/silent-sweep/pairscope.py` (since deleted) compared the SAME
(leg, rep, nul, pos, con, read, inp, spell) coordinate at both scopes, so exactly one thing
differs between a cell and its control:

| | `scope=fn` | `scope=mod` |
|---|---|---|
| correct | 7,219 | 6,863 |
| **SILENT** | **0** | **38** |
| loud check reject | 1,147 | 1,147 |
| loud emit reject | 184 | 502 |

8,550 paired coordinates (17,100 cells) + 780 coordinates that exist only at `scope=fn`.
**All 780 skips are `pos=param`** — a parameter needs a function to be a parameter of, the one
structurally unrepresentable combination. The skip is recorded in the manifest and printed by
the generator; nothing else in the cross product is dropped. `pos=capture` IS generated at
module scope and is a real program, but its captured binding is then a global, so it re-covers
`global`'s storage class rather than adding one.

**All 38 silent cells were the same defect**: `pos ∈ {mapget, mapval_miss}`, `inp=1` (a
MISSING key), message `wasm trap: null reference`, function-scope twin `correct` in every
case. That is D19, and the seven reps it spans are exactly the ones whose map value reps as
the shared `{tag, payload}` union box. Closed by the arm named in D19's row; the grid re-run
on the fixed compiler moves **38 cells, every one `trap → correct`, zero in the other
direction, `correct → not-correct` zero**.

**A COVERAGE HOLE THE AXIS EXPOSED, worth more than the axis's own finding.** `mapval` only
ever read a key it had just STORED, so a declared-nullable map value was never once read at a
MISSING key by this grid — D19's own coordinate was not in the population that reported 0
silent. The new `mapval_miss` position adds it (204 cells at `scope=fn`), and 31 of the 38
silent cells live there. A grid can report zero because the defect is absent or because the
coordinate is; only reading the generator tells you which.

**THE 322 THAT WENT LOUD, and why they were NOT fixed here.** 322 paired coordinates are
`correct` at function scope and `loud_emit_reject` at module scope — 164 `bare null needs a
struct-typed context` and 110 `` `is` test but no union type declared ``, concentrated in the
list family (`mapval` 158, `mapget` 56, `field` 24, `elem` 24, `ret_unann` 12). That is D20's
residual, already filed, already named down to the rung (`exprNulScalarListKind` /
`exprNullableList` / `exprNullableRefArray` carry no `mapReadMvSlot` arm for value kind 6),
and already argued as deliberately not-widened because closing it changes NON-nullable
behaviour too. This measurement raises its size from the 12 coordinates its own 2×2 saw to
322 and leaves the ruling alone. Mixing it into a silent-class fix is the exact shape of
widening that has twice turned a loud reject into a silent one in this programme.

**Grader re-validated first, against the compiler actually being measured with**, both before
and after the fix: `sabotage.py` → **12 wrong_value / 8 wrong_evalcount / 6 trap / 4
correct**, exactly as published. A zero in a silent column is worth nothing until that column
has been made to fire on demand.

    python3 scripts/silent-sweep/gen.py       <cells>            # --scopes fn,mod (default); since deleted
    bash    scripts/silent-sweep/sweep.sh     <cells> <res>      # still xargs -P4
    vl run  scripts/silent-sweep/grade.vl  -- <cells> <res> --csv scope.csv
    python3 scripts/silent-sweep/pairscope.py scope.csv   # since deleted

---

## 0. What was measured

| | |
|---|---|
| cells generated and run | **9,345** |
| result files | **9,345** (asserted `records == cells` on every run) |
| `vl` invocations per cell | 2 (`check` + `run`), plus a third (`build`) only when the run stage failed |
| concurrency | 4, never more |
| runtime inputs per cell | **2 — every cell** (a present value, and `null` or a non-matching variant) |
| evaluation-count oracle | a module-scope counter incremented in the producer, printed as the last line of **every** cell |

The producer is called exactly once by construction in every cell, so the trailing count
line is a hard oracle: any cell printing anything but `1` is a failing cell whatever its
values say.

### The outcome columns, kept strictly separate

| column | cells | / 9,345 |
|---|---|---|
| correct | 6,499 | 69.5% |
| **check-clean SILENTLY WRONG VALUE** | **2** | |
| **check-clean WRONG EVALUATION COUNT** | **4** | |
| **check-clean INVALID WASM** | **97** | |
| **TRAP (emitted program)** | **0** | |
| **COMPILER TRAP (check-clean, no diagnostic at all)** | **4** | |
| loud check reject | 1,361 | |
| loud emit reject | 1,378 | |
| hint-only rc 1 | 0 | |
| other runtime failure | 0 | |
| **SILENT TOTAL** | **107** | 1.14% |

`compiler_trap` is split out from `trap` because they are not the same event: a trap with
**no module written** is the compiler's own `array.get` going out of bounds while emitting,
which produces no diagnostic and no artefact. Merging it with a program trap would hide the
worse one. The split is measured, not guessed — the third `vl build` stage records the
output module's size.

`hint-only rc 1` is zero because on this tip `vl check` exits **0** on a file whose only
diagnostics are `[HINT]` / `[WARNING]` (measured: a `redundant type annotation` hint and an
`Unused variable` warning together still give rc 0, and `vl run` neither prints them nor
fails). The classifier keys on the presence of an `[ERROR]` line rather than on rc, so the
column exists and would fire; it simply never did.

## 1. Grid totals per axis

### By representation (all legs)

| rep | cells | correct | silent | loud check | loud emit |
|---|---|---|---|---|---|
| boolean | 567 | 534 | **1** | 10 | 22 |
| string | 601 | 545 | 2 | 32 | 22 |
| i32 | 573 | 406 | **16** | 99 | 52 |
| i64 | 573 | 406 | **16** | 99 | 52 |
| f64 | 573 | 406 | **16** | 99 | 52 |
| f32 | 567 | 398 | **16** | 101 | 52 |
| namedlit | 573 | 509 | **2** | 40 | 22 |
| inlinelit | 558 | 460 | 0 | 40 | 58 |
| numlit | 573 | 384 | **26** | 125 | 38 |
| vubox (`string \| i32`) | 320 | 268 | 0 | 26 | 26 |
| structunion | 324 | 52 | 0 | 108 | 164 |
| struct | 359 | 296 | 0 | 27 | 36 |
| list_i32 | 377 | 301 | 0 | 50 | 26 |
| list_str | 377 | 253 | 0 | 50 | 74 |
| list_f64 | 355 | 253 | 0 | 28 | 74 |
| list_i64 | 340 | 244 | 0 | 24 | 72 |
| list_f32 | 340 | 76 -> **250** | 0 | 24 | 240 -> **72** |   *(D14, closed 2026-08-25; re-measured baseline on the closing branch was 76 / 0 / 18 / 246)*
| list_ref | 365 | 218 | 0 | 53 | 94 |
| closure | 331 | 31 | 0 | 252 | 48 |
| map_str | 371 | 257 | **4** | 50 | 60 |
| map_i32 | 328 | 202 | **8** | 24 | 94 |

### By position (all legs)

| position | cells | correct | silent | loud check | loud emit |
|---|---|---|---|---|---|
| **capture** | 780 | 312 | **90** | 75 | 303 |
| const_local | 892 | 744 | 4 | 75 | 69 |
| let_local | 456 | 374 | 0 | 41 | 41 |
| param | 780 | 642 | 0 | 75 | 63 |
| ret_unann | 456 | 374 | 0 | 41 | 41 |
| ret_ann | 780 | 642 | 0 | 75 | 63 |
| global | 780 | 640 | 0 | 75 | 65 |
| field | 870 | 560 | **3** | 252 | 55 |
| elem | 822 | 663 | 0 | 80 | 79 |
| mapval | 822 | 460 | 0 | 131 | 231 |
| loopvar | 780 | 470 | 0 | 79 | 231 |
| callres | 266 | 228 | **4** | 16 | 18 |
| field_place | 204 | 140 | 0 | 25 | 39 |
| elem_place | 204 | 42 | **2** | 150 | 10 |
| mapval_place | 204 | 54 | 0 | 150 | 0 |
| mapget | 204 | 112 | **4** | 18 | 70 |
| bare | 45 | 42 | 0 | 3 | 0 |

**`capture` holds 90 of the 107 silent cells (84%) on 8.3% of the population.** That is the
single strongest signal in the sweep.

### By construct

| construct | cells | correct | silent | loud check | loud emit |
|---|---|---|---|---|---|
| nenull (`if x != null`) | 1,442 | 978 | **36** | 168 | 260 |
| eqnull_else (`if x == null … else`) | 1,386 | 932 | **32** | 168 | 254 |
| is_t (`if x is T`) | 1,848 | 1,312 | **8** | 224 | 304 |
| match_null | 630 | 340 | 0 | 178 | 112 |
| andguard (`x != null && …`) | 198 | 188 | **10** | 0 | 0 |
| while_g (`while x != null && …`) | 462 | 348 | **10** | 22 | 82 |
| coalesce (`x ?? d`) | 828 | 546 | **2** | 18 | 262 |
| printdirect | 828 | 462 | 0 | 358 | 8 |
| eqnullcmp (`x == null`) | 504 | 439 | 0 | 23 | 42 |
| optchain (`const t = x?.p`) | 132 | **0** | 0 | 110 | 22 |
| direct | 652 | 588 | **6** | 42 | 16 |
| eqcmp | 216 | 208 | 0 | 2 | 6 |
| fwd (alias declared after its user) | 45 | **12** | **3** | 30 | 0 |
| ord (alias declared before its user) | 174 | 146 | 0 | 18 | 10 |

**Every silent cell in a narrowing construct is in a `null`-COMPARISON form**
(`!= null`, `== null`-else, `&&`-guard, `while`-guard). `is` contributes 8, all of them the
numeric-litunion box, and `match` contributes none. That is the shared root of §3.

### By runtime input, and by nullability

| axis | cells | correct | silent |
|---|---|---|---|
| input 0 (present value / matching variant) | 4,709 | 3,275 | 55 |
| input 1 (`null` / other variant) | 4,636 | 3,224 | 52 |
| plain (non-nullable) | 1,835 | 1,435 | 10 |
| nullable | 7,510 | 5,064 | 97 |

Both runtime inputs carry silent cells in near-equal share, which is the argument for the
requirement: **a one-input probe of this population would have found roughly half of it,
and would not have known which half it missed.**

## 2. Ranked live defects

Ranked silent-before-loud; within silent, wrong value → wrong evaluation count → invalid
wasm → trap; within a class, flat-across-many-reps before single-rep.

---

<!-- RESERVED D981–D1000 — the clause-1/clause-2 goal session (nullret worktree).
     RESERVED D1001–D1020 — vl-b7.
     Claim a block by adding a line here BEFORE minting numbers from it. Reservations kept
     in an agent's head collided three times in one day; the file is the only shared place. -->

---

## 3. Shared-root analysis

### Root A — one floor, seven callers, four of which do not stand on it
**D3** (silent invalid wasm) and the loud `narrowed union binding is not a local or global`
family are the SAME decision site: `emitUnionBoxPush`, `compiler/wasmEmit.vl:3123`. Its
comment states the invariant it means to hold — *"a clean reject, not invalid wasm"* — and
the measurement says the invariant holds for three of the seven narrowing forms that reach
a captured box read (`is`, `match`, `??`) and fails for four (`!= null`, `== null`-else,
`&&`-guard, `while`-guard). The `null`-comparison forms narrow through a different
classifier that never consults the box path at all. **This is the highest-value grouping in
the inventory: one predicate away from turning 86 silent cells into 86 loud ones**, which is
strictly better even before anyone wires the capture.

Evidence that it is one root and not two: the loud and the silent forms are the same
program with one operator changed, on the same binding, at the same position, for the same
five reps; and the rep that is loud in ALL seven forms (`(string | i32) | null`) is exactly
the rep whose narrowed read has no second path.

### Root B — the map-view for-in lowering reads its receiver twice
**D2** (double evaluation) and **D5** (narrowed nullable map → invalid wasm) are the same
lowering. D2 shows the receiver expression is emitted twice; D5 shows that when the
receiver is a RECOVERED non-null temp, the second emission does not see the recover and
pushes the nullable wrapper. A single-emission receiver temp closes both. Both are specific
to `.keys()` / `.values()`: `.size`, index get, `.slice`, `.map`, `.filter` and a plain
list `for-in` are all correct at one evaluation (measured), so the shared site is the view
iterable, not for-in generally.

This grouping is the one to be most careful about, because the two rows have **no message
in common** — one has no message at all. They were grouped by the receiver-shape axis, not
by text.

### Root C — the forward reference, four consumers
**D1**'s four symptoms — a boolean printing `1`, a litunion printing its atom id, invalid
wasm, and `Type Ch1 is never` — are one unresolved field type read by four different
consumers (the print classifier, the atom widener, the emitter's field rep, the
never-folding check). The tell that it is one root is that swapping two declaration lines
fixes all four, and that the reps whose print is the DEFAULT classification are unaffected.

The `cannot assign {f: i32?} to 'w' of type {f: i32?}` message — a type reported as not
assignable to a type rendered identically — is the fifth consumer, the assignability check,
reached when the forward alias also carries `| null`. It is **158 cells**, and every one of
them is at (alias spelling, struct-field position), which is precisely the forward-declaration
axis: independent confirmation that Root C and this message are one site.

### Root D — "bare null needs a struct-typed context" is a GENERIC FALLTHROUGH and must not be used to group
192 cells carry that message across at least **three unrelated axes**: the capture storage
class (D9), the map-index-read nullable (D10), and a nullable-niche map VALUE type. They are
grouped here as three separate rows on purpose.

**BOTH DIRECTIONS OF THIS WARNING WERE RE-MEASURED WHILE CLOSING D9, AND ONE OF THE TWO
EXAMPLES ON THIS LINE WAS WRONG.**

* The one-axis-many-messages direction HOLDS and is now exact, not anecdotal: D9's single
  decision site (`emitNulIsNullTest`'s niche disjunction returning 0) reports `bare null
  needs a struct-typed context` from the `==`/`!=`/`while` callers, 96 cells, and `` `is`
  test but no union type declared`` from the `is`/`match` caller, 48 cells. One site, two
  messages, one fix, verified by an in-compiler probe at the site rather than by the text.
* **The example this paragraph used for it did NOT reproduce.** `S[] | null` at a capture
  does not report `ref valtype with no interned shape`: `exprNullableRefArray` already
  carried the capture arm, and that rep was CLEAN at the capture position before D9's fix as
  well as after. The claim was inherited, not re-run.
* The many-axes-one-message direction also holds and grew a live case: D20's `loopvar` leg
  carries D9's exact message from a DIFFERENT site (`forInElemKind`'s missing nullable arms).
  D9's fix moved 144 cells and 0 of them at `loopvar`, which is the cheapest possible proof
  that the two are not one root.

Message identity and root identity are independent in this compiler, in both directions —
and so is INHERITED evidence for either. Re-run the example before quoting it.

### Root E — the map-index read's implicit `T?` has no rep for the numeric reps
**[BOTH CLOSED — D10 by #1901/#1903/#1904, D6 on 2026-08-25.]**
**D6** (invalid wasm, numeric litunion) and **D10** (loud, `i32`/`i64`/`f64`/`f32`) are one
site with two severities. The evidence is the shared control: declaring the map's value type
as `T | null` fixes both, and `??`/`.values()` on the same map are correct in both. So the
defect is not the numeric rep and not the narrowing — it is that the type the index read
SYNTHESISES is not the type `T | null` interns to.

**THE GROUPING WAS RIGHT AND THE SAME RUNG CLOSED BOTH, one release apart, which is the
useful part of the record.** D10's fix (`emitMapGetScalarBox`) made the read's box
conditional on the probe; it then EXCLUDED the numeric litunion from its own predicate, on a
claim that a nullable numeric litunion rides the `-1` sentinel. It does not — the `-1` niche
is the STRING litunion's, whose rep is an interned atom ID with every negative spare, while a
numeric litunion reps as THE NUMBER and `1 | 2 | null` is the value-union box. Admitting the
family at the base scalar's atom is the whole of rung 1 of D6's fix. **The exclusion that
survives a fix is the part of it worth re-reading**: this one was written into three headers
and one corpus fixture, all four of which asserted the false half.

### Not shared, though it looks it
`f32[] | null` (D14) is NOT part of Root A or D despite also being a nullable niche: its
failure is in the typed-IR read path (`exprF32Array`, audit R2) and it failed at every
position including the ones where the other niches are clean. Filed separately — and
**CLOSED 2026-08-25** on its own, without touching either root, which is the separation
confirmed rather than merely asserted.

## 4. NOT A DEFECT

Everything in this section was probed on this tip and behaves correctly, is a documented
deliberate decline, or was **my own probe error**. It is here so no agent is spent on it.

### 4a. The orchestrator's stale list — every item confirmed WORKING

| shape | probe | result |
|---|---|---|
| a value-union box as a for-in LOOP VAR, narrowed by `is` | `for v in xs { if v is string … }` over `(string \| i32)[]` | `aa` / `7` — correct |
| `1 \| 2 \| null` with `if p != null` | `type N3 = 1 \| 2` ; param `N3 \| null` | `1` / `2` / `N` — correct |
| `.map`/`.filter` over `i32[] \| null`, and `boolean \| null` / `f64 \| null` reads | narrowed then `.map`, `.filter` | `2/2/true/1.25` and four `N` — correct |
| a litunion ATOM captured by a nested function, no narrowing | `type K4 = "p" \| "q"` ; capture `k` ; `print(k)` | `p` / `q` — correct |
| `let` + null initialiser + later `p = null` | `let p: string \| null = null` … `p = "aa"` … `p = null` | `true`/`aa`/`true` — correct |
| `mapkeys` over `boolean \| null` and `i32 \| null` map values | `for k in m.keys()` | `k`/`j`/`a` — correct |
| map-value reads with `is` and `!= null` | `{[string]: K \| null}` | `p`/`p` — correct **for this value rep**; see D10 for the numeric value rep, which is the live half |
| `exprIsF32` / `exprIsBool` member-union reads | `{a: f32, b: boolean}` reads | `true`/`true` — correct |

### 4b. Audit row R1 no longer reproduces
`per-rep-ladder-audit.md` R1 is filed as *"a DECLARED alias over a nullable niche … check-clean
INVALID WASM"* with this reaching program:

    type B = boolean | null
    const xs: B[] = [true, null]
    const a = xs[0]
    if a == null { print("N") } else { print(a) }

On this tip it prints `true` — **rc 0, correct, identical to the inline control**. The
alias-vs-inline axis was then measured properly (Leg E, 2,916 cells, 15 reps × 2 spellings ×
9 positions × 5 constructs × 2 inputs): the alias spelling has the **same** silent cell set
as inline (invalid wasm 4 vs 4 per numeric rep, 6 vs 6 for the numeric litunion) and **zero**
silent cells the inline spelling does not also have. What remains of R1 is LOUD: the alias
spelling loses 40–58 cells per construct to check rejects the inline spelling accepts, and
its most striking spelling is the forward-declaration case now filed as D1. **R1 as filed —
a silent alias/inline divergence — is closed; do not brief it.**

### 4c. Deliberate declines, confirmed by reading the message
* `print` of an un-narrowed nullable REF or numeric box — `print of {w: i32}? is type-valid
  but not yet supported by codegen — print the elements/fields individually`, and
  `print of a union value (i32?) … narrow it first`. Documented, helpful, and correct.
  470 cells of the sweep's loud check rejects are this.
* `print` of `string | null`, `boolean | null`, `K | null` **does** work and prints `null` —
  consistent with audit C4, and not to be confused with the above.
* `match` over a literal union — `match over a union with literal members is not supported —
  compare them with '==' in an if-chain`. 90 cells. Deliberate, names the fix.
* `?.length` / `?.size` on a nullable list/string/map — declines because `?.` reaches struct
  fields only. The message's "non-object" wording is filed under D12; the decline is not a
  defect.
* An i32-keyed Map/Set outside its supported positions — `emitProgram: an i32-keyed Map/Set
  is supported as a binding / parameter / return / '| null' / an ARRAY element`. A floor that
  names its own domain. (Its gap is the capture storage class, filed as D4.)

### 4d. MY OWN PROBE ERRORS — 136 cells of the sweep, excluded from every defect count
* **A nullable CLOSURE alias needs parentheses and my generator omitted them.**
  `type A = (i32) => i32 | null` parses as *a function returning `i32 | null`*, so 54 cells
  reported `return type mismatch: expected (i32) -> i32?, got null` and
  `cannot compare (i32) -> i32? with null`. The parenthesised form
  `type F = ((i32) => i32) | null` is **correct** (`print(src() == null)` → `true`;
  `if f != null { print(f(3)) }` → `4`). Had I filed the 54 cells I would have filed the
  parser's correct behaviour as a defect.
  **CORRECTION — the same probe error also hid 17 REAL silent cells, and they are now
  CLOSED.** The 54 cells above are the ones the unparenthesised spelling made LOUD. The
  residue — `read=call`, `con=is_t`, all seven positions, both the inline and the alias
  spelling — reached `vl check` rc 0 and a module that does not validate
  (`type mismatch: expected i32, found (ref $type)`), so it was never among the 136 and
  never in a defect count either. The mechanism is not the parse: `v is (i32) => i32` over
  a `v: (i32) => (i32 | null)` was gated on `assignable(tested, receiver)`, which accepts by
  RETURN COVARIANCE, so the THEN branch bound `v` at the unboxed-result type while the value
  repped boxed. A closure carries no runtime type tag, so the narrow could never have been
  true. `fnSlotAssignable` now enforces the rep invariance its own header already stated,
  all 17 cells grade `loud_check_reject`, and the `correct` column over the 322 closure
  cells is unchanged at 43. Pinned by
  `tests/cases/closures/error-is-functype-slot-rep-reject.vl` and — for the shape those
  cells were AIMED at, which works at every one of the seven positions —
  `tests/cases/closures/nullable-closure-is-narrow-positions.vl`.

  The lesson survives with its sign flipped: a probe-error SPELLING is not automatically a
  probe-error CELL. The 54 loud cells were the parser being right; the 17 silent ones were
  a real defect standing behind it, and excluding the family wholesale on the spelling is
  what kept them unfiled.
* **A nested `is Cat` inside `is Cat`.** My plain-leg `is_t` construct wrapped a read that
  was itself an `is` chain, making the inner else arm unreachable and correctly typed `Cat`;
  82 cells reported `no field 'd' on {c: i32}`. That is the checker being right.
* **A union rep's second value legitimately fails the `is` arm.** My first grader expected
  the read output where the else arm was correct, producing 10 false `wrong_value` cells for
  `vubox`. Fixed by recording, per rep, which value indices satisfy the `is` base; the
  count went to 0 and the four real silent columns were unaffected.
* Type declarations inside a function body are not statements
  (`emitProgram: unsupported statement in body`) — a probe error, not a defect.
* `.entries()` does not exist on a map (`unknown property 'entries'`) — a probe error.

### 4e. Cosmetic, recorded without a slice
A `T | null` map VALUE type read by index renders as `T??` in diagnostics
(`print of a union value (i32??) …`) rather than collapsing to `T?`. One `!= null` narrows it
correctly and the value is right, so this is a rendering/idempotence nit, not a behaviour
defect. 90 cells show the doubled render.

## 5. Grader discipline — what was proven, and how

### Sabotage, with the counts predicted before the run
30 cells were injected whose outcome is known by construction. The prediction was stated
before running and every leg hit exactly:

| injected | predicted | measured |
|---|---|---|
| programs printing a value the manifest does not expect | 12 `wrong_value` | **12** |
| programs whose callee runs twice, value lines still correct | 8 `wrong_evalcount` | **8** |
| programs with a list index out of bounds | 6 `trap` | **6** |
| clean controls that must not move | 4 `correct` | **4** |

So the two columns that read ZERO on the live population — `wrong_value` outside D1, and
`trap` — are zero because the population is clean there, not because the column is dead.

**Extended for the scope axis (2026-08-26).** The grader had never been shown to fire on a
program whose reading statements sit at module top level in the shape `--scopes mod` builds,
so 8 further cells make every column fire again there: 3 `wrong_value`, 2 `wrong_evalcount`,
2 `trap`, 1 `correct`. Predicted before the run and measured exactly — **15 / 10 / 8 / 5**
over 38 cells. `sabotage.py --legacy` still emits only the original 30 and still reports
**12 / 8 / 6 / 4**, so the published counts remain directly checkable. The module-scope
`correct` control and one of its `wrong_value` cells are the SAME PROGRAM under different
manifests, which is what proves the grader reads the expectation rather than the output.

### The fourth silent column was proven against an independent validator
`invalid_wasm` fires 97 times on the live population, and one instance was checked outside
the harness:

    vl build … -o c00254.wasm
      -> "not a valid WebAssembly module — it was written, but it cannot instantiate
          (this is a compiler emit bug)"
    wasm-tools validate --features all c00254.wasm
      -> "error: func 6 failed to validate … type mismatch: expected i32, found (ref $type)"

`compiler_trap` fires 4 times and was separated from `trap` by a measurement, not a guess:
the third `vl build` stage records whether a module was written (0 bytes → the compiler
trapped; >0 bytes → the program trapped).

That separation is the only reason D4 exists as an entry, and it was later re-proved LIVE
rather than merely reachable: on a 608-cell grid built for the class, a deliberate
out-of-bounds arena read injected into `checkFuncDeclNode` and gated on a function NAME
appearing in exactly 44 of those cells moved **44 cells** into `compiler_trap` and **0** into
`program_trap` or `invalid_wasm` (predicted 44 before the run), and the grid returned to its
pre-sabotage classification on all 608 cells after restoring the compiler from a saved,
`md5sum -c`-verified artefact.

### The WITNESS CHECKER's vocabulary was proven the same way (2026-08-26)
`check-filed-witnesses.py` grades this document's own rows, and it had one column doing two
jobs: a module the engine REFUSES and a module the engine LOADS whose PROGRAM then traps both
graded `silent_invalid_wasm`. That is not a naming nit — it sends the reader to the emitter
when the miscompile is in what the emitted code DOES, and D19 sat behind it for a day with a
status line worded to grade as filed while its prose said the truth.

The split now uses the same marker vocabulary `grade.vl` separates its `invalid_wasm` and
`trap` columns with, and `--self-test` makes it fire on demand — three specimens whose outcome
is known by construction, predicted in source ahead of the run:

    vl run scripts/check-filed-witnesses.vl -- --self-test
      want runs        got runs        ok
      want check_reject got check_reject ok
      want trap_loads  got trap_loads  ok

The third specimen (`print(xs.length)` then `print(xs[9])`) is the proof the state is a real
distinction rather than a rename: it emits a VALID module that prints `2` and then traps, and
the pre-change classifier routed it `silent_invalid_wasm`. **Re-grading all 24 rows under the
sharper classifier found no other row hiding behind the conflation** — D22, D23 and D24 stay
`silent_invalid_wasm`, which is now measured rather than assumed.

### Structural guarantees
* **One result file per cell.** `runcell.sh` writes `<cell>.res` and never appends to a
  shared file, so nothing can tear under `-P4`.
* **`records == cells` asserted on every run** — printed by `grade.vl` as
  `cells=9126 result_files=9126 MATCH=OK` and `cells=219 result_files=219 MATCH=OK`.
* **Graded on the run value, never the build verdict.** D1's boolean cell is check-clean,
  run-clean, rc 0 — a build-verdict grader scores it a pass. It is the top row here.
* **Not a dead grader.** The 9,345 cells spread over 6 outcome columns with 21 distinct
  representations contributing and 17 positions contributing; the largest single column is
  69.5%, not 100%.
* **Harness-suspicion rule.** Any (position, construct) pair failing identically across ALL
  reps and both inputs was read by hand before being filed. That rule is what caught all
  five items in §4d — the `optchain` construct's 0-of-132 and the closure-alias 54 both
  tripped it.

---

## 6. Coverage gaps — axes not built, and why

Stated plainly rather than reported as a silent zero.

* **MODULE-SCOPE EXECUTION — was the largest of these, and is now BUILT** (2026-08-26, see
  "THE SCOPE AXIS"). Every cell used to run inside `function reader()`; the `global` position
  varied where the BINDING sat and never where the READ executed. Crossing it found 38 silent
  cells against a function-scope 0 on the same coordinates. The only combination still not
  covered is `pos=param` (780 coordinates), which has no module-scope spelling at all.
* **A MAP READ AT A MISSING KEY over a DECLARED-nullable value type — was not in the
  population, and is now** (`mapval_miss`). `mapval` only ever read a key it had just stored,
  so D19's own coordinate was absent from the grid that reported 0 silent; 31 of the 38 cells
  above live at the new position. **Read the generator before quoting a zero**: a coordinate
  that is not generated and a defect that is not present produce the same number.
* **Sets** (string-key and i32-key) — not built. The rep vocabulary in the audit lists them
  as reps a ladder must answer for, and the i32-keyed map defect (D4) suggests the i32-keyed
  SET is worth the same probe. No syntax for a set literal was located in the time budget.
* **Newtypes / brands** (`type EntityId = new i32`) — not built. Given D1, the interaction
  worth measuring is a `new` alias declared AFTER its user.
* **Nested arrays** (`i32[][]`) — not built beyond audit R7's existing note.
* **Generics / monomorphised positions** — not built. Audit R8 (`monoArgTyName` has no
  `nulmap` arm) has a reaching program already and was not re-derived here.
* **`flat` records** — not built.
* **A nullable CLOSURE as an ALIAS inside the generated grid** — generated with a parse
  error (§4d) and therefore NOT measured by the grid. It was measured by hand instead
  (correct), so the gap is in the grid's coverage, not in the finding.
* **Multi-module / import positions** — every cell is a single file.
* **`-O` / `wasm-opt` output** — every cell was graded on the unoptimised module. A silent
  defect that only appears after `wasm-opt` would not be visible here.
* **Struct-field ASSIGNMENT** as a position (`w.f = src()`) — only field *construction* and
  field *read* were built. D8's field leg shows assignment is a distinct axis with its own
  behaviour, so this is a real gap.
* **Deeper capture chains** — two levels were probed by hand (invalid wasm, consistent with
  D3); three or more were not.
* **Evaluation counts under `is` / `match` / place-narrowing constructs** — these mention the
  access expression more than once by construction, so their expected count is not 1 and they
  were graded for value only. A double evaluation *within* one syntactic mention of an `is`
  arm would not be caught. Given D2, this is the gap most likely to hold another
  wrong-evaluation-count cell.

## 7. Where the population disagrees with the audit's score

`per-rep-ladder-audit.md` records "check-clean SILENTLY WRONG output, reached: 0 + 26 (C4),
all closed" and states plainly that the 0 is its own scans' blind spot. This sweep is a
different population — programs by rep × position × construct × input, rather than ladders
by scan shape — and it finds **2 silently-wrong-value cells and 4 wrong-evaluation-count
cells** that no ladder scan would reach:

* D1's root is a declaration-ORDER dependency. No per-rep ladder is incomplete; the ladder is
  consulted before its table is populated. A scan for missing arms cannot see it.
* D2's root is an expression emitted twice. There is no rep, no arm and no fallthrough
  involved, and the cell is value-correct — only a side-effect counter distinguishes it.

Both are arguments for keeping the program-population sweep alongside the ladder audit
rather than in place of it.

---
