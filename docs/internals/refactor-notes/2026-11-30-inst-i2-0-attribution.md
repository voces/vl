# INST I2-0: which readers break I1b's 34 (2026-11-30)

The attribution step of `2026-11-30-inst-i2-design.md`. `scripts/inst-attrib.ts` (removed in #11801; in git history) builds one probe
seed per flip, from a scratch copy of `compiler/` (`build/` is only read). It runs
`scripts/inst-attrib/cases.txt` under the base seed and each probe:
- **acceptance:** I1b's 34 cases. All run today and must still run under I2.
- **guard:** the 37 programs with an argument-callee read, 25 of them the guard cells.
- **witness:** D18078's repro.

## The flips

| flip | what changes |
| --- | --- |
| `frame-closed-stands` | frame reads: a closed frame read stands, else the elaboration's (I1b's draft) |
| `frame-instance` | frame reads in a declared instance: the elaboration's closed record, else its derivation; no closed-read exception |
| `is-order` | `is` tests: I2's order |
| `elab-tyat` | the elaboration's per-frame read: `tyAt`'s order |
| `elab-callee-key` | the elaboration's per-frame read prefers the argument's callee instance |
| `frame+elab` | `frame-instance` and `elab-tyat` |
| `frame+elab+is` | every I1 family together |
| `none` | nothing: with `--diag`, the base seed's refusals named |
| `elab-rec` | the elaboration's per-frame read: its closed record, else its derivation (no column arm) |
| `all-rec+scope-owner`, `all-recd+scope-owner` | every family with `elab-rec`, the second in declared instances only |
| `all-nofn+scope-owner` | the same, with a function-typed answer left at today's read |
| `all-nofn+result`, `all-nofn-nocast` | that, plus an un-annotated result at the instance, or with casts left at today's read |

`--diag` names which half of a `callee signature` refused, and its type. `--keep DIR` leaves the
probe seeds in DIR.

## What it shows

| flip | acceptance (34) | guard (37) | D18078 |
| --- | --- | --- | --- |
| `frame-closed-stands` | 19 reject, 7 fail, 6 invalid, 1 output differs, 1 now runs | 3 reject | unchanged |
| `frame-instance` | identical to `frame-closed-stands` | 3 reject | unchanged |
| `is-order` | unchanged | unchanged | unchanged |
| `elab-tyat` | 1 reject | 7 reject | unchanged |
| `elab-callee-key` | 2 reject | 25 reject | unchanged |
| `frame+elab` | 20 reject, 6 fail, 6 invalid, 1 differs, 1 now runs | 10 reject | unchanged |
| `frame+elab+is` | the same as `frame+elab` | 10 reject | unchanged |

1. **"A closed frame read stands" is not the cause.** `frame-instance`, which has no closed-read
   exception, breaks exactly the cases `frame-closed-stands` breaks. The design note's mechanism 1
   was wrong. In `as-type-param-boolean-pin.vl` the cast's own frame read does not decide its
   result; another reader does.
2. **The three I1 families flipped together still break 32 of the 34.** So the readers whose
   disagreement breaks them lie **outside** the three families I1 routed. Under
   `frame+elab+is`, the failures are:
   - 9 `callee signature` refusals: mono's instance signature;
   - 12 conversions between two instances' types: `convert str -> i32` ×4, `bool -> i32` ×2,
     `i32 -> str` ×2, and one each of `i32 -> bool`, `f64 -> i32`, `record -> record` and
     `closure -> closure`;
   - 3 `operand at string`;
   - 2 `captured call argument rep`;
   - 1 `indirect call`;
   - 6 invalid modules and 6 runtime failures (the 7 hole-lambda traps are I3's).
3. **Preferring the callee key** breaks 25 guards. The frame key stays.
4. **D18078** moves under no flip. Its reject comes from a reader outside the three families.
5. **`is` tests** change nothing, alone or combined.

So **I2 cannot be "flip the three routed readers"**. The breaking readers are mono's instance
signature and the rep decisions at conversions and call arguments. Both are built from template
types, outside `nodeTyIxOf`, `isVarTyIxOf` and `elabNodeTyAt`. That is the stop-and-report the
design note's ruling 1 names: a reader that cannot yet take the instance's type.

## Cross-frame reads (follow-up)

The I2-0 findings named one class precisely. **A read of another function's node is keyed by the
current frame's instance.** `scopeTyAt(ix, fnIx)` knows the owner function `fnIx`, but reads
`nodeTyIxOf(ix)` at the current frame. Under the flip, a callee's parameter read while the caller
is emitted gets the caller's instance key, so its derivation substitutes the caller's bindings.
When both name `T`, as in `recursion-at-same-type-runs.vl`, that answer is another instance's type.

| flip | acceptance (34) | guard (37) |
| --- | --- | --- |
| `scope-owner`: `scopeTyAt` reads at its owner's frame, identical arms | unchanged | unchanged |
| `all+scope-owner`: every I1 family flipped, plus `scope-owner` | 14 reject, 10 invalid, 6 fail, 1 differs, 1 now runs | 9 reject, 1 invalid |

Keying by the owner removes the four `convert str -> i32` and two `bool -> i32` failures. Three
`print operand rep` refusals appear and invalid modules rise from 6 to 10. The 9 `callee signature`
refusals do not move. So the owner key is a real reader class, and it is safe to route, since it
leaves every program identical. It is not the only one. Mono's instance signature (`calleeSig`:
`calleeParamTy`, `resultTy` through `fRecRetTy`/`fnCheckedRetTy`) is the next to attribute.

## Classes 2 and 3, and what stays unexplained

`cases.txt` holds 31 acceptance rows. I1b's 34 counts three cases twice, across their positions.
Each class is measured as the removal it makes on top of the flip before it:

| flip | adds | acceptance (31) broken | guard (37) broken |
| --- | --- | --- | --- |
| `frame+elab+is` | every I1 family | 31 | 10 |
| `all+scope-owner` | class 1 (owner frame) | 29 | 10 |
| `all-rec+scope-owner` | class 2 (no column arm) | 29 | 3 |
| `all-nofn+scope-owner` | class 3 (function values) | 23 | 3 |

- **Class 2: the column arm answers -1's place.** `tyAt` falls to the column's open template type
  wherever the elaboration's derivation answers -1. So `elabNodeTyAt`'s later fallbacks never run:
  the argument's callee key, and a `let`'s initializer. A callee parameter reads `T`, `F` or `_`,
  and `calleeSig` refuses (`--diag` names the parameter). `elab-rec` (the closed record, else
  `elabNodeTy`, with no column arm) moves 0 of 69 alone, and removes 7 guards under every flip.
- **Class 3: a function value delivered to a hole callee.** A lambda in a declared frame (`gen<T>`)
  is handed to a hole function's parameter (`apply2(g)`). Its instance type differs from the
  closure rep the callee was built for, so `apply2` traps on `indirect call type mismatch`.
  Leaving a function-typed answer at today's read in both families removes 6 acceptance cases:
  the five `hole-fn-list-in-generic-*` and `hole-call-generic-lambda-arg`.
- **Unexplained: 23 acceptance cases and 3 guards.** By message, not by ablation:
  - 10 casts: invalid union boxes, and `operand at string`. Leaving `AsExpr` nodes at today's
    read changes nothing, so the moved read is the operand, from which `asCastArmOf` picks the
    arm. Reading an un-annotated result at the instance (`elabFnDeclRetAt`) changes nothing either.
  - 3 call arguments between instances (`expected i32, found string`).
  - 5 conversions (`i32 -> str` ×2, `f64 -> i32`, `record -> record`, `closure -> closure`).
  - 3 `print operand rep`.
  - 2 other invalid modules, 1 `indirect call`, 1 runtime failure, 1 changed output.
  - 1 refused case that now runs.

**Coordinator ruling (2026-11-30):** I2 as a per-reader flip is measured as not sufficient. Each
per-site flip trades one inconsistency for another. INST moves to option (b): the IR builds a
generic body from the template under a substitution environment, with one function answering a
node's type in an instance. All three classes are design constraints (b) must meet, not defects,
since every program runs on master:
1. a node is read at its owner function's frame;
2. an open template type never answers where the derivation answers -1;
3. a function value's rep at a hole callee's parameter is I3/FNREP's. It is indexed as COV-CLOS-3's
   `inst-x-fnrep` family: R2a takes the lambda's signature from the callee's place.

D18078 moves under no flip. Its reader is outside the three I1 families: the result signature.
Traced after this note (`inventory/D18078.md`), the instance's minted return annotation is the
template's closed `i32` result, which the `f64` instance's own values contradict. That is C5 at the
result reader, INST (b) B1's (coordinator ruling 2026-11-30). An earlier line here read it as
BUILT's, which was wrong.

## The table

`same` means the flip prints what the base seed prints. `now-runs` means a program the base
rejects now runs. `runs-differs` means its output changed.

| group | program | base | frame-closed-stands | frame-instance | is-order | elab-tyat | elab-callee-key | frame+elab | frame+elab+is |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| acceptance | `tests/cases/arrays/spread-source-retag-positions.vl` | runs | reject | reject | same | same | reject | reject | reject |
| acceptance | `tests/cases/closures/captured-cell-shared-writer-instance-calls-instance.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/closures/captured-cell-shared-writer-recursion-two-representations.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/closures/captured-cell-shared-writer-recursive-instances.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/closures/hole-fn-list-in-generic-handed-hole-lambda.vl` | runs | fail | fail | same | same | same | fail | fail |
| acceptance | `tests/cases/closures/hole-fn-list-in-generic-handed-lambda-beside-lambda-call.vl` | runs | fail | fail | same | reject | same | reject | reject |
| acceptance | `tests/cases/closures/hole-fn-list-in-generic-handed-lambda-beside-void-function.vl` | runs | fail | fail | same | same | same | fail | fail |
| acceptance | `tests/cases/closures/hole-fn-list-in-generic-indexed-handed-lambda-beside-void-function.vl` | runs | fail | fail | same | same | same | fail | fail |
| acceptance | `tests/cases/closures/hole-fn-list-in-generic-looped-twice-at-two-instances.vl` | runs | fail | fail | same | same | same | fail | fail |
| acceptance | `tests/cases/generics/as-opt-over-type-parameter.vl` | runs | invalid | invalid | same | same | same | invalid | invalid |
| acceptance | `tests/cases/generics/as-pin-miss-positions.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/as-trap-type-param-non-number.vl` | fail | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/as-type-param-boolean-pin.vl` | runs | invalid | invalid | same | same | same | invalid | invalid |
| acceptance | `tests/cases/generics/as-type-param-exact-at-pin.vl` | runs | invalid | invalid | same | same | same | invalid | invalid |
| acceptance | `tests/cases/generics/as-type-param-pin-exact.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/coalesce-cast-int-default-returns-box.vl` | runs | invalid | invalid | same | same | same | invalid | invalid |
| acceptance | `tests/cases/generics/coalesce-cast-returned-from-instance.vl` | runs | invalid | invalid | same | same | same | invalid | invalid |
| acceptance | `tests/cases/generics/fn-choice-in-generic-same-typaram.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/fn-set-generic-members-into-open-slots.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/fn-typed-binding-type-params-same-type-instances.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/generic-body-spread-binding-push-of-generic-fn-two-instances.vl` | runs | fail | fail | same | same | same | fail | fail |
| acceptance | `tests/cases/generics/hole-call-generic-lambda-arg.vl` | runs | fail | fail | same | same | same | fail | fail |
| acceptance | `tests/cases/generics/instance-recheck-agrees-with-template.vl` | runs | invalid | invalid | same | same | same | invalid | invalid |
| acceptance | `tests/cases/generics/nested-generic-bound-per-declaration.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/nested-generic-capture-callers-that-run.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/nested-generic-named-like-enclosing-function.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/nested-generic-redeclaring-type-parameter.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/nested-generic-shadowed-param-capture.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/pin-exact-key-derived-is.vl` | runs | runs-differs | runs-differs | same | same | same | runs-differs | runs-differs |
| acceptance | `tests/cases/generics/recursion-at-same-type-runs.vl` | runs | reject | reject | same | same | reject | reject | reject |
| acceptance | `tests/cases/generics/spread-of-generic-fn-list-in-generic-instances.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/generics/unbound-type-param-reaching-is-stays-unbound.vl` | reject | now-runs | now-runs | same | same | same | now-runs | now-runs |
| acceptance | `tests/cases/generics/union-of-records-arm-holding-type-param-built-at-instance.vl` | runs | reject | reject | same | same | same | reject | reject |
| acceptance | `tests/cases/objects/width-record-param-specialized-per-record-runs.vl` | runs | reject | reject | same | same | same | reject | reject |
| guard | `tests/cases/arrays/spread-source-retag-positions.vl` | runs | reject | reject | same | same | reject | reject | reject |
| guard | `tests/cases/closures/captured-cell-outer-body-hole-lambda-i32-and-boolean.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/captured-cell-shared-writer-hole-lambda-boolean-first.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/captured-cell-shared-writer-hole-lambda-i32-and-boolean.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/captured-cell-shared-writer-hole-lambda-i32-and-literal-union.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/captured-cell-shared-writer-hole-lambda-i32-and-string.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/captured-cell-shared-writer-hole-lambda-no-seed-call.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/cell-lambda-members-const-seed-generic.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/fn-choice-bound-as-callback.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/generic-lambda-written-let-called-in-two-instances.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/held-closure-at-open-rep-in-instance-positions.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/hole-lambda-calls-nested-generic-of-its-own-frame-positions.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/list-of-lists-literal-of-hole-fn-mapped-by-named-callback.vl` | runs | same | same | same | same | same | same | same |
| guard | `tests/cases/closures/per-instance-lambda-cell-written-in-nested-fn.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/per-instance-lambda-written-in-instance-body-read-in-closure.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/closures/two-lambda-written-let-in-two-instances.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/conditionals/tail-if-field-assign-arm.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/functions/generic-fn-value-type-param-params-swapped-recursion.vl` | runs | same | same | same | reject | same | reject | reject |
| guard | `tests/cases/functions/hole-param-forwarded-only-by-own-recursion.vl` | runs | same | same | same | reject | same | reject | reject |
| guard | `tests/cases/functions/type-param-swapped-recursion-tagged-and-closure.vl` | runs | same | same | same | reject | same | reject | reject |
| guard | `tests/cases/generics/capturing-const-lambda-to-two-type-params.vl` | runs | same | same | same | reject | same | reject | reject |
| guard | `tests/cases/generics/capturing-hole-to-two-params-of-one-type.vl` | runs | same | same | same | reject | same | reject | reject |
| guard | `tests/cases/generics/capturing-nested-generic-handed-to-type-parameter.vl` | runs | same | same | same | reject | reject | reject | reject |
| guard | `tests/cases/generics/capturing-nested-hole-called-at-two-types.vl` | runs | same | same | same | same | same | same | same |
| guard | `tests/cases/generics/const-capturing-lambda-called-at-two-types.vl` | runs | same | same | same | same | same | same | same |
| guard | `tests/cases/generics/const-lambda-of-generic-encloser-called-at-two-types.vl` | runs | same | same | same | same | same | same | same |
| guard | `tests/cases/generics/hole-lambda-calls-per-instance.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/generics/hole-lambda-clone-after-instance-handed-to-two-params.vl` | runs | same | same | same | reject | same | reject | reject |
| guard | `tests/cases/generics/lambda-array-param-into-generic-call.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/generics/lambda-comparator-into-generic-call.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/generics/mono-forwarded-annotation-pin.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/generics/nested-generic-tail-recursion-void.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/generics/recursion-at-same-type-runs.vl` | runs | reject | reject | same | same | reject | reject | reject |
| guard | `tests/cases/generics/recursive-generic-two-types.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/generics/recursive-generic-union-alias-self-call.vl` | runs | same | same | same | same | same | same | same |
| guard | `tests/cases/generics/value-call-callee-pinned-per-instance.vl` | runs | same | same | same | same | reject | same | same |
| guard | `tests/cases/objects/width-record-param-specialized-per-record-runs.vl` | runs | reject | reject | same | same | same | reject | reject |
| witness | `scripts/inst-attrib/d18078.vl` (removed in #11801; in git history) | reject | same | same | same | same | same | same | same |
