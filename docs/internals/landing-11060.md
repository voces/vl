# #11060 endstate: runs-lost rows at landing

The landing input for `claude/iss11060-endstate` (coordinator, 2026-12-14): every inventory row
`check-filed-witnesses --strict` reads as filed `runs` and not running on the branch tip, split by
whether an explicit test that runs on master pins its program. Measured on tip `bf4d13596d` against
master `99f1b90c`. A row's outcome today is in its witness; every one of the 50 is a loud emit
refusal (no clause-1 outcome).

* **PINNED**: the row's `Repro:` is (exactly, or with at least 80% of its lines over 12
  characters) the program of a test (`tests/cases`, a distilled cell, a capability probe) that runs
  on master and fails on the tip. These block landing.
* **CITED**: no test is the row's program, but a test the row cites, or that names the row's id,
  runs on master and fails on the tip. That test blocks landing; the row closes with it.
* **UNPINNED**: no explicit test that runs on master fails for it. These may stay lost: the
  landing re-grade (below) rewrites their status line.

The method is N1's landing prep (normalise `//` comments, whitespace and imports; exact substring,
80% fuzzy, id reference), re-run on this tip with the row's own cited fixtures added; each candidate
test is graded by `vl run` on both seeds (`@log` output, `@emit-error` text, a probe or cell must run).

## The failing tests and their producers

These are what landing needs green. Producer: ¹ N1's first-parent bisect (merge level, then the
merge's one producing commit); ² N4's bisect on 2026-12-14 (first parent, then the merge's
second-parent chain, base checked good). The routing rule gives each to its producer's lane.

| test | producer | rows | owner |
| --- | --- | --- | --- |
| `closures/annotated-local-binding-type-stays-with-its-binding` | `09b3dc08ab` (R4b) ² | D5972 | N4 · **done (passes on the tip)** |
| `closures/generic-in-record-in-direct-only-map-called-at-two-types` | `226e9b5ef9` (R4b) ¹ | D15532 | N3 · **done (passes on the tip)** |
| `closures/annotated-lambda-pushed-into-hole-fn-list-dispatched` | `8cd592e680` (R2; merge `ceeecd7e42`) ² | D16999 | N2 · **done (passes on the tip)** |
| `closures/captured-cell-alias-called-then-delivered-at-other-type` | `8cd592e680` (R2; merge `ceeecd7e42`) ² | D3975 | N1 · **done (passes on the tip)** |
| `closures/captured-cell-alias-two-parameter-swapped-delivery` | `8cd592e680` (R2; merge `ceeecd7e42`) ² | D3975 | N1 · **done (passes on the tip)** |
| `closures/captured-cell-hole-seed-alias-called-then-delivered` | `8cd592e680` (R2; merge `ceeecd7e42`) ² | D3975 | N1 · **done (passes on the tip)** |
| `closures/hole-fn-in-unannotated-map` | `8cd592e680` (R2; merge `ceeecd7e42`) ² | D15299 | R2 |
| `closures/hole-fn-list-unbound-and-returned` | `8cd592e680` (R2; merge `ceeecd7e42`) ² | D9861 | N1 · **done (passes on the tip)** |
| `closures/list-of-hole-lambda-passed-called-twice-through-one-element` | `8cd592e680` (R2; merge `ceeecd7e42`) ² | D6603 | R5 · **done (passes on the tip)** |
| `functions/hole-fn-bound-choice-at-union-of-function-types-per-member-box` | `8cd592e680` (R2; merge `ceeecd7e42`) ² | D17864 | N1 · **done (passes on the tip)** |
| probe `map-callback-no-instance-at-element` | `8cd592e680` (R2; merge `ceeecd7e42`) ² | D17794, D17801 | N1 · **done (passes on the tip)** |
| `closures/hole-lambda-in-generic-returned-from-two-instances` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D15110, D15111 | R5 · **done (passes on the tip)** |
| `closures/list-of-hole-lambda-through-hole-param-at-two-types` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D6603 | R5 · **done (passes on the tip)** |
| `closures/written-binding-of-generics-param-copy-stored-in-closed-holder` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D15130 | N3 · **done (passes on the tip)** |
| `closures/written-let-if-expression-of-generic-and-lambda` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D4307 | R3 |
| `closures/written-let-seeded-from-parameter-written-with-generic` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D3957, D3958, D18094 | R2 |
| distilled `d15110_returned_lam` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D15110, D15111 | R5 · **done (passes on the tip)** |
| distilled `d15110_returned_lam_swap` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D15110, D15111 | R5 · **done (passes on the tip)** |
| `functions/list-of-records-set-field-through-map` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D17586, D17774, D17775, D17776, D17791, D17794, D17801 | R3 |
| `functions/list-of-records-set-field-two-call-sites-one-annotated` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D17750, D17776, D17801 | R3 |
| `generics/call-through-generic-value-owns-only-its-constraints` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D15035 | R2 |
| `generics/generic-value-return-written-to-void-generic-let-delivered` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D14785 | R4b |
| `generics/generic-value-slot-written-in-generic-body-at-two-instances` | `8cd592e680` (R2; merge `ceeecd7e42`) ¹ | D12212 | R3 |
| `closures/list-record-hole-fn-two-signatures-beside-lone-use-list` | `a5c58292c5` (R4b; the one commit merge `acfa8be87b` brings) ² | D15338, D15899 | N4 |
| `closures/record-list-of-hole-fn-returned-controls` | `a5c58292c5` (R4b; the one commit merge `acfa8be87b` brings) ² | D17750 | N4 |
| distilled `dord013` | `a5c58292c5` (R4b; the one commit merge `acfa8be87b` brings) ² | D15338, D15899 | N4 |
| probe `fresh-record-set-two-field-signatures` | `a5c58292c5` (R4b; the one commit merge `acfa8be87b` brings) ² | D17786 | N4 · **done (passes on the tip)** |
| `functions/record-set-fields-converted-at-two-signatures` | `a5c58292c5` (R4b; the one commit merge `acfa8be87b` brings) ² | D17786 | N4 · **done (passes on the tip)** |
| `functions/returned-record-fn-value-converted-at-annotated-destination` | `a5c58292c5` (R4b; the one commit merge `acfa8be87b` brings) ² | D17764 | N4 · **done (passes on the tip)** |
| `functions/returned-record-several-fields-fn-value-converted` | `a5c58292c5` (R4b; the one commit merge `acfa8be87b` brings) ² | D17777 | N4 · **done (passes on the tip)** |
| `closures/generic-fn-value-alias-return-and-forward-through-holes` | `f6b9ad5254` (R4b) ² | D5400 | R6 · **done (passes on the tip)** |
| `closures/lambda-through-hole-param-called-with-generic-at-two-types` | `f6b9ad5254` (R4b) ² | D6481 | R2 |
| `closures/uncalled-hole-fn-param-written-in-closure` | `f6b9ad5254` (R4b) ² | D17999 | R5 |
| `functions/hole-and-closed-function-handed-to-one-slot-through-a-list-runs` | `f6b9ad5254` (R4b) ² | D15484 | R5 |
| `functions/hole-fn-params-swapped-nested-generic-check-restart` | `f6b9ad5254` (R4b) ² | D15407 | R5 |
| `functions/hole-param-given-two-lambdas-calling-generic-at-two-types` | `f6b9ad5254` (R4b) ² | D6706 | R2 |
| `functions/list-or-record-join-of-generic-and-annotated-member-in-generic-fn` | `f6b9ad5254` (R4b) ² | D15658 | N3 |
| `functions/map-identity-consumed-by-hole-callback-param` | `f6b9ad5254` (R4b) ² | D17827 | R6 |
| `generics/generic-maker-bound-list-of-generic-fn-records-walked` | `f6b9ad5254` (R4b) ² | D16236, D17906 | N3 |
| probe `uncalled-hole-fn-param-written-in-closure` | `f6b9ad5254` (R4b) ² | D17999 | R5 |
| `closures/two-generics-set-as-records-of-one-map-called-at-their-types` | merge `ce1b592192` (brings R4b `226e9b5ef9`, `02ac710799`, `6a4464fdec`, R2 `f6eeffbee5`, L2 `e7a32c9c27`; not descended) ² | D15339 | N3 · **done (passes on the tip)** |

Tests the branch's guards made loud, which ran on master only by coincidence (coordinator,
2026-12-14), and one clause-1 row's test:

| test | producer | rows | owner |
| --- | --- | --- | --- |
| `generics/unread-param-forwarded-beside-a-binding-of-its-type-param` | `76fa6869` guard (R4b) | D19410 | R4b |
| `generics/copy-into-closed-annotation-beside-direct-call-of-generic` | `76fa6869` guard (R4b) | D19410 | R4b |
| `generics/binding-of-own-typaram-seeded-from-a-top-level-generic-at-one-type` | `76fa6869` guard (R4b) | D19410 | R4b |
| `generics/binding-of-own-typaram-seeded-from-a-top-level-generic-or-parameter` | `76fa6869` guard (R4b) | D19410 | R4b |
| `generics/hole-fn-arg-through-hole-callee` (runs on master; clause-1 row) | `f6b9ad5254` (R4b) | D19407 | R4b |

## Suite reds (explicit tests outside the corpus)

From N1's run 6 of #12790 (482d4417, run 49183578477), re-measured on the tip; producers bisected
2026-12-14 against a seed that passes each test (the run-4 snapshot `7d750661` passes the first three).

| test | producer | kind |
| --- | --- | --- |
| `tests/vl/fn_set_rep.test.vl` "a set with no dispatching call is the closure its annotation forces" (`deliveredToDeclared` 468 bytes against the annotated spelling's 400) | `a1c27be6c5` (R4b; parent `cbe98a27bd` passes); owner N4 | a written destination now makes the set an extern only where one closure covers its members, so the bare spelling no longer builds the annotation's closure: a shape change under FNREP's extern rule, owed a ruling (keep the identity, or re-grade the expectation) |
| `tests/vl/place_sig.test.vl` "a row naming a hole lambda's own parameter and its encloser's closes" (check-only and elab-only keys for `outer`) | `7030f116eb` (R3; parent `7d75066128` passes); owner R3 | the check's key for `outer` names its argument's set (`Fn#8#17@…`) where the elaboration's names the closed function type: a key disagreement, a regression |
| `tests/vl-opt/closure_lift_shape.test.vl` "an exported function reads its parameter's field, never renames it" (the un-exported control no longer renames its read) | `7673a8c13f` (L2; the one commit merge `855fa596b5` brings); owner L2 | the control's read keeps its `struct.get` once a callee dispatching by tag keeps its read: a lost optimisation in the control, owed a ruling or a fix |
| `tests/vl-opt/union_inst.test.vl` named set, `closures/bundle-record-param-copied-into-a-const` (plain build: `monomorphize: unsupported argument type for \`a\` in a call to \`take\``) | `8cd592e680` (R2; merge `ceeecd7e42`); owner R2 | a cell that ran now refuses: a regression |
| `tests/cases/functions/set-in-record-literal-called-at-two-types-and-delivered` (D15642's sibling; fails on the tip: `a binding of an \`if\` choosing generic functions is delivered at two function types`) | `8cd592e680` (R2); owner N1, done | fixed in `e8021392e3` (a call through a hole parameter's field is a use of the set its callers hand) |
| `tests/vl-scripts/checker_state_ratchet.test.vl` (two baselines), owner N4, done | `4e13e28421` deleted check_set_bind's tables | fixed in `157fb81719` (baselines lowered) |

## PINNED rows (block landing)

| row | test | refusal today |
| --- | --- | --- |
| [D5972](inventory/archive.md) | `closures/annotated-local-binding-type-stays-with-its-binding` | internal: parameter `f` of `fw` is pinned at another type than the elaboration's |
| [D6603](inventory/archive.md) | `closures/list-of-hole-lambda-through-hole-param-at-two-types`<br>`closures/list-of-hole-lambda-passed-called-twice-through-one-element` | the compiler cannot yet lower this statement (convert closure -> closure) |
| [D12212](inventory/archive.md) | `generics/generic-value-slot-written-in-generic-body-at-two-instances` | the compiler cannot yet lower this statement (callee signature) |
| [D15110](inventory/archive.md) | distilled `d15110_returned_lam`<br>distilled `d15110_returned_lam_swap`<br>`closures/hole-lambda-in-generic-returned-from-two-instances` | the reassigned function binding `k` is called at more than one argument type — o |
| [D15111](inventory/archive.md) | distilled `d15110_returned_lam`<br>distilled `d15110_returned_lam_swap`<br>`closures/hole-lambda-in-generic-returned-from-two-instances` | the reassigned function binding `k` is called at more than one argument type — o |
| [D15299](inventory/archive.md) | `closures/hole-fn-in-unannotated-map` | the compiler cannot yet lower this statement (map read default rep) |
| [D15338](inventory/archive.md) | `closures/list-record-hole-fn-two-signatures-beside-lone-use-list`<br>distilled `dord013` | the compiler cannot yet lower this statement (method f) |
| [D15407](inventory/archive.md) | `functions/hole-fn-params-swapped-nested-generic-check-restart` | monomorphize: a function parameter handed on to `a` in a call to `mid` is called |
| [D15484](inventory/archive.md) | `functions/hole-and-closed-function-handed-to-one-slot-through-a-list-runs` | the compiler cannot yet lower this statement (convert closure -> i32) |
| [D15532](inventory/archive.md) | `closures/generic-in-record-in-direct-only-map-called-at-two-types` | the compiler cannot yet lower this statement (map store value type) |
| [D15899](inventory/archive.md) | `closures/list-record-hole-fn-two-signatures-beside-lone-use-list`<br>distilled `dord013` | the compiler cannot yet lower this statement (closure argument coercion) |
| [D16236](inventory/archive.md) | `generics/generic-maker-bound-list-of-generic-fn-records-walked` | the compiler cannot yet lower this statement (method f) |
| [D16999](inventory/archive.md) | `closures/annotated-lambda-pushed-into-hole-fn-list-dispatched` | the compiler cannot yet lower this statement (convert closure -> i32) |
| [D17586](inventory/archive.md) | `functions/list-of-records-set-field-through-map` | a .map/.filter callb |
| [D17750](inventory/archive.md) | `functions/list-of-records-set-field-two-call-sites-one-annotated`<br>`closures/record-list-of-hole-fn-returned-controls` | ref valtype with no interned shape |
| [D17764](inventory/archive.md) | `functions/returned-record-fn-value-converted-at-annotated-destination` | a function value is called here at two function types, `(f64) => f64` and `(_) = |
| [D17776](inventory/archive.md) | `functions/list-of-records-set-field-two-call-sites-one-annotated`<br>`functions/list-of-records-set-field-through-map` | a .map/.filter callb |
| [D17777](inventory/archive.md) | `functions/returned-record-several-fields-fn-value-converted` | a function value is called here at two function types, `(f64) => f64` and `(_) = |
| [D17786](inventory/archive.md) | `functions/record-set-fields-converted-at-two-signatures`<br>probe `fresh-record-set-two-field-signatures` | a function value is called here at two function types, `(f64) => f64` and `(_) = |
| [D17794](inventory/archive.md) | probe `map-callback-no-instance-at-element`<br>`functions/list-of-records-set-field-through-map` | a .map/.filter callb |
| [D17801](inventory/archive.md) | `functions/list-of-records-set-field-through-map`<br>`functions/list-of-records-set-field-two-call-sites-one-annotated`<br>probe `map-callback-no-instance-at-element` | a .map/.filter callb |
| [D17864](inventory/archive.md) | `functions/hole-fn-bound-choice-at-union-of-function-types-per-member-box` | cannot take the generic |
| [D17906](inventory/archive.md) | `generics/generic-maker-bound-list-of-generic-fn-records-walked` | the compiler cannot yet lower this statement (method f) |

## CITED rows (their tests block landing)

| row | test | refusal today |
| --- | --- | --- |
| [D3957](inventory/archive.md) | `closures/written-let-seeded-from-parameter-written-with-generic` | the compiler cannot yet lower this statement (read of other) |
| [D3958](inventory/archive.md) | `closures/written-let-seeded-from-parameter-written-with-generic` | the compiler cannot yet lower this statement (read of other) |
| [D3975](inventory/archive.md) | `closures/captured-cell-alias-two-parameter-swapped-delivery`<br>`closures/captured-cell-hole-seed-alias-called-then-delivered`<br>`closures/captured-cell-alias-called-then-delivered-at-other-type` | the reassigned function binding `k` holds functions called at more than one argu |
| [D4307](inventory/archive.md) | `closures/written-let-if-expression-of-generic-and-lambda` | the compiler cannot yet lower this statement (convert closure -> i32) |
| [D5400](inventory/archive.md) | `closures/generic-fn-value-alias-return-and-forward-through-holes` | the compiler cannot yet lower this statement (read of k) |
| [D6481](inventory/archive.md) | `closures/lambda-through-hole-param-called-with-generic-at-two-types` | monomorphize: unsupported argument type for `k` in a call to `use` |
| [D6706](inventory/archive.md) | `functions/hole-param-given-two-lambdas-calling-generic-at-two-types` | monomorphize: unsupported argument type for `k` in a call to `use` |
| [D9861](inventory/archive.md) | `closures/hole-fn-list-unbound-and-returned` | the compiler cannot yet lower this statement (map callback element is an id wher |
| [D14785](inventory/archive.md) | `generics/generic-value-return-written-to-void-generic-let-delivered` | a function value is called here at two function types, `(i32) => void` and `(V)  |
| [D15035](inventory/archive.md) | `generics/call-through-generic-value-owns-only-its-constraints` | the compiler cannot yet lower this statement (callee signature) |
| [D15130](inventory/archive.md) | `closures/written-binding-of-generics-param-copy-stored-in-closed-holder` | the compiler cannot yet lower this statement (call of a non-declaration) |
| [D15339](inventory/archive.md) | `closures/two-generics-set-as-records-of-one-map-called-at-their-types` | the compiler cannot yet lower this statement (method f) |
| [D15658](inventory/archive.md) | `functions/list-or-record-join-of-generic-and-annotated-member-in-generic-fn` | ref valtype with no i |
| [D17774](inventory/archive.md) | `functions/list-of-records-set-field-through-map` | a .map/.filter callb |
| [D17775](inventory/archive.md) | `functions/list-of-records-set-field-through-map` | a .map/.filter callb |
| [D17791](inventory/archive.md) | `functions/list-of-records-set-field-through-map` | a .map/.filter callb |
| [D17827](inventory/archive.md) | `functions/map-identity-consumed-by-hole-callback-param` | ref valtype with no interned shape |
| [D17999](inventory/archive.md) | `closures/uncalled-hole-fn-param-written-in-closure`<br>probe `uncalled-hole-fn-param-written-in-closure` | a set's function con |
| [D18094](inventory/archive.md) | `closures/written-let-seeded-from-parameter-written-with-generic` | the compiler cannot yet lower this statement (read of other) |

## UNPINNED rows (may stay lost; re-graded at landing)

| row | test | refusal today |
| --- | --- | --- |
| [D14883](inventory/archive.md) | - | monomorphize: parameter `a` of `take` is called at two function types that no pa |
| [D15141](inventory/archive.md) | - | the compiler cannot yet lower this statement (bundle argument member) |
| [D16079](inventory/archive.md) | - | monomorphize: unsupported argument type for `f` in a call to `run` |
| [D17167](inventory/archive.md) | - | the compiler cannot yet lower this statement (method f) |
| [D18051](inventory/archive.md) | - | indexed-assignme |
| [D18944](inventory/archive.md) | - | the compiler cannot yet lower this statement (captured call argument rep) |
| [D19187](inventory/archive.md) | - | the compiler cannot yet lower this statement (rep ?) |
| [D19201](inventory/archive.md) | - | a generic function taken as a value reaches no call that fixes its type — annota |

## The landing re-grade (UNPINNED only, after the coordinator says "landing")

For each UNPINNED row, read its today column from a fresh `check-filed-witnesses --strict`; refuse
unless it is `emit_reject` or `check_reject` (no clause-1 outcome is ever re-graded). Rewrite the
row's first status line to `**<loud emit reject|loud check reject> · lost on the #11060 integration
branch, owed (landing rule, owner 2026-12-13) · was: <old status>`, then re-run the witnesses: those
rows read "as filed". It is the last bookkeeping commit before the landing PR (N1's procedure).

## Fixture re-grades (coordinator-confirmed)

| fixture | commit | why it is not a loss |
| --- | --- | --- |
| `generics/hole-list-join-storage-apart` (`x0` @hint added) | `ea986418` (L2) | The hint is true: master's check refusal (D18554) suppressed every hint in the file, so this re-grade is honest and not a loss (coordinator, 2026-12-14). |
