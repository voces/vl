# INST I2: the acceptance list from I1b's measurement (2026-11-30)

## The headline risk: 96 reads where two instances answer differently

At 96 reads, in 37 `tests/cases` programs, the per-frame elaboration read has two instances that
both answer, and they answer differently: the frame's own (`INST_FRAME`) and the instance an
argument's callee reaches (`INST_ARG_CALLEE`, D17679). Today the frame's wins wherever it answers.
All 37 print their pinned output, and none is on the oracle's known lists, so **the frame key's
answer is the oracle's**.

A probe seed that prefers the callee key wherever it answers (every such read, not only these 96)
breaks **25 of the 37** with a loud emit reject (12 `tag dispatch lambda arm`, 10 `narrowed read`,
3 monomorphize refusals); the other 12 print the same. I2's reader must take the frame's instance where both answer. The 37, with
`*` marking the 25 that break under the callee key:

- `tests/cases/arrays/spread-source-retag-positions.vl` *
- `tests/cases/closures/captured-cell-outer-body-hole-lambda-i32-and-boolean.vl` *
- `tests/cases/closures/captured-cell-shared-writer-hole-lambda-boolean-first.vl` *
- `tests/cases/closures/captured-cell-shared-writer-hole-lambda-i32-and-boolean.vl` *
- `tests/cases/closures/captured-cell-shared-writer-hole-lambda-i32-and-literal-union.vl` *
- `tests/cases/closures/captured-cell-shared-writer-hole-lambda-i32-and-string.vl` *
- `tests/cases/closures/captured-cell-shared-writer-hole-lambda-no-seed-call.vl` *
- `tests/cases/closures/cell-lambda-members-const-seed-generic.vl` *
- `tests/cases/closures/fn-choice-bound-as-callback.vl` *
- `tests/cases/closures/generic-lambda-written-let-called-in-two-instances.vl` *
- `tests/cases/closures/held-closure-at-open-rep-in-instance-positions.vl` *
- `tests/cases/closures/hole-lambda-calls-nested-generic-of-its-own-frame-positions.vl` *
- `tests/cases/closures/list-of-lists-literal-of-hole-fn-mapped-by-named-callback.vl`
- `tests/cases/closures/per-instance-lambda-cell-written-in-nested-fn.vl` *
- `tests/cases/closures/per-instance-lambda-written-in-instance-body-read-in-closure.vl` *
- `tests/cases/closures/two-lambda-written-let-in-two-instances.vl` *
- `tests/cases/conditionals/tail-if-field-assign-arm.vl` *
- `tests/cases/functions/generic-fn-value-type-param-params-swapped-recursion.vl`
- `tests/cases/functions/hole-param-forwarded-only-by-own-recursion.vl`
- `tests/cases/functions/type-param-swapped-recursion-tagged-and-closure.vl`
- `tests/cases/generics/capturing-const-lambda-to-two-type-params.vl`
- `tests/cases/generics/capturing-hole-to-two-params-of-one-type.vl`
- `tests/cases/generics/capturing-nested-generic-handed-to-type-parameter.vl` *
- `tests/cases/generics/capturing-nested-hole-called-at-two-types.vl`
- `tests/cases/generics/const-capturing-lambda-called-at-two-types.vl`
- `tests/cases/generics/const-lambda-of-generic-encloser-called-at-two-types.vl`
- `tests/cases/generics/hole-lambda-calls-per-instance.vl` *
- `tests/cases/generics/hole-lambda-clone-after-instance-handed-to-two-params.vl`
- `tests/cases/generics/lambda-array-param-into-generic-call.vl` *
- `tests/cases/generics/lambda-comparator-into-generic-call.vl` *
- `tests/cases/generics/mono-forwarded-annotation-pin.vl` *
- `tests/cases/generics/nested-generic-tail-recursion-void.vl` *
- `tests/cases/generics/recursion-at-same-type-runs.vl` *
- `tests/cases/generics/recursive-generic-two-types.vl` *
- `tests/cases/generics/recursive-generic-union-alias-self-call.vl`
- `tests/cases/generics/value-call-callee-pinned-per-instance.vl` *
- `tests/cases/objects/width-record-param-specialized-per-record-runs.vl`

INST I1b first routed mono frame reads through `tyAtIn` with I2's arm order: a closed frame read
stands, else the elaboration's closed record (no type variable), else its derivation, else the read.
It moved only reads a frame leaves open: S0, 50,115 census rows. Hole functions' frames were left
alone, as `TYAT_HOLE_FN`.

The distilled corpus stayed byte-identical: 13,432 of 13,432 modules, 0 runs lost. But **34
`tests/cases` broke**, because one reader family moved alone. A node shared across instances read
the instance's closed type through `nodeTyIxOf`. The other readers of that node, `isVarTyIxOf`,
`elabNodeTyAt` and the rep stamps, still answered as the template did. For example, in
`as-type-param-boolean-pin.vl`, `x as? i32` at `T = boolean` read the operand as `boolean`, but the
result's union box was decided from the open `T`.

## Ruling

Coordinator, 2026-11-30, option 1:
- **I1b–I1d** route each family through `tyAtIn` with arms that reproduce today's answer,
  byte-identical. The census measures I2's order (`tyAtWouldIn`/`tyAtWouldArm`).
- **I2** flips the order once, for every family together. Every case below must reach the
  oracle's answer.
- **D18078** waits for I2.

## The elaboration read's instance sources (I1d)

The per-frame elaboration read takes its instance from one of four sources (`inst_src.vl`), counted
over answered reads on `distilled/cells`, `distilled/named` and `tests/cases`:

| source | answered reads |
| --- | --: |
| `INST_FRAME`, the frame being read (its explicit instance) | 3,657,146 |
| `INST_ROOT`, a read with no function | 472,964 |
| `INST_OTHER_FN`, another function's frame, or a read before mono enters one | 131,688 |
| `INST_ARG_CALLEE`, the instance an argument's callee reaches (D17679) | 9,159 |

I2 decides whether `INST_OTHER_FN` and `INST_ROOT` callers pass their instance explicitly, if its
census shows they answer differently once the reader switches (coordinator ruling). The census's
`argcallee` column compares `INST_ARG_CALLEE`'s key with the frame's own key at every node a mono
frame reads that has one: 76 take the same key, 291 another key that answers the same, **96 another
key that answers differently**, and 3,480 one key with no answer.

## The list: 34 cases

| outcome under the one-family flip | cases |
| --- | --: |
| loud emit reject | 19 |
| runtime trap: function signature mismatch (hole lambdas: **INST I3**, coordinator ruling 2026-11-30) | 7 |
| invalid module | 6 |
| output differs | 1 |
| refusal now compiles | 1 |

Plus **D18078** (COV-CLOS-3's row):
```
function g<T>(x: T) {
  const l = [x, 7]
  return -l[0]
}
print(g(2.5))
```
It is a loud emit reject today (`convert f64 -> i32`); the oracle prints `-2.5`.

Plus **D18098** (CENSUS's row; **INST I3**, a hole function's): a plain maker returning `[]`, called inside a hole
function.
```
function mk() { return [] }
function g(x) { const l = mk(); l.push(x) }
```
It checks clean and fails to build (`convert list -> i32`), even at one call of `g`. Until I2, a
check refusal stands in (`refuseSharedMakerRows`, `check_maker_rows.vl`). The capability waits on
CENSUS's branch `census-d18098a`: each maker call gets its own copy of the returned allocation, and
the elaboration keys every call with a `$ret` entry. It goes green when the allocation's lowering
reads its instance type. Today every keyed re-check stamps one template column, so the last key
wins. Its cells: the witness, the top-level `const p = mk(); const q = mk()` spelling, and
`list_elem_call` in `body-local-row-through-hole-param.matrix.vl`.

Plus **D18062** (coordinator, 2026-11-30; **INST I3**, a hole function's): an uncalled hole function returning a lambda that
calls its parameter fails the whole program's emit (`call of a non-declaration`). With no instance
binding `g`, the lifted lambda's `g(x)` has no plain call key.
```
function mk(g) { return (x: i32) => g(x) }
print(1)
```
It must print `1`.

Plus **D18094** (CLAUSE1-B, #11120), which runs today and must keep running: the closure a
lambda shared by two instances writes is built at each instance's own type.
```
function other<V>(v: V) { print("O"); print(v) }
function third<Z>(z: Z) { print("T"); print(z) }
function viaClosure<T>(x: T, inner: (t: T) => void) {
  let k = inner
  const w = () => { return k = other }
  k(x)
  w()
  k(x)
}
viaClosure(1, third)
viaClosure(true, third)
```
It prints `T 1 O 1 T true O true`.

| case | outcome |
| --- | --- |
| `tests/cases/arrays/spread-source-retag-positions.vl` | loud emit reject (convert closure -> closure) |
| `tests/cases/closures/captured-cell-shared-writer-instance-calls-instance.vl` | loud emit reject (convert str -> i32) |
| `tests/cases/closures/captured-cell-shared-writer-recursion-two-representations.vl` | loud emit reject (convert str -> i32) |
| `tests/cases/closures/captured-cell-shared-writer-recursive-instances.vl` | loud emit reject (convert bool -> i32) |
| `tests/cases/closures/hole-fn-list-in-generic-handed-hole-lambda.vl` | runtime trap: function signature mismatch — **INST I3** |
| `tests/cases/closures/hole-fn-list-in-generic-handed-lambda-beside-lambda-call.vl` | runtime trap: function signature mismatch — **INST I3** |
| `tests/cases/closures/hole-fn-list-in-generic-handed-lambda-beside-void-function.vl` | runtime trap: function signature mismatch — **INST I3** |
| `tests/cases/closures/hole-fn-list-in-generic-indexed-handed-lambda-beside-void-function.vl` | runtime trap: function signature mismatch — **INST I3** |
| `tests/cases/closures/hole-fn-list-in-generic-looped-twice-at-two-instances.vl` | runtime trap: function signature mismatch — **INST I3** |
| `tests/cases/generics/as-opt-over-type-parameter.vl` | invalid module |
| `tests/cases/generics/as-pin-miss-positions.vl` | loud emit reject (operand at string) |
| `tests/cases/generics/as-trap-type-param-non-number.vl` | loud emit reject (operand at string) |
| `tests/cases/generics/as-type-param-boolean-pin.vl` | invalid module |
| `tests/cases/generics/as-type-param-exact-at-pin.vl` | invalid module |
| `tests/cases/generics/as-type-param-pin-exact.vl` | loud emit reject (operand at string) |
| `tests/cases/generics/coalesce-cast-int-default-returns-box.vl` | invalid module |
| `tests/cases/generics/coalesce-cast-returned-from-instance.vl` | invalid module |
| `tests/cases/generics/fn-choice-in-generic-same-typaram.vl` | loud emit reject (convert i32 -> str) |
| `tests/cases/generics/fn-set-generic-members-into-open-slots.vl` | loud emit reject (convert i32 -> str) |
| `tests/cases/generics/fn-typed-binding-type-params-same-type-instances.vl` | loud emit reject (convert str -> i32) |
| `tests/cases/generics/generic-body-spread-binding-push-of-generic-fn-two-instances.vl` | runtime trap: function signature mismatch — **INST I3** |
| `tests/cases/generics/hole-call-generic-lambda-arg.vl` | runtime trap: function signature mismatch — **INST I3** |
| `tests/cases/generics/instance-recheck-agrees-with-template.vl` | invalid module |
| `tests/cases/generics/nested-generic-bound-per-declaration.vl` | loud emit reject (callee signature) |
| `tests/cases/generics/nested-generic-capture-callers-that-run.vl` | loud emit reject (captured call argument rep) |
| `tests/cases/generics/nested-generic-named-like-enclosing-function.vl` | loud emit reject (convert bool -> i32) |
| `tests/cases/generics/nested-generic-redeclaring-type-parameter.vl` | loud emit reject (convert i32 -> bool) |
| `tests/cases/generics/nested-generic-shadowed-param-capture.vl` | loud emit reject (captured call argument rep) |
| `tests/cases/generics/pin-exact-key-derived-is.vl` | output differs |
| `tests/cases/generics/recursion-at-same-type-runs.vl` | loud emit reject (convert str -> i32) |
| `tests/cases/generics/spread-of-generic-fn-list-in-generic-instances.vl` | loud emit reject (indirect call) |
| `tests/cases/generics/unbound-type-param-reaching-is-stays-unbound.vl` | refusal now compiles |
| `tests/cases/generics/union-of-records-arm-holding-type-param-built-at-instance.vl` | loud emit reject (convert f64 -> i32) |
| `tests/cases/objects/width-record-param-specialized-per-record-runs.vl` | loud emit reject (convert record -> record) |

## Instance types read from the template (L2 S4, lane CENSUS)

Five L2 cases converge on one reader class: **an instance's type, of an allocation or of a
parameter, is read from the template node, not from the instance**. In each case the check or the
key already holds the instance's type, so each is a reader that I2's flip should move, not a
separate arm.
- **D18098a** (branch `census-d18098a`; **INST I3**): a plain maker's returned `[]`, one instance per call. The
  emitter builds the returned literal from its template column, which every keyed re-check stamps.
  Meanwhile the check refuses the clause-1 shape (`refuseSharedMakerRows`, #11131).
- **D9073's step**, "call-site hole → settled type in the key": a declared `mk<T>(): T[]` whose
  result's uses bind `T`. The elaboration keys `mk<T>` at the unresolved call-site hole (#11136).
- **S4-2 step (i)'s record-held exclusion** (`recordHeldInto`, `check_assignable.vl`): an
  allocation held in a record literal stays shared, because the emitter builds it from the template.
  The witness is D16976's.
- **D18101** (**INST I3**): a callee's allocation reached through one call node of a hole function. Mono's
  handed-on-parameter check reads the template row.
- **D18070** (**INST I3**): a hole lambda an un-annotated maker returns, delivered at a function type that boxes
  its parameter and result. The instance key binds the parameter at `i32 | string`, but
  `vtKindOfParam` lowers it from the template (`_`, so `i32`). Meanwhile the check refuses the
  shape (`refuseMakerLambdaBoxDeliveries`).

Each one's witness must run under the step that takes it, and its interim refusal or exclusion must then be deleted. D18098a, D18101 and D18070 are hole functions' and move to INST I3 under `TYAT_HOLE_FN` (coordinator ruling 2026-11-30, `2026-11-30-inst-i2-design.md`); D9073's step and S4-2 (i)'s record-held exclusion stay I2's.
