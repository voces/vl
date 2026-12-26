# Records, lists and maps

The types that hold other values: records, nullable types, lists, and maps and sets. The
primitive, literal and union types they are built from are in [types.md](types.md).

## <a id="t4"></a>T4. Records

<a id="t4-1"></a>**T4.1** `{ f: T, g: U }` is a record type. Records are structural: two record types with
the same field names and field types are the same type, whatever they are called and in
whatever order the fields are written. `A | B` of two same-shape records is `A`. A flat record
type is the exception: it is identified by its declaration ([T4.8](#t4-8)), so this rule and the
`A | B` collapse do not join it with another type.

```vl
type A = { x: i32, y: i32 }
type B = { y: i32, x: i32 }
const a: A = { x: 1, y: 2 }
const b: B = a
print(b.x) // prints 1
```

> Why: A union member is a type, not a name, so two records of one shape are one type, and a
> shared literal field already tells apart the members a program needs to distinguish. A flat
> type's layout is part of its meaning, so it alone is identified by its declaration.

A union written with two members of one type warns, and so does an `is` or `match` arm naming a
member the test cannot tell from another.

```vl
type NotFound = { msg: string }
type Denied = { msg: string }
type E = NotFound | Denied // warns: `Denied` is the same type as `NotFound` ({msg: string}); this union has one member
```

```vl
type NotFound = { msg: string }
type Denied = { msg: string }
function f(e: NotFound | Denied): i32 {
  if e is NotFound {
    return 1 // warns: `is NotFound` also matches `Denied`
  }
  return 0
}
print(f({ msg: "x" })) // prints 1
```

> Why: The warning takes the place of nominal union members: it names the case where a reader
> expects two members and the type has one, and a discriminant field is the fix.

<a id="t4-2"></a>**T4.2** A record is a shared reference. Binding or passing it does not copy it, and a
write through one name is seen through every other.

```vl
type P = { x: i32 }
const a: P = { x: 1 }
const b = a
b.x = 5
print(a.x) // prints 5
```

<a id="t4-3"></a>**T4.3** `==` on records compares field values, recursively. Two records are equal when they have
the same field names and the two values of each field are equal by `==`
([expressions.md §E3.1](expressions.md#e3-1)), whatever types the fields are declared at. Reference
identity is a separate operator ([expressions.md §E3.4](expressions.md#e3-4)).

- **A nullable or literal field** compares by its value: a 1 held in an `i32 | null` equals a 1 held
  in an `i32`.
- **A record read at a narrower type** ([T4.6](#t4-6)) is compared as the record underneath, its hidden
  fields included.
- **A hidden field that holds numbers of two types**, such as an `i32` 9 and an `i64` 9, is unequal
  ([expressions.md §E3.1](expressions.md#e3-1)). Where both types show the field, the compare is refused.

```vl
type A = { f: i32 }
type B = { f: i32 | null }
const a: A = { f: 1 }
const b: B = { f: 1 }
print(a == b) // prints true
```

```vl
type P = { x: i32 }
type W = { x: i32, z: i32 }
const w: W = { x: 7, z: 9 }
const p: P = w
const q: P = { x: 7 }
print(p == q) // prints false
```

```vl
type P = { x: i32 }
type A = { x: i32, z: i32 }
type B = { x: i32, z: i64 }
const a: A = { x: 7, z: 9 }
const b: B = { x: 7, z: 9 }
const p: P = a
const q: P = b
print(p == q) // prints false
```

> Why: `==` asks whether two values are one value, so a record answers as its fields do, and
> moving two equal values into a record never makes them unequal. Comparing only the narrower
> type's fields would make `==` depend on the type a value is read at.

<a id="t4-4"></a>**T4.4** An object literal must give every field whose type does not admit `null`. A field
whose type admits `null` may be left out and reads `null`. A key may appear only once.

A literal gives no field that the record type it is delivered to does not declare. This holds in a
binding, an argument, a return, a field and an element alike. At a union,
the member the literal lands in must declare the field. An existing record, or a binding that holds a
literal, may have more fields ([T4.6](#t4-6)), and a parameter with no annotation keeps every field of
its literal.

```vl
type O = { a: i32 | null, b: string | null }
const o: O = {}
print(o.a == null) // prints true
```

```vl
type O = { a: i32, b: string | null }
const o: O = {} // refused: `{}` leaves out `a`, a required field of O
```

```vl
const o = { a: 1, a: 2 } // refused: key `a` is given twice in this object literal
```

```vl
// diverges: see Status
type Box = { h: i32, width: i32 | null }
function show(b: Box) { print(b.width ?? "none") }
show({ h: 1, widht: 3 }) // refused: this object literal sets `widht`, which Box does not declare
```

```vl
type Box = { h: i32 }
function show(b: Box) { print(b.h) }
const big = { h: 1, name: "x" }
show(big) // prints 1
```

> Why: `{}` is the limit case of the omission rule: refusing it would single out the one literal
> that leaves out every field while one leaving out all but one is legal. A key given twice would
> let one value silently discard the other. Nothing could read an undeclared field of a new record, so
> writing one is a mistake, most often a misspelled nullable field that would read `null`. A binding
> may be read elsewhere, so its extra fields are not a mistake.

> Status: partial: an undeclared field in an argument's literal is accepted.

<a id="t4-5"></a>**T4.5** A *fresh* record may be delivered to a record type whose fields are wider (an `i32` field
into an `f64` field, a `T` field into `T | null`), and is built at that type. An existing record is not
widened this way.

- **Fresh:** an object literal at the delivery, or a binding that holds only one.
- **One type:** delivered to two types that store it differently, it is built as the wider and refused at
  the narrower. Where neither is wider, it is refused at both.
- **A parameter** is not fresh inside its function, and neither is a binding that holds one. What the body
  does with it decides the type its literal is built at ([functions.md §T9.5](functions.md#t9-5)).
- **A call's result** is fresh when the record is a literal, written in the function or in the call, that
  no annotation has given a type and nothing else holds. The function reads it at the type the result is
  delivered to.

```vl
type W = { x: f64 }
const lit = { x: 1 }
const w: W = lit
w.x = 0.5
print(w.x) // prints 0.5
```

```vl
type N = { x: i32 }
type W = { x: f64 }
const lit = { x: 1 }
const n: N = lit // refused: `n`: expected N, got W — field `x`: expected i32, got f64 (`lit` holds only a literal, so it is built as the `W` it is delivered to; annotate it to keep its own type, and copy it for the other use)
const w: W = lit
```

```vl
type N = { x: i32 }
type W = { x: f64 }
const n: N = { x: 1 }
const w: W = n // refused: N is not W: they store field `x` differently (`i32` into `f64`), and a record is shared, not copied, so only a fresh record widens
```

```vl
// diverges: see Status
function same(x) { return x }
const w: { x: f64 } = same({ x: 7 })
print(w.x / 2) // prints 3.5
```

```vl
function same(x) { return x }
type N = { x: i32 }
const n: N = { x: 7 }
const w: { x: f64 } = same(n) // refused: N is not {x: f64}: they store field `x` differently
```

```vl
type W = { x: f64 }
function take(p: W): f64 { return p.x }
print(take({ x: 1 })) // prints 1
```

> Why: Freshness belongs to the expression at the delivery, and is not part of a type, and an existing
> record cannot widen because the destination could then write a value its own type forbids. A literal
> handed straight back is still held by nobody else, so passing it through a function changes nothing
> about who can write it.

> Status: partial: a literal written in the call and handed back is refused at a wider type.

Where the two records store every field alike (a literal type into its base, a list into its
`readonly` view), an existing record may be delivered, and is shared, provided nothing it reaches
writes a field whose type the destination widens. Such a write is refused at the delivery, naming
the write.

```vl
type L = { k: 1 | 2 }
type B = { k: i32 }
function show(b: B): i32 { return b.k }
const l: L = { k: 2 }
print(show(l)) // prints 2
```

```vl
type L = { k: 1 | 2 }
type B = { k: i32 }
function bump(b: B) { b.k = 7 }
const l: L = { k: 2 }
bump(l) // refused: a L cannot be delivered as B here: the assignment on line 3 writes a widened field
```

A read-only field ([T4.9](#t4-9)) states this promise in the type. The tier permits, so it is one-way:
reversing it would break every shared same-storage delivery, such as `show(l)` above.

> Why: Records alias as lists do: the callee receives the caller's record, so a store of a wider
> value through the wider type would break the source's own type. A record has no converting copy
> to fall back on, so a delivery is legal only where nothing it reaches writes a widened field,
> and a handle the check cannot follow is refused.

```vl
type B = { x: i32, y: i32 }
type W = { x: f64 }
const b: B = { x: 1, y: 2 }
const w: W = b // refused: B is not W
```

> Why: Copying the record at the delivery would silently change aliasing, so only a record nothing
> else holds may widen, and a binding that holds one takes the destination type at every read, as
> its annotated twin does. The test is whether the two records store a field differently, not
> whether their types differ, so same-storage deliveries stay shared.

<a id="t4-6"></a>**T4.6** A record with more fields may be delivered where a record with a subset of its
fields is expected (width subtyping). The value keeps its extra fields. They are not readable
through the narrower type, though `==` compares them ([T4.3](#t4-3)).

```vl
type Animal = { name: string }
type Cat = { name: string, z: i32 }
const c: Cat = { name: "tom", z: 1 }
const a: Animal = c
print(a.name) // prints tom
```

The narrower binding is the record itself, at the record's own type: no copy is made, and a
declared record parameter is instantiated per concrete record. A slot given records of two
layouts holds both: it becomes a view, with no spelling, and `is` may narrow it back to its
concrete record.

> Status: partial: only option A is built: a slot given records of two layouts is refused.

```vl
// diverges: see Status
type K = { b: i32 }
type W = { a: i32, b: i32 }
const w: W = { a: 1, b: 2 }
let j: K = { b: 0 }
j = w
print(j.b) // prints 2
```

> Why: Specialising per concrete record keeps every write through the narrower name on the one
> record, which a copy would split, at any depth. Only a storage that actually receives two
> layouts becomes a view, so programs that never mix layouts pay nothing.

```vl
type A = { x: i32 }
type B = { x: i32, y: i32 }
const b: B = { x: 1, y: 2 }
const n: B | null = b
const m: A | null = n
print(m?.x ?? 0) // prints 1
```

<a id="t4-7"></a>**T4.7** A record type may be recursive through a nullable field, a list or a union.

```vl
type Tree = { v: i32, left: Tree | null, right: Tree | null }
const t: Tree = { v: 1, left: { v: 2, left: null, right: null }, right: null }
print(t.left?.v ?? 0) // prints 2
```

<a id="t4-8"></a>**T4.8** `flat type P = { … }` declares a flat record: a record with a declared byte layout.
It is for data whose bytes must match a format outside the program (a file or wire format, a
buffer shared with the host, another runtime's structs), or to keep many records in one byte
buffer ([std.md §STD3.3](std.md#std3-3)), addressed by `P.size` and `P.f` offsets, with no
per-record allocation.

Each field's offset is the sum of the declared widths before it, in declaration order. No byte is
inserted, so there is no padding or alignment. The size is the total, and a nested flat field is
inlined at its own size; as a value, that field holds a shared record ([T4.2](#t4-2)). `P.size` is the
size in bytes and `P.f` is field `f`'s offset, both `i32`.

```vl
flat type TValue = { value: i64, tt: i32, pad: i32 }
flat type Odd = { a: i32, b: i64, c: u8 }
print(TValue.size) // prints 16
print(TValue.tt) // prints 8
print(Odd.b) // prints 4
print(Odd.size) // prints 13
```

A buffer row is read and written field by field at those offsets. No operation moves a whole flat
record into or out of a buffer.

```vl
import { Buffer, loadI32, storeI32 } from "std:buffer"

flat type TValue = { value: i64, tt: i32, pad: i32 }
const rows = Buffer(100 * TValue.size)
storeI32(rows, 3 * TValue.size + TValue.tt, 7)
print(loadI32(rows, 56)) // prints 7
```

A field is `i32`, `i64`, `f32`, `f64`, a storage width (`u8`, `i8`, `u16`, `i16`, [T1.3](types.md#t1-3)), a
newtype over `i32`, `i64`, `f32` or `f64`, or another flat type. A `boolean`, a reference, a type parameter and a
field named `size` are refused. A flat type may be declared wherever a `type` may.

```vl
flat type B = { ok: boolean } // refused: field 'ok' cannot be in a `flat` type: `boolean` has no declared byte width
```

A flat type is its own type, identified by its declaration, so a value's layout is always the one
its declaration names, never one the compiler picks between equal types. A record of any other
type, flat or not, is not delivered to it, even one with the same fields in the same order; an
object literal, or a binding that holds only one ([T4.5](#t4-5)), builds one. A flat record may itself be
delivered to a plain record type as any record is ([T4.6](#t4-6)). An alias of a flat type ([T10.1](functions.md#t10-1))
is the same type and has its layout constants. Its values are records, shared as any record is.

```vl
flat type P = { x: i32, y: i32 }
const p: P = { x: 1, y: 2 }
function first(v: P): i32 { return v.x }
print(first(p)) // prints 1
print(P.y) // prints 4
```

```vl
flat type P = { x: i32, y: i32 }
flat type Q = { y: i32, x: i32 }
const q: Q = { y: 1, x: 2 }
const p: P = q // refused: expected P, got Q
```

```vl
flat type Q = { y: i32, x: i32 }
type R = Q
print(R.x) // prints 4
```

> Why: No byte is inserted, so a flat record's bytes are exactly its declared fields, the layout
> an outside format or buffer expects.

<a id="t4-9"></a>**T4.9** A record field may be marked read-only: `{ readonly foo: T }`. A read-only field is never
written through that type, except while a record under construction is assigned, before anything
can read it ([statements.md §S2.3](statements.md#s2-3)). It is not a freeze: another type that holds the same record may still
write the field. As a bound, `{ readonly foo: T }` is satisfied by a field `foo` or by a getter
`foo`. It exists so a function can accept records whose fields store differently, as [T4.5](#t4-5)
refuses for a writable field, and promise not to write them.

`readonly R` is `R` with every field marked read-only. It is shallow: it covers `R`'s own fields,
not the fields of a record inside `R`. One rule covers every container: `readonly` marks the
container's own slots, which are a record's fields, a list's elements and length ([T6.2](#t6-2)), a
map's entries and a set's members ([T7.5](#t7-5)).

A record whose field `foo` holds an `S` may be delivered where `{ readonly foo: T }` is expected
when an `S` converts to a `T`, and never the reverse. An existing record is not delivered to a
writable field that stores differently ([T4.5](#t4-5)); within one storage, [T4.5](#t4-5)'s reads-only tier
applies.
A read across different storage is specialised per type: no adaptor and no run-time view is
built, and a position that cannot be specialised (a mixed list, a function-typed parameter, a
record field) is refused. A write through a read-only field is refused at the write. This gives
[T4.5](#t4-5)'s same-storage reads-only tier a spelling; that rule stays.

> Status: partial: `readonly` applies only to lists, maps and sets; a read-only field is a parse error and `readonly R` of a record is refused.

```vl
// diverges: see Status
type R = { readonly foo: i32 | string }
type S = { foo: string }
function show(r: R) { print(r.foo) }
const s: S = { foo: "ok" }
show(s) // prints ok
```

```vl
// diverges: see Status
type R = { readonly foo: i32 }
function f(r: R) { r.foo = 2 } // refused: `foo` is read-only in R, so this function may not write it
```

```vl
// diverges: see Status
type R = { foo: i32 }
function f(r: readonly R) { print(r.foo) }
f({ foo: 1 }) // prints 1
```

```vl
// diverges: see Status
type W = { foo: i32 }
function g(r: { readonly foo: i32 }) { const w: W = r } // refused: a read-only `foo` cannot be delivered where `foo` is writable
```

```vl
// diverges: see Status
const q = { x: 1 }
const ks = [
  (p: { x: i32 | string }) => {
    if p.x is i32 { print(p.x) }
  },
]
ks[0](q) // refused: a function value held in a list cannot be specialised for a record stored differently
print(q.x + 1)
```

> Why: Specialising each read per delivered type keeps it as fast as a read at the record's own
> type, with no adaptor and no run-time view. `readonly R` is sugar for marking every field, and
> one shallow rule for every container keeps `readonly` meaning the same thing wherever it stands.

<a id="t4-10"></a>**T4.10** Two records that meet at a join (the join forms of [T3.6](types.md#t3-6)) with no
destination have one type where each can be delivered to it, and are otherwise a union. The first of
these that applies decides:

1. **One's type.** The other can be delivered to it ([T4.5](#t4-5), [T4.6](#t4-6)): an existing record as
   it is, or a fresh one built there. The types alone decide this, and a later write that
   [T4.5](#t4-5) forbids is then refused. A literal with a field the other does not declare cannot be
   delivered to it ([T4.4](#t4-4)), so `{ a: 1 }` beside `{ a: 1, b: 2 }` is a union. With `a: i32` and
   `b: f64`, `{ f: a }` beside `{ f: b }` is `{f: f64}`.
2. **One record of joined fields.** Both are fresh and have the same field names, with no literal field
   to tell them apart. Each field has its values' join ([T3.6](types.md#t3-6)): `{ f: 1 }` beside
   `{ f: "s" }` is `{f: i32 | string}`.
3. **The union of the two types.** An existing record keeps its type, and a field read through the union
   has the union of the members' field types, each number at its own type.

A function's instance joins its returns at its key's types by this rule wherever the function is
written, so a lambda with hole parameters and a named function with the same body have one result type
([functions.md §T9.5](functions.md#t9-5)).

```vl
function named(c: boolean, a, b) {
  if c { return { f: a } }
  return { f: b }
}
const lam = (c: boolean, a, b) => {
  if c { return { f: a } }
  return { f: b }
}
const x = named(true, 1, 2.5).f
const y = lam(true, 1, 2.5).f
print(x / 2) // prints 0.5
print(y / 2) // prints 0.5
```

```vl
// diverges: see Status
type A = { r: i32 }
type B = { r: string }
function pick(c: boolean, a: A, b: B) { return if c { a } else { b } }
print(pick(false, { r: 1 }, { r: "x" }).r) // prints x
```

```vl
function k(c: boolean, p: { f: i32 }) {
  const r = if c { p } else { { f: "s" } } // {f: i32} | {f: string}
  const n: i32 = r.f // refused: `n`: expected i32, got
}
```

> Why: A fresh record is built at the type it is delivered to, so arms that fit one record take it, and
> a read of the field has one layout. An existing record is shared, so a join leaves it at its own
> type, as it leaves a list ([T6.2](#t6-2)). 

> Status: partial: an existing record beside another record with the same field names is refused where a
> field of it would have to change its type.

## <a id="t5"></a>T5. Nullability

<a id="t5-1"></a>**T5.1** `T | null` is the type of an optional `T`. Every operator, member access and call on
a value whose type admits `null` is refused until a test removes `null` ([narrowing.md](narrowing.md)), except
`==`, `!=`, `===`, `!==`, `??`, `?.`, `is`, a cast ([expressions.md §E8.6](expressions.md#e8-6)) and the
non-null assertion `x!` ([expressions.md §E8.8](expressions.md#e8-8)).

```vl
function len(s: string | null): i32 {
  if s == null { return 0 }
  return s.length
}
print(len("abc")) // prints 3
```

```vl
type P = { x: i32 }
function f(p: P | null): i32 { return p?.x ?? 0 }
print(f(null)) // prints 0
print(f({ x: 3 })) // prints 3
```

```vl
function len(s: string | null): i32 { return s.length } // refused: member access '.length' on non-object string | null
```

> Status: partial: the refusal names neither `null` nor the fix.

<a id="t5-2"></a>**T5.2** `a?.f` is `null` when `a` is `null` and `a.f` otherwise. `a ?? b` is `a` when `a`
is not `null` and `b` otherwise. `?.` guards `null` only, not other union members. The type of
`a ?? b` is `a`'s type without `null`, joined with `b`'s type as the arms of a valued `if` are
([T3.6](types.md#t3-6), [expressions.md §E13.2](expressions.md#e13-2)). So for `x: null`, `x ?? "m"` is `"m"`; at a
binding it is widened today ([T2.7](types.md#t2-7)).

```vl
type P = { name: string }
function n(p: P | null): string { return p?.name ?? "none" }
print(n(null)) // prints none
```

```vl
function f(x: i32 | null): i32 | string { return x ?? "none" }
print(f(null)) // prints none
print(f(4)) // prints 4
```

```vl
function g(x: i32 | null): i32 { return x ?? "none" } // refused: return: expected i32, got i32 | string
```

```vl
type P = { name: string }
function n(p: P | i32): string { return p?.name ?? "none" } // refused: member access '?.name' on non-object P | i32
```

> Why: A `null` from `?.` always means the receiver was `null`, never that it was another union
> member; a non-null member is told apart with `is`.

`x?.f` is `null` whenever `x` is `null`, also when `x`'s type is only `null`: a binding of
`null`, or a hole or type parameter handed `null`. Outside a generic instance this is the
`dead-optional-chain` warning ([diagnostics.md §D3.1](diagnostics.md#d3-1)): the expression is
always `null`.

```vl
type P = { n: i32 }
function first(xs: P[]): P | null {
  return if xs.length > 0 { xs[0] } else { null }
}
function n<T>(v: T) { return v?.n ?? 0 }
print(n(first([{ n: 4 }]))) // prints 4
print(n(first([]))) // prints 0
print(n(null)) // prints 0
```

```vl
const x = null
const v = x?.n ?? 3 // warns: `?.n` here is always null
print(v) // prints 3
```

> Why: `?.` exists to absorb `null`, and generic code written for `R | null` must compose when
> handed `null`; a refusal at the `null` instance would fail a body that checked.

<a id="t5-2a"></a>**T5.2a** A `?.` guards the rest of its postfix chain. When its receiver is `null`, every
later step of the same chain is skipped and the whole chain is `null`: a member read (`.f`,
`.length`, a getter), a method call, an index `[i]`, a call `(args)` and a later `?.` alike. A
skipped step's arguments and subscripts are not evaluated. Otherwise each step reads the value the
chain has reached as the same step written without the guard would. The chain's type is its last
step's type joined with `null` ([T3.6](types.md#t3-6)), so `?.` itself reads any member a `.` reads.
When the receiver of the first `?.` is only ever `null` ([T5.2](#t5-2)), the whole chain is `null`
however many steps follow. A `?.` whose receiver cannot be `null` reads as `.` does.

```vl
type P = { xs: i32[], name: string }
function g(p: P | null): i32 | null { return p?.xs.length }
print(g({ xs: [1, 2], name: "a" })) // prints 2
print(g(null)) // prints null
```

```vl
type P = { xs: i32[], name: string }
function first(p: P | null): i32 | null { return p?.xs[0] }
function head(p: P | null): string | null { return p?.name.slice(0, 2) }
print(first({ xs: [7], name: "abc" })) // prints 7
print(first(null)) // prints null
print(head({ xs: [], name: "abc" })) // prints ab
print(head(null)) // prints null
```

```vl
type H = { fs: ((x: i32) => i32)[] }
let calls = 0
function arg(): i32 {
  calls = calls + 1
  return 1
}
function run(h: H | null): i32 | null { return h?.fs[0](arg()) }
print(run(null)) // prints null
print(calls) // prints 0
print(run({ fs: [(x: i32) => x + 1] })) // prints 2
```

The guard covers only the `null` its `?.` met. A later step whose own receiver may be `null` in its
own right, a nullable field or an element of a `(T | null)[]`, is refused, and takes a `?.` of its
own, as at the first link.

```vl
type Q = { n: i32 }
type R = { qs: (Q | null)[] }
function a(r: R | null): i32 | null { return r?.qs[0].n } // refused: member access '.n' on non-object Q | null
```

```vl
type Q = { n: i32 }
type R = { qs: (Q | null)[] }
function a(r: R | null): i32 | null { return r?.qs[0]?.n }
print(a({ qs: [null] })) // prints null
print(a({ qs: [{ n: 3 }] })) // prints 3
```

The chain ends at a closing parenthesis, at a binary operator, and at a postfix `!`
([expressions.md §E8.8](expressions.md#e8-8)), which asserts the chain's value. A step after any of
them reads that value, `null` included, so `(p?.xs).length` is refused as `.length` on
`i32[] | null` is, and `p?.xs.length ?? 0` applies `??` to the whole chain. A guarded chain is not
a place: a write through one is refused.

```vl
type P = { xs: i32[] }
function g(p: P | null): i32 | null { return (p?.xs).length } // refused: member access '.length' on non-object i32[] | null
```

```vl
type P = { xs: i32[] }
function f(p: P | null) { p?.xs[0] = 1 } // refused: a `?.` chain is not a place
```

```vl
type P = { xs: i32[] }
function g(p: P | null): i32 { return p?.xs.length ?? 0 }
print(g(null)) // prints 0
print(g({ xs: [4, 5, 6] })) // prints 3
```

> Status: partial: at a generic instance a chain whose first receiver is only ever `null` is refused at its second step, and a method step in an un-annotated or generic body is refused at a nullable instance.

> Why: one `?.` answers one question, whether its receiver is there, so the steps written after it
> belong to the same answer; a guard that stopped after one step would make `p?.xs.length` read
> `.length` off `null`. A per-step `?.`
> would add a `?.` to every later step. A step's own `null` is not absorbed, so a nullable field
> read without `?.` stays an error rather than silently turning into the chain's `null`. A write
> through a chain is refused: skipping the right side when the chain meets `null` would make one
> `=` a conditional write whose right side may not run.

<a id="t5-3"></a>**T5.3** `let x = null` declares a binding whose type is `T | null`, where `T` comes from
its later stores. `let x: T` with no initialiser is not nullable. It must be assigned on
every path before it is read.

```vl
let x = null
x = 3
print(x ?? 0) // prints 3
```

```vl
let x: i32
print(x) // refused: `x` is used before it is assigned
```

> Why: `null` alone leaves the binding's other type open, so later writes choose it and
> `let x = null; if c { x = f() }` needs no annotation. A `let` declared without a value is not implicitly
> `null`: that would add `| null` to every declare-then-assign binding, while a required
> initialiser would let a dummy value hide a missed assignment.

## <a id="t6"></a>T6. Lists

<a id="t6-1"></a>**T6.1** `T[]` is a growable list of `T`. `xs[i]` with `i` out of range traps. A list
literal takes its element type from its elements or its context. An empty literal with neither
takes it from its uses, wherever in the program they are: a value written to it, a typed place
it goes to, or a typed list it is joined with, added to (`+`) or compared with (`==`). If no use
fixes it, its type is open and it fits every `is T[]`. Giving it another name, such as an
un-annotated parameter, fixes nothing; a use through that name does. Uses that disagree follow
[S2.2](statements.md#s2-2), except two joins ([Q27](OPEN-QUESTIONS.md#q27)).

```vl
const xs = [1, 2]
xs.push(3)
print(xs.length) // prints 3
```

```vl
const xs = []
print(xs.length) // prints 0
```

```vl
const xs = []
xs.push(1)
xs.push("a") // refused: push: expected i32, got "a"; the list's element type was inferred as i32 from its first use
```

```vl
function isStrings(x) { return x is string[] }
function pick(c: boolean) {
  if c { return [] }
  return [1]
}
print(isStrings([])) // prints true
print(isStrings(pick(true))) // prints false
```

> Why: No element type is guessed for an empty list, so nothing later contradicts a guess. An open
> list holds no value and `never` fits every type, so its `is T[]` answer is never observed wrong.
> A join has one type, so every test of a list out of it agrees.

> `[null]` with no destination that names its element type is a check error: "a list of only
> `null` has no element type; annotate it".

In the then arm of a test it passes, an open list, `Map()` or `Set()` ([T7.2](#t7-2)) is read at
the tested type. There, even giving it another name fixes its type to the tested one, as does
writing to it, passing, returning, storing or comparing it, adding to it or joining it. Uses
outside such arms decide first: a test of a type that shares no value with the one they fixed then
never matches, and no arm fixes anything. Two arms that need different types are refused. Only
looking into it (`.length`, an index, a `for`, a built-in method that does not write it) fixes
nothing. `x.f()` hands `x` to `f` as `f(x)` does ([E11.4](expressions.md#e11-4)). A test of an
un-annotated parameter does all this at each call, to the collection that call hands it, directly
or inside a list.

```vl
const s = Set()
if s is Set<string> {
  const t = s
  t.add("a")
}
print(s.length) // prints 1
print(s is Set<i32>) // prints false
```

```vl
function tag(x) {
  if x is Set<string> { x.add("a") }
}
const s = Set()
tag(s)
print(s.length) // prints 1
```

```vl
const xs = []
if xs is string[] { print(xs.length) } // the write below fixes `xs` first, so this arm never runs
xs.push(1)
print(xs.length) // prints 1
```

> Why: The test promises the arm a collection of the tested type, so the arm's uses are uses at
> that type. Letting outside uses decide first keeps the answer independent of statement order.

> Status: partial: a join fixes nothing where a list's type comes from a parameter each call types, unless the body's own test names that type, or from a call that joined one; where another open list, a `null` or a value that is no list meets the empty list before the typed one; where returns meet and one sits under a test of an un-annotated parameter; at `??`; or where the lists sit inside a joined record or list; once a use fixes the type of a list that has a name, came from a call or sits in a map, a test inside a function the list is handed to can still pass for another type, also where the use is a write through a record field or in an arm of the list's own test; `pop`, `clear` and `delete` in an arm fix nothing; `x.f()` in an arm fixes nothing and loses what `f` writes; and a second arm is accepted at a type within the first one's.

> Open question: the type of an empty list joined with lists of two element types
> ([Q27](OPEN-QUESTIONS.md#q27)). Today it takes the first one's.

A read of an element nothing has written puts no constraint on a join that types a list:
`xs[0] = if c { ys[0] } else { x }`, with `ys` an open list, types `xs` as `xs[0] = x` does.

```vl
const ys = []
const c = false
const xs = [0]
xs[0] = if c { ys[0] } else { 5 }
print(xs[0]) // prints 5
```

`.map`, `.filter` and `std:array`'s `reduce`, `mapIndexed`, `some` and `every` read the list's
length once, before the first call of the callback. An element the callback pushes is not
visited. An index the callback removes (by `pop` or `clear`) is skipped by `filter`, `reduce`,
`some` and `every`, and ends `map` and `mapIndexed` with the out-of-range trap.

```vl
const xs = [1, 2]
const ys = xs.map((x) => {
  xs.push(9)
  return x
})
print(ys.length) // prints 2
print(xs.length) // prints 4
```

> Why: An arm that contributes nothing must not change what a program's `is` answers. A callback
> that pushes on every call must still end, so the length is fixed at entry;
> `map` traps rather than leave a hole, since a list has no hole.

<a id="t6-2"></a>**T6.2** A list is a shared reference. A mutable `S[]` is not a `T[]` for any `S` other than `T`,
whether or not the element's storage changes, because a write through the `T[]` could store a `T`
that is not an `S`. The one exception is a list of records delivered as a list of a narrower
record ([T4.6](#t4-6)): it is shared, and a write that would store another layout is refused (below).
`readonly T[]` is a read-only view of a list. It exists so a function that only reads a list can
accept lists of every element type that converts to its own, and its caller knows the list is not
written. A `readonly` list is covariant: an `S[]` may
be delivered where `readonly T[]` is expected when each `S` reads as a `T` in place: a number
that widens, a `string`, `boolean` or reference into its nullable, a union into a wider union
that stores it the same way, a record into a narrower record or a union holding it, or a list,
map or set into a `readonly` one whose elements or values the source's read as in place, the
same type included. A delivery that would store each element differently, such as a number into its
nullable, or a string, a map or any other list put into a union of other types, is refused, since
a view never copies. Converting the list itself needs a copy, such as `.map`.

```vl
function sum(xs: readonly f64[]): f64 { return xs[0] + xs[1] }
const ns: i32[] = [1, 2]
print(sum(ns)) // prints 3
```

```vl
const ns: i32[] = [1, 2]
const fs: f64[] = ns // refused: … a container never widens implicitly, and only a readonly list is covariant
```

```vl
function f(xs: readonly i32[]) { return xs.push(1) } // refused: `.push()` writes the list, and readonly i32[] is a read-only view
```

```vl
const xs: string[][] = [["a"]]
const y: readonly (string | string[])[] = xs // refused: … a container never widens implicitly. Its elements would be stored differently
```

```vl
const xs: string[] = ["a"]
const y: readonly (string | i32)[] = xs // refused: … a container never widens implicitly
```

```vl
const xs: i32[][] = [[1]]
const y: readonly (readonly f64[] | string)[] = xs
xs.push([3])
print(y.length) // prints 2
```

> Status: partial: refused though allowed: a list of records into a `readonly` list arm of a narrower record (`Circle[][]` into `readonly (readonly Shape[] | string)[]`), a list of maps or sets as a `readonly` list of `readonly` ones of a wider value or element, a view in a default parameter, and a view returned by a function that is itself passed, stored or returned. Accepted though refused: a `readonly` list put into a union of its mutable form and a wider `readonly` list, which lands in the mutable one; lists of different element types that meet at `break` values; and, where the compiler finds no wider element written, lists that meet at a join with no destination of its own, the left side of a `??` whose right side already has the destination's type, where its records are stored apart, some lists returned by an un-annotated function, an un-annotated list delivered at two element types, and a list whose narrower record is nullable or in a union.

`readonly` marks the one list it stands before (for records, see [T4.9](#t4-9)), and is shallow: the lists inside it are not
read-only. `readonly T[][]` is a read-only list of mutable lists, and `(readonly T[])[]` is a
mutable list of read-only lists. `readonly` on a type with no slots (a primitive, a function) is
refused; on a record it marks the fields ([T4.9](#t4-9)). An alias of a list type takes `readonly` as the list does.

```vl
const xs: readonly i32[][] = [[1]]
xs[0].push(2)
print(xs[0].length) // prints 2
```

```vl
const xs: readonly i32[][] = [[1]]
xs.push([2]) // refused: `.push()` writes the list, and readonly i32[][] is a read-only view
```

```vl
const xs: (readonly i32[])[] = [[1]]
xs.push([2])
print(xs.length) // prints 2
```

```vl
const xs: (readonly i32[])[] = [[1]]
xs[0].push(2) // refused: `.push()` writes the list, and readonly i32[] is a read-only view
```

```vl
const xs: (readonly i32)[] = [1] // refused: `readonly i32`: `readonly` describes a list, a map or a set
```

```vl
type L = i32[]
function f(xs: readonly L): i32 { return xs[0] }
print(f([1])) // prints 1
```

> Why: Lists alias, so an implicit converting copy would silently cut a callee's writes off from
> the caller's list, and an implicit view would let a write store a wider element into the
> narrower list. A `readonly` list needs neither a copy nor a write check, which is why it alone
> is covariant, and it converts one way only, or one binding could launder every write the marker
> forbids.

A mutable list of records delivered as a list of a narrower record is shared, not copied, so a
write through it that would store a record of another layout is refused.

```vl
type Animal = { a: string }
type Cat = { a: string, z: i32 }
const cats: Cat[] = [{ a: "c", z: 9 }]
const animals: Animal[] = cats
animals.push({ a: "dog" }) // refused: an existing list keeps its elements' own record layout where it is delivered (no copy is made)
```

A list binding that holds only literals, which nothing else holds, is fresh, as a fresh record
is ([T4.5](#t4-5)): delivered to a wider list type of its own kind (`i32[]` to `i64[]`, `f32[]`
to `f64[]`), it adopts that type at every read, before the delivery and after it. A delivery of
the other kind is refused, since a binding never changes kind ([T2.5](types.md#t2-5)), and so is an
existing list. A literal's width comes from its uses, its kind from its spelling.

A fresh list binding adopts its destination's type when it has one destination, or destinations
that differ only by wider record fields, where it is built as the wider ([T4.5](#t4-5)). Otherwise
it keeps its literal's element type, and each delivery that would need a copy is refused, as an
existing list's is.

```vl
type Circle = { r: i32 }
type Sq = { s: i32 }
type Shape = Circle | Sq
const xs = [{ r: 7 }]
const c: Circle[] = xs
const a: Shape[] = xs // refused: … a container never widens implicitly. Its elements would be stored differently
```

> Status: partial: a literal-holding list binding of numbers or of lists takes its literal's type, so its delivery to a wider list type is refused; one of records adopts.

```vl
const xs = [1, 2]
const ys: i64[] = xs
ys.push(5000000000)
print(ys.length) // prints 3
// diverges: see Status
```

When a list fits more than one list member of a destination union, it lands in the member its
element would land in ([T3.1](types.md#t3-1)).

```vl
const xs: i32[] = [1, 2]
const v: readonly f64[] | readonly i64[] = xs
print(v is readonly i64[]) // prints true
```

> Why: A literal-holding binding is a literal written once and read where it is delivered, as a
> fresh record is. A list landing in another member than its elements would let a list and its
> elements disagree about which member they are.

<a id="t6-3"></a>**T6.3** There are no tuples. `(1, 2)` is a parse error. A function returns several values
as a record, which a record pattern may unpack ([statements.md §S2.6](statements.md#s2-6)).

> Why: A small record returned from a call and not kept by the caller is the compiler's to lower
> without an allocation, so returning a record costs what a tuple would, and a second spelling for
> several results would add syntax without saving anything.

<a id="t6-4"></a>**T6.4** There is no fixed-length array type. `i32[3]` is a parse error.

> Status: planned: a fixed-length array type `T[N]`, an immutable value, once a consumer needs it.

## <a id="t7"></a>T7. Maps and sets

<a id="t7-1"></a>**T7.1** `Map<K, V>` is the built-in map. `m[k]` is `V | null`; a missing key reads `null`.
`m[k] = v` inserts or replaces. `for k, v in m` walks the map in insertion order.

`Map<K, V>` is the only way to write the type. `{[K]: V}` is an error whose message spells the
replacement, and `vl check --fix` writes it where it can ([diagnostics.md D4.5](diagnostics.md#d4-5)).
In a module with a `Map` type of its own ([modules.md §M5.3](modules.md#m5-3)), the built-in map is
reached through an alias that another module exports.

```vl
const m: {[string]: i32} = Map() // refused: a map type has no `{[K]: V}` form: write `Map<string, i32>`
```

```vl
const m = Map<string, i32>()
m["a"] = 1
m["b"] = 2
print(m["a"] ?? -1) // prints 1
print(m["z"] ?? -1) // prints -1
for k, v in m {
  print(k + "=" + "\{v}") // prints a=1, then b=2
}
```

> Why: A record is a fixed set of named fields, and a program pays for hashing only where it uses
> a map. A map walks in insertion order so a program's output is deterministic. `Set<T>` is its
> own type rather than `Map<T, boolean>` because a set spelled as a boolean map invites the bugs a
> distinct type rules out.

<a id="t7-2"></a>**T7.2** `Set<T>` is a distinct type with `add`, `has` and `delete`. It is not a map to
`boolean`, and it has no index. `==` on two sets compares their members, whatever the order
they were added in ([expressions.md E3.1](expressions.md#e3-1)). An empty `Map()` or `Set()` nothing annotates is
open as an empty list is, and its tests and narrowed uses follow [T6.1](#t6-1).

```vl
const s = Set<i32>()
s.add(1)
print(s.has(1)) // prints true
```

```vl
const s = Set<i32>()
print(s[0]) // refused: a Set has no index — test membership with `.has(x)`
```

<a id="t7-3"></a>**T7.3** A map key or set element may be any type `==` accepts: a primitive other than `u8` (a
storage type, [§T1.3](types.md#t1-3)), `boolean`, `string`, a record, a list, a map or a set, and `T | null`, when
each part is itself a key type. A record with a function field is not a key, since `==` refuses
it ([§T8.4](functions.md#t8-4)); nor are `void`, `never` and `v128`. Keys compare by the key relation: `==`, made reflexive at
float leaves. A float leaf (`f32` or `f64`, a bare key or a component of a composite one) compares
by SameValueZero, so every NaN is one key and `-0.0` finds `0.0`'s entry. Every other leaf
compares as `==` does, and a composite key (a record, a list, a map, a set or `T | null`) compares
component by component by the key relation. A stored key is the key as first inserted, at every
leaf: a later equal key updates the value and does not replace the stored key, so `keys()` shows
the first-inserted spelling. A key mutated after insertion is lost. A number literal key at a
number union key type is delivered at the member a delivery lands it in, the one `==` and `is`
read it at ([types.md §T3.4](types.md#t3-4)), so with `Map<f32 | f64, i32>` holding the `f32` key
`2.0`, `has(2)` is false.

```vl
const m = Map<f64, i32>()
m.set(-0.0, 1)
m.set(0.0, 2)
print(m.length) // prints 1
for k in m.keys() { print(1.0 / k) } // prints -Infinity
```

```vl
const n = 0.0 / 0.0
const m = Map<f64, i32>()
m.set(n, 1)
m.set(0.0 / 0.0, 2)
print(m.get(n) ?? 0) // prints 2
print(m.length) // prints 1
```

```vl
const m = Map<u8, i32>() // refused: `u8` is a storage type, not a value type
```

A key type this rule does not admit is refused ("… is refused — a `Map`/`Set` key must be a value
type `==` compares"). A key that is a type parameter is decided at each call
([functions.md §T9.1](functions.md#t9-1)).

> Why: the key relation is `==` with one chosen change, reflexivity at float leaves: IEEE `==` would silently lose a NaN key after `m.set(k, v)` (a
> set used to drop duplicates keeps growing, a memo cache never hits), and splitting `-0` from
> `0` is worse for numeric and JSON keys. A stored key is never copied
> or rewritten, so one rule holds at every leaf, a
> key aliases the caller's value for every key type, and no key type pays for the rule. A key mutated after insertion is lost rather than re-hashed.

> Status: partial: a key type holding a map or a set is refused ("A Map<i32, i32>-keyed Map isn't supported yet").

<a id="t7-4"></a>**T7.4** `.length` is an `i32`: a list's element count, a map's entry count, and a set's
member count. Writing an existing key or adding an existing member does not change it.

```vl
const m = Map<string, i32>()
m["a"] = 1
m["b"] = 2
m["a"] = 3
print(m.length) // prints 2
const s = Set<i32>()
s.add(4)
s.add(4)
print(s.length) // prints 1
```

> Why: One name for a count across lists, maps and sets is one spelling for a reader to learn.
> `length` takes no parentheses because it is O(1) and read-only.

<a id="t7-5"></a>**T7.5** A map or set is delivered to a mutable one only at its own value or element type,
and to a `readonly` one also at a wider type, where its values or elements read in place as a list's
do ([T6.2](#t6-2)).

- **Mutable.** This holds whether or not anything writes to it and whether or not the two
  values are stored alike. The one exception is [T6.2](#t6-2)'s, a map of records delivered as a
  map of a narrower record: it is shared, and a write that would store another layout is refused.
- **Read-only.** `readonly Map<K, T>` is a read-only view of the map it is given, not a copy: a later
  write to the map shows in the view. It refuses `m[k] = v`, `set`, `delete` and `clear`, and is
  never delivered to a mutable map.
- **Keys.** A map's key type never widens, `readonly` or not.
- **Sets.** A mutable set has no record exception. `readonly Set<T>` refuses `add`, `delete` and
  `clear`. Its `has` takes any `T`, and is `true` when an element, read as a `T`, is the same key
  ([T7.3](#t7-3)).

```vl
const m = Map<string, string>()
const w: Map<string, string | null> = m // refused: … a container never widens implicitly, and only a readonly map is covariant
```

```vl
function count(x: readonly Map<string, string | null>): i32 { return x.length }
const m = Map<string, string>()
const v: readonly Map<string, string | null> = m
m["a"] = "x"
print(v["a"] ?? "-") // prints x
print(count(m)) // prints 1
```

```vl
function f(x: readonly Map<string, i32>) { x["a"] = 1 } // refused: index assignment writes the map, and readonly Map<string, i32> is a read-only view
```

```vl
const s: Set<string> = Set()
const v: readonly Set<string | null> = s
s.add("a")
print(v.has("a")) // prints true
print(v.has(null)) // prints false
```

```vl
const s: Set<string> = Set()
const w: Set<string | null> = s // refused: `w`: expected Set<string | null>, got Set<string>
```

```vl
// diverges: see Status
const m: Map<string, i32> = Map()
m["a"] = 1
const v: readonly Map<string, f64> = m
print((v["a"] ?? 0.0) / 2.0) // prints 0.5
```

> Why: One rule for lists and maps means a reader need not know how a value is stored to tell
> whether a delivery is allowed. A set's element is all it holds, so a
> `readonly` set must widen by it or not at all. A map widens by its value, and its key type stays
> the one its lookups are checked against.

> Status: partial: refused though allowed: a value or a set element read by a conversion (`i32` as `f64`, a record as a union holding it, a function as a nullable one), a map, a set or a list of a wider element inside a `readonly` map or set, a list, map or spread of a union whose map or set lands in another member of the wider union, most maps and sets of a narrower record, a set of `boolean` as one of `boolean | null`, a view in a default parameter, and a view returned by a function that is itself passed, stored or returned. Accepted though refused: maps of different value types that meet at `break` values; and, where the compiler finds no wider value written, maps that meet at a join with no destination of its own, the left side of a `??` whose right side already has the destination's type, where its records are stored apart, some maps returned by an un-annotated function, an un-annotated map delivered at two value types, a map whose narrower record is nullable or in a union, a map keyed by a record at a narrower record key, and a map a generic function delivers to a union in which two members fit it.
