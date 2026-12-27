# What changes for a vl user when the new core takes over

C133, 2026-12-24. Status: reviewed by the study thread (`changes-at-the-switch-study-review.md`), with its corrections in. Each CORE chapter adds what it finds.

**Short version.** Correct programs mostly go on as they are, and many that are refused today start to run. I found fifteen changes that can refuse a program that runs today or change its answer. All are decided: two on 2026-12-24 (part 1), the others by the spec or by Robert (parts 2 and 3). One thing the new core's plan would have changed must stay as it is today (part 5).

How I checked: about 95 small programs and the 698 one-file examples of the spec, on today's `vl` and on the newest trial. The trial still fails on many valid programs. I left out a difference where the spec sides with today's answer, because that is something the trial lacks. Counts are of programs in this repository. On the compiler's own source only part 5 was counted, by C132.

## 1. Settled on 2026-12-24

Both were questions for Robert. He has no strong view and gave a rule: take the most consistent option, and if both are fine, the cheapest to build and run. By that rule:

### A `readonly` list whose numbers would have to widen inside a union: refused
```vl
function show(xs: readonly (f64 | string)[]) { for x in xs { print(x) } }
const a: (i32 | string)[] = [7, "s"]
show(a)
```
- **Today:** runs. Each element is converted as it is read. **New core:** refused, by T6.2: a union must be stored the same way. An `i32[]` given to `readonly (f64 | string)[]` is refused today already.
- **What a user does:** add `i32` to the parameter's type. `readonly (i32 | f64 | string)[]` accepts the list, in the trial and today, and the error should say so (`messages.md`). Or make a new list: `show(a.map((x): f64 | string => x))`.
- **Tests to change:** `unions/readonly-union-list-member-widened`, `unions/readonly-union-view-reads-widened`, `unions/nullable-number-leaf-nested-into-wider` and `lists/readonly-view-of-existing-list-keeps-source`. Three probes use it too.

### A branch that the call's types rule out: skipped
Today a write in such a branch still counts, so some correct programs are refused:
```vl
function add(xs, v) { if v is string { xs.push(v) } }
const xs = []
add(xs, 1)              // never pushes
xs.push(2)
print(xs[0] + 1)        // refused today, 3 in the new core
```
**The catch:** in rare programs an `f64[]` becomes an `i32[]`, and the answer changes. There is no warning for it.
```vl
function add(xs, v) { if v is f64 { xs.push(v) } }
const xs = []
add(xs, 1)              // never pushes
xs.push(2)
print(xs[0] / 4)        // 0.5 today, 0 in the new core
```
- **Only the types of the call skip a branch, never a condition on a value.** `if DEBUG { xs.push(0.5) }` still counts when `DEBUG` is `false`, as today (`review/y9`).
- **A mistake that only shows for some types is reported once a call uses them.** `function f(a) { const x = if a is string { 1 } else { "s" }; return x * 2 }` works for `f("q")` and is refused for `f(3)`.
- **Real mistakes are still found:** if the branch that does run pushes the wrong type too, `xs.push(2)` is refused, today and after (`k-wrong-both.vl`). The review tried 13 programs to make a skipped write go wrong, and found none.
- **Who is affected:** no test in this repository changes its output for this.
- T9.14 and T6.1 count every write wherever it is written. Their wording changes with chapter 4.

## 2. Decided: runs today, then refused

| What | Decided by | In the repository |
|---|---|---|
| **An exported empty list that only another module fills:** `export const box = []`, then `box.push(3)` in the importer. Annotate it: `export const box: i32[] = []` | M7.1 | 1 test, 1 probe |
| **An export that reads a `let` nobody has given a value:** `let n: i32`, then `export function e(): i32 { return n }` | S3.2 | 1 known bug (D20995) |
| **A function kept in a `let` that reads a `const` made further down by a call that prints:** `let get = () => xs`, then `const xs = make()`. Move the `let` down, or make it a `const`. Today accepts it when the `let` is never assigned again | S3.2 | none found; C128's random programs find it (`tools/core-tests`, `--order`) |
| **An `(i32 \| string)[]` given to `readonly (f64 \| string)[]`.** Add `i32` to the parameter's type | T6.2 (part 1) | 4 tests, 3 probes |
| **A function of a written type `F` put into a list of known functions:** `const r = [inc]`, then `r[0] = f` where `f` is a parameter `(x: i32) => i32`. Annotate the list | T9.14, chapter 4's rule 2 | 1 test, `closures/user-list-element-0-written-in-generic-of-other-param` |
| **A tested value handed on, when a wider record came in under another member's name:** `x: C \| S` tested with `is S`, where the caller's `C` is really a `{ r: i32, w: i32 \| string }`. Today `is S` is false for it. In the new core it is true while `w` holds an `i32`, and handing it on as an `S` is refused (`tools/c135/programs/m5/a7.vl`, `a8.vl`) | T3.4 and N1.2 | none found |
| **A list of a brand beside a list of its base:** `M[] \| i32[]` with `type M = new i32`. Today accepts it and answers yes to both `is M[]` and `is i32[]` | T10.2's reason: brands are gone when the program runs. Its text names only the types themselves, and gets a sentence in chapter 4. Robert is told, not asked | none found |
| **A method written for a record with fewer fields:** `type P = { x: i32 }`, `type Q = { x: i32, y: i32 }`, `function show(self: P)`, then `q.show()` on a `Q`. Call it as `show(q)`. If the module that declares `Q` exports its own `show`, that one runs instead of `P`'s, with no error | M5.1 and E11.6: a declared record is its own kind | none that runs today, of 2,558 files with a method or an import (tests, std, compiler, scripts, spec and guide examples), counted by a compiler that refuses it (C134) |
| **A plain function and a method of one name, both imported:** `import { area } from "./a"` for `area(w: i32, h: i32)`, and `import { area } from "./b"` for `area(self: string)`. Rename one with `as`; the plain one can't be called today either | M5.1, wording in `lookup-spec-wording.md` | none, of 1,824 files with an import or a re-export, counted by a compiler that refuses it (C134). A plain function of the module beside an imported method stays allowed; 7 tests have that |
| **A store into a record that is two members of its union, where one of them can't hold the value:** `type K = { a: i32, b: f64 \| null }`, `type S = { a: i32, b: string \| null, z: i32 }`, `const s: K \| S = { a: 1, b: null, z: 3 }`, then `s.b = "str"` inside `if s is S`. The value is both a `K` and an `S`, so the store would leave a `K` with a string in `b`. Annotate the variable as `S` | N2.2 | none (`tools/late-reviews/14083/e1.vl`) |
| **An existing record beside a new one whose field has another type:** `src() ?? { r: "s" }` or `src() ?? { r: null }`, where `src` gives an `{ r: i32 } \| null`. The same with `if` is refused today already. Give the result a type of its own: `const g: { r: i32 \| string } = { r: src()?.r ?? "s" }`. Where the left side is new as well, as an entry of a `Map()` filled here, it runs | T4.10, whose second example is this with an `if` (C162) | 47 tests, most of them named `coalesce-merged-row-*` and `coalesce-default-row-*` |
| **A union member told apart by a nested field, then read for a field that only that member's own type names:** `e: Req \| Job`, `if e is { user: { role: "admin" } } { print(e.user.name) }`, where only `Req` declares `user`. A `Job` may carry a `user` that its type doesn't name, so the test shows a `role` and no `name`. Test `e is Req`, or write `name: string` in the pattern | N2.2 and T3.4 (CORE-4c) | 1 test, `unions/is-nested-record-pattern-keeps-its-member` |
| **A new name for what a test or a cast found in a list or a map:** `if j is Map<string, Map<string, f64>> { const m = j["a"]; … print(m["x"]) }`, or `const c = x as? A`, where `x` holds a list of another type whose elements happen to be right. The name has the declared type, since whoever else holds the list may write to it. Test the new name, or read through the old one | N1.2 (CORE-4c) | 2 tests, `unions/deep-is-json-read-out-container-reads`, `unions/list-with-a-null-record-field-fails-a-list-with-none` |
| **Elements of an `f64[]` that passed a test for a list of literals, given to that literal type:** `q: f64[] \| K[]` with `K = 1 \| 2`, `if q is K[] { for x in q { kv(x) } }`. An `f64` that holds a 1 passes `is K[]` and stays an `f64` | T3.3 (CORE-4c) | 1 test, `unions/list-union-walk-flat-positions` |
| **An empty list beside a value that may be one of two list types:** `if v.length > 1 { [] } else { w }` with `w: L \| i32[]`, since nothing says which of the two the `[]` is. Annotate the result | T3.1a (C163, PR #14218) | 1 test, `narrowing/narrowed-union-handed-on-by-the-members-tested`, line 101 |
| **A list of a literal type beside a wider value for one `T`:** `f(c, [k])` for `f<T>(x: T, xs: T[])`, with `k: K` and `c` of a wider record type | T6.2: a mutable list never widens (C162) | 10 tests |
| **A record that is no literal, given to a narrower field type,** where today copies it: `d` of type `{ f: i32 }`, and an entry that another line made a `{ f: i32 \| null }`, meeting at one place | T4.5 (C162) | 9 tests |
| **A record or a list that a variable of the module holds, given back by a function and then to a wider type:** `let q = [{ v: 3 }]`, `function g() { return q }`, `const v: D[] = g()` with `D` an `{ v: i64 }`. Annotate `q` | T4.5: it is held already (C162) | 5 tests |
| **A `<T>` parameter that the body hands to a wider type:** `function back<T>(v: T): T { k(v); return v }`, where `k` takes a wider record | T4.5, its example `widen<T>` (C162) | 5 tests |

## 3. Decided: another answer

| What | Today | New | Decided by | In the repository |
|---|---|---|---|---|
| **`is` turns parsed JSON into a record:** `if j is { port: i32 } { print(j.port) }` | `8080` | the `else` arm | Robert, 2026-12-24. `at(j, "port")` is in std:json now; `fromJson<T>` is to follow | about 12 tests, none in std or scripts |
| **An empty list that met a typed one:** a function returns `[]` or `[1]`, and the result is tested with `is string[]` | `true` | `false` | T6.1, approved 2026-12-22 | about 15 tests |
| **An `f64` meets a value typed `1 \| 2`,** and the result is divided by 4 | `0.5` for a 2 | `0`, as with an `i32` today. In a list `[a, b]`, `xs[1] is f64` also turns from `true` to `false` | T3.6 | none found |
| **Adding two `if`s of constants past the range of `i32`** | wraps to -2147483648 | 2147483648 | E9.1, whose Status names it | the spec's own example |
| **A known function beside one of a written type, in one result:** `[1, 2].map((i) => if i == 1 { hlf } else { g })`, where `hlf` halves an `f64` and `g` is an `(x: i32) => i32`; then `m[0](7)` | `3.5` | `3` | T9.14, chapter 4's rule 2 | none found |
| **A list that starts empty, is filled with a known function, and then goes to a `readonly F[]`, a union or a generic function:** `const c = []`, `c.push(hlf)`, then `c[0](7)`, with `F` an `(x: i32) => f64` or wider | `3` | `3.5` | T6.1: a typed place it goes to gives it its type | none found; three programs in `tools/c135/review/names/` |
| **One function kept at two places that convert it,** compared with `===` | `false` | `true` | T8.4 | none found |
| **`==` on two records whose types differ in a field:** `{ f: 1 }` as an `{ f: i32 }` beside one as an `{ f: i32 \| null }`, or a literal type beside `string` | `true` | `false`: records of two types are never equal | T4.3 | 3 tests (`structs/eq-fields-stored-apart`, `structs/eq-union-field-vs-member-field`, `generics/eq-instance-records-stored-apart`) |
| **`is` on a `readonly` view that widened:** `const v: readonly f64[] = ints`, then `v is readonly i32[]` | `false` | `true` | T3.4: it tests the value, not the declaration | not counted |
| **`is` finds a field the type had hidden, declared wider:** an `{ a: i32 \| string, b: i32 }` held as `{ b: i32 }`, then tested for `{ a: i32, b: i32 }` while `a` is 1 | `false` | `true` | T3.4, and Robert's ruling on records that fit | not counted |
| **A bound's method when the library has one too:** `describe(3)` with a `show(self: i32)` in both modules | the library's | the caller's | T9.2 (integrator, 2026-12-24) | not counted |
| **A whole number typed `i64` tested for a literal of a typed `1 \| 2`:** `const m: Map<string, i64>` holding 1 and `s: 1 \| 2`, then `(m["a"] ?? s) is 1`; also through an `if` or a `match` | `true` | `false`: the value is an `i64`, and the literal type `1` is an `i32` | T3.6, T3.3 (integrator, 2026-12-25) | not counted |
| **An `if` over two named records of one shape,** then `j.show()` | the first arm's `show` | refused, unless one `show` in scope takes the shape | M5.4, `lookup-spec-wording.md` | not counted |
| **Two records whose fields are stored differently are unequal:** `{ f: "a" \| "b" }` beside `{ f: string }`, both holding `"a"` | `true` | `false` | T4.3; the gap is D20103 | 3 tests change their expected output at the switch: structs/eq-fields-stored-apart, structs/eq-union-field-vs-member-field, generics/eq-instance-records-stored-apart |

Program for the third row, since it is the quietest change:
```vl
function pick(c: boolean, a: f64, b: 1 | 2) { return if c { a } else { b } }
print(pick(false, 0.5, 2) / 4)
```

## 4. Refused today, then runs

| What | Example | Decided by |
|---|---|---|
| A map entry right after it is written | `m["k"] = 7`, then `m["k"] + 1` | N4.1, and N1.1's planned part for tests |
| A list of literals used as a list of a wider type | `const xs = [1, 2]`, then `const ys: f64[] = xs` (`xs` is then an `f64[]` everywhere) | T6.2 and its Status |
| Optional arguments through a function value | `const add = (a: i32, b?: i32) => a + (b ?? 10)`, then `add(1)` | E11.1, Status |
| A list or map of functions passed where a function type is written | `const c = [hlf]`, then `const d: F[] = c` | T8.3; T6.1 for a `Map()` filled first. Two tests expect the refusal and change: `closures/error-bound-map-of-open-fns-into-wider-parameter`, `functions/error-list-of-records-set-field-alias-written-through-annotated` |
| One variable that holds records of two layouts | `let j: K = { b: 0 }`, then `j = w` with a wider `w` | T4.6, Status |
| A list literal, an `if` or a function's returns with records of two layouts | `[a, z]` with `a: { k, x, y }` and `z: { x, y }` is a list of `{ x, y }`; today refused (`objects/error-record-join-two-layouts`, `objects/error-width-record-slot-two-layouts`) | T4.10 |
| A walk over an empty map whose type a later call gives, and a list spread into one of wider records | `maps/for-in-over-an-undecided-map-asks-for-a-type`, `objects/error-width-record-list-spread` run; today refused | T6.1, T4.6 |
| A type parameter that no argument says anything about, and a call whose new list goes to a place of another type | `generics/error-type-parameter-no-argument-fixes`, `distilled/error-a006484` run; today refused | T9.6 |
| An alias with a type parameter that its body never uses | `Rows<P>` and `Rows<i32>` are one type where `Rows<T>` is `{ base: i32, count: i32 }`, so `generics/phantom-alias-param-binds-at-check` runs | T4.1 |
| `.map` and `.filter` of a list that nothing is ever put in | `[].map((e) => 1).length` is 0, and `f([])` where `f` maps its argument; today some of these run and some are refused (`closures/error-hole-fn-empty-list-element-called-in-callback`) | T6.1 |
| A map read by an element of a list whose type a later line gives | `inference/error-undecided-element-as-a-map-key` runs; today refused | T6.1 |
| Two maps stored alike, told apart by `is`, and similar | 20 test programs in `refusals-that-go.md` | N2.2 |
| Functions that walk a type's fields, in more places | the spec's `sum([1, 2, 3])` | T9.11, Status |
| Start order: a harmless write inside a function no longer stops a move | known bugs D20570, D20571, D20573, D20574, D20575, D20891 | Robert's ruling; S3.6's wording is widened in chapter 5 |
| A method beside a record's type, when a function in scope has the name for another record | `area(self: Rect)` in scope and `v.area()` on a `V` with fewer fields: `V`'s own `area` runs | E11.4, E11.6. The test `modules/ufcs-type-bound-no-reroute-structural-error` expects the refusal and changes; also D21090 |
| A named record type as a bound | `type Named = { name: string }`, `<T: Named>`: runs, as the same type written in place does | T9.2 (integrator, 2026-12-24). The test `constraints/error-member-on-field-member-alias-bound` expects "`Showable` is not a bound" and changes to the inline form's words | not counted |
| One generic with a method bound, given two different methods for one type in one program | `look(m, p)` in two modules, each with its own `key(self: P)`: each call uses its caller's | T9.2, `lookup-spec-wording.md`. Robert is told with chapter 4: entries stored under one `key` aren't found under the other |

663 of the 691 filed bugs are in code the new core replaces. They are its test list (`plans/known-cases-by-owner.md`), so I don't repeat them here.

## 5. Must stay as today

Ruled by the integrator: a program that runs must not start asking for a new test. Chapter 4 builds this. C135 built it in the trial: it works, and costs about 335 to 580 finished lines against the 150 planned (`chapter-4-build.md`, part 10). If that is too dear, the choice goes to Robert, with numbers.

**A value is tested, then another object's field is written:**
```vl
type O = { v: i32 | null }
function f(o: O): i32 {
  const q: O = { v: 2 }
  if o.v != null {
    q.v = null          // `q` can't be `o`
    return o.v + 1      // runs today; the trial refuses it
  }
  return 0
}
```
- Today sees that `q` was made here. It refuses the same thing between two parameters, where they could be one object, and that stays too.
- **The same for two literal places of one list or map:** a test of `xs[0]`, then `xs[1] = null`; `m["a"]`, then `m["b"] = "s"`. Two different literal places are never the same one, so this holds even when the lists are one. A `pop` or a computed index still ends the fact.
- **For objects, one local rule is enough.** The write ends no fact when one of the two objects, the tested one or the written one, is a `const` that this body filled with a literal and never handed on. Handing on is any use except reading or writing its fields or elements: passing it, storing it, returning it, giving it a second name, calling a getter on it, or using it in an inner function. Nothing else can then be that object.
- **It has to work in both directions.** The review proposed it for the written object. That covers 6 of the 11 test functions below. Four test a fresh object and write through a parameter or a getter's result, and one makes the written object inside a function that is called, so a called function's own objects must not appear among what it writes.
- **It needs no origins.** Those are read after the walk, too late to decide a type.
- **Must stay refused, as today:** the review's `o1`, `o2`, `o3` and `o5`, and `fr/b` and `fr/c`, where the object was handed on.
- **Nine test files need it, in 16 functions.** With the rule built in the trial (C135), all nine give the right answers. None of the std test programs do. **In the compiler's own checker none does:** C132 ran the trial on `typecheck.vl` with everything it imports (213,117 lines, 209 modules), and it refused no read, for objects or for literal places. That count used an older trial's rules for tested values. The same copy does refuse the three small programs. The code generator, another 310,000 lines, was still running then.

| Test file | Functions | Rule |
|---|---|---|
| `soundness/alias-write-shadowing-root-keeps-outer-narrowing` | `go` | written object is fresh |
| `soundness/alias-write-ends-place-narrowing` | `paramThenFresh`, `nestedFresh`, `freshDistinct`, `freshCells`, `otherType` | written object is fresh |
| the same | `freshThenParam` | tested object is fresh |
| the same | `otherKey` | literal places |
| `soundness/getter-name-field-keeps-sole-reference` | `g`, `v` | tested object is fresh |
| `soundness/getter-alias-write-ends-place-narrowing` | `apart` | tested object is fresh |
| `objects/place-narrowed-nullable-array-element` | `elemShadow` | written object is fresh, in a called function |
| `soundness/map-set-ends-value-narrowing` | `otherKey` | literal places |
| `unions/flow-join-write-after-retire` | `otherCell` | literal places |
| `soundness/alias-write-shape-keeps-narrowing` | `putB` | literal places, in a called function |
| `maps/subscript-narrow-at-key-write` | `clr` | literal places, in a called function |

- N1.1's reason says that a write at any index ends the fact. It needs a sentence about literal places.

## 6. Other messages

- **A wrong argument is reported at the call,** also where today points inside the function.
- **The long messages about sets of functions go.** They become "doesn't fit", or an error at the call.
- **The advice for shared lists gets shorter:** copy it, or take a `readonly` list.
- A message may name a different one of several mistakes first.
- **`floor(x) as! i32` that fails** prints the same message, but stops by `unreachable` and not by the float conversion. 2 tests name the old trap.

## 7. Left out, and why

- **Which method wins in `x.f(a)`:** nothing changes. Robert kept E11.6 as it is (2026-12-24).
- **`s === "a"` on texts, `u8[]` into an `i32[]`, a mutable list or map into a wider one:** refused today and after. The trial accepts some of them, and must not.
- **A record that fits two members of a union:** both compilers answer yes to both tests, as Robert ruled.
- **A function that fits two function types of a union only by converting its result:** refused today and after (T3.1). The spec's text doesn't say so. Saying it settles something the text leaves open, so it isn't in the wording PR.
- **`9000000000 | 1` into an `f64`:** runs today and stays so, because each value fits exactly. Ruled by the integrator.
- **A tested `C | S` handed on as an `S`, where `C` holds one of `S`'s fields at a wider type:** refused today and after, by N1.2 (`review/h3`, `review/m1`). The trial accepts it, and must not. Where `C` has no such field, as with `C = { r: i32 }` and `S = { r: i32, w: i32 }`, it runs today and must keep running.
- **A function nobody calls that is wrong at every type:** refused today and after. The trial misses some.
- **Speed and size of the output:** the stop reports.

## 8. How sure this is

- Rows from `chapter-1-differences.md` compare types, not programs. I found a program for each row that is on this page.
- The start-order row comes from C113's runs. I couldn't build that trial here.
- "None found" means that no test's output changed for this reason in the trial, or that a text search found nothing.
- The small programs are in `tools/c133/`. `both2.sh` runs them on both compilers.

## 9. Found by chapter 2 (CORE-2, numbers and calls)

From about 8,000 random programs run on both compilers. In each row the core follows the spec's text. No test in the repository changes its output for any of them.

| Program | Today | New | Rule |
|---|---|---|---|
| `let v = 0.1`, then `const x: f32 = -v` | runs, `-0.1` | refused: `-v` is an `f64` | T2.5: an operand doesn't retype a `let`. Writing `let v: f32 = 0.1` runs |
| `function rows<T>(b: { v: T }[], _a: T): T { return b[0].v }`, then `rows([{ v: 0.1 }], f) / 3.0` with an `f: f32` | prints 0.03333333333333333 | prints 0.033333335 | T9.1: `T` is `f32`, so the number is one too. Today does so for `{ v: 0.1 }` alone, not inside a list |
| `let v = 1`, `const x: i64 = -v`, then `print(v + 2147483647)` | 2147483648 | -2147483648 | T2.5, the same |
| `(-1 >>> 1) * 4`, constants only | wraps to -4 | refused: it overflows | E9.1 |
| `-96 >> (0o17 % (-15 * 0xFFFFFFFF))`, constants only | -96 | -1 | T2.3: a radix literal in a count makes no tree a radix tree, so it is computed exactly |
| `(5 >>> a) << b` with `a`, `b` typed `i64` | 2147483648 | -2147483648 | E6: a shift keeps its left side's width |
| `(if c { 12 - 0xFF } else { 3000000000 / 3 }) << 2`, printed, `c` false | -294967296 | 4000000000 | T2.3 |
| `function f(x, n: i32): i64 { if n > 0 { return f(1, n - 1) }`, `const m: i64 = x`, `return x + 2147483647 }`, called as `f(y, 1)` with `y` an `i32` | -2147483648 | 2147483648 | T9.5a, whose Status says that today a literal in a recursive call stays an `i32` |

| `if false { 15 & -9223372036854775806 } else { 0x80000000 }`, printed | -2147483648 | 2147483648 | T2.3, E9.1: a part that needs 64 bits makes the whole tree 64 bits |
| `(19 * 0xFFFFFFFF) >> (6 & 5000000000)`, printed | 81604378605 | -19 | T2.3: a count chooses no width, so the tree is an `i32` |
| `-2 / (~0x7FFFFFFF * 18)` | refused at the divisor | refused at the division | the divisor wraps to 0 at `i32` |
| `9223372036854775808 as% i64` | refused | runs | E8.4 |

The first row is the only one that refuses a program that runs and means what it says.

**Refused in both, at another spot** (12 of the chapter's 348 tests; the tests are unchanged):

| Test | Today points at | The core points at |
|---|---|---|
| `error-equality-literal-not-exact-at-float` | the comparison | the constant |
| `error-radix-tree-inexact-beside-float` | the sum | the constant in it |
| `step-out-of-range-reject` | the loop | the step |
| `error-void-operand-of-callee-ending-in-a-call` | the `!` | what it negates |
| `error-shift-count-tree-beside-constant` | the count | the whole constant shift |
| `error-radix-join-inexact-beside-float` | the arm | the `if` |
| `f64-literal-overflow-reject` | the literal | its minus sign |
| `literal-binding-conflicting-uses` | the declaration and the use | the use |
| `numeric-capability-violation`, `hole-arg-concrete-param-reject` | the call | the function's body (chapter 6 moves it to the call) |
| `error-member-call-builtin-on-hole-param-misuse` | the call | the argument that is wrong |

## 10. Found by chapter 3 (CORE-3, lists and records)

From about 5,000 random programs run on both compilers, and two reviews. In each row the core follows the spec's text.

| Program | Today | New | Rule |
|---|---|---|---|
| `const xs = []`, `const p = { a: 1 }`, `const q = { a: 2, b: 3 }`, `xs.push(p)`, `xs.push(q)`, `xs[1].a = 4`, `print(q.a)` | 2, the list holds a copy | 4 | T4.5: a record is shared |
| `const w = { x: 1, y: 2 }`, spread or passed as a rest argument into a `K[]` with `type K = { x: i32 }` | refused | runs | T4.6 |
| `const xs = []`, `xs.push(1)`, `xs.push(2.5)` | refused | runs, an `f64[]` | T6.1 |
| `const m = Map()`, `m.has("a")`, then `for k in m.keys() { print(k.length) }` with no write to `m` | runs: the key type comes from `has` | refused: annotate `m`, since looking into it fixes no type | T6.1 |
| `const xs = [1, 2]`, then handed to an `i64[]` | refused | runs | T4.5 |
| `const w: i32[] = [...bs]` with `bs: u8[]` | refused | runs | T1.3 |
| `all[0].clear()` on a list that `all` shares | the shared list keeps its elements | it is empty | T4.5 |
| `f(c: xs[0], a: xs[0] = 6, b: xs[0])` | 665 | 666 | E11: arguments run in the order written |
| `let l = [1]`, `const e: i32[] = []`, `l.push(((l = e).length))`, `return l.pop()` | runs and traps | refused: the list may be empty | N3.5 |
| `inference/error-undecided-element-as-a-map-key`: a list whose elements take their type from a later use, read as a map key before it | refused | runs, 4 4 true true | T6.1 |

## 11. Found by chapter 4, functions as values (CORE-4b)

From the repository's programs and about 5,000 random programs run on both compilers.

| Program | Today | New | Rule |
|---|---|---|---|
| `const ys: f64[] = xs.map((x) => x)` with `xs: i32[]` | refused | runs, an `f64[]` | T9.6 |
| `const f = (x) => …` at the top of a file, called on a line above it | refused | runs, `f` moves up | module start order |
| a function inside another, called above a `const` that it reads | runs | refused: the name has no value yet | as for a top-level name |
| named arguments, `third(b: e("b"), a: e("a"))` with type parameters | runs `a` first | runs in the order written | E10.1 |
| `[1.5, 2, 3].reduce((a, x) => a + x, 0)` | refused | runs, an `f64` | T9.6 |
| a lambda that returns a lambda, called at different types | refused | runs | T9.14 |
| `const _g = atan2`, a function that nothing calls | refused | runs | T8.1 |
| a `() => { f: i32 }` at `() => { f: i64 }`, making its record new | refused | runs | T9.6 |
| a generic function as a value whose method is overloaded | refused | runs | T9.14 |
| a call whose type parameter only the result names | refused | runs | T9.6 |
| a map or list of un-annotated functions at `Map<string, (i32) => f64>` | refused | runs | T8.3 |
| `const r = [num]`, then `r.push(text)`, a function with another result (3 repository cases) | refused | runs, a call may give either | T9.14; `const xs: ((i32) => i32)[] = [num]` still refuses it |
| a list or record of un-annotated functions at a written function type, also a wider one (about 14 repository cases) | refused | runs | T8.3 |
| a member read on what a generic function gives, called through a reassigned `let` (`generics/error-member-call-through-reassigned-alias`) | refused | runs | E11.6 |
| `((7 % -65536) << (0x7FFFFFFFFFFFFFFF % 12)) * 195225787` | 174922305152, at 64 bits | -1171353984, at 32 bits | T2.3: a literal in a shift's count chooses no width |

## Found by chapter 5's host side and nominal types (CORE-5c)

| Program | Today | New | Rule |
|---|---|---|---|
| `export function step2(d: string, d1, y) { return "\{d}\{d1}" }`, which nothing calls: an exported function with a parameter whose type neither a call nor its uses tell | sometimes runs, mostly refused | refused: the host calls it, so each parameter needs a type | the host needs one signature |
| `const a: i32 = 6`, `export const c: i32 = a + a` | an immutable global of the module | a mutable one | none; the value is the same |
| `(a ?? p).g` or `id(a).g` where `a` is a parameter with no written type and `g` a getter | refused | runs; `a.g`, `a!.g` and `a?.g` are refused | E11.5 |
| an `i32` returned at a type parameter bound to a nominal type (`flat-generic-rows-branded*`) | runs | refused, it needs a cast | T10.2 |

`function "+"<T>(self: T, other: T)` that nothing dispatches to is refused, as today (`operators.vl:idleOperators`).

## Found by chapter 4, unions (CORE-4c)

From the repository's programs run on both cores. Each is decided by a rule or a ruling that stands; the programs are named with their rule in `scripts/both-cores/known.txt`.

| Program | Today | New | Rule |
|---|---|---|---|
| `[]` that meets a typed list, then `is` at another list type | `true` | `false`, it has the typed one's type | T6.1, Robert 2026-12-22 |
| a record held as `B` that also fits `A`: `match u { A => …, B => … }` | `B` | `A`, the first arm that it fits | N2.2, Robert 2026-12-23 |
| a value tested at a nominal type whose base it fits | `false` in some places | `true` | T10.2 |
| a new record with fewer or narrower fields than its place, then `is` at its own fields' types | runs, `true` | refused, the test can't hold: the record has its place's type | T4.5 |
| `if a { 0x9E3779B9 } else { if b { … } else { … } }` beside decimals | -1640531527 | refused by name, for now | T2.3, T3.6 |
| `is` or `match` in a function whose caller gives a type that never passes | refused | `false`, or the arm is passed over | N2.2 |
| `is` between maps of literals and of their base | refused | tested by what the map holds | N2.2 |
| `f(1, "x")` with `function f<T>(...xs: T[])` | refused | runs, `T` is `i32 \| string` | T9.6 |
| `match x { _ => 1, B => 2 }` | refused | runs, the last arm never does | S7.7 |

A list that nothing was put in, delivered at another list type, is refused by name for now.

## Found by chapter 3, lists, records and maps (CORE-3)

| Program | Today | New | Rule |
|---|---|---|---|
| a list that holds only `null` so far, passed to a function that pushes: `const a = []`, `a.push(null)`, `call(a)` where `call` pushes `null` | refused | runs; the callee's write counts as the first, so after the callee pushes 1 a later `a.push("s")` is refused | T6.1 |
| `__array_copy__` with an argument that grows the target list | copies into the list as it was | copies into the grown list | arguments run first |
| `finish` in a later pass of a `while`, with every field assigned (tools/late-reviews/14063/b54.vl) | prints 5, the value of an earlier pass's record is lost | prints 50 | the record is whole at `finish` |
| a function that assigns a field of a top-level record under construction (`variables/rec-cons-function-store-error`) | two errors: at the assignment, and at the call | one error, at the assignment | the second one follows from the first |

## Found by chapter 4, `null` and facts (CORE-4)

| Program | Today | New | Rule |
|---|---|---|---|
| `export let s = null` that only importing modules assign a string to (tools/late-reviews/14046/m2/) | runs | refused: "`s`: expected null, got "main"". A store in the variable's own module gives it its type, or it is written `let s: string \| null = null` | M7.1, a module's types come from itself and its imports |
| `o.k = 5`, then `if o.k == null { const s: string = 5 }` | refused | refused, the same; a mistake in a read of `o.k` itself inside that branch is not reported | T9.14 covers calls only |
| `h ?? xs.map(f)` where `h` is `V[] \| null` and `f` gives `V \| null` | runs | refused: "expected V, got V \| null" (integrator, 2026-12-26) | a mutable list never widens |
| a function with a written result `T \| null` whose body ends with no `return` | gives null | gives null; for a result of a record type or null in a function with type parameters still "not all code paths return a value", for now | as today |

A test of `xs[0]`, a write of `xs[1]` or a `push`, then a read of `xs[0]` runs as today (part 5; integrator, 2026-12-25 19:40Z). `pop`, a computed index and a call that may write the list end what was known of `xs[0]`.

## `fromJson` and `fromJsonValue` of std:json (PR #14167)

| Program | Today | New | Rule |
|---|---|---|---|
| any call of `fromJson<T>` or `fromJsonValue<T>` | refused: "need a newer compiler than this one" | runs | STD3.10 |

At the switch: delete `needsLiterals` and its two calls from `std/json.vl`; drop `[planned]` and the Status line from STD3.10 and STD2.4, and the `// diverges:` mark on STD3.10's example; turn the known cases D21166 and D21167 into std cases.

## The editor (C169)

| What | Today | New |
|---|---|---|
| hover on a function | a line on what it writes, reads and costs | no such line; the core's effects serve the start order alone. For Robert: is it worth building? |
| inlay hints | types | types, and the parameter's name before a literal argument |

## JavaScript handing a value to an export (PR #14219)

| What a host hands over | Today | New | Why |
|---|---|---|---|
| an `i32 \| null` or `f64 \| null` that an export returned, to one that takes `i32 \| string` or another union of the number and more | runs | refused: "the value was handed out at a position of another type" | the two are stored in different ways |
| a value of `"a" \| 1`, to one that takes `i32 \| string` | runs | refused, the same | the same |
