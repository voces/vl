# Records, lists and maps

The types that hold other values: records, nullable types, lists, and maps and sets. The
primitive, literal and union types they are built from are in [types.md](types.md).

## <a id="t4"></a>T4. Records

### <a id="t4-1"></a>**T4.1** Record types

`{ f: T, g: U }` is a record type. Two record types with the same field names and field types are
the same type, whatever they are called and in whatever order the fields are written.

```vl
type A = { x: i32, y: i32 }
type B = { y: i32, x: i32 }
const a: A = { x: 1, y: 2 }
const b: B = a
print(b.x) // prints 1
```

A `flat` type is different: it is equal only to itself ([T4.8](#t4-8)).

**Unions of equal records.** If `A` and `B` are the same type in this way, `A | B` is just `A`. VL
warns when you write such a union, and when an `is` test or a `match` arm names a member that it
cannot tell from another:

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

To tell the two apart, give each a field with its own literal, such as `kind: "denied"`.

> Why: A member of a union is a type, not a name. The warning is there because a reader would expect two
> members.

### <a id="t4-2"></a>**T4.2** Records are shared, not copied

Assigning or passing a record does not copy it. If you change it through one variable, every other
variable that holds it sees the change.

```vl
type P = { x: i32 }
const a: P = { x: 1 }
const b = a
b.x = 5
print(a.x) // prints 5
```

### <a id="t4-3"></a>**T4.3** Comparing records

`==` compares two records field by field. They are equal when they have the same field names and the
values of each field are equal ([expressions.md §E3.1](expressions.md#e3-1)). The types the fields
were declared with do not matter.

```vl
type A = { f: i32 }
type B = { f: i32 | null }
const a: A = { f: 1 }
const b: B = { f: 1 }
print(a == b) // prints true
```

This also goes for records inside records. To ask whether two variables hold the very same record, use
`===` ([expressions.md §E3.4](expressions.md#e3-4)).

**Extra fields count**, even when the type you read the record at does not show them ([T4.6](#t4-6)):

```vl
type P = { x: i32 }
type W = { x: i32, z: i32 }
const w: W = { x: 7, z: 9 }
const p: P = w
const q: P = { x: 7 }
print(p == q) // prints false
```

**Numbers of different types are not equal.** An `i32` 9 and an `i64` 9 in a field that neither type
shows make the records unequal. If both types show the field, the comparison is refused
([expressions.md §E3.1](expressions.md#e3-1)).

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

**Empty lists, maps and sets** in such a field are equal if their own types share a value, as in a union
([expressions.md §E3.1b](expressions.md#e3-1b)):

```vl
type P = { x: i32 }
type A = { x: i32, l: i32[] }
type B = { x: i32, l: string[] }
const a: A = { x: 7, l: [] }
const b: B = { x: 7, l: [] }
const p: P = a
const q: P = b
print(p == q) // prints false
```

> Why: Putting two equal values into records should not make them unequal. If extra fields were ignored,
> the answer would depend on the type you read the record at. Equal records are also one map key
> ([T7.3](#t7-3)).

### <a id="t4-4"></a>**T4.4** Which fields a record literal needs

A record literal must give every field, except those that can be `null`. A field you leave out is
`null`. In a union, a literal that leaves out a field may be refused if it fits several members
([T3.1a](types.md#t3-1a)).

```vl
type O = { a: i32 | null, b: string | null }
const o: O = {}
print(o.a == null) // prints true
```

```vl
type O = { a: i32, b: string | null }
const o: O = {} // refused: this object literal leaves out `a`, which O has
```

You cannot give a field twice:

```vl
const o = { a: 1, a: 2 } // refused: key `a` is given twice in this object literal
```

**You cannot give a field that the type does not have.** This holds wherever a literal goes to a
record type: a variable, an argument, a return, a field or an element. If the type is a union, the
literal must fit a member that has all of its fields:

```vl
type Msg = { k: "a", id: i32 } | { k: "b", id: i32, size: string }
const m: Msg = { k: "a", id: 1, size: "big" } // refused: this object literal sets `size`, which {k: "a", id: i32} does not declare
```

An existing record may have more fields than the type ([T4.6](#t4-6)). So may a variable that holds a
literal:

```vl
type Box = { h: i32 }
function show(b: Box) { print(b.h) }
const big = { h: 1, name: "x" }
show(big) // prints 1
```

A literal passed to an unannotated parameter, or to one whose type is a type parameter, keeps all its fields.

> Why: An extra field in a new record is almost surely a mistake. Often it is a misspelled
> name, and the field you meant would silently be `null`. A variable may be read elsewhere too, so its
> extra fields can be useful.

> Status: partial: a literal for a parameter with type parameters can be accepted with a field that its member lacks. This is so if it also leaves out a field of the member that has them all, or if what shows the error is in a variable, a call or a lambda. Without type parameters too, a literal inside another can be accepted with such a field if the outer one fits several members and their types for the field that holds it differ, or if it is the result of a lambda there.

### <a id="t4-5"></a>**T4.5** A new record takes the type it is needed at

A record literal can go where the fields have wider types, such as `f64` for an `i32` or `T | null`
for a `T`. The record is then built with those types.

```vl
type W = { x: f64 }
function take(p: W): f64 { return p.x }
print(take({ x: 1 })) // prints 1
```

```vl
type W = { x: f64 }
const lit = { x: 1 }
const w: W = lit
w.x = 0.5
print(w.x) // prints 0.5
```

An existing record cannot be changed in this way. Where a field would have to be stored in another way,
only a `readonly` field takes the record as it is ([T4.9](#t4-9)). Elsewhere it is refused, because
another part of the program may use it at its own type:

```vl
type N = { x: i32 }
type W = { x: f64 }
const n: N = { x: 1 }
const w: W = n // refused: they store field `x` differently (`i32` into `f64`), and a record is shared, not copied
```

```vl
type B = { x: i32, y: i32 }
type W = { x: f64 }
const b: B = { x: 1, y: 2 }
const w: W = b // refused: they store field `x` differently
```

Make a copy instead: `const w: W = { x: n.x }`.

**Which records count as new:**
- **A record literal** written there, or a variable that holds only a literal, such as `lit` above.
- **The result of a call**, when the record is a literal written in the function or in the call, no
  annotation has given it a type, and nothing else holds it. The function then works with it at the type
  that the result is needed at.
- **Not a parameter**, inside its own function, nor a variable that holds one. What the body does with a
  parameter decides the type of the literal that is passed ([functions.md §T9.5b](functions.md#t9-5b)).

```vl
function same(x) { return x }
type N = { x: i32 }
const n: N = { x: 7 }
const w: { x: f64 } = same(n) // refused: they store field `x` differently
```

**A variable that is needed at two types that store a field differently** gets the wider one, and is
refused at the narrower. If neither is wider, it is refused at both.

```vl
type N = { x: i32 }
type W = { x: f64 }
const lit = { x: 1 }
const n: N = lit // refused: `n`: expected N, got W — field `x`: expected i32, got f64
const w: W = lit
```

> Why: If an existing record could be widened, code that knows it by the wider type could store a value
> that the record's own type does not allow. Copying it without a word would break the rule that records
> are shared. Nobody else holds a new record, so neither can happen.

### <a id="t4-5a"></a>**T4.5a** An existing record where a field is wider but stored the same way

Some types are wider than another but stored in the same way: `i32` is wider than `1 | 2`, and a
`readonly` list is wider than the list. An existing record can be used where its fields have such
wider types. It is shared, not copied.

```vl
type L = { k: 1 | 2 }
type B = { k: i32 }
function show(b: B): i32 { return b.k }
const l: L = { k: 2 }
print(show(l)) // prints 2
```

This is refused if the wider field is written anywhere the record goes from there, through another
variable or in another function. The error names the write:

```vl
type L = { k: 1 | 2 }
type B = { k: i32 }
function bump(b: B) { b.k = 7 } // refused: this writes a value of type i32 to `k`, and the record itself holds 1 | 2 there
const l: L = { k: 2 }
bump(l)
```

It is also refused if VL cannot follow where the record goes. A `readonly` field ([T4.9](#t4-9))
promises in the type that no such write happens.

> Why: The function gets the caller's own record. If it stored a `7` in `k`, the caller's `1 | 2` would be
> wrong.

### <a id="t4-5b"></a>**T4.5b** A new record's field keeps its literal's type until it may change

How a new record is used can give its field a wider type, such as `i32 | null` for a `7`
([T4.5](#t4-5)). You can still read the field without a test for `null`, because the literal shows what
is in it. This ends when something may have changed the field.

```vl
function show(j: { f: i32 | null }) { print(j.f ?? 0) }
const r = { f: 7 }
show(r)
print(r.f + 1) // prints 7, 8
```

**The type you read** is the member that the value was stored as ([T3.1a](types.md#t3-1a)):

| literal | field built as | reads as |
| --- | --- | --- |
| `7` | `i32 \| null` | `i32` |
| `7` | `f64 \| null` | `f64` |
| `"a"` | `"a" \| "b" \| null` | `"a" \| "b"` |

**The record itself** has the wider type everywhere, before the call as well as after it:

```vl
function show(j: { f: i32 | null }) { print(j.f ?? 0) }
const r = { f: 7 }
show(r)
const t: { f: i32 } = r // refused: `t`: expected {f: i32}, got {f: i32 | null}
```

**What may change the field** is the same as for a field you have tested for `null`:
- **A call** that may write the field ([N5.1](narrowing.md#n5-1)). If `show` stored `null` in `f`, `r.f`
  would be an `i32 | null` after the call. A call to a function handed in from another module may write
  it too, if that module can reach the record ([N5.1a](narrowing.md#n5-1a)).
- **A write through another name** for the record. `r.f` then has the type of its old value or the new one
  ([N4.3](narrowing.md#n4-3)).
- **An assignment** to `r.f`, which then has the type of the new value ([N4.1](narrowing.md#n4-1)), or to
  `r` itself, if it is a `let`.

After that, test the field or give it a default, such as `r.f ?? 0`.

**Another function that reads `r.f`**, such as a closure, can use the literal's type if nothing in the
program may ever change the field. Otherwise it follows the rule for a tested field
([N5.3](narrowing.md#n5-3)). If the record is exported, or handed to a function that VL cannot see, other
modules may change it.

**A list, map or record in a field** is shared, so reading it gives the type it was built with. If
`{ f: [7] }` is built with an `(i32 | null)[]`, `r.f` is an `(i32 | null)[]`. A field of a record inside,
such as `r.g.f`, follows this rule.

If you write the type, as in `const r: { f: i32 | null } = { f: 7 }`, the field has the type you wrote.

> Why: You can see that `f` holds a number, and so can VL. Passing the record to a function that only
> reads it changes nothing.

> Status: partial: a string field built as a nullable union of literals can be refused where it is read as that union. A function at the top level of a module cannot yet read the field without a test.

### <a id="t4-6"></a>**T4.6** Using a record with more fields

A record with extra fields can be used where a type with fewer is expected. The record keeps its extra
fields, but you cannot read them through the smaller type. `==` still compares them ([T4.3](#t4-3)).

```vl
type Animal = { name: string }
type Cat = { name: string, z: i32 }
const c: Cat = { name: "tom", z: 1 }
const a: Animal = c
print(a.name) // prints tom
```

```vl
type A = { x: i32 }
type B = { x: i32, y: i32 }
const b: B = { x: 1, y: 2 }
const n: B | null = b
const m: A | null = n
print(m?.x ?? 0) // prints 1
```

No copy is made: `a` above is the same record as `c`.

**One variable for records with different extra fields.** A variable, field or element whose type is
one record type may be given records with different extra fields. It then holds any of them, and
`is` can tell which it is.

```vl
type K = { b: i32 }
type W = { a: i32, b: i32 }
const w: W = { a: 1, b: 2 }
let j: K = { b: 0 }
j = w
print(j.b) // prints 2
```

> Why: A copy would mean that a write through the smaller type does not reach the record.

### <a id="t4-7"></a>**T4.7** Records that contain their own type

A record type can refer to itself through a nullable field, a list or a union.

```vl
type Tree = { v: i32, left: Tree | null, right: Tree | null }
const t: Tree = { v: 1, left: { v: 2, left: null, right: null }, right: null }
print(t.left?.v ?? 0) // prints 2
```

### <a id="t4-8"></a>**T4.8** `flat` records: exact bytes

`flat type P = { … }` declares a record whose layout in bytes you control. Use it for data that must
match a format outside the program, such as a file, a network message or a buffer shared with the
host. You can also use it to keep many records in one byte buffer of `std:buffer`.

```vl
flat type TValue = { value: i64, tt: i32, pad: i32 }
flat type Odd = { a: i32, b: i64, c: u8 }
print(TValue.size) // prints 16
print(TValue.tt) // prints 8
print(Odd.b) // prints 4
print(Odd.size) // prints 13
```

- `P.size` is the size in bytes, and `P.f` is where field `f` starts. Both are `i32`.
- Fields are laid out in the order you declare them, with nothing between them. The size is their total.
- A `flat` field inside another is laid out in place, at its own size. When you read it as a value,
  it is a shared record ([T4.2](#t4-2)).

**Reading and writing a buffer** is done one field at a time, or a whole record at a time with
`storeRow` and `loadRow` from `std:buffer`.

```vl
import { Buffer, loadI32, storeI32 } from "std:buffer"

flat type TValue = { value: i64, tt: i32, pad: i32 }
const rows = Buffer(100 * TValue.size)
storeI32(rows, 3 * TValue.size + TValue.tt, 7)
print(loadI32(rows, 56)) // prints 7
```

**Which fields are allowed.** `i32`, `i64`, `u32`, `u64`, `f32`, `f64`, the small integers `u8`, `i8`, `u16` and
`i16` ([T1.3](types.md#t1-3)), a `new` type over one of these, or another `flat`
type. Anything else is refused, and so is a field named `size`.

```vl
flat type B = { ok: boolean } // refused: a field of a `flat` type needs a width in bytes, and `boolean` has none
```

**A `flat` type is equal only to itself.** No other type fits it, not even one with the same fields
in the same order:

```vl
flat type P = { x: i32, y: i32 }
flat type Q = { y: i32, x: i32 }
const q: Q = { y: 1, x: 2 }
const p: P = q // refused: expected P, got Q
```

To make one, use a record literal, or a variable that holds only one ([T4.5](#t4-5)). An alias of a
`flat` type is the same type ([T10.1](functions.md#t10-1)):

```vl
flat type Q = { y: i32, x: i32 }
type R = Q
print(R.x) // prints 4
```

In other ways its values are ordinary records. They are shared, and can be used where a plain record
type is expected ([T4.6](#t4-6)).

```vl
flat type P = { x: i32, y: i32 }
const p: P = { x: 1, y: 2 }
function first(v: P): i32 { return v.x }
print(first(p)) // prints 1
print(P.y) // prints 4
```

You can declare a `flat` type wherever you can declare a `type`.

> Why: An outside format expects exactly the declared bytes, so VL never adds any.

### <a id="t4-9"></a>**T4.9** `readonly` fields

`{ readonly foo: T }` is a record type whose field `foo` cannot be written through that type. A
function can use it to promise that it will not change the field. In return, it accepts records
whose field is stored in another way, which [T4.5](#t4-5) refuses for an ordinary field.

```vl
type R = { readonly foo: i32 | string }
type S = { foo: string }
function show(r: R) { print(r.foo) }
const s: S = { foo: "ok" }
show(s) // prints ok
```

```vl
type R = { readonly foo: i32 }
function f(r: R) { r.foo = 2 } // refused: `foo` is read-only in R, so this code may not write it
```

- **It is not a freeze.** Code that knows the same record by another type may still write the field.
- **While a record is being built** field by field, its `readonly` fields can be assigned until VL
  sees that every field is assigned ([statements.md §S2.3a](statements.md#s2-3a)).
- **As a bound**, `{ readonly foo: T }` accepts a type with a field `foo` or with a getter `foo`. A
  number does not convert there: an `i32` field does not meet `{ readonly foo: f64 }`.

**`readonly R`** is `R` with every field `readonly`. It does not cover the fields of a record inside
`R`.

```vl
type R = { foo: i32 }
function f(r: readonly R) { print(r.foo) }
f({ foo: 1 }) // prints 1
```

`readonly` always covers only the thing it is written on: a record's fields, a list's elements and
length ([T6.2](#t6-2)), a map's entries and a set's members ([T7.5](#t7-5)).

**What fits.** A record whose `foo` is an `S` can be used where `{ readonly foo: T }` is expected,
if an `S` converts to a `T`. The other way round is refused:

```vl
type W = { foo: i32 }
function g(r: { readonly foo: i32 }) { const w: W = r } // refused: `w`: expected W, got {readonly foo: i32}
```

[T4.5](#t4-5) and [T4.5a](#t4-5a) still say what fits an ordinary field.

Such a record also fits as an element of a list, in a record field and in a call of a function value.
A whole list of them needs a `readonly R[]` ([T6.2](#t6-2)):

```vl
type R = { readonly foo: i32 | string }
type S = { foo: string }
const s: S = { foo: "ok" }
const rs: R[] = [s]
print(rs[0].foo) // prints ok
const ss: S[] = [s]
const no: R[] = ss // refused: `no`: expected R[], got S[]
```

```vl
const q: { x: i32 } = { x: 1 }
const ks = [
  (p: { readonly x: i32 | string }) => {
    if p.x is i32 { print(p.x) }
  },
]
ks[0](q) // prints 1
```

> Why: Nothing can be written through the field, so reading it at a wider type is safe.

> Status: partial: refused though this rule allows it are a number stored beside other types that would have to convert (`i32 | null` read as `f64 | null`), a number read as a union of two number types that both hold it, a function read as a union or as a function with other parameter or result types, and a test between two records that read the field as numbers of two types. Also refused is a read of such a field in a union of two records, where the program puts a record that fits both in a place for them; a test of the record first says which type it reads.

### <a id="t4-10"></a>**T4.10** Records that meet

When several records can end up in one place, as in the branches of an `if` ([T3.6](types.md#t3-6)),
and no type is asked for, the first of these that applies decides the type:

1. **One record fits the other's type** ([T4.5](#t4-5), [T4.5a](#t4-5a), [T4.6](#t4-6)). That type
   is used: an existing record goes there as it is, and a new one is built with it. With `a: i32`
   and `b: f64`, `{ f: a }` beside `{ f: b }` is `{f: f64}`.
2. **Both are new and have the same field names**, and no field tells them apart. The result is one
   record, and each field gets the type that its values have together ([T3.6](types.md#t3-6)).
   With `i: i32` and `s: string`, `{ f: i }` beside `{ f: s }` is `{f: i32 | string}`.
   A field tells them apart if it has a literal type in each, or a union of them, and the two share no
   value. An example is `"a"` in one and `"b"` in the other.
3. **Otherwise** the type is the union of the two. An existing record keeps its type. You can read a
   field that both have, and get the union of its two types. Numbers are not converted. A field that
   only one has needs a test first. A test of a field that tells them apart, such as `r.k == "a"`, says
   which record it is ([N2.4](narrowing.md#n2-4)).

```vl
function k(c: boolean, p: { f: i32 }) {
  const r = if c { p } else { { f: "s" } } // {f: i32} | {f: string}
  const n: i32 = r.f // refused: `n`: expected i32, got
}
```

Two details of the first case:
- Only the types are compared. If a later write is one that [T4.5a](#t4-5a) forbids, the write is
  refused.
- A literal with a field that the other type does not have does not fit it ([T4.4](#t4-4)). So `{ a:
  1 }` beside `{ a: 1, b: 2 }` is a union.

**A literal in a new record** counts as its exact value here where the program tests that field, if it
is a string, a whole number, `true` or `false`. So the test tells apart records that you wrote without
a type:

```vl
function half(n: i32) {
  return if n % 2 == 0 { { ok: true, v: n ~/ 2 } } else { { ok: false, e: "odd" } }
}
const r = half(8)
if r.ok { print(r.v) } else { print(r.e) } // prints 4
```

**If the program puts another value in that field** of one of these records, or puts a record with
another value where one of them is held, such as in a variable, a field or a list, the field is a plain
`string`, number or `boolean` in all of them.
That is allowed, and a test of the field no longer says which record it is:

```vl
const r = if 1 < 2 { { ok: true, v: 7 } } else { { ok: false, e: "no" } }
r.ok = false
if r.ok { print(r.v) } // refused: no field 'v' on
```

Where the type is written, the type decides, and the write is refused:

```vl
type R = { ok: true, v: i32 } | { ok: false, e: string }
function f(r: R) { r.ok = false } // refused: expected true, got false
```

**Returns of a function** follow the same rule, at the types of each call. It makes no difference
whether the function is a lambda or has a name ([functions.md §T9.5](functions.md#t9-5)).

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

> Why: A new record can be built with any type that fits. An existing one is shared, so it keeps its own, as
> a list does ([T6.2](#t6-2)). A field that nothing changes says as much as a declared one, and a program
> that changes it should not need a type to be allowed to.

> Status: partial: a literal counts as its exact value only in a module that would be refused otherwise. In one that is right without, also where it tests `k`, `{ k: "a", v: 1 }` beside `{ k: "b", v: "s" }` is one record. It counts or doesn't for all new records of the module with the same field names together, so a write to one stops the test of another. A record that a function of another module made isn't told apart if that function declares no result type, or has an untyped parameter and is called from outside its module only. Nor are records with an `i32` in the field of one and an `i64` in the other. A place of a written type with that field as a plain `string`, such as a parameter `x: { k: string }`, counts as a write, unless the field is `readonly` there. Where a record with a number or `boolean` there is also held in a list, map or field of a type that the program spells, such as `{ ok: boolean }[]`, a write through that is refused instead of the read. `{ a: 1 }` beside `{ a: 1, b: 2 }` is an `{a: i32}`, not a union.

## <a id="t5"></a>T5. Nullability

### <a id="t5-1"></a>**T5.1** Values that may be `null`

`T | null` is the type of a `T` that may be missing. You must test for `null` before you use an
operator on the value, read a member of it or call it ([narrowing.md](narrowing.md)). Passing it on
as a `T | null` needs no test.

```vl
function len(s: string | null): i32 {
  if s == null { return 0 }
  return s.length
}
print(len("abc")) // prints 3
```

```vl
function len(s: string | null): i32 { return s.length } // refused: `s` may be `null`
```

These work without a test: `==`, `!=`, `===`, `!==`, `??`, `?.`, `is`, a cast
([expressions.md §E8.6](expressions.md#e8-6)), and `x!`, which says that the value is not `null`
([expressions.md §E8.8](expressions.md#e8-8)).

```vl
type P = { x: i32 }
function f(p: P | null): i32 { return p?.x ?? 0 }
print(f(null)) // prints 0
print(f({ x: 3 })) // prints 3
```

### <a id="t5-2"></a>**T5.2** `?.` and `??`

`a?.f` is `null` when `a` is `null`, and `a.f` otherwise. `a ?? b` is `b` when `a` is `null`, and `a`
otherwise.

```vl
type P = { name: string }
function n(p: P | null): string { return p?.name ?? "none" }
print(n(null)) // prints none
```

**The type of `a ?? b`** is the type of `a` without `null`, combined with the type of `b` as the
branches of an `if` are ([T3.6](types.md#t3-6), [expressions.md §E13.2](expressions.md#e13-2)).

```vl
function f(x: i32 | null): i32 | string { return x ?? "none" }
print(f(null)) // prints none
print(f(4)) // prints 4
```

```vl
function g(x: i32 | null): i32 { return x ?? "none" } // refused: return: expected i32
```

If `x` is only ever `null`, `x ?? "m"` is `"m"`. Stored in a variable, it becomes a `string` today
([T2.7](types.md#t2-7)).

**`?.` handles only `null`.** For any other member of a union, test with `is` first:

```vl
type P = { name: string }
function n(p: P | i32): string { return p?.name ?? "none" } // refused: no field 'name' on P | i32
```

**When the value is always `null`**, `x?.f` is `null` too. This lets a generic function work when it is
called with `null`:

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

Outside a generic function, VL warns, since `?.` is then useless
([diagnostics.md §D3.1b](diagnostics.md#d3-1b)):

```vl
const x = null
const v = x?.n ?? 3 // warns: `?.n` here is always null
print(v) // prints 3
```

> Why: When `?.` gives `null` because of the value before it, that value was `null`, never another member
> of the union.

### <a id="t5-2a"></a>**T5.2a** `?.` covers the rest of the chain

When the value before `?.` is `null`, everything after it in the chain is skipped, and the whole
chain is `null`. You write `?.` once, not at every step.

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

This covers every kind of step: a field, `.length`, a getter, a method call, an index, a call, and a
later `?.`. The arguments and indexes of a skipped step are not evaluated:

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

When the value is not `null`, the chain works as if you had written `.`. The type of the chain is
the type of its last step, or `null`. If the value before `?.` can never be `null`, `?.` works like
`.`. If the value is only ever `null` ([T5.2](#t5-2)), so is the whole chain.

**A later step that may be `null` itself** needs its own `?.`:

```vl
type Q = { n: i32 }
type R = { qs: (Q | null)[] }
function a(r: R | null): i32 | null { return r?.qs[0].n } // refused: no field 'n' on null
```

```vl
type Q = { n: i32 }
type R = { qs: (Q | null)[] }
function a(r: R | null): i32 | null { return r?.qs[0]?.n }
print(a({ qs: [null] })) // prints null
print(a({ qs: [{ n: 3 }] })) // prints 3
```

**Where the chain ends.** At a closing parenthesis, at an operator between two values, and at `!`
([expressions.md §E8.8](expressions.md#e8-8)). What follows sees the result of the chain, which may
be `null`:

```vl
type P = { xs: i32[] }
function g(p: P | null): i32 | null { return (p?.xs).length } // refused: no field 'length' on null
```

```vl
type P = { xs: i32[] }
function g(p: P | null): i32 { return p?.xs.length ?? 0 }
print(g(null)) // prints 0
print(g({ xs: [4, 5, 6] })) // prints 3
```

**You cannot assign through a chain:**

```vl
type P = { xs: i32[] }
function f(p: P | null) { p?.xs[0] = 1 } // refused: a `?.` chain is not a place
```

> Why: One `?.` answers one question: is this value there? A `null` that comes from a later step is not
> hidden, so forgetting a second `?.` is an error and not a wrong answer. Assigning through a chain would
> make `=` skip its right side without saying so.

### <a id="t5-3"></a>**T5.3** Variables that start as `null` or without a value

`let x = null` gives `x` the type `T | null`, where `T` comes from what you assign later.

```vl
let x = null
x = 3
print(x ?? 0) // prints 3
```

`let x: T` without a value is not nullable. You must assign it on every path before you read it:

```vl
let x: i32
print(x) // refused: `x` is used before it is assigned
```

> Why: If a missing value meant `null`, every variable that is declared first and assigned later would have
> to be tested for `null`. If a first value were required, a made-up one could hide a forgotten assignment.

## <a id="t6"></a>T6. Lists

### <a id="t6-1"></a>**T6.1** Lists

`T[]` is a list of `T` that can grow. Reading or writing `xs[i]` when `i` is out of range stops the
program.

```vl
const xs = [1, 2]
xs.push(3)
print(xs.length) // prints 3
```

A list literal takes its element type from its elements, or from the type asked for where it is written.
[T6.1a](#t6-1a) covers an empty list.

A list that holds only `null` needs an annotation, unless the place it goes to names the element
type. The error is "a list of only `null` has no element type; annotate it".

**Callbacks that change the list.** `.map`, `.filter`, and `reduce`, `mapIndexed`, `some` and
`every` from `std:array` read the list's length once, before they call your function. An element
that your function adds is not visited:

```vl
const xs = [1, 2]
const ys = xs.map((x) => {
  xs.push(9)
  return x
})
print(ys.length) // prints 2
print(xs.length) // prints 4
```

If your function removes elements, `filter`, `reduce`, `some` and `every` skip the missing indexes.
`map` and `mapIndexed` stop the program with the out-of-range error.

> Why: A function that adds an element each time it is called must still finish. `map` cannot leave a gap in
> its result, so it stops.

### <a id="t6-1a"></a>**T6.1a** The type of an empty list

An empty list `[]` takes its element type from how the program uses it, before or after:

```vl
const xs = []
xs.push(1)
xs.push("a") // refused: push: expected i32, got "a"; `xs` starts empty and was given its type by its first use
```

**What decides the type:**
- writing a value to the list;
- using the list where a type is written;
- combining it with a list that has a type: as branches that meet, with `+`, or with `==`. If
  the other side of `==` is a union of several list types, it decides nothing.

Giving the list another name decides nothing, and neither does passing it to an unannotated
parameter. Using it through the new name or the parameter does decide. If two uses disagree,
[S2.2](statements.md#s2-2) says what happens, except when two joins disagree
([Q27](OPEN-QUESTIONS.md#q27)).

**If nothing decides**, the type stays open. A list that came out of an `if` with a typed list has that
list's type:

```vl
const xs = []
print(xs.length) // prints 0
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

**A type test decides last.** If none of the uses above decides, the first `is` or pattern in the file that
the list passes gives it the tested type. What counts is the place in the file, also for a function that
runs later or never. An open `Map()` or `Set()` works the same way ([T7.2](#t7-2)), and so does an empty
list, map or set in a field:

```vl
const s = Set()
if s is Set<string> { s.add("a") }
print(s.length) // prints 1
```

**A later test that the list can never pass is refused**, because it asks for a second type:

```vl
const xs = []
if xs is string[] { print("strings") }
if xs is i32[] { print("numbers") } // refused: this empty value is no i32[]
```

**A call counts as a test** if the function tests the list that you pass. The first test in the function
decides, and later tests of that parameter are false for this call. A later call is refused if the list can
pass none of its tests:

```vl
function describe(x) {
  if x is string[] { return "strings" }
  if x is i32[] { return "numbers" }
  return "other"
}
function isNumbers(x) { return x is i32[] }
const xs = []
print(describe(xs)) // prints strings
print(describe([1])) // prints numbers
print(isNumbers(xs)) // refused: this empty value is no i32[]
```

**Sometimes no test is first for certain:** another field can make a test fail, a condition in the called
function can skip it, or the call runs one of several functions. If such tests ask for different types, they
give the list none. It then passes each of them, can be read, and cannot be written. A test for a union of
several list types gives none either.

```vl
type Ok = { ok: true, errors: string[] }
type Bad = { ok: false, errors: i32[] }
function describe(r) {
  if r is Ok { return "ok \{r.errors.length}" }
  if r is Bad { return "bad \{r.errors.length}" }
  return "unknown"
}
print(describe({ ok: false, errors: [] })) // prints bad 0
```

**Uses where no test of the list holds come first**, even if they are further down. The list has that type
from the start, so a test for another type is false:

```vl
const xs = []
if xs is string[] { print(xs.length) } // the write below fixes `xs` first, so this arm never runs
xs.push(1)
print(xs.length) // prints 1
```

A list that a function gives back, or that another module exports, comes with the type that the code there
gave it.

**Reading an element of an open list** adds nothing where values meet. Below, `ys` has no type, so
`xs` gets its type as if you had written `xs[0] = 5`:

```vl
const ys = []
const c = false
const xs = [0]
xs[0] = if c { ys[0] } else { 5 }
print(xs[0]) // prints 5
```

> Why: The code that tests a list says what it expects the list to be, so no annotation is needed. Two tests
> that ask for different types have no one answer, and a silent `false` would hide that. Inside one
> function the later tests of a parameter are there for other calls, so they are no mistake. Uses come
> before tests so that a test which only asks never changes what the rest of the program stores.

> Status: partial: `??` between an open list and a list that has a type gives the open list no type. Two
> tests for different types are not always refused if the list is in a record inside another record, or if two
> other modules import it. A use after a block that returns does not always come first.

> Open question: the type of an empty list joined with lists of two element types
> ([Q27](OPEN-QUESTIONS.md#q27)). Today it takes the first one's.

### <a id="t6-2"></a>**T6.2** Using a list as a list of another type

A list is shared, not copied, so a list of one type cannot be used as a list of another. Otherwise
code that knows it by the other type could store a value that does not belong in it. This holds even
where the elements are stored in the same way, as with a `string[]` and a `(string | null)[]`.

```vl
const ns: i32[] = [1, 2]
const fs: f64[] = ns // refused: … never widens … copy it with `.map((x) => x as f64)`
```

To convert the elements, make a new list, for example with `.map` ([expressions.md
§E8.6a](expressions.md#e8-6a)).

**Use `readonly` when you only read.** `readonly T[]` is a list that you cannot change through that
type. A function that takes one accepts a list of any type whose elements can be read as a `T`:

```vl
function sum(xs: readonly f64[]): f64 { return xs[0] + xs[1] }
const ns: i32[] = [1, 2]
print(sum(ns)) // prints 3
```

```vl
function f(xs: readonly i32[]) { return xs.push(1) } // refused: `.push()` writes the list, and readonly i32[] is a read-only view
```

**Which elements can be read as a `T`:**

| element | `T` |
| --- | --- |
| a number | a number type that it converts to without loss ([T2.6](types.md#t2-6)) |
| a literal, or one of several, such as `"a" \| "b"` | the type of the literals, such as `string` |
| a `string`, a `boolean`, or a record, list or other shared value | the same type with `null`, such as `string \| null` |
| a record | a record type with fewer fields, or a union that holds the record |
| a record | a record type with a `readonly` field that the record stores in another way ([T4.9](#t4-9)) |
| a union | a union with more members that stores its values in the same way, such as `A \| B \| C` for an `A \| B` of records |
| a list, map or set | a `readonly` one, if this table allows it for the elements or values |

The last line at work:

```vl
const xs: i32[][] = [[1]]
const y: readonly (readonly f64[] | string)[] = xs
xs.push([3])
print(y.length) // prints 2
```

**A list of small integers is the exception.** A `u8[]` can be used only as a `u8[]` or a `readonly u8[]`
([T1.3](types.md#t1-3)). Make an `i32[]` of it with `.map((x) => x)`. A map or set of small integers follows the table.

```vl
const b: u8[] = [1]
const x: readonly i32[] = b // refused: `x`: expected readonly i32[], got u8[]
```

An element that would have to be stored in another way is refused, because `readonly` never makes a
copy. Examples are a number as `i32 | null`, and, as a member of a union with other types, a string,
a map, or a list that does not become a `readonly` one:

```vl
const xs: string[][] = [["a"]]
const y: readonly (string | string[])[] = xs // refused: … never widens … copy it with `.map((x): string | string[] => x)`
```

```vl
const xs: string[] = ["a"]
const y: readonly (string | i32)[] = xs // refused: … never widens … copy it with `.map((x): string | i32 => x)`
```

A `readonly` list cannot be used where an ordinary list is expected.

**`readonly` covers only one list**, the one it is written on. The lists inside it can still be changed:

```vl
const xs: readonly i32[][] = [[1]]
xs[0].push(2)
print(xs[0].length) // prints 2
```

```vl
const xs: readonly i32[][] = [[1]]
xs.push([2]) // refused: `.push()` writes the list, and readonly i32[][] is a read-only view
```

Parentheses put it on the inner lists:

```vl
const xs: (readonly i32[])[] = [[1]]
xs.push([2])
print(xs.length) // prints 2
```

```vl
const xs: (readonly i32[])[] = [[1]]
xs[0].push(2) // refused: `.push()` writes the list, and readonly i32[] is a read-only view
```

`readonly` works on an alias of a list, map or set type, and on a record it covers the fields
([T4.9](#t4-9)). On a number, a function or another type with nothing to write, it is refused:

```vl
type L = i32[]
function f(xs: readonly L): i32 { return xs[0] }
print(f([1])) // prints 1
```

```vl
const xs: (readonly i32)[] = [1] // refused: `readonly i32`: `readonly` describes a list, a map … a set
```

**The exception: records with fewer fields.** A list of records can be used as a list of a type with
fewer fields ([T4.6](#t4-6)). It is still the same list, so adding a record with other fields is
refused:

```vl
type Animal = { a: string }
type Cat = { a: string, z: i32 }
const cats: Cat[] = [{ a: "c", z: 9 }]
const animals: Animal[] = cats
animals.push({ a: "dog" }) // refused: this writes a value of type Animal to an element, and the list itself holds Cat there
```

> Why: Copying the list without a word would cut the function's changes off from the caller's list. A
> `readonly` list needs no copy, because nothing can be stored through it.

### <a id="t6-2a"></a>**T6.2a** A list literal takes the type it is needed at

An unannotated variable that holds only list literals takes the type it is used at, as a record does
([T4.5](#t4-5)). It has that type everywhere, before and after that use.

```vl
const xs = [1, 2]
const ys: i64[] = xs
ys.push(5000000000)
print(ys.length) // prints 3
```

**Other unannotated variables, fields and elements can hold the same list.** They all get that type. The use
can be of any variable in the same module that got the list by name, such as `b` below:

```vl
const a = [1]
const b = a
const r = { list: a }
const c: i64[] = b
c.push(5000000000)
print(a[1]) // prints 5000000000
print(r.list[1]) // prints 5000000000
```

A field is not such a variable:

```vl
const a = [1]
const r = { list: a }
const d: i64[] = r.list // refused: `d`: expected i64[], got i32[]
```

- **From one number type to another, the elements can only get wider:** `i32[]` can become `i64[]`, `u32[]` can
  become `u64[]` or `i64[]`, and `f32[]` can become `f64[]`. An `i32[]` cannot become an `f64[]` or a `u32[]`
  ([T2.5](types.md#t2-5)).
- **The elements can become a union** that has their type, or a wider one of the same kind of number, as in `(i32 | null)[]`.
- **A list of records** can get wider fields, as a record can ([T4.5](#t4-5)).
- **Used at two types**, the list takes one of them only if they differ in nothing but wider record
  fields. It is then built with the wider fields. Otherwise, as with `i32[]` and `i64[]`, it keeps the
  type of its elements, and each use that would need a copy is refused:

```vl
type Circle = { r: i32 }
type Sq = { s: i32 }
type Shape = Circle | Sq
const xs = [{ r: 7 }]
const c: Circle[] = xs // refused: `c`: expected Circle[], got Shape[]
const a: Shape[] = xs
```

Adding an element that fits, as in `xs.push(3)`, is not a use at another type.

An existing list never changes ([T6.2](#t6-2)).

**In a union with several list types**, a list takes the member that its elements would take
([T3.1a](types.md#t3-1a)):

```vl
const xs: i32[] = [1, 2]
const v: readonly f64[] | readonly i64[] = xs
print(v is readonly i64[]) // prints true
```

> Why: A variable that holds only a literal works as if you had written the literal where you use it. Everything
> that holds the list has one type for it, so nothing can store a value that another reader does not expect. If a
> list could take another member than its elements, the two would disagree about which member they are.

> Status: partial: with several uses that differ, the variable can take the type of one of them, so the error is at another use. An `i32[]` can become an `f64[]` if another function uses the variable or it is exported. An element that holds the list, such as `m[0]` for `const m = [a]`, can give it the type too.

### <a id="t6-3"></a>**T6.3** No tuples

VL has no tuples, and `(1, 2)` is a parse error. To return several values, return a record. The
caller can take it apart with a pattern ([statements.md §S2.6](statements.md#s2-6)).

> Why: A small record that the caller does not keep can be returned without allocating it, so a tuple would
> be no faster, only a second way to write the same thing.

### <a id="t6-4"></a>**T6.4** No fixed-length arrays

There is no array type with a fixed length, and `i32[3]` is a parse error.

> Status: planned: a fixed-length array type `T[N]`, an immutable value, once a consumer needs it.

## <a id="t7"></a>T7. Maps and sets

### <a id="t7-1"></a>**T7.1** Maps

`Map<K, V>` is the built-in map from keys to values.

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

- `m[k]` gives `V | null`. It is `null` when the key is missing.
- `m[k] = v` adds an entry or replaces the value.
- `for k, v in m` visits the entries in the order they were added.

**There is no other way to write the type.** `{[K]: V}` is an error that shows what to write, and
`vl check --fix` changes it where it can ([diagnostics.md D4.5](diagnostics.md#d4-5)).

```vl
const m: {[string]: i32} = Map() // refused: a map type has no `{[K]: V}` form: write `Map<string, i32>`
```

If your module has its own type named `Map` ([modules.md §M5.3b](modules.md#m5-3b)), you can reach the
built-in one through an alias that another module exports.

> Why: A record has a fixed set of fields and a map does not, so they are different types. A fixed order
> makes a program print the same thing each time it runs.

### <a id="t7-2"></a>**T7.2** Sets

`Set<T>` is a set of values, with `add`, `has` and `delete`. It has no index.

```vl
const s = Set<i32>()
s.add(1)
print(s.has(1)) // prints true
```

```vl
const s = Set<i32>()
print(s[0]) // refused: a Set has no index — test membership with `.has(x)`
```

`==` on two sets compares their members. The order they were added in does not matter
([expressions.md E3.1](expressions.md#e3-1)).

An unannotated empty `Map()` or `Set()` gets its type from how it is used, as an empty list does
([T6.1a](#t6-1a)).

> Why: A set is its own type, because a map to `boolean` invites mistakes, such as a member that is present
> with the value `false`.

### <a id="t7-3"></a>**T7.3** What can be a key

A key of a `Map` or an element of a `Set` can have any type that `==` can compare. That is every
primitive type except the ones below, records, lists, maps, sets, and unions of these or with
`null`, as long as each part can be a key too.

**These cannot be keys:** `void`, `never`, `v128`, and a function or anything that holds one
([§T8.4](functions.md#t8-4)), except as a key of an `IdentityMap` or an element of an `IdentitySet`
([§T7.6](#t7-6)). For `never` the error says that it has no values. For the others it is
"… is refused — a `Map`/`Set` key must be a value type `==` compares".

If the key type is a type parameter, each call is checked ([functions.md §T9.1](functions.md#t9-1)).

**When two keys are the same.** They are the same when `==` says so, also for each part of a record,
list, map or set. Two equal records are one key, whatever types their fields were declared with
([T4.3](#t4-3)), but an `i32` 9 and an `i64` 9 in a field make two keys. There is one difference
from `==`: every NaN is the same key, although `NaN == NaN` is false. `-0.0` and `0.0` are the same
key, as they are equal.

```vl
const n = 0.0 / 0.0
const m = Map<f64, i32>()
m.set(n, 1)
m.set(0.0 / 0.0, 2)
print(m.get(n) ?? 0) // prints 2
print(m.length) // prints 1
```

**The first key is kept.** When you set an equal key again, the value changes and the stored key
does not. Below, the key stays `-0.0`:

```vl
const m = Map<f64, i32>()
m.set(-0.0, 1)
m.set(0.0, 2)
print(m.length) // prints 1
for k in m.keys() { print(1.0 / k) } // prints -Infinity
```

**Do not change a record or list after using it as a key.** The map may then not find it. An
`IdentityMap` still finds it ([§T7.6](#t7-6)).

**A number written as a key**, in a map whose keys are a union of numbers, has the type that `==`
and `is` give it ([types.md §T3.4](types.md#t3-4)). If a `Map<f32 | f64, i32>` holds the `f32` key
`2.0`, `has(2)` is false.

> Why: With plain `==`, a NaN key could never be found again, and a set used to remove duplicates would keep
> growing. VL never copies or rewrites a key, so the map holds the same record or list that you gave it.

> Status: partial: a set or map whose keys can hold that same type of set or map, such as `type S = { s: Set<S> }`, is
> refused.

### <a id="t7-4"></a>**T7.4** `.length`

`.length` is the number of elements in a list, entries in a map or members in a set. It is an `i32`.
Setting a key again or adding a member again does not change it.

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

> Why: One name for all three is one thing to remember. It has no parentheses because it is fast and changes
> nothing.

### <a id="t7-5"></a>**T7.5** Using a map or set as one of another type

Maps and sets follow the same rule as lists ([T6.2](#t6-2)). A map or set cannot be used as one with
another value or element type:

```vl
const m = Map<string, string>()
const w: Map<string, string | null> = m // refused: … never widens … `readonly Map<string, string | null>`
```

```vl
const s: Set<string> = Set()
const w: Set<string | null> = s // refused: `w`: expected Set<string | null>, got Set<string>
```

This holds even if nothing writes to it and the values are stored in the same way.

**A `readonly` one can have a wider type**, for the same values that a list allows:

```vl
function count(x: readonly Map<string, string | null>): i32 { return x.length }
const m = Map<string, string>()
const v: readonly Map<string, string | null> = m
m["a"] = "x"
print(v["a"] ?? "-") // prints x
print(count(m)) // prints 1
```

```vl
const s: Set<string> = Set()
const v: readonly Set<string | null> = s
s.add("a")
print(v.has("a")) // prints true
print(v.has(null)) // prints false
```

```vl
const m: Map<string, i32> = Map()
m["a"] = 1
const v: readonly Map<string, f64> = m
print((v["a"] ?? 0.0) / 2.0) // prints 0.5
```

- It is not a copy. A later change to the map or set shows in it.
- You cannot write through it. A `readonly` map refuses `m[k] = v`, `set`, `delete` and `clear`, and a
  `readonly` set refuses `add`, `delete` and `clear`:

```vl
function f(x: readonly Map<string, i32>) { x["a"] = 1 } // refused: index assignment writes the map, and readonly Map<string, i32> is a read-only view
```

- It cannot be used where an ordinary map or set is expected.

**Keys** never get another type, not even in a `readonly` map.

**A `readonly Set<T>`** accepts any `T` in `has`. The answer is true when an element, read as a `T`,
is the same key ([T7.3](#t7-3)).

**The exception: records with fewer fields.** A map of records can be used as a map of a type with
fewer fields. It is still the same map, so storing a record with other fields is refused
([T6.2](#t6-2)). Sets have no such exception.

> Why: With one rule for lists, maps and sets, you do not need to know how a value is stored. The key type
> stays the same because every lookup is checked against it.

> Status: partial: a `for` over a `readonly` set whose elements have a wider type than the set's own is refused.

### <a id="t7-6"></a>**T7.6** `IdentityMap` and `IdentitySet`

`IdentityMap<K, V>` is a map that compares its keys with `===`, so each object is a key of its own
([expressions.md §E3.4](expressions.md#e3-4)). `IdentitySet<T>` is the set that does the same. Both
are built in, with the methods, indexing, loops and `readonly` form of `Map` and `Set`.

```vl
type Unit = { hp: i32 }
const a: Unit = { hp: 5 }
const b: Unit = { hp: 5 }
const hit = IdentitySet<Unit>()
hit.add(a)
a.hp = 3
print(hit.has(a)) // prints true
print(hit.has(b)) // prints false
const names = IdentityMap<Unit, string>()
names[a] = "first"
names[b] = "second"
print(names.length) // prints 2
```

- **A change to a key does not matter.** The object stays the same key, whatever its fields or
  elements are.
- **Another object is not found**, even if it has the same content as a key. For functions,
  [functions.md §T8.4](functions.md#t8-4) says when two are the same.

**A key can be** a record, a list, a map, a set or a function, or a union of these or with `null`.
Any other key type is refused:

```vl
const m = IdentityMap<string, i32>() // refused: `string` cannot be the key of an `IdentityMap`
```

If the key type is a type parameter, each call is checked ([functions.md §T9.1](functions.md#t9-1)).

**They are types of their own.** An `IdentityMap` cannot be used as a `Map`, or a `Map` as an
`IdentityMap`, and `is` tells them apart. The same holds for the sets.

```vl
type Unit = { hp: i32 }
const s: Set<Unit> = IdentitySet<Unit>() // refused: `s`: expected Set<Unit>, got IdentitySet<Unit>
```

Two identity maps are equal (`==`) when they have the same objects as keys, with equal values. Two
identity sets are equal when they have the same objects.

> Why: Most programs want equal records to be one key, which `Map` gives. A walk of a graph, or a table of
> facts about units that change, needs to know which object it has. With a separate type, the declaration
> shows which one is meant.
