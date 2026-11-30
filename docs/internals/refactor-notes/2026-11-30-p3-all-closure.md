# P3: the all-closure measurement (2026-11-30, CENSUS)

FNREP's go/no-go reading (`soundness-architecture-review-2026-11-30.md` §5.0, P3). Every
function-typed place holds a closure and every call through a value is a `call_ref` or
`call_indirect`. A call that names a declaration stays direct. Measured on master `8fe1c97da` with
an isolated host built from `eb0cf1136`. Every seed below is a fixpoint: built again by itself, it
is byte-identical.

## The instrument

The whole change is `docs/internals/refactor-notes/2026-11-30-p3-all-closure.patch` on branch `census-p3-instrument` (a8a595557); it is not a guarded switch, so it does not merge. One constant,
`P3_ON` in `check_fn_tag_facts.vl`, turns off:

- **the check's tag commit**: `ftCommit` (check_fn_tag.vl) returns at entry, so no set is tagged
  (singletons included), and none of the commit's other writes happen (§Hidden deciders);
- **`fnTagMark`**, as a backstop;
- **mono's callee fold**: `monoDeclIsAssigned` answers true, the documented safe direction, which
  keeps the `call_ref`;
- **callback baking**: `monoSpecializableCallbackName` answers "". Instance keying is untouched.

`fnTagRedecide` and the elaboration's mint facts still run. Eight counters print through
`$VL_LATE_DEMANDS` as `p3ctr <name> <n>`.

The **control** is the same source with `P3_ON = false`. It builds to 7,065,581 bytes, the same as
the switch-on seed, which differs from it in 3 bytes.

**Validation** (the failing-control rule):

| reading | control (switch off) | switch on |
|---|---|---|
| `tests/cases` (4 `cases_wasm` shards) | 0 failed (identical to master) | 816 failed |
| counters, `fn-map-get-through-hole-param.vl` | tagMarked 10, devirtTaken 32 | 0, 0 |
| counters, a `const f = inc` / `app(dbl, 3)` control | devirtTaken 4, bakeTaken 1 | 0, 0 |
| counters, whole corpus (8,737 of 10,236 files reach codegen) | — | tagMarked 0, tagWanted 0, devirtTaken 0, bakeTaken 0 |
| `fnTagRedecide` rounds, whole corpus | — | 869 rounds in 794 files, every one tagging nothing |
| disassembly, `fn-map-get-through-hole-param.vl` | 0 `call_indirect`, 147 direct calls (the tag-compare chains) | 4 `call_indirect` through closure structs, 135 direct calls |

**`bench/algorithms/lambda-hot` is byte-identical under the switch, with no `call_ref` in either
module.** SP-037 lambda lifting (`ir_lift.vl`) makes a `const` lambda whose every use is a direct
call into a plain function, so no function value exists to call. Under the ruled design that is a
call naming a declaration, so it stays. lambda-hot therefore does not price value calls.

## Readings

### 1. `tests/cases`: 816 programs lost (control 0)

Grouped by first error, into the four buckets FNREP's steps take:

| bucket | programs | feeds |
|---|---|---|
| **sig2**: one value held or called at two or more signatures (generic as a value, members returning different types, a binding or parameter called at two argument types) | 617 | `Bundle` in R2 |
| **named lowering gaps**: `cannot yet lower` (81), mono argument or reach (39), row or shape (23) | 143 | R2's first list |
| **closure-path clause 1** (§Residue) | 26 | the residue |
| **tag-specific expectations**: check-time refusals that appear only untagged (12 are "every function a call through `f` may run must return one type", sig2 refused at check), `@emit-error` cases that now compile | 16 | expectations to re-spell |
| other internal errors (verifier rule 2 "field 0's rep differs" ×3, "pinned at another type" ×1, nested-generic alias per instance ×6, misc) | 14 | residue, unclassified |

By directory: closures 625, functions 115, generics 40, maps 9, and others.

### 2. `regress.vl`: 731 classes lose `runs`, none go silent

By outcome: 651 loud emit reject, 72 loud check reject, 8 traps. There are 0 `→ silent`, and 2
cells move loud → runs (d17997_field_closure_two, d17997_fwdlist_closure_one).

By bucket (first message, per cell): sig2 445, lowering gaps 264 (cannot-yet-lower 104, mono 97,
row/shape 63), runtime trap 8, check-time-untagged 4, IR-claim notes 8, other 2.

By originating set:

| set | cells | buckets |
|---|---|---|
| d15116 | 164 | cannot-yet-lower 96, row/shape 38, sig2 24, IR note 6 |
| d15119 | 150 | sig2 149, row 1 |
| d17101 | 96 | mono 92 (`parameter f of __fw is pinned at another type`), sig2 4 |
| d15117 | 82 | sig2 82 |
| d17104 | 52 | sig2 52 |
| d15201 | 21 | row 13, sig2 8 |
| d15221 | 20 | sig2 20 |
| d15068 | 19 | sig2 15, cannot-yet-lower 2, runtime 1, check 1 |
| d15209 | 16 | sig2 16 |
| d3204 | 14 | sig2 14 |
| d15270, d17881 | 10 each | mostly sig2 |

The 8 traps are all `indirect call type mismatch`: d15777 ×3, d17783 ×2, dord024, dord026, and
d15068_once2_index_literal.

### 3. COV-CLOS-3's function-value generator (branch `cov-clos-fngen`, `--set all`, 20,979 cells)

Both arms were run here, on `8fe1c97da`.

| verdict | master | all-closure |
|---|---|---|
| AGREE | 17,642 | 15,475 |
| emit-refused (COMPILED-BAD without a trap) | 2,213 | 3,821 |
| REFUSED | 815 | 829 |
| trap | 150 (144 indirect-call) | 836 |
| DISAGREE (silent wrong value) | 132 | **0** |
| invalid module | 27 | 18 |

**Master's 309 clause-1 cells under all-closure:**
- 121 of the 132 DISAGREE now AGREE, and 11 are emit-refused. The silent family is caused by tagging.
- All 150 traps stay: 148 still trap, 2 become emit-refused.
- Of the 27 invalid modules, 18 stay invalid and 9 become emit-refused.

**2,483 cells go from AGREE to not, and 316 cells are won.**
- By consumer: sig2 2,002 of 4,235, sig1 481 of 15,456, inert 0 of 1,288.
- By kind: hole 1,383, generic 1,100, and capture, closed and lambda 0. Only a value with no fixed
  signature loses.
- By holder × consumer: modlet 1,304 / 368, local 296 / 110, param 233 / 0, elem 71 / 0,
  copy 67 / 3, field 31 / 0.
- By outcome: **688 are new traps, all sig2** (673 `indirect call type mismatch`, 15
  `unreachable`), and 1,787 are emit refusals. In sig1 the refusals are "closure value unfixed" 272
  and generic-as-value 157.

The 688 traps are clause 1. All-closure compiles a second-signature call through a one-signature
closure without refusing it; today a tag hides that.

### 4. Cost

| reading | master | all-closure |
|---|---|---|
| seed bytes | 7,063,919 | 7,063,930 (tag-only variant) |
| self-compile L2 fuel | 110,556,676,578 | 110,561,362,084 (+0.004%) |
| collections / peak live | 26 / 1,284,857 KiB | 26 / 1,284,858 KiB |
| lambda-hot program fuel | 8,000,000,055 | 8,000,000,055 (byte-identical, see above) |

The compiler's own source has almost no tagged sets, so neither self-compile reading prices
tagging.

## Hidden deciders

A tag-only variant (`fnTagMark` a no-op, `ftCommit` otherwise running) lost 36 programs as clause
1. 20 were invalid modules (`expected i32, got (ref N)` in a maker's `return`) and 16 were runtime
signature mismatches. The reason is that `ftCommit` writes the storage decision through five
stores, and only one of them is `fnTagged`:

| store | writer in `ftCommit` | readers |
|---|---|---|
| `fnTagged` | `fnTagMark` | `fnSetRep` and everything above it |
| `fnTagRet` | `fnTagRetMark(d)` | `fnTagRetIsTagged`: emit_classify.vl `fnReturnsClosure` (the result is then not a closure, so it is an i32), check_elab_cap.vl `elabMakerOpen`, emit_mono.vl (instance naming; a maker's result instance) |
| `fnTagBind` | `fnTagBindNote(b, s)` | `fnTagBindHolds` (emit_classify.vl), `fnTagBindReadSet` (emit_mono.vl ×2) |
| `fnTagArms*` | `ftBuildArms`, `ftBuildArmsAt`, `ftBuildValueArms` | `fnTagArmsAt`: 16 reads in 4 files |
| node types | `nodeTySetGrow(resp, respTy)` | every reader of the response nodes' types |

**Attribution by measurement.** Four seeds each skipped one store on top of the tag-only variant.
- **All 20 invalid modules run when `fnTagRetMark` alone is skipped, and with no other single
  skip.** The reader is `fnTagRet`.
- The 16 runtime mismatches fail with every store skipped and in the full variant, so they are not a
  hidden decider (§Residue).

FNREP's deletion list is therefore all five writes in `ftCommit` and every reader in the table, not
`fnSetRep` alone.

## Residue: what fails under all-closure and is not storage

These programs compile under the full variant (no tag, no commit, no fold, no bake) and then run
wrong or trap. FNREP must fix them as closure-path bugs, because a `Bundle` does not touch them.

**Silent wrong values (2):**
- `closures/hole-fn-list-row-index-alias-and-generic-arg.vl`: prints `306 6`, want `310 10`.
- `closures/written-let-seeded-from-parameter-written-with-generic.vl`: prints `O true`, want
  `O 1`.

**Runtime `function signature mismatch` (23):**
- closures/assign-generic-fn-into-cell-value-in-each-position.vl
- closures/block-local-maker-of-generic-in-generic-body-at-two-types.vl
- closures/capture-cell-annotated-written-with-generic-by-shared-closure.vl
- closures/capture-cell-hole-lambda-seed-flipped-in-generic-body-at-two-types.vl
- closures/closure-call-over-instance-param-printed-at-call-width.vl
- closures/fn-map-get-through-hole-param.vl
- closures/generic-choice-in-generic-body-at-each-instance.vl
- closures/hole-fn-written-over-slot-results-agree.vl
- closures/hole-lambda-capture-in-two-encloser-instances.vl
- closures/hole-param-alias-call-delivers-lambda-at-callee-type.vl
- closures/if-of-records-of-different-results-bound-then-handed-to-const-lambda.vl
- closures/if-of-records-of-different-results-handed-inline-to-const-lambda.vl
- closures/list-of-records-of-different-results-handed-to-const-lambda.vl
- closures/written-let-handed-only-to-open-param-at-two-types.vl
- closures/written-let-initialised-with-union-parameter-generic-called-at-one-type.vl
- functions/hole-lambda-literal-two-instance-types.vl
- functions/hole-list-element-handed-on-beside-generic-listed-directly.vl
- functions/hole-list-handed-on-whole-or-through-const.vl
- functions/hole-param-list-literal-called-at-two-types.vl
- functions/set-value-converted-at-each-delivery-site.vl
- functions/set-value-converted-in-annotated-lambda-result.vl
- generics/record-of-generic-local-closure-per-instance.vl
- maps/infer-param-map-read-only.vl

**Invalid module (1):** `unions/hole-param-copy-of-annotated-null-let-returned-to-a-caller.vl`
(`call[0] expected i32, found call_indirect of type (ref 3)`).

**Elsewhere:** regress's 8 indirect-call traps, and the generator's 688 sig2 traps.

## Reading

"Tagging is an optimization" is **false** against a single-signature `Closure`. Today a tag
represents a member set that has no one signature: generic members, different results, or one
value called at two signatures. Most of the loss is that capability (617 of 816 programs, 445 of
731 regress classes, 2,002 of 2,483 generator losses), not a missing lowering.

FNREP's always-correct fallback must be `Bundle(S)`, one component per call signature in the class.
The sig2 rows above are its acceptance set. The 143 named gaps are R2's first list, and the
residue (2 silent, 24 trap or invalid, plus the generator's 688) is closure-path clause 1 that
FNREP owns whichever fallback it picks.
