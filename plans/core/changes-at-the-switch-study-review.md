# Review of "What changes for a vl user when the new core takes over" (C133)

From the design study, 2026-12-24. About 110 small programs, each on today's `vl` (`/tmp/core1`, 9328b099) and on the C129 trial: `tools/c133/review/`, run by `r.sh`. Names in brackets are programs there.

## Verdict

- **The `readonly` question is ready for Robert.** The recommendation holds. One sentence about how to build it is wrong (section 1).
- **The question about code a call can't reach is not ready as written.** It says nothing that runs today is affected. That is false: some programs print another number. The recommendation still holds, but Robert has to see this (section 2).
- **Three changes are missing** (section 3), and one of them has no clear rule behind it.
- **"Must stay as today" can be built,** but not simply by reusing chapter 5's origins (section 4).

## 1. A `readonly` list whose numbers widen inside a union

**The recommendation holds.** I handed the view through `for`, `map`, `filter`, a type parameter, a new list, a map's value, a record's field, a nested list and a write to the original (`q2*`, `r*`, `u*`). Where both compilers accept the program, they print the same, except for `is` on the view itself (section 3, row 1).

**Wrong: "only `readsInPlace` has to change".** For two unions `readsInPlace` already says yes. The refusal comes one line later: the elements are then judged as `"field"`, where no number widens. Judging them as `"read"` instead would be too loose, since it also lets a function through that needs converting, and skips the check for records stored apart.

What works is a sixth place beside `"read"`: like `"field"`, but numbers may widen. It changes 6 lines of `fits.vl` (`boxed-place.diff`). On chapter 1's own code:

| | As merged | With it |
|---|---|---|
| `(i32 \| string)[]` into `readonly (f64 \| string)[]`; the same with `null` | refused | accepted |
| `(i64 \| string)[]` into `readonly (f64 \| string)[]` (loses digits) | refused | refused |
| `i32[]` into `readonly (f64 \| string)[]` | refused | refused, as today |
| into a mutable `(f64 \| string)[]` | refused | refused |
| a record in the union whose own field would widen | refused | refused |

All 91 tests of chapter 1 pass with it. The other half is chapter 3's: each read of such a view has to convert.

**For the text to Robert:** say that it covers a union into a union only. `i32[]` into `readonly (f64 | string)[]` is refused today and stays so (`q2f`).

## 2. Code that a call can't reach

**It can change what a running program prints** (`q3b`):
```vl
function add(xs, v) { if v is f64 { xs.push(v) } }
const xs = []
add(xs, 1)              // never pushes
xs.push(2)
print(xs[0] / 4)        // today 0.5, new core 0
```
Today the push that never runs makes `xs` an `f64[]`. In the new core only `xs.push(2)` counts, so it is an `i32[]`. The same happens with a constant in the skipped arm (`q3c`), inside one function (`y8`), with a written `<T>` (`y7`), and for `xs is f64[]` (`y3`: today `true`, then `false`). No repository test showed it, by your count. So "nothing that runs today" should read: "no test here, but a list of numbers can become whole numbers".

**I still recommend allowing it:**
- **Today already does this for results.** `function pick(v) { if v is string { return "s" }; return 2 }`, then `pick(1) + 1` prints 3 today (`q3e`). Only writes count the skipped arm.
- It makes ordinary helpers work: `make(1)` gives a list of numbers and `make("q")` a list of texts (`q3l`, refused today).
- Keeping today's answer means walking arms at types the call never has, which is what the design does away with.

**Does it accept something that goes wrong? I found nothing.** I tried a closure kept in a list and run later, a function in a record's field, a second name for the list, recursion with another type, an empty list whose type is settled later, a record with hidden fields, and a union argument (`z1` to `z11`, `q3n`, `q3o`). Whenever the arm could run, its write counted.

**The line to draw,** for T9.14 and also T6.1 ("wherever in the program they are"): an arm is skipped only when the *types of the call* rule it out. A condition on a value never does: `if DEBUG { xs.push(0.5) }` with `DEBUG = false` still counts, in both compilers (`y9`).

**One claim is too strong:** "if nobody calls it, it is refused". The trial builds `function tag(a) { return a * "!" }` uncalled (`y6`), and today refuses it. That is the trial's gap (chapter 6, functions nobody calls), not a change to announce.

**Suggested words for Robert:**
> A function without types can have a branch that a particular call can never enter. Today a write in that branch still counts, so some correct programs are refused. The new core would skip it. Those programs then run. The catch: in rare programs a list of decimals becomes a list of whole numbers, so 2 / 4 gives 0 instead of 0.5. And a mistake that only shows for some types is reported only once a call uses them. I recommend skipping it, because results already work this way today.

## 3. Missing rows

| What | Today | New | Decided by |
|---|---|---|---|
| **`is` on a `readonly` view that widened.** `const v: readonly f64[] = ints`, then `v is readonly i32[]` (`i1`, `i2`, `q2d`) | `false` | `true` | T3.4: it "tests the value, not the declaration" |
| **`is` finds a field the type had hidden, when it was declared wider.** `{ a: i32 \| string, b: i32 }` held as `{ b: i32 }`, then tested for `{ a: i32, b: i32 }` while `a` is 1 (`h1`) | `false` | `true` | T3.4, and Robert's ruling on records that fit |
| **Constants of two widths into a decimal:** `const a: 9000000000 \| 1 = 1`, then `const b: f64 = a` (`m3`) | runs | refused | **Not clearly decided** |

The first two belong in part 3.

**The third should not be announced; keep today's answer.** `chapter-1-differences.md` files it under "today is wrong" by T2.6. But T2.6's aim is that nothing is lost, and every member here is exact in `f64`. At least two tests were written to make it run (`two-width-literal-union-into-nullable-float-runs`, `litunion-mixed-width-into-wider-number`). By the ruling that a running program must not start to be refused, chapter 1 should accept a literal type wherever its value fits exactly. I haven't tried that change.

**Possibly for part 4:** the trial lets a tested value be handed on where today asks for a copy (`h3`, `m1`: `v: C | S`, `if v is S { read(v) }`, where both members have the same fields). Chapter 1 allows it by the integrator's condition of 00:25Z and watches later writes. N1.2 says such a value "is never delivered". So either the spec gets a sentence or the core refuses. That is for the integrator.

**Not changes, though the trial differs:** two typed records whose field is `i32` in one and `f64` in the other, meeting in an `if` (`m9`, `m10`). The trial accepts them. T4.10 refuses them, and so does today.

## 4. "Must stay as today": can chapter 3's origins show that `q` isn't `o`?

**The information is right, but it comes too late.** Start order reads origins once, after the walk, and never changes a type. A fact decides types during the walk. So chapter 4 would need origins in every round, with "unknown" counting as any object. Nobody has tried that.

**A small local rule covers the program on the page,** and needs no origins. The write ends no fact about the place when both hold:
1. The object written is a `const` that *this same function body* initialised with a literal.
2. The object that holds the tested field is the value of a parameter that is never reassigned.

A parameter's value existed before the body made its literal, so the two can't be one. My guess is 20 to 40 lines. These must stay refused, and are today:

| Program | Why they can be one object |
|---|---|
| `o1` | `q` is captured by an inner function, which is then called with `q` |
| `o2` | `q` was put into `b.o`, and `b.o.v` is the tested place |
| `o3` | in a loop, `o` becomes the `q` of the round before |
| `o5` | `q` came back from a function that was given `o` |

Today also keeps the fact for `b.o.v` when `q` was never stored anywhere (`o6`). The local rule needs one more condition for that: `q` has not been handed on. **Please check the 8 test files against these two forms** before chapter 4 takes the price.

**Literal places are easy only within one list.** Today also keeps a test of `xs[0]` across `ys[1] = null` with two parameters (`o9`), rightly: the places differ even if the lists are the same. A `pop` or a computed index must still end the fact.

## 5. The rows under "decided"

All rows are decided by the rule they name, with these notes:

- **`f64` beside a typed `1 | 2`: right.** T3.6 says "typed values keep their own types", and an `i32` there already gives 0 today (`f2`). An untyped `2` still gives 0.5 (`f3`). It also happens in a list, `[a, b]`, where `xs[1] is f64` turns from `true` to `false` (`f4`). Add that to the row.
- **A map entry after a write:** N1.1's planned part is about tests. The write is N4.1. Name both.
- **Optional arguments, two layouts, walking a type's fields:** these rest on a Status line, which says what is missing today, so they are decided.
- I didn't re-run the rows for constants past `i32`, `===` on functions, the exports and start order.
