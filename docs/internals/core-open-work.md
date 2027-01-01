# Open work on the core

What the compiler's core ([architecture](../architecture/core/README.md)) still refuses, gets wrong or makes slower than
it could. Each entry names a program that shows it. A case is under `tests/cases/`.

## First to repair

### Silent wrong answers

34 rows: 4 in ordinary code, 22 in rare code, and 8 that wait for a rule on the names of `new` types. The kind goes by the
program that one has to write to meet the fault. The order is the order of repair. Those of hexadecimal numbers and of literals
in a join are in the last table of this page.

| Kind | What | Example | What to write |
|---|---|---|---|
| ordinary code | a whole number stays an `i32`, and may wrap, where the function stores it in an unannotated list, map or field that holds an `i32`, or where the result of the call goes to an unannotated one, though the function puts it in an `i64` ([T9.5a](../spec/functions.md#t9-5a)): `known/D21179` | `const out = []`, `out.push(square(50000))` for `function square(x) { const n: i64 = x; return x * x }` puts -1794967296 in `out`, and so with `m["a"] = square(50000)` for `const m = Map()` | `const out: i64[] = []` |
| ordinary code | a wrong number in a `let` begun by a literal that stays an `i32`, not an `i64` ([T2.5](../spec/types.md#t2-5)), where only a function inside its own function gives it to such a place and nothing writes it later, or where only a read below a test of its number does | in a function, `let n = 50000`, `const h = (): i64 => n`: `n * n` is -1794967296. `if n == 50000 { to64(n) }` for a `to64(v: i64)`, then `n = n * 100000`: `n` is 705032704 | `let n: i64 = 50000` |
| ordinary code | a field of a new record that the member it goes to doesn't have is left out without a message, where another member has it at a type that doesn't take it, or the same in a record inside, where members differ in another way ([T4.4](../spec/records.md#t4-4)) | `{ id: 1, size: 4 }` at `{ id: i32 } \| { id: i32, size: string }` is `{ id: 1 }`; so is `{ k: "a", id: 1, size: 4 }` at `{ k: "a", id: i32 } \| { k: "b", id: i32, size: string }` without its `size`, and `{ v: 1, w: { a: 1, typo: 2 } }` at `{ v: i32, w: { a: i32 } } \| { v: i32, w: string }` has no `typo` | the type of the one member |
| ordinary code | `==` of a record written out where a member with fewer fields takes a number or a record in it as it is, and the one that has all of its fields takes it at another type ([E3.1](../spec/expressions.md#e3-1)) | `{ v: 1, n: "a" } == m` is false for `const m: U = { v: 1, n: "a" }` and `type U = { v: i32 } \| { v: f64, n: string }`. So with an `i64` or a `new` record in the larger one, and in an arm of a choice in a list: `[if c { … } else { … }] == [m]` | `const o: U = { v: 1, n: "a" }`, `o == m` |
| rare | after a test for one of two records, a test for the other is false, though the value fits both ([T4.9](../spec/records.md#t4-9)) | `if x is A { if x is B { print(1) } }` prints nothing for `type A = { readonly n: i64, a: i32 }`, `type B = { readonly n: f64, b: i32 }`, `const v = { n: 3, a: 1, b: 2 }` and `const w: B = v`, given `w` | `const isB = x is B` before the first test |
| rare | a `match` with an arm for each of two records runs none for a record with the fields of both, where a test found it to be one of them and it went to a place that may be `null` ([T4.9](../spec/records.md#t4-9)) | `type A = { readonly n: i32 \| null, a: i32 }`, `type B = { readonly n: f64 \| null, b: i32 }`: `if x is A { r(x) }`, and in `r(x: A \| B \| null)`, past a test for `null`, `match x { A => …, B => … }` | a field with a literal of its own in each, as `kind: "a"` |
| rare | `==` of a choice is false where an arm has a field that no member of the other side has, as a misspelled one; alone that record is refused ([E3.1](../spec/expressions.md#e3-1)) | `x == (if c { { w: [1], z: null } } else { { w: "b", z: null } })` for an `x: { w: string } \| { w: i32[], z: i32 \| null }` that holds `{ w: "b", z: null }` | `const y: U = if …`, `y == x` |
| rare | a whole number for a type parameter that also types a lambda in the call stays an `i32`, though the function puts it in an `i64` ([T9.5a](../spec/functions.md#t9-5a)) | `ap(2147483647, (v) => v)` for `function ap<T>(x: T, f: (t: T) => T): i64 { const y: i64 = x; return x * 2 }` gives -2 | `ap<i64>(…)` |
| rare | a call that leaves a type parameter open is accepted where nothing expects its result at another type, though the body returns what another member of the union took (T9.6) | `G(5)` for `function G<A>(v: A \| i32): A { return v }` gives the 5 | `function G(v: i32): i32` |
| rare | a type test gives a `readonly` list in a field back as one to write, so a function can change a constant ([T6.2](../spec/records.md#t6-2)) | `if u is O { u.l.push(9) }` for `type O = { readonly l: i32[] }`, `u: {} \| O` and a record of type `{ readonly l: readonly i32[] }` given as `{}` | `readonly i32[]` in `O` |
| rare | a failed plain `as` past an `if` whose `else` comes to its end by the text, though no value of this call gets there, as one test in it returns and another rules out the rest, gives `null` also where the text gives the value a union (E8.6) | `if x is f64 { print("n") } else if x is string { return 0 }`, `return x as i32` for an `x: T \| f64`, called with a `string` for `T` and the value 2.5 | `as? i32` and a test for `null` |
| rare | a failed plain `as` of a variable after an assignment to it gives the value where the written type is a union and two types of it are one in the call, also where the text says what was assigned; in another call it is refused (E8.6) | `let x: T \| f64 = a`, `x = z`, `return x as i32` for a `z: f64`, called with an `f64` for `T` and the value 2.5, gives 2.5 | `z as i32`, or `as? i32` and a test for `null` |
| rare | a set or a map takes two records for one key whose hidden fields hold one number at two types, where another member of the union has that field ([T7.3](../spec/records.md#t7-3)): `known/D21181` | `s.add(a)` and `s.add(b)` into a `Set<{ k: "x", readonly n: i64 } \| { k: "y" }>` that has a record of the first kind with an `i32` in `n`, for an `a: { k: "y", n: i64 }` and a `b: { k: "y", n: i32 }` that both hold 3, adds one | give the two records fields of one type |
| rare | an empty list that `filter`, `slice`, `map` or `values` takes out of a tested list of lists joins at any type ([T6.1a](../spec/records.md#t6-1a)) | `if c is i32[][] { c.filter((e) => true)[0] } else { y }` for `const c = [[]]` and a `y: string[]` that holds two gives `y` | `const c: i32[][] = [[]]` |
| rare | an arm that uses an undecided list in a record is lost where the record met a union with a typed list in that field ([T6.1a](../spec/records.md#t6-1a)) | `if b is { v: i32[], n: i32 } { b.v } else { ["p", "q"] }` gives the second list for `const b = if k == 0 { { v: [], n: 1 } } else { x }`, where `x` is a `{ v: i32[], t: boolean } \| { z: string }` and `k` is 0 | write the type of `b` |
| rare | a function of std that only looks at a list of undecided lists, or at a list of records with some in one of several records, counts as a use in an arm ([T6.1a](../spec/records.md#t6-1a)) | `if c is i32[][] { c.some((x) => x.length == 0) }` and then `c is string[][]` is false, for `const c = [[]]` | a `for` loop, or an annotation |
| rare | a use in an arm gives undecided lists no type where two of three records have one beside the same tested fields, so a later test passes at another type, and a read of the list then gives wrong values or stops the program ([T6.1a](../spec/records.md#t6-1a)) | `if b is { v: i32[] } { const c: i32[] = b.v; c.push(1) }` and then `b is { v: string[] }` is true, for a `b` that is `{ v: [], n: 1 }`, `{ v: [], n: 2, k: true }` or `{ z: "a" }` | write the type of `b` |
| rare | a built-in method counts as a use in an arm where several records may hold the value: `includes` on a list of undecided lists, and any on a list of records with undecided lists ([T6.1a](../spec/records.md#t6-1a)) | `if b is { v: { x: i32[] }[] } { print(b.v.map((e) => 1).length) }` and then `b is { v: { x: string[] }[] }` is false, for `const b = if q { { v: [{ x: [] }] } } else { { z: "a" } }` | a `for` loop, an index and `length`, or an annotation |
| rare | a use in an arm gives an undecided list no type in a record in a field that another record has with another record or list ([T6.1a](../spec/records.md#t6-1a)) | `if e is { v: { w: i32[] } } { e.v.w.push(3) }` and then `e is { v: { w: string[] } }` is true, for `const e = if q { { v: { w: [] } } } else { { v: { u: 1 } } }` | `{ v: if q { { w: [] } } else { { u: 1 } } }`, or an annotation |
| rare | two arms that need an undecided list at two types aren't refused where one uses an element in the function that `map` runs, or through `values()` of a map, of a container that stands alone ([T6.1a](../spec/records.md#t6-1a)) | `if s is i32[][] { s.map((r) => { r.push(1); return 1 }) }` and then `if s is string[][] { s[0].push("a") }`, for `const s = [[]]`: the second arm isn't entered | a type on the `const` |
| rare | two arms that need an undecided value of a module at two types aren't refused where one is in a function of the module: the second isn't entered ([T6.1a](../spec/records.md#t6-1a)) | `function f() { if b is { v: string[] } { b.v.push("s") } }`, `f()`, then `if b is { v: i32[] } { b.v.push(3) }`, for `const b = if q { { v: [], n: 1 } } else { { z: "a" } }` | a type on the `const` |
| rare | two arms that need an undecided list at two types aren't refused where one hands on a function in a record or a list, for an element of a parameter or a field of several types, nor where both hand on a function that uses a `new` value and has one name in both ([T6.1a](../spec/records.md#t6-1a)) | `if s[0].v is i32[] { const r = { k: () => { s[0].v.push(1) } }; keep(r.k) }` and then `if s[0].v is string[] { s[0].v.push("a") }`, for a parameter `s` that is `[{ v: [] }]`: the second arm isn't entered | a type on the `const` |
| rare | two arms that each write a function into one `let` aren't refused where the functions need an undecided list at two types ([T6.1a](../spec/records.md#t6-1a)) | `if s is i32[] { hold = () => ints(s); print(hold()) }` and then `if s is string[] { hold = () => texts(s); print(hold()) }`, for `const s = []` and `let hold = () => 0`: the second arm runs alone | a type on the `const` |
| rare | a use in an arm is lost where a test of a literal field has the module walked again ([T6.1a](../spec/records.md#t6-1a), [T4.10](../spec/records.md#t4-10)) | past `for r in b.r { print(match r.k { 1 => "one", _ => "o" }) }` in the arm of `b is { r: { w: i32[] }[] }`, and `for z in 0 until 1 { const m = Map(); m["a"] = b.v }` in that of `b is { v: i32[], r: { w: i32[], k: i32 }[] }`, `b is { v: string[] }` is true for `const b = if q { { v: [], r: [{ w: [], k: 1 }] } } else { 5 }` | write the type of `b` |
| rare | of two `new` values whose type argument a call left open, one takes the type that an arm wrote, not the one of the use outside it that comes before ([T6.1a](../spec/records.md#t6-1a)) | `const c = mk()`, `if c is M<f64> { c.v.push(2.5) }`, `c.v.push(5)` and the same for `const d = mk()`, where `mk` gives a `type M<T> = new { v: T[] }`: `c is M<i32>` is false | `const c: M<i32> = mk()` |
| rare | a use past an arm that returns, or in its `else`, gives no type to an undecided list in one of several records, so the arm runs though the use says another type ([T6.1a](../spec/records.md#t6-1a)) | `if b is { v: i32[] } { print(7); return }` and then `take(b)`, for `take(x: { v: string[] } \| { k: string })` and `const b = if q { { v: [] } } else { { k: "s" } }`, prints 7 | write the type of `b` |
| waits for a rule | past a test for a union at the base of a `new` type, as `{ v: i32 \| null }`, a field that its record's type in the union hides counts as none of that type in `is` ([N2.2a](../spec/narrowing.md#n2-2a)) | `if x is { v: i32 \| null } { print(x is { v: Id }) }` is false for `x: { v: Id \| null, p: i32 } \| { b: i32 }`, given `h` with `const h = { b: 1, v: 7 as Id }` | test for `{ v: i32 }`, or compare with `==` |
| waits for a rule | in `==` of two new lists, a number or a text written out as an element lets another element of no such type take its base too: a list has one element type ([E3.1a](../spec/expressions.md#e3-1a)) | `[x, 1] == [y, 1]` is true for `type Ot = new i32`, `x: Ot \| boolean` and `y: i32 \| string \| boolean` that hold 1 | compare the values, as in `x == y` |
| waits for a rule | `==` of a list made from one that a test took at the base of a `new` type, or that has such a part, goes by the base: false beside the type itself, and true beside another `new` type ([E3.1a](../spec/expressions.md#e3-1a)) | `[...xs] == ks`, and `xs + xs`, `xs.slice(0, 1)`, `xs.filter(f)` and `xs.map(f)`, past `xs is (i32 \| string)[]` for `xs` and `ks` of `(Id \| string)[]` that hold 1. `[a.x, a.y].map((v) => v) == [b.y, b.x]` is true past `{ x: i32, y: i32 }` for an `Id` and an `Ot` that hold 1 | `xs == ks`, or make the list before the test |
| waits for a rule | a choice of a `new` type and a list or a record that is stored alike, but is `readonly` or has a field of more types, tells neither arm in `==` ([T10.2](../spec/functions.md#t10-2)) | `[if c { rd } else { w }] == [r]` is true for `w: { a: i32 \| null }` and `rd`, `r` of `type Rd = new { a: i32 }` that all hold 1, where `w` is given | compare in each arm |
| waits for a rule | a list or a record written out in one arm of a choice, with something read in it or beside an arm that reads one, isn't compared as the `new` type beside it ([E3.1a](../spec/expressions.md#e3-1a)) | `(if c { [l] } else { w }) == r` is false for `l: i32[]`, `w: { a: i32 }`, `type Ll = new i32[][]` and `r: Ll \| { a: i32 }` that holds `[l]` | compare in each arm |
| waits for a rule | a literal list or record in one arm of a choice in a new list or record isn't compared as the `new` type beside it where another arm gives a number, a text or a `boolean` that is no constant ([T10.2](../spec/functions.md#t10-2)) | `[if c { { a: 1 } } else { n }] == [r]` is false for `n: i32`, `type Rc = new { a: i32 }` and `r: Rc \| i32` that holds `{ a: 1 }` | compare in each arm |
| waits for a rule | `==` of a choice in a new list of a record with more fields and one written out goes by the fields of both ([T10.2](../spec/functions.md#t10-2)) | `[if c { w } else { { a: 1 } }] == [r]` is true for `w: { a: i32, c: string }`, `type Tw = new { a: i32, c: string }` and `r: Tw \| { a: i32 }` that hold the same | compare in each arm |
| waits for a rule | `==` of two new records is false where each has a part that a test took at its base beside a union with the type ([E3.1a](../spec/expressions.md#e3-1a)) | `{ m: a.x, v: k } == { m: ks, v: a.x }` past `a is { x: i32 }` for `a.x` and `k` of an `Id` and `ks: Id \| string` that all hold 1 | compare the fields |

### Crashes of the program or the compiler

| What | Example | What to write |
|---|---|---|
| a read past a test that names every field of one record stops the program, or the compiler with a fault of its own, where another record has those fields and one more, and a third has none of them ([T6.1a](../spec/records.md#t6-1a)) | `if b is { w: string[], n: i32 } { b.w.length }` for a `b` of `{ w: [], n: 2 }`, `{ w: [], n: 2, k: 1 }` or `{ z: "a" }` | write the type of `b` |
| the compiler stops with "the types do not settle" at `==` of a choice of two new records, where the other side has a literal type in a field and one arm has another value there ([E3.1](../spec/expressions.md#e3-1)) | `x == (if c { { kind: "sale", price: 1 } } else { { kind: "rent", price: 1.5 } })` for an `x: { kind: "sale", price: f64 }`; also `{ k: 2 }` and `{ k: 1.5 }` beside `{ k: 2 }` as a type | `const y = if …`, `x == y` |
| the program stops at `has` of a number in a set or map of `i64` beside other types, where another of the program has `u64` beside them ([T7.3](../spec/records.md#t7-3)) | `s.has(7)` for a `Set<i64 \| string>` beside a `Set<u64 \| string>`, each after an `add(7)` | the same key type in both |
| the program stops at the read of a field in a record that fits both members of a union, where the field holds what one member takes there and the other doesn't, such as null, a number of another type or a list with other elements: the box tells the members by how a record is stored, and that record may be either (`records.vl:readInBox`, `by_layout.vl:sharesLayout`) | `print(r.a)` for an `r: { a: i32 \| null } \| { a: i32 }` that is given a `v: { a: i32 \| null, z: string }` with a null, and `print(x.f)` past `if x is { f: i32 \| f64 }` for an `x: { f: i32 \| f64, a: i32 } \| { f: i32 \| boolean, b: i32 }` that is given `{ f: 2.5, a: 1, b: 2 }`. So with one of the two alone, past a test that names every field of it: `if o is { n: { a: i32 } }` for an `o: { n: { readonly a: i32 \| null } } \| { b: i32 }`, `const r = o.n`, a write of a null by the other name, `r.a` | test the record first: `if r is { a: i32 } { … } else { … }` |
| `inspect` of a field read by a name kept past a test is refused where the field may be two lists, or two records, of other element types and one is of a `new` type | `if o is { n: { f: string } }` for an `o: { n: A \| B } \| { q: i32 }`, `type A = { f: (Id \| null)[] \| string, a: i32 }`, `type B = { f: (i32 \| string)[] \| string, b: i32 }`, `type Id = new i32`; `const r = o.n`, `inspect(r.f)` | `inspect(r.f as! string)`, or a test of a `const f = r.f` |
| a check passes, and the build stops with a fault of its own, where a map found to be a `readonly Map<string, B>` is walked and its records are read as a `B` ([T4.9](../spec/records.md#t4-9)) | `if l is readonly Map<string, B> { for y in l.values() { k(y) } }` for `l: readonly Map<string, A \| B>`, given a `Map<string, A>`, `type A = { readonly n: i64, a: i32 }` and `type B = { readonly n: f64, b: i32 }` | test each record |
| a field read by a name kept past a test for both records of a union that the value fits stops the compiler with a fault of its own, where a write by another name may put a number there that only one of them takes ([N2.2a](../spec/narrowing.md#n2-2a)) | `const r = x`, `w.f = 2.5`, `r.f` past `if x is { f: boolean, b: i32 }` for an `x: { f: f64 \| boolean, a: i32 } \| { readonly f: boolean \| i32 \| null, b: i32 }` | test the record again after the write |
| a function whose arm decides an undecided list doesn't settle where it also writes a function that holds the list into a `let` ([T6.1a](../spec/records.md#t6-1a)) | `const f = () => { if s is i32[] { s.push(1) }; hold = () => s.length }` and `f()`, for `const s = []` and `let hold = () => 0`: "compiler bug: the types of '' do not settle" | a type on the `const` |

### Refusals of ordinary programs

| What | Example | What to write |
|---|---|---|
| a read of a `readonly` field that the two records of a union have as numbers of two types is refused where the program puts a record with the fields of both in a place for such a union, also in another one than is read ([T4.9](../spec/records.md#t4-9)) | `type A = { readonly n: i64, a: i32 }`, `type B = { readonly n: f64, b: i32 }`, `const v = { n: 3, a: 1, b: 2 }`, `const w: B = v`: for `x: A \| B`, given `w`, `x.n is f64` is refused, and so it is where only an `(A \| B)[]` that nothing reads, or an `A[]` and a `B[]`, hold `v`. So is `const k = if x is A { x.n } else { 0 }` where `B` has a `u32` and the record a `u8`; an `if x is A { print(x.n) }` works | `x.n as f64`; or test first: `if x is A { x.n } else { x.n }`; or a field with a literal of its own in each, as `kind: "a"` |
| a method of a list in a record that a test found beside another record is refused as one "of one of several lists" ([N2.2a](../spec/narrowing.md#n2-2a)) | `o.l.pop()` and `o.l.slice(0, 1)` past `if o is { l: i32[] }` for an `o: { l: (i32 \| null)[] } \| { b: i32 }` | test the record first, then its field: `if o is L { if o.l is i32[] { … } }` |
| `length`, `has` and the other methods of a map or a set in a record that a test found beside another record are refused by the build as "a map read as another type", and a `for` over such a set as "a set of another element type than its view", which `vl check` doesn't say ([N2.2a](../spec/narrowing.md#n2-2a)) | `x.m.length` past `if x is { m: Map<string, i32> }` for an `x: { m: Map<string, i32 \| null> } \| { b: i32 }`, and `x.s.has(1)` | `x.m["a"]` and a `for` over a map work; else test the record first, then its field |
| `has` of a number that isn't written out, through a wider `readonly` view of a set or a map whose own type has whole numbers written out or a small integer type such as `u8`, and of any number of a type that the view has and a set of numbers or null doesn't, is "not built yet: a key that a view has and what it reads can't hold" ([T7.3](../spec/records.md#t7-3)) | `r.has(n)` for an `n: i32` and an `r: readonly Set<i32 \| string>` over a `Set<1 \| 2 \| string>`; `r.has(2)` works; and `r.has(1)` for an `r: readonly Set<f64 \| i32 \| null>` over a `Set<f64 \| null>` | a set made at the wider type |
| a list or a new record that holds a part found by a test that names every field of it, where the value may be another record too, is refused if something may write more to such a field by another name ([N2.2a](../spec/narrowing.md#n2-2a)) | `[o.n]` and `{ first: o.n }` past `if o is { n: { f: i32 } }` for an `o: { n: W } \| { b: i32 }` with `type W = { f: i32 \| null }`, and `w.f = null` in a function for a `W` | `const r = o.n`; or test the record first, then its field |
| a new record at a union whose members differ in a field that gets a variable, a call, a map or a lambda is refused as that of the other member, where a number in another field fits a `new` type of the one and the base in the other ([T3.1a](../spec/types.md#t3-1a)) | `{ v: 3, w: l }` for an `l: i64[]` at `{ v: Id, w: i64[] } \| { v: i32, w: i32 }` with `type Id = new i32`: "expected i32, got i64[]" | a list written out in the field works; else `{ v: 3 as Id, w: l }` |
| `vl check` accepts an exported function named `memory` in a program that uses linear memory, and only a build refuses it | `memory/export-memory-name-collision.vl` | another name |
| a `let` begun by a number that a generic call makes an `i64` is refused where a function inside, a list of another such call, a named choice or a variable that it was stored in needs an `i32` ([T2.5](../spec/types.md#t2-5)) | `let x = 5`, `l.fill(x)`, `m.fill(x)` for `l: i64[]`, `m: i32[]` | `let x: i32 = 5`, `l.fill(x as i64)` |
| a literal in a field doesn't tell new records apart ([T4.10](../spec/records.md#t4-10)) where another module makes them in a function without a result type, where an untyped function makes and tests them that only another module calls, or where one field is an `i32` and the other an `i64`. Nor does it where nothing tests the field, so that `const s: R = r` is refused | `mk` in `lib.vl` gives `{ k: "a", v: 1 }` or `{ k: "b", w: "s" }`; `const r = mk(c)`, `if r.k == "a" { print(r.v) }` in the file that imports it. So with `k: 1` and `k: 5000000000` in one file | the type of `r`, or the result type of the function |
| an element at a `const` index doesn't narrow ([N1.1](../spec/narrowing.md#n1-1)) | `const i = 0`, `if xs[i] != null { xs[i] + 1 }` for an `xs: (i32 \| null)[]` | `xs[0]` |
| a write of a record that fits every type of a list is refused if the program reads such a list, and the message names a `readonly` that isn't there ([E8.6a](../spec/expressions.md#e8-6a)) | `get().push({ n: 2 })` or `bs.push({ n: 2 })`, and `get().length`, for `get(): A[] \| B[]`, `type A = { n: i32 }`, `type B = { n: 1 \| 2 }`, where `get` gives a `bs: B[]`. So with `get()[0] = { n: 2 }` | `bs.length`: read the list only through a name of the one type |
| a value that the function built itself isn't kept at the type of a cast (E8.6a) | `const xs: i32[] = [1, 2]`, `return xs as! K[]` in a function that gives a `K[]` | `return [...(xs as! K[])]` |
| a plain `as` that may fail is "not built yet" where neither the text nor the types of the call say whether the value is still of a type parameter (E8.6): after an assignment or a write to a field of its name, for a named new list or record that holds a tested value, for a field tested itself that a lambda reads, in a function read as a value by an inner one that is called below the test, for a tested value by a new name that is assigned, for the result of a call that takes a type argument from one, and past a test of the record that has the value, if what is left is not of the type argument; where two types of the text are one in the call, for the result of a function without a written one whose body has several statements, a test, a written type that names a type parameter around it or a call of another such one, a choice with a whole number for an arm (`x ?? 1`), a part of a named new list or record that one gives, a field of a `new` type with type arguments, and a variable that gets values of two types; and, where a type argument or a part of one is a union, for a value of which the text says nothing. So is one of such a value in a lambda without parameter types whose place says no function type or has a type parameter that may take it, also where a function there has one, or inside a function or lambda that has a parameter without a type, whatever the call gives | `if x is boolean { return 0 }`, `const l = [x]`, `return l[0] as i32` for an `x: T \| f64 \| boolean`, called with a `boolean` for `T`; or `h(o) as i32` below `if o.k == "a" { return 0 }` for an `o: R<T>` and `h<U>(o: R<U>): U \| f64`, where `h<T>(o)` is right; or `if o is { v: string } { return 0 }`, `return o.v as i32` for `o: { v: T \| f64 }`, `let y = x`, `y = 2.5`, `return y as i32`, each called with a `string` for `T`; `const f = (x) => x as i32`; `r.v as i32` for `const g = () => ({ v: x })` and `const r = g()`, `let v = x`, `v = n`, `v as i32`, or `o.v as i32` for an `o: A<T>` with `type A<T> = new { v: T \| f64 }`, each for an `x: T \| f64` and an `n: T`, called with an `f64` for `T`; `f((x) => x as i32)` for `x: T \| F`; `l = (x): Any => x as i32` after `let l = (s: i32 \| string): Any => s`; `xs.map((c: i32): i32 \| Err => dd(c) as i32)` for an `xs` without a type and a `dd` without a written result | `const d: i32 \| Err = dd(c)`, `d as i32`; or `as? i32` and a test for `null` |
| an empty map or set in a `const` is refused by a function whose type parameter has a map or a set as its bound ([T9.13](../spec/functions.md#t9-13)) | `g(m)` for `const m = Map()` and `function g<T: Map<string, i32>>(x: T) { print("g") }` | `const m: Map<string, i32> = Map()`, or `g(Map())` |
| a test for an alias whose type argument a call left open is refused where the alias holds a `new` type with the argument in its name alone ([T6.1a](../spec/records.md#t6-1a)) | `mk() is N<i32>` for `type Id<T> = new i32`, `type N<T> = { v: T[], next: Id<T> }` and `mk<T>(): N<T>` | `const b: N<i32> = mk()` |
| a write in an arm to an empty list or map of another module is refused ([T6.1a](../spec/records.md#t6-1a)) | `if other is { l: string[] } { other.l.push("t") }` for an imported `const other = { l: [] }` | a type on the `const` |
| a write to an undecided list in one of several records is not built where another holds a typed list in that field and a third none ([T6.1a](../spec/records.md#t6-1a)). Neither is a read of an undecided map or set in a record in a list there, nor `slice`, `get`, `indexOf` and `concat` on an undecided list in a field of several records, as `b.r.v.slice(0)`. Some of the writes end in "internal compiler error: … a retag is not between a value and the same one held on its heap type" | `if b is { v: string[] } { b.v.push("q") }` for a `b` that is `{ v: [], n: 1 }`, `{ v: ["p"], s: "s" }` or `{ z: "z" }` | write the type of `b` |
| a method call on a record in a field is refused where its test shows one of two undecided lists and an earlier arm used the other at another type ([T6.1a](../spec/records.md#t6-1a)) | `if b is { r: { w: string[] } } { const a = b.r.w }` and then `if b is { r: { v: string[] } } { b.r.up() }`, for `const b = { r: { v: [], w: [] } }` and `up(self: { v: string[], w: i32[] })` | `up(b.r)`, or the type of `b` |
| one of several records that holds a `new` value whose type argument a call left open is refused at a place that says it ([T6.1a](../spec/records.md#t6-1a)) | `take(b)` for `const b = if q { { v: mk() } } else { { k: "s" } }` and `take(x: { v: N<string> } \| { k: string })`, where `mk` gives a `type N<T> = new { v: T[] }` | write the type of `b` |

What an assignment showed of a module's `let` stays refused in a function below it
([N5.3](../spec/narrowing.md#n5-3)): `let s: string | null = null`, `s = "ab"`, `function n() { return s.length }`. That
is the rule, and the message names the test to write.

## Where the core differs from the spec on functions

Each has a `Status:` line at its rule in [functions.md](../spec/functions.md). The last waits for
the owner, who may change the rule instead.

| Rule | Example | Rule says | Core does |
|---|---|---|---|
| [T8.3](../spec/functions.md#t8-3), a function in a union that names the tested type, put there as another | `u is S` for `u: W \| S` that got a `w: W`, where `w` holds a function that gives a `string`, `S` gives a `string` and `W` a `string \| null` | true, as `w is S` is | false, and true for a copy `const h = u` made past the test; a second test of `u` for `S` is refused, also after an assignment that rules `S` out |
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
- Gaps of type parameters in a union ([T9.6c](../spec/functions.md#t9-6c)), each in its `Status:` line: a function that leaves
  a parameter out, or a literal beside it, at `T | ((prev: T) => T)`; a union of function types alone; an `i32[] | string[]`
  at `T | T[]`; members that say an `i64` and an `f64`, of which the call takes one; a literal `0.5`, or
  a place of `f64`, where the first member says an `i32` and the next one an `f64`. The error for a call whose members say
  different types names one member, and not that there is a choice.
- A record at `P | D<T>` for `D<T> = { v: i32, t: T }`, where `T` has to be wider than the type of its field: `both(d,
  1.5)` for a `D<i32>` or `both(d, null)` ([T9.6c](../spec/functions.md#t9-6c)). A record written as the argument itself
  is made at a wider number type. One inside a list or another record is not, nor does it keep its texts: `f([{ v: 1, k:
  "c", t: 2 }])` for `(P | C<T>)[]` with `k: "c"` in `C<T>` needs `f<i32>(…)`.
- A record that has the fields of such a `D<T>` and fits it at no type is not taken as a `P`: `{ v: i32, a: i32, b:
  string }` for `D<T> = { v: i32, a: T, b: T }`, or a `D<string>` where `T: i32 | f64`. Nor is one that fits only for
  some of its values, as `{ v: i32, t: i32[] | null }` for `t: T[]`, or `{ v: i32, f: (() => void) | null }` for `f: (()
  => T) | null`. `f<i32>(x)` takes each that the types allow.
- A generic function whose own type parameter would be `void`, in a record beside a smaller one: for `f: (g: () => void)
  => T` in `F<T>` and `function run<A>(g: () => A): i32`, `get({ v: 1, f: run })` at `P | F<T>` takes the record for a
  `P`. `get<i32>(…)` works.
- For a place `(n: i32) => T`, a function with one more parameter, that a call can leave out, where its result isn't
  written or its own parameter is generic: `g(add)` with `function add(n: i32, by = 3) { return n + by }`, or `function
  a<A>(n: A, by: i32 = 3): A`. `function add(n: i32, by: i32 = 3): i32` works. For a `T | ((n: i32) => T)` such a function is a
  `T` as a whole, and so is a function without a written result where the parameter is a type
  parameter too: `app(2, (a) => a + 1)` for `app<A, B>(x: A, f: B | ((a: A) => B)): B`. `(a: i32): i32 => a + 1` works.
- A call at a `T | (() => T)` whose place is a function type with a type parameter of another call takes what the function
  gives, not the function: `take(3, st(() => 4))` for `take<U>(a: U, b: () => U)`. `take<i32>(3, st(() => 4))` works.
- In a function without a written result, a call of itself inside a function that stands in a list or in two fields of a
  record at a `T | (() => T)`: `first([() => rec(n - 1)]) + 1` in `rec(n: i32)`. With `rec(n: i32): i32` it works.
- A test for a record with a function field, in a place whose type gives that function another result, where the value's
  function has no written type: `t is C` for a `t: D`, `type C = { f: (n: i32) => i32 }`, `D` with `i32 | string`, given
  `{ f: k }` for a `function k(n) { return n }`: "not built yet: a test between two function types".
- A function without parameters and one with a first parameter, of one name in one module: `function start()` beside
  `function start(self: string)` ([M5.1a](../spec/modules.md#m5-1a)). With one of them imported it works.
- A method of the module that declares union `U`, on what a test leaves of a `U | null` or a `U | C`, or on a `U` that only
  a written function type names (`const f: () => U = …`, `f().show()`), or where `U<T>` is its own argument, `U<U<i32>>`, and
  no member has it
  ([E11.4](../spec/expressions.md#e11-4)): `if x != null { x.show() }` for `x: U | null` finds only a `show` in scope,
  since a union in another has no name there. With `const y: U = x` before it, or `import { show }`, it works.
- `typeof` of the value being defined, whose type is the question itself: `known/D18684`, `known/D20805`.
- Storage that two views of one list, set or map would have to share: whole numbers read as decimals beside a list stored
  as it is (`known/D20692`, `known/D20693`, `unions/if-of-two-number-lists-into-a-union-of-literals-and-floats.vl`), a test
  that has to tell a list from a `readonly` one (`known/D20830`,
  `lists/record-list-into-a-union-holding-its-own-type-beside-a-view.vl`,
  `unions/number-list-boxed-as-the-wider-list-beside-a-literal-list.vl`), a set or map read at another element type
  (`Set<string>` as a `readonly Set<string | null>`, `sets/union-elements-take-the-list-s-members.vl`,
  `sets/readonly-view-member-beside-one-that-cannot-view.vl`,
  `narrowing/set-map-test-unwritten-then-arm-reads-it-empty.vl`), and `==` of parts stored apart
  (`lists/error-list-eq-elements-stored-apart.vl`).
- A function's type as a value of the program: a choice by a type that nothing has given yet
  (`generics/shape-fn-value-callback.vl`, `generics/shape-passers-bound.vl`), a test between two function types
  (`unions/lists-of-records-that-hold-lists-of-function-records.vl`), and a function written through its type (`known/D17013`).
- One of several functions in a variable (`generics/generic-fn-value-fits-other-typaram-binding.vl`,
  `generics/type-parameter-slot-reached-*`).
- Single ones: a test that only a `new` type inside the value decides (`known/D18926`), a type member with its own
  `toString` in a string (`known/D19786`), a record that keeps its literal's type in a map
  (`maps/map-binding-keeps-own-type-when-read-so.vl`), and an assignment used as a value that gives a function
  (`closures/nested-generic-written-into-capture-cell-at-two-instances.vl`).
- A result written wider than its value, from a call that leaves a type parameter open, has its written type:
  `function mk<T>(): T[] | null { return [] }`, then `mk().push("a")`, needs a test.

## Valid programs that are refused

With "expected …, got …":

- A list or a record in a variable that holds a new record, at a union with a `new` type inside: `const l = [{ a: 1 }]` at an
  `(N | M)[]` for `type N = new { a: i32 }` and `type M = { a: i32, w: i32 | null }`. `usualIn` asks only the outermost type.
- New numbers that a function hands on to another one at the place of its own result:
  `function two(x): f64[] { return id(x) }` with `two([3])`.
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
  a test that no value passes (`generics/type-parameter-list-copy-into-concrete-param.vl`), and a union of maps as the argument (T9.9,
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
- A number out of an `i64[]`, `f64[]`, `f32[]` or such a field that is a `(1 | 2)[]` by a test: it reads as a `1 | 2`, whose
  base is `i32` (N2.2b), so `==` with a variable of the list's own number type is refused, and `q[0] / 2` is refused.
- Single ones: a spread of `x ?? []` (`known/D20401`) and an argument that a lambda inside needs as an `i32`
  (`inference/integer-literal-argument-takes-an-i64-destinations-width.vl`).

- A list of zeros out of an untyped `Map()`, given a decimal: `v[0] = 1.25` for a `const v = m["k"]!` that holds a
  `__array_new_default__(3)`. Out of a list it works.
- A record with a null field beside what is read out of a list that heard only null, `m["x"] = xs[0] ?? { a: null }` for
  an untyped `Map()`, where a `readonly ({ a: i32 } | null)[]` place types `xs`. The record decides before `xs` has its
  type. So does an `i32` list, `ys.push(5)`, that then takes `xs[0]`.
- Two lists in a third, `n.push(l1)` and `n.push(l2)`, where a push into `l2: ({ a: i32 | null } | null)[]` made the records
  of the untyped `l1` again at that type: `l1` takes it without the null.
- A list of number lists written out, with another in a spread: `[...f, ...n]` for `const f = [[1.5]]` and `const n = [[1, 2]]`
  (T3.6). With the types written it works.
- A list literal that a `let` got later, at a place of another number type (T6.2a): for `let q = [{ v: 1 }]`,
  `q = [{ v: 3 }]`, a `const c: { v: i64 }[] = q` in a function inside, and `const c: { v: i64 }[] = f()` for a
  `function f() { return q }` beside `q`. In one scope, or with `q` inside `f`, it works.
- A list of records with a union in a field, that a function without a written result gives:
  `function mk() { return [{ z: { f: 5 } }, { z: { f: "s" } }] }` at `{ z: { f: i32 } | { f: string } }[]`.
- A record literal of a union that holds itself, read in a lambda or from a field: `const v = c`, `s(v)` in a lambda for
  `const c = { v: 3, next: { e: 1 } }` nested once more, `type N = { v: i32, next: N | null } | { e: i32 }` and `s(n: N)`.
- A generic result whose second type parameter nothing gives: `const v: (b: string) => f64 = d()` for
  `function d() { return bind1(first, 2.5) }`, `first<A, B>(a: A, _b: B): A` and `bind1<A, B>(f: (a: A, b: B) => A, a: A): (b: B) => A`:
  "got (nothing) => f64".

With another message:

- A whole number past an `i32` in an inner branch where only a float takes it: `const v: i32 | f64 = if c { n } else if d { 4294967295 } else { 1 }`
  says "expected i32 | f64, got i64" and not which number. `4294967295.0`, or a `match` with the three arms, works.
- A list that a test narrowed, after a write that fits: `lists/record-list-into-a-union-of-a-nullable-list-and-a-readonly-view.vl`.
- A write counts for elements it can't be: a `pop` of a list of another type (`soundness/callback-and-unrelated-container-keep-narrowing.vl`).
- A list out of a list literal that a `readonly` list of unions views, in a program where a function reads one of the two:
  `x[0].push(9)` for `const x = [[1, 2]]`, `const v: readonly (readonly f64[] | string)[] = x` and `() => x.length` is "no
  method '.push'". With `x: i32[][]` it works.
- A getter in a lambda whose place says its parameter's type: `xs.filter((v) => v.x > 0.5)` for `xs: F32x4[]`. `(v: F32x4)` works.
- An entry or an element after a test, past a `pop` of a list of the same kind that isn't its own: `m["k"].length` after
  `m["k"].pop()` for `m: Map<string, i32[][]>`, or past a call of a function that takes an element out of any list.
- A write in a loop that no turn brings back to its top: `types/null-hole-loop-write-not-carried.vl`.
- A number: a constant calculation that passes 64 bits on the way (`((3000000000 * (-1)) >>> 47) << 61`), an `f32` that meets
  `1e40` (`known/D18742`), a choice with a number past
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

- `vl check` doesn't end on an exported value with a function in a record or list that makes the value again at a larger type:
  `export const s = mk(1)` for `function mk<T>(x: T) { return { f: () => mk([x]) } }`. The host's view of `s` has each function at a
  written type, whose result is a record with the next (`stands.vl:standsAt`). Without the `export`, or with the function alone, it ends.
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
- Of 600 random programs of the oracle (`scripts/oracle/typed-check.sh`), seven are refused, two of them rightly. Two are
  "a call of a value" for a function out of a list that met a list of texts in a choice, and three "a function written
  through its type", as in the next two.
- A function beside a written type that it doesn't go to: `pick(false, (n: i32) => n + 1, g)` for a `g: (n: i32 | null) => i32`
  and `pick<T>(c: boolean, a: T, b: T)`. Write the parameter as `n: i32 | null`, or `pick<(n: i32) => i32>(…)`.
- A list out of a generic function, handed to a generic function with one more function: `const gs = add(fs, h)` for
  `add<T>(xs: T[], x: T): T[]` and a `fs` that another `add` gave. It works where `fs` has its type written.
- Functions composed by a `reduce` whose first one has no written type: `fs.reduce((f, g) => (n: i32) => g(f(n)), (n: i32) => n)`.
- A function put into a list or map that begins empty, that it uses, and that a function declares: `const q = []`, then
  `q.push(() => { print(q.length) })`. Write its type, or a first element.
- An exported function that keeps its own results in a list and gives a function which uses that list, with no result type
  written: `if n > 0 { kids.push(node(n - 1)) }`, then `return { n, size: () => kids.length }` in `node`.
- `==` of a part of a `new` type, read past a test at its base, where only that type tells which record of the union it was read
  of, as the program stores it and its base, or two `new` types, in records that both have the fields of one: `x.v == k` past
  `x is { v: i32 }` for `x: { v: Id } | { b: i32 }`, given `{ b: 1, v: 2 }` from a variable and one whose `v` is an `Id`
  (`known/D18926`).
- `==` of a choice, a new list or a new record with a part that a test took at its base, where the records or arms that the part
  may come from have it at two types, beside one that may be of its `new` type: `[x.v] == [k]` and `x == { v: x.v }` past
  `x is { v: i32 }` for `x: { v: Id } | { b: i32 }`, `k: Id`, and `(if c { x.v } else { n }) == k` for `n: i32` or a
  text for `n`. Compare `x.v` alone. So with `x?.v`, and with such a part beside one of another `new` type where both may be of a third type: `[x.v] == [o]`
  for `x.v` of `Id | string` and `o: Ot | string`. So with lists that hold parts of two `new` types over one base,
  `[a.x, a.y] == [b.x, b.y]`, and with lists in lists, `[[x.a], [x.a]] == [[g], [k]]` for a `g: string | i32` and a `k: i32 | null`.
  So with a choice of lists or records, one of whose arms has such a part: `(if c { [a.x] } else { [a.y] }) == [b.x]`.
- `==` of a new list or record with a choice in it that has a constant in an arm, or a list or a record written out, beside a
  `new` type over a list or a record that an arm reads, or writes out with something in it that has a name:
  `[w ?? { a: 2 }] == [r]` and `[w ?? "s"] == [r]` for `w: { a: i32 } | null`, `type Rc = new { a: i32 }` and `r: Rc | string`,
  and `[if c { [n] } else { "s" }] == [k]` for an `n: i32` or a constant `n` and `k` of a `new i32[]` or a text. So with a `new`
  type in what an arm writes out, `[if c { [1] } else { "s" }] == [k]` for `k: Id[] | string`. Write the `==` in each arm.
- `==` of a new record with a field named `"|"`, which counts as an arm of a choice, beside a `new` type.
- A variable or list that gets functions made from what it held (`h = logged(h)`) is refused where they have no written type
  and the program calls them at several types or never ([self-made.md](../architecture/core/self-made.md)).
- A test of a float beside other types narrows nothing (N2.3): in `if x == 2.5 { return x * 2.0 }`, an `f64 | null` stays one.
- A local `function` that uses a variable without a type is "not built yet", also below the assignment (S2.3): `let x`, `x = 4`,
  `function g() { return x }`. So is a lambda, if the variable may be assigned after it or the lambda assigns it.
- A variable that starts as null doesn't take a union from where it is used (S2.2): `let x = null`,
  `if c { x = 1 } else { x = "a" }`, `return x` under `: i32 | string | null`.
- `typeof` of a record, list or map that holds a function, and whose own type isn't written (T11.3), as the type of a parameter or a result:
  `function k(o: typeof o1)` for `const o1 = { f: (a: i32) => a }` is "not built yet: a value of this type". Elsewhere such a
  type takes a function of another type: `const l = [(a: i32) => a]`, `const k: typeof l = [(a: boolean) => a]`.
- In a block or function, storing or passing a function counts as running it also where no function type is written (S3.2a):
  `const c = { g: () => later }`, `const later = [1].length`, `print(c.g())` is refused there.
- A module's function that calls one from another module is judged by what that one does in the program (N5.1a, M7.1): after a
  test of a `let` that an exported function writes, `run(g)` keeps the test if the program's `g` is harmless. So does a direct `g()` after an `is` test of a record. A `let` that only a
  function no other module can call writes loses its test, though it could keep it. So does a test of a field at a call of a function that the module
  keeps in a list or a record that it passes on, of a type that an export takes too: `for f in kept { f() }` for `const kept: F[]` beside an exported `each(f: F)`. So does a test of a record
  that the function made itself. The other way round, a call keeps the test, and the program's function decides, for `f()` in
  `a<F>(o: Rec, f: F)`, and for the parameter of a lambda that is handed to an imported function.
- Accepted, not refused: functions that give each other, where one gives only a part of the value (`return z.l`).
- A fault in the IR of a program names a type by its shape and not by its name.
- The hint on a redundant annotation is wrong for a list that a generic call fills and one that a `readonly` list of unions
  views. `vl check --fix` tries it, sees that the file doesn't build and leaves the annotation.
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
- A program that compares records with a `readonly` map that holds the record itself compares literal texts by content,
  and so does one that compares two recursive records with `readonly` fields, one of literal texts and one of `string`.

## Code that nothing needs

`vl run scripts/unreached.vl -- --holds 40` names the declarations that lead to the most code.

## Where the core differs from the spec on types and records

Each has a `Status:` line at its rule. The first waits for the owner, who may change the rule instead.

| Rule | Example | Rule says | Core does |
|---|---|---|---|
| [T4.5b](../spec/records.md#t4-5b), a field read in a function at the top of a module | `const g = () => r.f + 1` for `const r = { f: 7 }`, after `show(r)` for `function show(j: { f: i32 \| null })` | reads as `i32` | "not built yet: a field at the type that its record's literal gave it, in another function or list". Inside a function it works |
| [T4.10](../spec/records.md#t4-10), a new record with more fields than the other | `const xs = [{ a: 1 }, { a: 1, b: 2 }]`, `xs[1] is { a: i32, b: i32 }` | a union, so the test may be made | an `{a: i32}`: the test is refused |
| [T2.3](../spec/types.md#t2-3), a hexadecimal number in a record at a union of records | `const v: { x: i32 } \| { x: f64 } = { x: 0xFFFFFFFF }` | refused, as at an `i32 \| f64` | an `i32`, -1. A list or record literal beside `==` has the same gap: `[x] == [0xFFFFFFFF]` is false for a `1 \| 4294967295` that has it. In `(if c { 0xFFFFFFFF } else { null }) ?? x` for an `f64` `x` it is an `i32` too: the left side is walked with no place. |
| [T3.6](../spec/types.md#t3-6), a number that the `f32` beside an inner join cannot hold | `if c { s } else if d { 2.5 } else { 0xFFFFFFFF }` for an `f32` `s` at an `f64` or `f64 \| null`, or with `3` at `f64 \| null` | the `f64` 4294967295 | refused. 4294967295 in decimal is refused with either, also at an `f64` |
| [T9.6b](../spec/functions.md#t9-6b), a hexadecimal number that only a lambda in a call gives, that stands beside a generic function by its name, or that goes to a function with no written result | `const w: i64 = run(() => 0xFFFFFFFF)` for `function run<T>(f: () => T): T`, and `keep(0xFFFFFFFF)` for `function keep(x) { return x }` | 4294967295 | -1, with no message |
| [T2.3](../spec/types.md#t2-3), a number of more than 32 bits after a test for a literal that the union has beside an `i64` | `if x == -1 { print(x == 0xFFFFFFFFFFFFFFFF) }` for an `x: -1 \| i64` | true, as without the test | refused: "integer literal 18446744073709551615 overflows i64". So it is as a pattern, and for a `5 \| i64` after `x == 5` |
| [N2.3](../spec/narrowing.md#n2-3), a test for a literal that goes to a `new` type made of several types | `if v == 5 { … } else { print(v is B) }` for a `v: string \| B` with `type B = new (i32 \| f64)` | true for a `B` | "not built yet": `joins.vl:splitFresh` opens `B` for good. `v is 5`, `v == 0x5`, and `v == "b"` for an `i32 \| B` with `type B = new (i64 \| string)` do the same. At a union of two such types, copying `v` after `if v != 5` stops the compiler (an index out of bounds) |
| [N2.3](../spec/narrowing.md#n2-3), the same `==` twice | `if v == 4294967295 { … } else { print(v == 4294967295) }` for a `v: A \| 4294967295` with `type A = new (i32 \| f64)` that is an `A` | false | true: the first test asks for the literal member, and the second one for the `f64` of what is left. So it is at an `f64 \| 4294967295` |
| [T3.6](../spec/types.md#t3-6), a whole number past 32 bits in a new list with a typed `i32` and a float literal | `[9000000000, n, 2.5]` and `[n, 2.5, 9000000000]` | the same number in both | the `i64` in the first, an `f64` in the second. The returns of a function do the same |
| [T3.6](../spec/types.md#t3-6), a hexadecimal number in an inner join of literals, no type asked for | `if c { 2.5 } else if d { 1 } else { 0xFFFFFFFF }` | -1, as with the inner join in a `const` | 4294967295: the inner join hears of the 2.5 |
| [T3.6](../spec/types.md#t3-6), a whole number past an `i32` beside an `f32` at an `f32 \| f64` | `[s, 0x1_0000_0000]` and the same `if`, for an `f32` `s` | the same member in both | an `f32` in the list, an `f64` in the `if`, and for decimal numbers too. So `[d, 0xFFFFFFFF]` as an `(i64 \| f64)[]` holds an `f64` for an `f64` `d`, and the `if` gives an `i64` |
| [S7.4a](../spec/statements.md#s7-4a), a number pattern at a `const` whose `new` type holds it beside a float | `match v { 5 => "hit", _ => "miss" }` for `const v: Id \| f64 = 5` and `type Id = new i64` | refused, as for a parameter `v` | taken, and never fits, though `v == 5` is true |
| [D1.3](../spec/diagnostics.md#d1-3), the annotation of an empty map or list that a call fills | `const m: Map<string, i64> = Map()`, then `m.set("a", g())`, for `let n = 100000`, `let k = 7`, `const g = () => n * k` and `const q: i64[] = [k]` | no hint: the annotation makes what `g` gives an `i64` | the hint, and with `--fix` `g() * 1000000000` is 1935130624 and not 700000000000000 |
| [D1.3](../spec/diagnostics.md#d1-3), the annotation of a number that a shared list or map gives and then gets | `const t = []`, and in a function `const n: i64 = t.pop() ?? 7`, `t.push(n)` | no hint: the annotation makes `t` an `i64[]` | the hint, and with `--fix` `n * 1000000000` is -1589934592 and not 7000000000. The same through a map, a list in a record, or a function that reads one |
| [N2.3](../spec/narrowing.md#n2-3), a `==` test in a function of a module's `const` that has an annotation and begins with a literal | `const n: i32 = 2`, and in a function `if n == 2 { const x: 2 = n }` | taken, as for a `let n: i32 = 2` or at the top level | refused: "expected 2, got i32". A call with a `u8 \| i64` parameter gets an `i64` there and not a `u8`, so a `let` that `--fix` makes a `const` can change that too |
| [T3.4](../spec/types.md#t3-4), `is` with a hexadecimal number | `x is 0xFFFFFFFF` for an `i32` `x` that is -1 | true, as `x == 0xFFFFFFFF` | false: a type spells its digits |
| [T3.4](../spec/types.md#t3-4), `is` with a number at a `new` integer type beside another number type | `v is 5` for a `v: Id \| f64` with `type Id = new i64` that holds the `f64` 5.0 | true, as `v == 5` | false, and true for an `Id` of 5, where `v == 5` is false |
| [T3.6](../spec/types.md#t3-6), a new list whose literals have no common type | `const xs = [0x8000000000000000, 2.5]` | an `(i64 \| f64)[]` | "not built yet: a list of several types" |
| [T3.6](../spec/types.md#t3-6), a join of literals inside a join | `const v: i32 \| f64 = if c { 1 } else if d { 2 } else { 2.5 }` | the inner join is an `f64`, so every branch is | the 1 and the 2 are `i32`. Not where the inner join is on the left of `??`, or the type lists the literals, as `1 \| 2 \| f64`: there it follows the rule. |
| [T3.6](../spec/types.md#t3-6), a literal in a list beside a typed value and a float literal | `const xs: (i32 \| f64)[] = [n, 2.5, 7]` for an `i32` `n` | 7 is an `f64` | an `i32`, the type of `n` |
| [T6.2a](../spec/records.md#t6-2a), a list literal used at an `f64[]` | `const xs = [1]`, `const f = () => xs`, `const ys: f64[] = xs` | refused, as without the lambda | takes it, and `xs` is an `f64[]` |
| [T6.2a](../spec/records.md#t6-2a), an element that holds a list literal, used at an `i64[]` | `const a = [1]`, `const m = [a]`, `const c: i64[] = m[0]` | refused, as for a field `r.list` | takes it, and all have an `i64[]` |
| [E3.1](../spec/expressions.md#e3-1), a choice of numbers beside a map value of a `new` type over `i64` | `m[k] == if c { 1 } else { 2 }` for a `Map<string, Id>` with `type Id = new i64` | compares at `Id`, as `m[k] == 1` | refused: "cannot compare Id \| null with i32" |
| [E3.1](../spec/expressions.md#e3-1), a number beside a union that holds a `new` union with another one inside | `v == 5` for `const v: P \| null = 5`, `type P = new (M \| N)`, `type M = new i32`, `type N = new (string \| f64)`; also `P \| boolean` and `new (P \| boolean)` | true, as for a `P` alone | false |
| [E3.1](../spec/expressions.md#e3-1), a named number in a record of a list written out, beside a union of records | `l == [v, { b: "b", a: c4, z: 1 }]` for `const c4 = 4`, an `l: X[]` and a `v: X`, `X = { b: boolean, a: M } \| { b: string, a: M \| null, z: i32 }`, `type M = new i32` | compares, as with `4` | refused as a type error |
