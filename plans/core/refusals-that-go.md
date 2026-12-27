# Programs that only today's storage refuses: which should run?

C129, 2026-12-24. Reviewed by the study thread (`refusals-study-review.md`) and ruled on by the integrator. This settles point 4 of "Drops a user would notice" in `chapter-6-errors.md`. I read all 67 test files whose errors fall under those message forms against `docs/spec/`, and ran each one in the trial build. (The page said 78 files; 67 is the count with the build's last version.)

| | Files | The trial build today |
|---|---:|---|
| Should run | 20 | Accepts 19, all but one with the right output |
| Must stay refused | 43 | **Wrongly accepts 25 of them,** 1 more crashes it. These rules have to be built |
| Chapter 4 decides | 4 | Accepts them |

Paths are under `tests/cases/`.

## 1. Should run (20)

| Files | Rule |
|---|---|
| `maps/error-map-of-generic-fns-keyed-by-*` (5) | T7.1, T9.5: nothing sets a map of functions apart by its key |
| `generics/shape-passers-lambda`, `shape-passers`, `shape-subject-scope` | T9.11d: a function that hands its type parameter on is a shape function too |
| `generics/shape-forms-parse` | T9.11c, T9.11f. The build lacks `if T is (infer E)[]` |
| `generics/shape-infer-name-test-refused` | T9.11e. Should print `z:not`; **the build prints `z:U`** |
| `generics/error-literal-union-map-twin-*` (2), `maps/error-is-between-literal-union-map-and-base-twin`, `maps/error-two-maps-stored-alike-at-a-wider-value` | N2.2: a map fits a type when its contents do |
| `inference/container-null-hole-open-arg-deep-*` (3) | T6.1: an empty list takes its type from its uses, also through a parameter |
| `modules/err-wider-record-to-a-re-exported-function`, `objects/error-width-record-param-rewrite-declined` | T4.6: a record with more fields fits. The second needs the view T4.6 describes |
| `closures/error-maker-handed-to-record-held-lambda-by-no-plain-name` | T8.3, T9.5 |

## 2. Must stay refused (43: the 36 below, and 7 of part 3)

| Files | Rule | Build |
|---|---|---|
| A type beside its own base, 10: `generics/error-generic-union-brand-*` (4), `error-nested-generic-*` (3), `types/newtype-base-union-rejected`, `unions/error-hole-lambda-list-brand-beside-base`, `error-join-brand-beside-base` | T10.2. Also for a union that only one call's types make, or that an `if`, a list or `??` makes | Accepts all 10 |
| Map and set keys, 10: `maps/error-*unsupported-key*` (5), `sets/error-*unsupported-key` (2), `generics/explicit-type-arguments-errors`, `types/unknown-type-in-map-value-binding`, `types/unknown-type-names-the-component` | T7.3: a record with a function field is no key | Accepts 5. The other 5 are refused for other mistakes in them |
| A test for fields that no member declares, 8: `distilled/error-d16377_bare`, `narrowing/is-wider-record-over-nullable`, 6 under `objects/` | N2.2 | Refuses all, with the right message |
| A shape function as a value with its type open, 4: `generics/shape-call-not-built`, `shape-fn-value-not-built`, `shape-passers-bound`, `std/error-math-function-as-value` | T9.11g. Their other lines should run | Accepts 3, crashes on 1 |
| `generics/shape-match-forms`, `shape-walk-forms` | T9.11a, T9.12: five other mistakes in them. Only "not built yet" goes | Accepts the second |
| `objects/error-width-record-param-body-checked-at-declared-type` | T4.6: `p.z = 1.0` with `p: Pos`, which has no `z` | Accepts |
| `variables/rec-cons-function-store-error` | S2.3 says "refused for now" | Refuses, for another reason |

The second to last is the most serious. The build checks the body at the wider record that the call passes, so a function can write a field its own parameter type doesn't have.

## 3. The 11 that needed a ruling: 7 stay refused, 4 go to chapter 4

| | Files | Ruling |
|---|---|---|
| **A.** A literal takes a wider type through a function that returns it | `closures/error-lambda-bound-shared-record-result-at-wider-fn-type`, `generics/error-lambda-bound-*-at-generic-union-elem` (2) | T4.5: a call's result is neither a literal nor a name that holds only one. Letting them run would be a change of the rule. I had recommended that; it is withdrawn |
| **B.** Two brands over one base in one union | `types/newtype-sibling-union-rejected`, `unions/error-new-record-arms-same-shape-one-union`, `generics/error-generic-newtype-instance-brand` | T10.2's reason. It gets half a sentence that says so |
| **C.** A function that fits two function types of a union, neither exactly | `closures/error-litunion-result-into-two-fn-arms` | T3.1. Its examples get this one |

The four `functions/error-map-identity-*` files raise no literal. They fall under rules 4 and 5 of `chapter-4-build.md`, which would let them run.

### The rule for A, and the programs that must keep running

**Ruling (integrator):** a call's result may be raised when that call made it. The 57 programs below that hand a literal back, like `same({ v: 3 })`, must keep running too, since nothing else holds that literal. If chapter 3 can't tell this cheaply, it brings the list to the integrator.

The first wording was "not through a call's result" at all. I built two versions of that into the trial and ran all test programs. The first column counts programs that run today, that the trial accepts, and that the rule then refuses:

| Rule | Run today, then refused | Refused today and accepted by the trial, then refused |
|---|---:|---:|
| Nothing through a call's result (the first wording) | **677** | 20 |
| Nothing through a call's result, except what that call itself made | **57** | 7 |

```vl
function mk() { return { v: 3 } }
const w: { v: i32 | null } = mk()        // the 677: runs today, and T4.5's own reason allows it
print(w.v)                               // nobody else holds the record

function same(x) { return x }
const u: { v: i32 | null } = same({ v: 3 })   // the 57: runs today too
print(u.v)

const s = { f: null, g: 7 }
function get() { return s }
const j: { f: i32 | null, g: i32 } = get()    // records/non-fresh-call-delivered-twice-at-one-record: runs today
print(j.g)
```

- **Today isn't consistent about the 57:** it accepts `same({ v: 3 })` for `i32 | null`, and refuses it for `f64` (`soundness/error-record-literal-through-generic-identity-into-float`).
- **In some of the 57 a name still holds the literal,** as `s` does above. The ruling's reason doesn't cover those, so chapter 3 has to look at them one by one.
- **Files:** the 57 are in `tools/c129/needs-held.txt`, the 677 in `needs-call.txt`.
- **No answer changes, as far as I could see.** Of the programs that run today, the trial prints something else for 64, and none of those 64 needs this route. They are the trial's own faults. But the review has programs outside the repository whose numbers do change.
- **How exact this is:** the two versions are quick changes to the trial, so a few of the 677 and 57 may be refused for a side effect. I ran small programs for each case above on today's compiler and on both versions, and read three of the 57.

## 4. An exported empty list that only another module fills

M7.1 decides: "an importer's use is checked against that type and never changes it". So the new core refuses this, as the trial does:
```vl
// lib.vl
export const box = []
// main.vl
import { box } from "./lib"
box.push(3)                 // runs today and prints 3. New core: refused, `box` has no element type
print(box[0])
```
The fix is one annotation in `lib.vl`: `export const box: i32[] = []`. `Map()` behaves the same, and so does a list that is not exported but handed out by an exported function.

**How often:** I searched every `.vl`, `.md`, `.ts` and `.mjs` file in the repository.

| Where | Programs |
|---|---:|
| std, the compiler, benchmarks, scripts, documentation | **0** |
| Test programs: 1 of the 215 made of several files that run today, `modules/unreached-dependency-function-types-binding`, which was written for this | 1 |
| A probe inside `tests/node/parse_replay.ts` (`lent`) | 1 |

- Three exports in the repository start as an empty list, and none as `Map()` or `null`. Two of the three are filled in their own module.
- **`null` is the other way round:** `export let last = null`, set from another module through a function, fails to build today ("cannot yet lower") and runs in the trial.
- The search finds exports written on one line. For lists handed out by a function I relied on the trial: only that one program is refused with "expected nothing".
