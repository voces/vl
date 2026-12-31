# Open work on the core

What the compiler's core ([architecture](../architecture/core/README.md)) still refuses, gets wrong or makes slower than
it could. Each entry names a program that shows it. A case is under `tests/cases/`.

## First to repair

| What | Example | What to write |
|---|---|---|
| a wrong number in a `let` begun by a literal that stays an `i32`, not an `i64` ([T2.5](../spec/types.md#t2-5)), where only a function inside its own function gives it to such a place and nothing writes it later, or where only a read below a test of its number does | in a function, `let x = 2147483647`, `const h = (): i64 => x`: `x * 2` is -2. `if x == 2147483647 { to64(x) }` for a `to64(v: i64)`, then `x += 1`: `x` is -2147483648 | `let x: i64 = 2147483647` |
| a list written beside a `u8[]` isn't one (T3.6): `f() ?? [1]` is an `i32[] \| u8[]`, which a `u8[]` refuses | `const x = f() ?? [1]`, `const y: u8[] = x` for `f(): u8[] \| null` | `const one: u8[] = [1]`, `const x = f() ?? one` |
| a method call on a union of two records, where each has a function of its own, calls the one that takes both, instead of being refused ([M5.1a](../spec/modules.md#m5-1a)) | `function f(v: P \| Q): string { return v.show() }` for `type P = { x: i32 }`, `type Q = { x: i32, y: i32 }` and a `show` for each: with a `Q`, `f(q)` gives `P` and `q.show()` gives `Q` | `if v is Q { const w: Q = v; return w.show() }` before it |
| a wrong number in a list that began empty and met a `u8[]`, where what is written to it is worked out from its own elements | `const e = []`, `const x = if c { e } else { u() }` for `u(): u8[]`, `e.push(200)`, `e.push(e[0] + e[0])`: `e[1]` is 144, not 400 | `const e: i32[] = []` |
| a value with the fields of both records of a union, which differ in the number type of a `readonly` field: it passes the test for either and is read as the first (T4.9) | `type A = { readonly n: i32, a: i32 }`, `type B = { readonly n: f64, b: i32 }`, `const v = { n: 3, a: 1, b: 2 }`, `const w: B = v`: for `x: A \| B`, `x.n is i32` of `w` is true, though `w` is a `B` | a field with a literal of its own in each, as `kind: "a"` |
| a `let` begun by a number that a generic call makes an `i64` is refused where a function inside, a list of another such call, a named choice or a variable that it was stored in needs an `i32` ([T2.5](../spec/types.md#t2-5)) | `let x = 5`, `l.fill(x)`, `m.fill(x)` for `l: i64[]`, `m: i32[]` | `let x: i32 = 5`, `l.fill(x as i64)` |
| a decimal by its name is refused where the place of a generic call needs an `f32` | `const n: f32[] = filled(2, HALF)` for a `const HALF = 0.5` | `const HALF: f32 = 0.5` |
| a test of an empty list in a record that is null in another branch: its arm takes the type of what it joins, and the test is then false, with a warning | `const b = if c { { v: [] } } else { null }`, `if b is { v: i32[] } { b.v } else { y }` for `y: string[]` gives `y` | `const e: i32[] = []`, `{ v: e }` |
| a call that leaves a type parameter open is accepted where nothing expects its result at another type, though the body returns what another member of the union took (T9.6) | `G(5)` for `function G<A>(v: A \| i32): A { return v }` gives the 5 | `function G(v: i32): i32` |
| a write of a record that fits every type of a list is refused if the program reads such a list, and the message names a `readonly` that isn't there ([E8.6a](../spec/expressions.md#e8-6a)) | `get().push({ n: 2 })` or `bs.push({ n: 2 })`, and `get().length`, for `get(): A[] \| B[]`, `type A = { n: i32 }`, `type B = { n: 1 \| 2 }`, where `get` gives a `bs: B[]`. So with `get()[0] = { n: 2 }` | `bs.length`: read the list only through a name of the one type |
| a value that the function built itself isn't kept at the type of a cast (E8.6a) | `const xs: i32[] = [1, 2]`, `return xs as! K[]` in a function that gives a `K[]` | `return [...(xs as! K[])]` |
| a plain `as` that may fail is "not built yet" where a type argument, or a part of one, is a union, and a test, an assignment or a value of which the text says nothing leaves open whether the value is still of the type parameter (E8.6). So is one of such a value in a lambda without parameter types that begins a variable without a type, or inside a function or lambda that has a parameter without a type, whatever the call gives | `if x == null { return null }`, `return x as i32` for `x: T \| null`, called with an `i32 \| string`; `const f = (x) => x as i32`; `xs.map((c: i32): i32 \| Err => dd(c) as i32)` for an `xs` without a type and a `dd` without a written result | `const d: i32 \| Err = dd(c)`, `d as i32`; or `as? i32` and a test for `null` |
| a failed plain `as` in a lambda without parameter types that is assigned, pushed to a list without a type, called in place or given to a parameter that says no types for it, hands back a value of a union where a call alone gives it that (E8.6, T9.5) | `let l = (_x): i32 \| string \| null => 0`, `l = (x): i32 \| string \| null => x as i32`: `l(u)` gives `"zz"`, not `null` | the type of `x` |
| a failed plain `as` hands back `null` where the members of a written union are one type in a call, or one of them is `null`, after a test that the text can't follow (E8.6) | `if x is f64 { return 0 }`, `return x as i32` for `x: T \| E`, called with an `f64` and a `string` | `x as? i32` and a test for `null` |
| one argument that says two types for `T`, which don't convert, through two members of a union is accepted with one of them, by an order that the program doesn't show, and no message (T9.6) | `get({ v: 1, a: 1, b: "s" })` for `function get<T>(x: A<T> \| B<T>): T \| null`, `type A<T> = { v: i32, a: T }`, `type B<T> = { v: i32, b: T }`: `T` is an `i32`. So at `P \| A<T> \| B<T>` | `get<string>(…)` or `get<i32>(…)` |
| a whole number for a type parameter that also types a lambda in the call stays an `i32`, though the function puts it in an `i64` ([T9.5a](../spec/functions.md#t9-5a)) | `ap(2147483647, (v) => v)` for `function ap<T>(x: T, f: (t: T) => T): i64 { const y: i64 = x; return x * 2 }` gives -2 | `ap<i64>(…)` |
| an empty list given to a function whose type parameter has a bound that says its type passes a test for any type ([T6.1a](../spec/records.md#t6-1a)) | `b is i32[]` for `const b = []` and `g(b)`, `function g<T: string[]>(x: T) { print("g") }`, is true | `const b: string[] = []` |
| in a union of two records, an arm that only looks into a list that nothing decided gives it the tested type (T6.1a) | `if b is N<boolean> { print(b.v.length) }`, then `if b is N<string> { print("s") }`, for `const b = mk()`, `type N<T> = { v: T[] }` and `mk<T>(): N<T> \| { z: string }` that gives an empty one: the first arm runs, the second doesn't. Refused where the second looks into the list or writes to it | write the type of `b` |
| a map whose key type nothing decided, with a union as its value: it fails a test that `Map<string, i32 \| null>` and `Map<T, i32>` pass (T6.1a) | `mk() is Map<string, i32>` is false for `function mk<T>(): Map<T, i32 \| null> { return Map() }` | write the type of the map |
| after a test that both records of a union in a field may pass, one with an open list and one without, an arm still has the whole union: a null is refused, and a `for` over the list is an internal error (T6.1a) | `if r is { w: { v: Set<i32>, n: i32 } } { for x in r.w.v { n += 1 } }` for `const r = mk(q)` and `mk<T>(q: boolean): { w: { v: Set<T>, n: i32 } \| { v: Set<i32>, z: string } }` | write the type of `r` |
| a test for a `new` type at `T \| null` or `T \| string`, where a call left `T` open, is false for a value in a list or a union (N2.2) | `xs[0] is N<i32 \| null>` for `const xs = [mk()]` and `mk<T>(): N<T \| null>` | `const xs: N<i32 \| null>[] = [mk()]` |
| a test for a `new` type whose arguments a call left open is false where it holds another with the argument in its name alone, or a function that takes it and may be missing (N2.2) | `mk() is N<i32>` for `type Id<T> = new i32`, `type N<T> = new { v: T[], next: Id<T> }`, or `new { v: T[], f: ((x: T) => i32) \| null }` with a null | `const b: N<i32> = mk()` |
| the compiler stops with a fault of its own at a call of a choice between a variable of a wider function type and two of one type, where one of the two holds a function known by name ([T9.14](../spec/functions.md#t9-14)): `known/D21178` | `(if a { w } else if b { known } else { s })(1)` for `w: W`, `known: S = str`, `s: S`, where `W` gives a `string \| null` and `S` a `string` | call each in its own branch |
| a call of a parameter that a test showed not to be null doesn't end what a test showed of a field, where the module exports the function ([N5.1a](../spec/narrowing.md#n5-1a)) | `if o.v != null { if f != null { f(1) }; return o.v }` for an exported `run(o: Rec, f: S \| null): i32` | a parameter `f: S` |
| a test for a `new` type beside a literal of its base takes the literal for one (T10.2) | `x is Id` for `const x: Id \| "none" = "none"`, `type Id = new string`, is true, and `x == "none"` too | ask `x == "none"` first |
| a record that passed a test at the base of a `new` type is not known for its own type, itself or inside another, where another member may hide a field of that name or the part is of several types ([N2.2a](../spec/narrowing.md#n2-2a)) | for `type Inner = { a: Id, t: i32 }`: past `o is { n: { a: i32 } }`, `o.n is Inner` and `o.n == inner` are false for an `o: { n: Inner } \| { b: i32 }`; past `o is { a: i32 }`, `q == o` is false for `const q = o` and an `o: Inner \| { b: i32 }`, with a warning that it always is; past `o is { a: i32 \| string }`, `o is { a: Id }` is false for an `o: { a: Id \| string, t: i32 } \| string` | ask for the `new` type first, or compare before the test |
| a value that fits two members of a union, one wider or with fewer fields, is compared as the one whose box it has ([E3.1a](../spec/expressions.md#e3-1a)) | `a == { x: 3, y: 3 }` is false for `const a: { x: i64 \| null } \| { x: i64, y: i64 } = { x: 3, y: 3 }`, and so is `a == t` for a `t: { x: i64, y: i64 }`. So with an `f64` | a field with a literal of its own in each, as `kind: "a"` |
| a test for a `new` type of several types is false where the value is of another `new` type made of that one and more (T10.2) | `b is NN` for `type NN = new (i32 \| f64)`, `type B = new (NN \| string)`, `const b = n as B` for an `n: NN` | a union that isn't nominal: `NN \| string` |
| `==` in a function without types takes a literal by its own type, not by the other side's | `eq(x, 3)` for `function eq(a, b) { return a == b }` and `const x: i64 \| string = 3` is false, `x == 3` is true | `const three: i64 = 3`, `eq(x, three)` |
| a test for a record whose function takes more is false where the record was written at a place whose function takes less (N2.2a) | `x is { f: (x: i32 \| null) => i32 }` for `x: { f: (x: i32) => i32 } \| string`, called with `{ f: (x: i32 \| null) => 1 }`. With a function that has a name the test is refused | a field with a literal, as `kind: "wide"` |

The two with a `u8[]` need one rule for lists of small integers beside lists that began empty.

- Two lists of one storage are equal where their places read them as lists of two number types in a union, such as
  `{ readonly l: readonly i32[] | string }` and the same with `i64` over two `{ l: i32[] }`.
  [E3.1a](../spec/expressions.md#e3-1a) makes them unequal. So with two maps of one storage.
- The compiler stops with a fault of its own at a set or map whose key holds a `v128` that the key's type doesn't name.

What an assignment showed of a module's `let` stays refused in a function below it
([N5.3](../spec/narrowing.md#n5-3)): `let s: string | null = null`, `s = "ab"`, `function n() { return s.length }`. That
is the rule, and the message names the test to write.

## Where the core differs from the spec on functions

Each has a `Status:` line at its rule in [functions.md](../spec/functions.md). The last waits for
the owner, who may change the rule instead.

| Rule | Example | Rule says | Core does |
|---|---|---|---|
| [T8.3](../spec/functions.md#t8-3), a function in an annotated union or a list, out of a variable of a wider function type | `u is S` for `const u: W \| B = w`, `const w: W = str`, where `str` gives a `string`, `S` is `(a: i32) => string`, `W` gives a `string \| null` and `B` a `boolean`; `v[0] is S` for `const v = [w]` | true, as `w is S` is | false |
| [T9.5a](../spec/functions.md#t9-5a), a literal in a call of a parameter | `h(f)` for `function f(x) { const b: i64 = x; return x * 2 }` and `function h(k) { return k(2000000000) }` | stays `i32`: -294967296 | 4000000000 |
| [T9.5b](../spec/functions.md#t9-5b), a number at an `f32 \| null` place | `k(3)` for `let s: f32 \| null = null` and `function k(x) { s = x }` | built as an `f32` | refused: expected f32 \| null, got i32 |
| [T9.5b](../spec/functions.md#t9-5b), a list literal with literals inside a list that isn't one kind | `sum([["a", null], { w: 3 }])` for `function sum(a) { const n: (("a" \| "b" \| null)[] \| { w: i32 })[] \| null = a }` | takes it | refused: got `((string \| null)[] \| { w: i32 })[]`. With `["a", null]` alone at `("a" \| "b" \| null)[] \| null` it works |
| [T9.14](../spec/functions.md#t9-14), a generic function read after an assignment | `const v: (b: boolean) => boolean = k` for `let k = plus`, `k = inner`, where only `inner` gives a boolean | reads `inner` | refused: got both |
| [T9.11e](../spec/functions.md#t9-11e), a write through another variable or to a part of a part | `const y = x`, `y.push(5)` in an arm `i32[]` of a `match` on the type of `x` | refused | checked at each call |
| [T9.11g](../spec/functions.md#t9-11g), types that grow several times before a branch ends them | `f<i32>(1)` for `function f<T>(n: i32): i32 { return match T { i32[][][][] => 4, _ => f<T[]>(n) } }` | takes it | refused as growing without end, with a message that says so. With `i32[][][]` it works |
| [T9.14a](../spec/functions.md#t9-14a), another module's list whose functions differ only in their results | `fs.push((q: string) => 2)` for `export const fs = [(q: string) => 1, (q: string) => "a"]` | takes it | "not built yet: a variable that holds one of several functions" |
| [T9.15](../spec/functions.md#t9-15), a `let` passed to an unannotated parameter that is called | `let m = b`, `m = a`, `t(m)` for `function a(x) { print("a") }`, `function b(x) { return x }` and `function t(f) { f(1) }` | prints a | refused: cannot assign to `f` |

## Valid programs that are not built

- A `u8`, `i8`, `u16` or `i16` field of a record built field by field, set where the record may be made already, as in a
  loop: `for i in 0 until 2 { r.b = i }` on a `let r: V` for `flat type V = { b: u8 }`
  (`compiler/core/build_records.vl:isWider` takes the `i32` of its variable for a second type). `std:json`'s `fromJson`
  relies on it to refuse such a field: taken, a 300 in the text would be read as 44, so it needs a check of its own first.
- A method whose `self` has the field at a type parameter that the receiver leaves open, on a union with such a member,
  where the type comes from outside the call and the function around it: for `function name<T>(self: P | D<T>, o: T[])`,
  `D<T>` with `t: T | null`, `M` with `t: null`, and `function f(v: P | M) { const xs = []; v.name(xs); return xs }`, a
  use of what `f` gives (`compiler/core/calls.vl:run`). Likewise a `T` that only a bound's own parameters, or the type
  expected of the result, would say. `v.name<i64>(xs)` works.
- A record at `P | D<T>` for `D<T> = { v: i32, t: T }`, where `T` has to be wider than the type of its field: `both(d,
  1.5)` for a `D<i32>` or `both(d, null)` ([T9.6](../spec/functions.md#t9-6)). A record written as the argument itself
  is made at a wider number type. One inside a list or another record is not, nor does it keep its texts: `f([{ v: 1, k:
  "c", t: 2 }])` for `(P | C<T>)[]` with `k: "c"` in `C<T>` needs `f<i32>(…)`.
- A record that has the fields of such a `D<T>` and fits it at no type is not taken as a `P`: `{ v: i32, a: i32, b:
  string }` for `D<T> = { v: i32, a: T, b: T }`, or a `D<string>` where `T: i32 | f64`. Nor is one that fits only for
  some of its values, as `{ v: i32, t: i32[] | null }` for `t: T[]`, or `{ v: i32, f: (() => void) | null }` for `f: (()
  => T) | null`. At `P | A<T> | B<T>`, with `a: T` in one and `b: T` in the other, a `{ v: i32, a: i32, b: string }`
  says the `T` of `A`, so another argument can't be a `string`. `f<i32>(x)` takes each that the types allow.
- A generic function whose own type parameter would be `void`, in a record beside a smaller one: for `f: (g: () => void)
  => T` in `F<T>` and `function run<A>(g: () => A): i32`, `get({ v: 1, f: run })` at `P | F<T>` takes the record for a
  `P`. `get<i32>(…)` works.
- For a place `(n: i32) => T`, a function with one more parameter, that a call can leave out, where its result isn't
  written or its own parameter is generic: `g(add)` with `function add(n: i32, by = 3) { return n + by }`, or `function
  a<A>(n: A, by: i32 = 3): A`. `function add(n: i32, by: i32 = 3): i32` works.
- `x is F<T>` for a record with a function field, in a program that calls the function with two such records whose
  functions take or give different types: "not built yet: a test between two function types".
- A read of a list or a record that a test showed not to be null inside a record of a union: `x.t.length` past `x is L`
  for `x: P | L`, `L = { v: i32, t: string[] }`, given a `{ v: i32, t: string[] | null }`. The compiler stops with an
  internal error.
- A function without parameters and one with a first parameter, of one name in one module: `function start()` beside
  `function start(self: string)` ([M5.1a](../spec/modules.md#m5-1a)). With one of them imported it works.
- A method of the module that declares union `U`, on what a test leaves of a `U | null` or a `U | C`, or on a `U` in the
  second record of a chain that a function gives (`type L<T> = { v: T, next: L<T> | null }`), or that only a written
  function type names (`const f: () => U = …`, `f().show()`), or where `U<T>` is its own argument, `U<U<i32>>`, and no
  member has it
  ([E11.4](../spec/expressions.md#e11-4)): `if x != null { x.show() }` for `x: U | null` finds only a `show` in scope,
  since a union in another has no name there. With `const y: U = x` before it, or `import { show }`, it works.
- `typeof` of the value being defined, whose type is the question itself: `known/D18684`, `known/D20805`.
- Storage that two views of one list, set or map would have to share: whole numbers read as decimals beside a list stored
  as it is (`known/D20692`, `known/D20693`, `unions/if-of-two-number-lists-into-a-union-of-literals-and-floats.vl`), a test
  that has to tell a list from a `readonly` one (`known/D20830`,
  `lists/record-list-into-a-union-holding-its-own-type-beside-a-view.vl`,
  `unions/number-list-boxed-as-the-wider-list-beside-a-literal-list.vl`), a write into several types of list
  (`unions/nested-one-list-member-union-positions.vl`), a set or map read at another element type
  (`sets/union-elements-take-the-list-s-members.vl`, `sets/readonly-view-member-beside-one-that-cannot-view.vl`,
  `narrowing/set-map-test-unwritten-then-arm-reads-it-empty.vl`), and `==` of parts stored apart
  (`lists/error-list-eq-elements-stored-apart.vl`).
- A function's type as a value of the program: a choice by a type that nothing has given yet
  (`generics/shape-fn-value-callback.vl`, `generics/shape-passers-bound.vl`), a test between two function types
  (`unions/lists-of-records-that-hold-lists-of-function-records.vl`), and a function written through its type (`known/D17013`).
- One of several functions in a variable (`closures/hole-fn-generic-pushed-list-spread.vl`,
  `generics/generic-fn-value-fits-other-typaram-binding.vl`, `generics/type-parameter-slot-reached-*`).
- Single ones: a test that only a `new` type inside the value decides (`known/D18926`), a type member with its own
  `toString` in a string (`known/D19786`), a record that keeps its literal's type in a map
  (`maps/map-binding-keeps-own-type-when-read-so.vl`), an assignment used as a value that gives a function
  (`closures/nested-generic-written-into-capture-cell-at-two-instances.vl`), and an untyped map in an exported generic
  function that returns `m.get(k) ?? []`.
- A result written wider than its value, from a call that leaves a type parameter open, has its written type:
  `function mk<T>(): T[] | null { return [] }`, then `mk().push("a")`, needs a test.
- A second function put in a list of a record that a function made, after a call that gives one of two such records:
  `const v = mk()`, `v.p.push(() => 7)`, then `both(v, null).p.push(() => 8)` for `u ?? v`.

## Valid programs that are refused

With "expected …, got …":

- A list or a record in a variable that holds a new record, at a union with a `new` type inside: `const l = [{ a: 1 }]` at an
  `(N | M)[]` for `type N = new { a: i32 }` and `type M = { a: i32, w: i32 | null }`. `usualIn` asks only the outermost type.
- A decimal by its name in a call at a place of another number type: `generics/destination-binds-literal-type-param.vl`. So is one whose place
  is that of the result of a function it is passed on to: `function two(x): f64[] { return id(x) }` with `two([3])`.
- A new record with an empty list, handed on by a function without types to a generic one, where nothing says the list's type
  and a number in the record takes another type: `h({ p: [], n: 1 })` for `function h(v) { gb(v) }` with
  `gb<T>(v: { p: T[], n: f32 })`. So is one of a parameter without a type, put in a list literal for one call and passed as
  it is to another.
- A `let` that begins as null reads as null until something is written (N4.1):
  `inference/null-let-read-takes-its-most-recent-write.vl`, `null/if-join-of-let-null-read-before-its-fill.vl`,
  `types/null-hole-fill-after-join-runs.vl`.
- A list that a test narrowed, after a write that fits and in a copy of one of its rows
  (`soundness/list-element-narrowing-row-copy-runs.vl`, `soundness/list-element-narrowing-survives-harmless-writes.vl`).
- A copy of a list of functions counts what the other is given:
  `closures/generic-list-slice-copy-own-instances.vl`, `closures/generic-list-sliced-called-at-two-types.vl`.
- A type parameter: one that is `never` in a function's result (`generics/optional-call-never-result-per-instance.vl`),
  one that only the result names, inside a record (`generics/return-only-type-param-bound-by-destination-runs.vl`), a test
  that no value passes (`generics/type-parameter-list-copy-into-concrete-param.vl`), and a union of maps as the argument (T9.9,
  `maps/map-twin-union-is-its-one-map.vl`).
- A new record that a place would make wider: one in a list whose length another function reads
  (`globals/start-instance-list-init-positions.vl`), one that a `let` gets later and the function returns
  (`unions/rowless-literal-at-variant-arm-in-each-position.vl`), one that a call gave and a lambda returns
  (`globals/heap-nullable-cell-q58-return.vl`), and a parameter that reaches the place inside a list or a record
  (`known/D18324`, `known/D20404`, `known/D20405`).
- A lambda without a written result that gives `string | null` beside a `string`
  (`generics/callback-return-only-type-var-keeps-order.vl`).
- A cast of a union to a record type narrower than one of its members, as `u as? B` for `u: A | C`, `type A = { n: i32 | string }`,
  `type B = { n: string }` and `type C = { m: i32 }` ([E8.6](../spec/expressions.md#e8-6)): a read of `n` from the result says
  that `C` has no `n`. With `if u is B { u.n }` it works.
- A list of literals asked whether it includes one: `ks.includes(1)` for a `const ks: (1 | 2)[]`.
- A number out of an `i64[]`, `f64[]`, `f32[]` or such a field that is a `(1 | 2)[]` by a test: it reads as a `1 | 2`, whose
  base is `i32` (N2.2b), so `==` with a variable of the list's own number type is refused, and `q[0] / 2` is refused.
- Single ones: a spread of `x ?? []` (`known/D20401`) and an argument that a lambda inside needs as an `i32`
  (`inference/integer-literal-argument-takes-an-i64-destinations-width.vl`).

- A list of zeros out of an untyped `Map()`, given a decimal: `v[0] = 1.25` for a `const v = m["k"]!` that holds a
  `__array_new_default__(3)`. Out of a list it works.
- A record with a null field beside what is read out of a list that heard only null, `m["x"] = xs[0] ?? { a: null }` for
  an untyped `Map()`, where a `readonly ({ a: i32 } | null)[]` place types `xs`. The record decides before `xs` has its
  type. So does an `i32` list, `ys.push(5)`, that then takes `xs[0]`, and a second list that heard only `xs[0]`, once a
  place views `xs` as `(i32 | null)[]`. The view may come before the read too, and the value may go inside a new list or
  record, as `if v != null { c.push([v]) }` for a `const v = xs[0]`.
- A wrong program that gets "compiler bug: the types of '' do not settle" and not a refusal: of three lists that each began
  with a null, `b` takes both `{ q: s[0] }` and `a[0]`, where they are not null, `a` takes `s[0]`, and then
  `s.push({ a: [] })`.
- Two lists in a third, `n.push(l1)` and `n.push(l2)`, where a push into `l2: ({ a: i32 | null } | null)[]` made the records
  of the untyped `l1` again at that type: `l1` takes it without the null.
- A list of number lists written out, with another in a spread: `[...f, ...n]` for `const f = [[1.5]]` and `const n = [[1, 2]]`
  (T3.6). With the types written it works.
- A list literal that a `let` got later, or that a function hands out, at a place of another number type (T6.2a): for
  `let q = [{ v: 1 }]`, `q = [{ v: 3 }]`, a `const c: { v: i64 }[] = q` in a function, and `const c: { v: i64 }[] = f()` for
  `function f() { return q }`. In one scope, or with a `const q` read in the function, it works.
- A list of records with a union in a field, that a function without a written result gives:
  `function mk() { return [{ z: { f: 5 } }, { z: { f: "s" } }] }` at `{ z: { f: i32 } | { f: string } }[]`.
- A record literal of a union that holds itself, read in a lambda or from a field: `const v = c`, `s(v)` in a lambda for
  `const c = { v: 3, next: { e: 1 } }` nested once more, `type N = { v: i32, next: N | null } | { e: i32 }` and `s(n: N)`.
- A generic result whose second type parameter nothing gives: `const v: (b: string) => f64 = d()` for
  `function d() { return bind1(first, 2.5) }`, `first<A, B>(a: A, _b: B): A` and `bind1<A, B>(f: (a: A, b: B) => A, a: A): (b: B) => A`:
  "got (nothing) => f64".

With another message:

- An `is` test that can't be true after one that was, where the first is asked of a variable that began with a field:
  `if v is B { print(v is S) }` for `const v = w.f`, `w = { f: if c { str } else { bo } }`, functions of a `string` and a
  `boolean`. Where the choice is in `v` itself it is false.
- A whole number past an `i32` in an inner branch where only a float takes it: `const v: i32 | f64 = if c { n } else if d { 4294967295 } else { 1 }`
  says "expected i32 | f64, got i64" and not which number. `4294967295.0`, or a `match` with the three arms, works.
- A list that a test narrowed, after a write that fits: `lists/record-list-into-a-union-of-a-nullable-list-and-a-readonly-view.vl`.
- A write counts for elements it can't be: a `pop` of a list of another type (`soundness/callback-and-unrelated-container-keep-narrowing.vl`).
- A `const` with no written type that copies a module's variable which an assignment or a test showed not to be null, in a
  function (the last part of `globals/narrowed-read-initialiser.vl`). `const kept: string = s` works.
- A list out of a list literal that a `readonly` list of unions views, in a program where a function reads one of the two:
  `x[0].push(9)` for `const x = [[1, 2]]`, `const v: readonly (readonly f64[] | string)[] = x` and `() => x.length` is "no
  method '.push'". With `x: i32[][]` it works.
- A getter in a lambda whose place says its parameter's type: `xs.filter((v) => v.x > 0.5)` for `xs: F32x4[]`. `(v: F32x4)` works.
- An entry or an element after a test, past a `pop` of a list of the same kind that isn't its own: `m["k"].length` after
  `m["k"].pop()` for `m: Map<string, i32[][]>`, or past a call of a function that takes an element out of any list.
- A write in a loop that no turn brings back to its top: `types/null-hole-loop-write-not-carried.vl`.
- A number: a constant calculation that passes 64 bits on the way (`((3000000000 * (-1)) >>> 47) << 61`), an `f32` that meets
  `1e40` (`known/D18742`), a decimal `const` in a hexadecimal calculation (`known/D19986`, T2.3b), a choice with a number past
  `i64` after `??` (`numerics/past-i64-literal-tail-and-default-land-on-float-member.vl`) or cast where it is written
  (`numerics/radix-wide-join-narrowing-cast.vl`), `as i32` of a choice with a fraction in a branch, and a calculation with
  more than 256 combinations of whole numbers that may leave the type of its place.
- A `flat` type tested for in a union with a plain record that it fits (`types/flat-brand-is-test-plain-nullable.vl`, T4.8).
- Single ones: `==` of two lists whose elements share only `null` (`equality/eq-union-holders-agree.vl`), a type parameter
  that is `never` (`generics/null-only-type-param-binds-never.vl`), a built-in method for a bound (`known/D18692`, T9.2), a
  parameter named twice in a function of a dependency that nothing reaches
  (`modules/unreached-dependency-function-named-elsewhere.vl`, D4.7), and two literal types of long texts compared in a
  getter (`getters/getter-step-budget-allows.vl`).
- 181 cases print once the types that the core asks for are written in them. Until then their output is not checked.

## Faults

- Two functions that only ever call each other, one of them generic, stop the compiler with "internal compiler error: … an
  arm leaves v8 unwritten" once a `match` has three such calls. With two the program builds and never ends:
  `function getU(n: i32): U { return match n { 0 => get<A>(n); 1 => get<A>(n); _ => get<C>(n) } }`, where
  `get<T>` gives `getU(n)` for a `T` that fits `type U = A | C`.
- `type T = A & {` with a line break after the brace doesn't parse: "expected an identifier but found end of line". A
  name for each side works.
- A function with an optional parameter, handed to a type parameter whose bound lists function types, is of the shorter one:
  `ap(opt)` for `function ap<T: F>(f: T)`, `type F = ((a: i32) => i32) | ((a: i32, b: i32) => i32)` and
  `function opt(a: i32, b?: i32): i32`. By [T9.13](../spec/functions.md#t9-13) it is of neither and refused. A `f: F` takes
  the one with two ([T8.3](../spec/functions.md#t8-3)).
- `__load_f64__(p, D + 8)` with a constant `D` is refused. A constant that is the sum works (`memarg_offset`).
- Maps of functions put into a map without a written type, `const ms = Map(); ms["a"] = m1; ms["b"] = m0`: "not built yet: a
  function written through its type where others know the functions by name". With the type of `ms` written it works.
- Chains of 10,000 `else if`s or arms of a `match` overflow V8's stack, so the editor and the playground refuse them
  with an error that names the chain (`syntax.vl:longestChain`, `tests/node/deep_else_chain.ts`). Chains of 750 links
  work there in a compiler built with `-O`, 500 for an `if` that gives a value. The `vl` command takes 100,000, but not on
  its small stack (`VL_SEED_STACK=default`, `tests/vl-opt/deep_else_chain.test.vl`).
- A function nested 10,000 levels deep runs out of the compiler's memory, and 4,000 levels take over a minute. 2,000 work
  (`tests/vl-opt/deep_nesting.test.vl`).
- Of 600 random programs of the oracle (`scripts/oracle/typed-check.sh`), nine are refused, two of them rightly. The others are
  "a call of a value" for a function out of a list that met a list of texts in a choice, a write into a list that is either
  written out or given by a generic function (`v[0] = f` for `const v = if c { [g] } else { one(h) }`), and the next three.
- A function beside a written type that it doesn't go to: `pick(false, (n: i32) => n + 1, g)` for a `g: (n: i32 | null) => i32`
  and `pick<T>(c: boolean, a: T, b: T)`. Write the parameter as `n: i32 | null`, or `pick<(n: i32) => i32>(…)`.
- A list out of a generic function, handed to a generic function with one more function: `const gs = add(fs, h)` for
  `add<T>(xs: T[], x: T): T[]` and a `fs` that another `add` gave. It works where `fs` has its type written.
- A `.push` right on a choice of a written list and one of functions known by name out of a field or a map, as in
  `(m.get("a") ?? s).push(f)`: "no method `.push`". Name it first, with its type.
- Functions composed by a `reduce` whose first one has no written type: `fs.reduce((f, g) => (n: i32) => g(f(n)), (n: i32) => n)`.
- A function put into a list or map that begins empty, that it uses, and that a function declares: `const q = []`, then
  `q.push(() => { print(q.length) })`. Write its type, or a first element.
- An exported function that keeps its own results in a list and gives a function which uses that list, with no result type
  written: `if n > 0 { kids.push(node(n - 1)) }`, then `return { n, size: () => kids.length }` in `node`.
- A function that uses a function's `const b = []`, filled by a `push`, and goes into a record of the module (`a.f = () => b.length`)
  or to a function that keeps it in a list and gives another: the types "do not settle". Write the type of `b`.
- `==` beside a choice of two records written out, of which the other side holds one or none, as
  `x == (if s { { a: 3 } } else { { a: "3" } })` for `x: { a: i32 } | string`: the types "do not settle". Give the choice a
  name with a type first.
- A variable or list that gets functions made from what it held (`h = logged(h)`) is refused where they have no written type
  and the program calls them at several types or never ([self-made.md](../architecture/core/self-made.md)).
- `v as? C` is null and `v as! C` stops the program, not refused, for a record type `C` that no value of `v` can be. `v is C` is
  false in a function that has a type parameter or a parameter without a type, or in one inside it (N2.2a).
- A test of a float beside other types narrows nothing (N2.3): in `if x == 2.5 { return x * 2.0 }`, an `f64 | null` stays one.
- A local `function` that uses a variable without a type is "not built yet", also below the assignment (S2.3): `let x`, `x = 4`,
  `function g() { return x }`. So is a lambda, if the variable may be assigned after it or the lambda assigns it.
- A variable that starts as null doesn't take a union from where it is used (S2.2): `let x = null`,
  `if c { x = 1 } else { x = "a" }`, `return x` under `: i32 | string | null`.
- A declaration whose value calls a function value moves up, not refused (S3.6): `let h = () => 1`, `h = () => 2`,
  `const n = h()` below a function that reads `n`.
- `typeof` of a record, list or map that holds a function, and whose own type isn't written (T11.3), as the type of a parameter or a result:
  `function k(o: typeof o1)` for `const o1 = { f: (a: i32) => a }` is "not built yet: a value of this type". Elsewhere such a
  type takes a function of another type: `const l = [(a: i32) => a]`, `const k: typeof l = [(a: boolean) => a]`.
- In a block or function, storing or passing a function counts as running it also where no function type is written (S3.2a):
  `const c = { g: () => later }`, `const later = [1].length`, `print(c.g())` is refused there.
- A module's function that calls one from another module is judged by what that one does in the program (N5.1a, M7.1): after a
  test of a `let` that an exported function writes, `run(g)` keeps the test if the program's `g` is harmless. So does a direct `g()` after an `is` test of a record. A `let` that only a
  function no other module can call writes loses its test, though it could keep it.
- Accepted, not refused: functions that give each other, where one gives only a part of the value (`return z.l`).
- `vl build compiler/core/program.vl`, a module as the program: "internal compiler error" in the code of
  `core/tree.vl:readFrom`. `entry.vl`, which holds the same function, builds.
- A program stops at `r.a`, which is null, for a `const r = o.n` kept past `o is { n: { a: i32 } }` where a write by another name
  then put the null there: `o: { n: Wide } | { b: i32 }`, `type Wide = { a: Id | null, t: i32 }`. With `a: i32 | null` it runs.
- "Internal compiler error" (a retag) at a read of a list that a test showed to have fewer types: `x.a[0]` in `if x is { a:
  boolean[] }` for `x: { a: (null | boolean)[] } | { zz: i32 }`.
- A fault in the IR of a program names a type by its shape and not by its name.
- `vl check --fix` takes away an annotation that a list needs, for a list that a generic call fills and one that a `readonly`
  list of unions views (`FIX_CHANGES` in `scripts/other-builds.vl`).
- `FileKind.Dir` for `type FileKind = "file" | "dir"` says that `FileKind` is a type, but not which literal to write
  ([D2.7](../spec/diagnostics.md#d2-7)).
- An error has no code: `--json` gives none (D4.4), and no quick fix reads `ufcs-not-method`, `range-never-runs`,
  `narrowing-ended-by-call`, `self-fn-shadowed` or the `recv` of `ufcs-not-imported`.
- A hint on a redundant annotation is left out for a function's variable that one inside it shares, and for a function or lambda
  inside another whose result isn't written.
- `stmts.vl:boundValue` and `bind.vl` hand on only `Value.made` of a value, not `arms` and `constants` as `values.vl:writtenLike`
  does, and `records.vl`, `functions.vl` and `values.vl:goesOn` clear `made` and leave `arms`. No wrong answer is known from it.

## Slow compiles

- Programs whose cost grows too fast (`tests/vl-scaling/scaling_shape.test.vl`, 17 rows at 1.25 times their reading): a
  chain of `let`s that each take the last one's `i64`, a round for each; a call through a table of 800 functions; 6,000
  statements inside each other (`core/paths.vl:countsAt` reads each write once for every branch around it); 2,400 distinct
  unions, which cost 2.2 times what 120 do; record types that hold one twice; and twelve that are just over it.
- Records that hold one another in a ring: each one's name writes the whole ring (`shapes.vl:knotGroup`), so a ring of 400
  costs 22 times what one of 100 does.
- Records that hold the one before twice (`const p1 = { a: p0, b: p0 }`) over an open list, passed to a function without
  types, double per level: 5.8 s at 14.
- A module is walked again as a whole (`module.vl:settleModule`) where a use gives a variable that a lambda shares, such as
  `const put = [0, 0]`, another type (`values.vl:changed`), though only the function around it and what calls that read it. In
  the build of the compiler this takes 40 modules twice, 28% of all expressions walked.
- A choice with a constant in one arm and a typed number in the other takes its function one more walk
  (`exprs.vl:addNumbers`, 9% there).

## Slow programs

`tests/vl-opt` holds counts of the built code. Where one is worse than it could be, its test says so and fails once the
compiler does better. None of these changes what a program prints.

- *Linear memory.* The constant part of an address stays an add and doesn't become the access's offset
  (`memarg_const_fold`, `memarg_offset`). `--low-memory-unused` does that only below 1 KiB, whatever size it names. A load that
  is widened and masked isn't one `i64.load32_u` (`opt_folds`), and two shifts around a mask don't become one
  (`shift_mask_fold`).
- *Allocations.* A `let` that a function inside assigns lives in a cell where that function calls itself or is not copied
  into its host (`closure_lift_shape`). A union that an `if` fills has a box in each arm (`release_melt:union-*`), and a list whose
  pushes are counted keeps its backing array (`list-wrapper-push-reserved`). One to four records more are built that a call
  only reads (`melted_arguments:record-result`, `release_multivalue:heap-held`, `subtyped`, `fresh-argument`).
  `strings/json-render` and `unions/arm-read-wide` are the benchmarks that show it most.
- *Loops.* A loop over a range with a written end, `0 to n`, keeps the check of the index
  (`list_walk_hoist`, `release_bce:range-proven`).

## Code that nothing needs

`vl run scripts/unreached.vl -- --holds 40` names the declarations that lead to the most code.

## Where the core differs from the spec on types and records

Each has a `Status:` line at its rule. The first waits for the owner, who may change the rule instead.

| Rule | Example | Rule says | Core does |
|---|---|---|---|
| [T4.5b](../spec/records.md#t4-5b), a field read in a function at the top of a module | `const g = () => r.f + 1` for `const r = { f: 7 }`, after `show(r)` for `function show(j: { f: i32 \| null })` | reads as `i32` | "not built yet: a field at the type that its record's literal gave it, in another function or list". Inside a function it works |
| [T4.10](../spec/records.md#t4-10), two new records with a different string in one field | `const r = if c { { k: "a", v: 1 } } else { { k: "b", v: "s" } }`, then `if r.k == "a" { print(r.v + 2) }` | a union, so `r.v` is an `i32` | one `{k: string, v: string \| i32}`: refused. So with a `const a = "a"` as the field, and with fields of the types `1` and `2`. With `k: "a"` and `k: "b"` as annotated parameters it works |
| [T4.10](../spec/records.md#t4-10), a new record with more fields than the other | `const xs = [{ a: 1 }, { a: 1, b: 2 }]`, `xs[1] is { a: i32, b: i32 }` | a union, so the test may be made | an `{a: i32}`: the test is refused |
| [T2.3a](../spec/types.md#t2-3a), a hexadecimal number in a record at a union of records | `const v: { x: i32 } \| { x: f64 } = { x: 0xFFFFFFFF }` | the field takes what `i32 \| f64` would, 4294967295 | an `i32`, -1. A list or record literal beside `==` has the same gap: `[x] == [0xFFFFFFFF]` is false for a `1 \| 4294967295` that has it. A direct call `toString(0xFFFFFFFF)` gives "-1". In `(if c { 0xFFFFFFFF } else { null }) ?? x` for an `f64` `x` it is an `i32` too: the left side is walked with no place. For an `x: i32 \| f32`, `[x] == [0xFFFFFFFF]` is refused, and false in decimal |
| [T3.6](../spec/types.md#t3-6), a hexadecimal number that the `f32` beside it cannot hold, after `return` or `break` | `if c { return 0xFFFFFFFF }`, `return x` for an `f32` `x` | an `i64`, as in decimal | refused: it fits no member of `i32 \| f32`. |
| [T3.6](../spec/types.md#t3-6), a number that the `f32` beside an inner join cannot hold | `if c { s } else if d { 2.5 } else { 0xFFFFFFFF }` for an `f32` `s` at an `f64` or `f64 \| null`, or with `3` at `f64 \| null` | the `f64` 4294967295 | refused. 4294967295 in decimal is refused with either, also at an `f64` |
| [T3.6](../spec/types.md#t3-6), a hexadecimal number given for a type parameter that the place of the result decides, or in a choice where another argument does | `const w: i64 = keep(0xFFFFFFFF)`, `id(l, if c { k } else { 0xFFFFFFFF })`, `ls.includes(none ?? 0xFFFFFFFF)` for an `i64` `l` and an `i64[]` `ls` | 4294967295 | -1, with no message: the number is read before the parameter's type is its place |
| [T3.6](../spec/types.md#t3-6), a hexadecimal number beside a value at a place of one literal type | `const v: M = if c { m } else { 0xFFFFFFFF }` for `type M = 4294967295` | runs, as in decimal and at `M \| null` | refused: `joints.vl:readAt` reads for unions only |
| [T2.3a](../spec/types.md#t2-3a), `==` with a number of more than 32 bits | `x == 0xFFFFFFFFFFFFFFFF` for an `i32` `x` that is -1 | false | true: `equal` reads the 64 bits, which fit an `i32`. In a branch, `x == (if c { 0xFFFFFFFFFFFFFFFF } else { 1 })` is true for an `i32 \| i64` `x` too |
| [T2.3a](../spec/types.md#t2-3a), a number of more than 32 bits after a test for a literal that the union has beside an `i64` | `if x == -1 { print(x == 0xFFFFFFFFFFFFFFFF) }` for an `x: -1 \| i64` | true, as without the test | refused: "constant 18446744073709551615 is not exact at f64". So it is as a pattern, and for a `5 \| i64` after `x == 5` |
| [T2.3a](../spec/types.md#t2-3a), a pattern of 32 bits with the highest one set, where a test left only an `f64` | `if x == null { return }`, then `match x { 0xFFFFFFFF => 1, _ => 2 }` for an `x: f64 \| null` | fits 4294967295 | "not built yet: this pattern". `4294967295` and `0x100000000` work there, and so does `0xFFFFFFFF` without the test |
| [N2.3](../spec/narrowing.md#n2-3), a test for a literal that goes to a `new` type made of several types | `if v == 5 { … } else { print(v is B) }` for a `v: string \| B` with `type B = new (i32 \| f64)` | true for a `B` | false: `joins.vl:splitFresh` opens `B` for good. `v is 5`, `v == 0x5`, and `v == "b"` for an `i32 \| B` with `type B = new (i64 \| string)` do the same. At a union of two such types, copying `v` after `if v != 5` stops the compiler (an index out of bounds) |
| [N2.3](../spec/narrowing.md#n2-3), the same `==` twice | `if v == 4294967295 { … } else { print(v == 4294967295) }` for a `v: A \| 4294967295` with `type A = new (i32 \| f64)` that is an `A` | false | true: the first test asks for the literal member, and the second one for the `f64` of what is left. So it is at an `f64 \| 4294967295` |
| [T3.6](../spec/types.md#t3-6), a whole number past 32 bits in a new list with a typed `i32` and a float literal | `[0x8000000000000000, n, 2.5]` and `[n, 2.5, 0x8000000000000000]` | the same number in both | the `i64` in the first, an `f64` in the second. The returns of a function do the same, and so do decimal numbers |
| [T3.6](../spec/types.md#t3-6), a hexadecimal number in an inner join of literals, no type asked for | `if c { 2.5 } else if d { 1 } else { 0xFFFFFFFF }` | -1, as with the inner join in a `const` | 4294967295: the inner join hears of the 2.5 |
| [T3.6](../spec/types.md#t3-6), a whole number past an `i32` beside an `f32` at an `f32 \| f64` | `[s, 0x8000000000000000]` and the same `if`, for an `f32` `s` | the same member in both | an `f64` in the list, an `f32` in the `if`; for `0x100000000` the reverse, and for decimal numbers past an `i32` too. So `[d, 0xFFFFFFFF]` as an `(i64 \| f64)[]` holds an `f64` for an `f64` `d`, and the `if` gives an `i64` |
| [T3.6](../spec/types.md#t3-6), a number of more than 32 bits that the float beside it cannot hold | `if c { return s }`, `return 0xFFFFFFFFFFFFFFFF` for an `f32` `s` | refused, as in `[s, 0xFFFFFFFFFFFFFFFF]` | the `i64` -1. So after `break`, and in `match k { 0 => n, 1 => 2.5, _ => 0xFFFFFFFFFFFFFFFF }` for an `i32` `n` |
| [S7.4a](../spec/statements.md#s7-4a), a number pattern at a `const` whose `new` type holds it beside a float | `match v { 5 => "hit", _ => "miss" }` for `const v: Id \| f64 = 5` and `type Id = new i64` | refused, as for a parameter `v` | taken, and never fits, though `v == 5` is true |
| [T3.4](../spec/types.md#t3-4), `is` with a hexadecimal number | `x is 0xFFFFFFFF` for an `i32` `x` that is -1 | true, as `x == 0xFFFFFFFF` | false: a type spells its digits |
| [T3.4](../spec/types.md#t3-4), `is` with a number at a `new` integer type beside another number type | `v is 5` for a `v: Id \| f64` with `type Id = new i64` that holds the `f64` 5.0 | true, as `v == 5` | false, and true for an `Id` of 5, where `v == 5` is false |
| [T3.6](../spec/types.md#t3-6), a new list whose literals have no common type | `const xs = [0x8000000000000000, 2.5]` | an `(i64 \| f64)[]` | "not built yet: a list of several types" |
| [T3.6](../spec/types.md#t3-6), a join of literals inside a join | `const v: i32 \| f64 = if c { 1 } else if d { 2 } else { 2.5 }` | the inner join is an `f64`, so every branch is | the 1 and the 2 are `i32`. Not where the inner join is on the left of `??`, or the type lists the literals, as `1 \| 2 \| f64`: there it follows the rule. |
| [T3.6](../spec/types.md#t3-6), a literal in a list beside a typed value and a float literal | `const xs: (i32 \| f64)[] = [n, 2.5, 7]` for an `i32` `n` | 7 is an `f64` | an `i32`, the type of `n` |
| [T6.2a](../spec/records.md#t6-2a), a list literal used at an `f64[]` | `const xs = [1]`, `const f = () => xs`, `const ys: f64[] = xs` | refused, as without the lambda | takes it, and `xs` is an `f64[]` |
| [T6.2a](../spec/records.md#t6-2a), an element that holds a list literal, used at an `i64[]` | `const a = [1]`, `const m = [a]`, `const c: i64[] = m[0]` | refused, as for a field `r.list` | takes it, and all have an `i64[]` |
| [E3.1](../spec/expressions.md#e3-1), a choice of numbers beside a map value of a `new` type over `i64` | `m[k] == if c { 1 } else { 2 }` for a `Map<string, Id>` with `type Id = new i64` | compares at `Id`, as `m[k] == 1` | refused: "cannot compare Id \| null with i32" |
| [E3.1](../spec/expressions.md#e3-1), a number beside a union that holds a `new` union with another one inside | `v == 5` for `const v: P \| null = 5`, `type P = new (M \| N)`, `type M = new i32`, `type N = new (string \| f64)`; also `P \| boolean` and `new (P \| boolean)` | true, as for a `P` alone | false |
| [E3.1](../spec/expressions.md#e3-1), a map whose keys are of a `new` union with a list or a record inside | `m.has(["a"])` for keys of `new (readonly S[] \| S)` | looks the key up | the compiler stops |
| [E3.1](../spec/expressions.md#e3-1), a record written out, left of a choice of two records of which one has null in a field and the other a value | `{ c: null } == (if a { { c: null } } else { { c: 4 } })`, also with `{ c: 4 }` on the left; with the sides swapped it is compared | compares | the compiler says that the types "do not settle" |
| [E3.1](../spec/expressions.md#e3-1), a named number in a record of a list written out, beside a union of records | `l == [v, { b: "b", a: c4, z: 1 }]` for `const c4 = 4`, an `l: X[]` and a `v: X`, `X = { b: boolean, a: M } \| { b: string, a: M \| null, z: i32 }`, `type M = new i32` | compares, as with `4` | refused as a type error |
