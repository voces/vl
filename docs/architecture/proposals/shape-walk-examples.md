# Shape functions by example (`shape-walk`)

[Architecture](../README.md) › [Proposals](README.md) › [`shape-walk`](shape-walk.md) › examples

**Status:** planned

These programs are written against the planned rules [types.md §T9.11](../../spec/types.md#t9-11)
and [§T9.12](../../spec/types.md#t9-12). None runs today. Each states the output it will print, or
the refusal it will raise. A refusal's text follows today's form for a body checked at a call
([T9.1](../../spec/types.md#t9-1)): the error stands at the call, and the parenthesis names the site
in the body, the instance's type arguments and the shape step that produced the code.

Field walks visit fields in ascending byte order of their names, so output shows fields in that
order, not in the order they are written.

## 1. `fromJson<T>`: text to a typed value, with no `Json` tree

`std:json` would hold this. The cursor helpers are ordinary VL over the bytes and are not shown:
`ws`, `peek`, `open`, `more`, `colon`, `key`, `skip`, `nul`, `bool`, `int32`, `int64`, `float`,
`str` and `err`. Each returns its value or a `JsonError`. A bare `as` hands that `JsonError` to the
caller ([expressions.md §E8.6](../../spec/expressions.md#e8-6)). `key(c, name)` compares the
bytes at the cursor with `name` and builds no string.

```vl
export function fromJson<T>(s: string): T | JsonError {
  const c: Cur = { s: s, i: 0 }
  const v = read<T>(c, "") as T
  ws(c)
  if c.i < s.length { return err(c, "syntax", "", "text after the value") }
  return v
}

function read<T>(c: Cur, path: string): T | JsonError {
  if T is null {
    return nul(c, path)
  } else if T is (infer U) | null {
    ws(c)
    if peek(c) == 110 { return nul(c, path) }
    return read<U>(c, path)
  } else if T is boolean {
    return bool(c, path)
  } else if T is i32 {
    return int32(c, path)
  } else if T is i64 {
    return int64(c, path)
  } else if T is f64 {
    return float(c, path)
  } else if T is string {
    const v = str(c, path) as string
    const t = v as? T
    if t == null { return err(c, "shape", path, "a string outside the field's literal type") }
    return t
  } else if T is (infer E)[] {
    const out: E[] = []
    open(c, 91, path) as i32
    while more(c, 93, path) as boolean {
      out.push(read<E>(c, path + "/" + toString(out.length)) as E)
    }
    return out
  } else if T is {[string]: infer V} {
    const out: {[string]: V} = Map()
    open(c, 123, path) as i32
    while more(c, 125, path) as boolean {
      const k = str(c, path) as string
      colon(c, path) as i32
      out[k] = read<V>(c, path + "/" + k) as V
    }
    return out
  } else if T is {} {
    const at: i32[] = []
    for field f: F in T { at.push(-1) }
    open(c, 123, path) as i32
    while more(c, 125, path) as boolean {
      let hit = -1
      for field f: F in T {
        if hit < 0 && key(c, f.name) { hit = f.index }
      }
      if hit < 0 { return err(c, "shape", path, "unknown key") }
      if at[hit] >= 0 { return err(c, "duplicate", path, "duplicate key") }
      colon(c, path) as i32
      at[hit] = c.i
      skip(c, path) as i32
    }
    const end = c.i
    const out: T = { for field f: F in T: fieldAt<F>(c, at[f.index], path + "/" + f.name) as F }
    c.i = end
    return out
  } else {
    refuse "fromJson reads null, booleans, numbers, strings, lists, string-keyed maps and records"
  }
}

function fieldAt<F>(c: Cur, start: i32, path: string): F | JsonError {
  if start < 0 {
    if F is (infer U) | null { return null }
    else { return err(c, "shape", path, "missing key") }
  }
  c.i = start
  return read<F>(c, path)
}
```

A record is read in two steps.
1. One pass over the object notes where each field's value starts, by `f.index`, and skips the
   value.
2. One record walk builds the record whole, decoding each field from where it starts.

So no partial record exists and no `readonly` field is written. The slice adds a fast path
inside `fieldAt`: when keys arrive in walk order, as `toJson` writes them, each value is decoded
in the first pass, and the skip is not paid.

A nested record with a list, a map, a nullable field and an `i64`:

```vl
import { fromJson } from "std:json"
type Order = {
  id: i64,
  kind: "order",
  lines: { sku: string, qty: i32 }[],
  tags: {[string]: string},
  note: string | null,
}
const r = fromJson<Order>(
  "{\"id\": 9007199254740993, \"kind\": \"order\", \"lines\": [{\"sku\": \"a1\", \"qty\": 2}], \"tags\": {\"gift\": \"yes\"}}",
)
if r is Order {
  print(r.id) // prints 9007199254740993
  print(r.lines[0].qty) // prints 2
  print(r.tags["gift"] ?? "") // prints yes
  print(r.note ?? "none") // prints none
}
const bad = fromJson<Order>("{\"id\": 1, \"kind\": \"order\", \"lines\": [], \"tags\": {}, \"extra\": 0}")
if bad is JsonError { print(bad.kind) } // prints shape
```

The `i64` keeps all its digits because it is read from its lexeme, never through `f64`. An absent
`note` reads as `null`, an unknown key is an error with kind `"shape"`, and a `kind` other than
`"order"` is a `"shape"` error too, because the string is converted to the field's literal type
with `as?`.

## 2. `toJson<T>`

```vl
export function toJson<T>(x: T): string {
  if T is null {
    return "null"
  } else if T is (infer U) | null {
    if x == null { return "null" }
    return toJson<U>(x)
  } else if T is boolean {
    return if x { "true" } else { "false" }
  } else if T is i32 | i64 | f64 {
    return toString(x)
  } else if T is string {
    return quote(x)
  } else if T is (infer E)[] {
    let out = "["
    for v, i in x {
      if i > 0 { out = out + "," }
      out = out + toJson<E>(v)
    }
    return out + "]"
  } else if T is {[string]: infer V} {
    let out = "{"
    let n = 0
    for k, v in x {
      if n > 0 { out = out + "," }
      out = out + quote(k) + ":" + toJson<V>(v)
      n = n + 1
    }
    return out + "}"
  } else if T is {} {
    let out = "{"
    for field f: F in T {
      if f.index > 0 { out = out + "," }
      out = out + quote(f.name) + ":" + toJson<F>(x.[f])
    }
    return out + "}"
  } else {
    refuse "toJson writes null, booleans, numbers, strings, lists, string-keyed maps and records"
  }
}
```

```vl
import { toJson } from "std:json"
type P = { name: string, age: i32, email: string | null }
print(toJson<P>({ name: "ana", age: 3, email: null })) // prints {"age":3,"email":null,"name":"ana"}
```

The std version would also return a `JsonError` for a non-finite `f64`. That is left out here.

## 3. `toString<T>` and a structural `eq<T>` as std bodies

```vl
export function show<T>(x: T): string {
  if T is null {
    return "null"
  } else if T is (infer U) | null {
    if x == null { return "null" }
    return show<U>(x)
  } else if T is string {
    return x
  } else if T is boolean | i32 | i64 | f64 {
    return toString(x)
  } else if T is (infer E)[] {
    let out = "["
    for v, i in x {
      if i > 0 { out = out + ", " }
      out = out + show<E>(v)
    }
    return out + "]"
  } else if T is {} {
    let out = "{ "
    for field f: F in T {
      if f.index > 0 { out = out + ", " }
      out = out + f.name + ": " + show<F>(x.[f])
    }
    return out + " }"
  } else {
    refuse "show renders null, booleans, numbers, strings, lists and records"
  }
}

export function eq<T>(a: T, b: T): boolean {
  if T is (infer U) | null {
    if a == null || b == null { return a == null && b == null }
    return eq<U>(a, b)
  } else if T is boolean | i32 | i64 | f64 | string {
    return a == b
  } else if T is (infer E)[] {
    if a.length != b.length { return false }
    for v, i in a {
      if !eq<E>(v, b[i]) { return false }
    }
    return true
  } else if T is {} {
    for field f: F in T {
      if !eq<F>(a.[f], b.[f]) { return false }
    }
    return true
  } else {
    refuse "eq compares null, booleans, numbers, strings, lists and records"
  }
}
```

```vl
type Pt = { y: i32, x: i32, tag: string | null }
const p: Pt = { y: 2, x: 1, tag: null }
print(show(p)) // prints { tag: null, x: 1, y: 2 }
print(eq(p, { y: 2, x: 1, tag: null })) // prints true
print(eq([p], [{ y: 2, x: 1, tag: "a" }])) // prints false
```

`show` is what a template hole of a composite would render. `eq` shows that structural equality
over one `T` can be written as a walk, and it is never offered as `==`.
- `eq<T>` compares through the static view `T`. Given two values of a wider record seen as a
  narrower `T`, it compares only `T`'s fields.
- `==` compares the concrete record underneath ([types.md §T4.3](../../spec/types.md#t4-3)), so
  the two answer differently there.
- `==` also compares values of different representations (`i32` against `i64`, a packed list
  against a wider one), which a walk over one `T` does not see.

So `==` stays with `eq-plan` ([`shape-walk`](shape-walk.md), "What it does not delete").

## 4. A user-written CSV row encoder

```vl
import { toString } from "std:fmt"
import { replaceAll } from "std:str"

function cell<T>(x: T): string {
  if T is string {
    if x.indexOf(",") < 0 && x.indexOf("\"") < 0 { return x }
    return "\"" + replaceAll(x, "\"", "\"\"") + "\""
  } else if T is i32 | i64 | f64 {
    return toString(x)
  } else if T is boolean {
    return if x { "true" } else { "false" }
  } else if T is (infer U) | null {
    if x == null { return "" }
    return cell<U>(x)
  } else {
    refuse "a CSV cell is a string, a number, a boolean or null"
  }
}

function header<T>(): string {
  let out = ""
  for field f: F in T {
    if f.index > 0 { out = out + "," }
    out = out + f.name
  }
  return out
}

function row<T>(r: T): string {
  let out = ""
  for field f: F in T {
    if f.index > 0 { out = out + "," }
    out = out + cell<F>(r.[f])
  }
  return out
}

type Sale = { region: string, units: i32, price: f64, note: string | null }
const sales: Sale[] = [
  { region: "north", units: 3, price: 2.5, note: null },
  { region: "south, east", units: 1, price: 10.0, note: "rush" },
]
print(header<Sale>())
for s in sales { print(row(s)) }
// prints note,price,region,units
// prints ,2.5,north,3
// prints rush,10,"south, east",1
```

## 5. A recursive type

```vl
import { fromJson, toJson } from "std:json"
type Tree = { label: string, kids: Tree[] }
const t: Tree = { label: "a", kids: [{ label: "b", kids: [] }] }
const s = toJson<Tree>(t)
print(s) // prints {"kids":[{"kids":[],"label":"b"}],"label":"a"}
const back = fromJson<Tree>(s)
if back is Tree { print(back.kids[0].label) } // prints b
```

`toJson<Tree>` walks `kids` and calls `toJson<Tree[]>`, whose list branch calls `toJson<Tree>`.
That vector is already expanded, so the memo makes the second call a call to the first
expansion: the expansion recurses as the type does. The result annotation is what lets that call
be checked before the expansion's own body is.

## 6. What an author gets wrong

**A branch that is wrong at one instance.** The body is checked at each call's types, so an
instance where a field is not a number refuses that call, and the error names the field.

```vl
function total<T>(x: T): i32 {
  let n = 0
  if T is {} {
    for field f: F in T { n = n + x.[f] }
  }
  return n
}
print(total({ a: 1, b: 2 })) // prints 3
print(total({ a: 1, s: "x" }))
```

```
[ERROR]: operator '+' is not defined for i32 and string (the body of `total`, used at 4:31; T = {a: i32, s: string}; field `s` of `for field f: F in T`)
  at a.vl:9:7
```

A type the library does not handle meets its `refuse`, which names the call chain and the field:

```vl
import { toJson } from "std:json"
type Job = { name: string, run: () => i32 }
print(toJson<Job>({ name: "a", run: () => 1 }))
```

```
[ERROR]: toJson writes null, booleans, numbers, strings, lists, string-keyed maps and records (the body of `toJson`; T = () => i32; reached from toJson<Job> at field `run`)
  at a.vl:3:7
```

A `new` type is not seen through, so a branded field meets the same `refuse`. The brand's owner
converts at the call with `as`:

```vl
import { toJson } from "std:json"
type UserId = new i64
type User = { id: UserId, name: string }
const u: User = { id: 7 as UserId, name: "a" }
print(toJson(u))
print(toJson({ id: u.id as i64, name: u.name })) // prints {"id":7,"name":"a"}
```

```
[ERROR]: toJson writes null, booleans, numbers, strings, lists, string-keyed maps and records (the body of `toJson`; T = UserId; reached from toJson<User> at field `id`)
  at a.vl:5:7
```

**A generic function that passes its own type parameter to a shape function.** It is refused at
its own declaration, so an ordinary generic is still checked once:

```vl
import { toJson } from "std:json"
function save<U>(x: U): string { return "data=" + toJson(x) }
```

```
[ERROR]: `toJson` is a shape function, so its type argument is closed at the call; `save` passes its own `U`
  at a.vl:2:51
```

**A missing result annotation:**

```vl
function first<T>(x: T) {
  if T is string { return 1 }
  return 0
}
```

```
[ERROR]: `first` tests its type parameter, so its result is annotated
```

**`infer` in a signature or an alias:**

```vl
function elem<T>(xs: (infer E)[]): E { return xs[0] }
type Elems = (infer E)[]
```

```
[ERROR]: `infer` binds only in a type test's pattern
```

**Writing through `x.[f]`:**

```vl
function clear<T>(x: T): T {
  if T is {} {
    for field f: F in T { x.[f] = zero<F>() }
  }
  return x
}
```

```
[ERROR]: `x.[f]` only reads; build a `T` whole with `{ for field f: F in T: … }`
```

**`x.[f]` outside a walk:**

```vl
function get(x: { a: i32 }, k: string): i32 { return x.[k] }
```

```
[ERROR]: `x.[e]` reads a field only through a field walk's variable
```

**A type test outside a chain:**

```vl
function isText<T>(x: T): boolean {
  const b = T is string
  return b
}
```

```
[ERROR]: a type test is only the test of a chain of type tests
```

The function the author meant is written as a chain:
`if T is string { return true } else { return false }`.

## 7. What a call expands to

Each block below is the expansion at one vector: an ordinary declaration the checker checks. An
expansion has no name a program can write; `name⟨T⟩` stands for it here.

`row⟨Sale⟩`: the walk is unrolled in byte order, `f.index` and `f.name` are literals, and `r.[f]`
is a static field read.

```vl
function row⟨Sale⟩(r: Sale): string {
  let out = ""
  if 0 > 0 { out = out + "," }
  out = out + cell⟨string | null⟩(r.note)
  if 1 > 0 { out = out + "," }
  out = out + cell⟨f64⟩(r.price)
  if 2 > 0 { out = out + "," }
  out = out + cell⟨string⟩(r.region)
  if 3 > 0 { out = out + "," }
  out = out + cell⟨i32⟩(r.units)
  return out
}
```

The constant tests stay in the expansion as written, and the IR folds them.

`cell⟨string | null⟩`: the chain is replaced by the one branch whose test holds. `T is string`
does not hold, since `null` is not a string; `(infer U) | null` holds with `U = string`.

```vl
function cell⟨string | null⟩(x: string | null): string {
  if x == null { return "" }
  return cell⟨string⟩(x)
}
```

`read⟨{ id: i32, name: string }⟩`: the key dispatch is a chain of byte compares against the
field names, and each value is decoded at its own type, with no box and no key string.

```vl
function read⟨{ id: i32, name: string }⟩(c: Cur, path: string): { id: i32, name: string } | JsonError {
  const at: i32[] = []
  at.push(-1)
  at.push(-1)
  open(c, 123, path) as i32
  while more(c, 125, path) as boolean {
    let hit = -1
    if hit < 0 && key(c, "id") { hit = 0 }
    if hit < 0 && key(c, "name") { hit = 1 }
    if hit < 0 { return err(c, "shape", path, "unknown key") }
    if at[hit] >= 0 { return err(c, "duplicate", path, "duplicate key") }
    colon(c, path) as i32
    at[hit] = c.i
    skip(c, path) as i32
  }
  const end = c.i
  const out: { id: i32, name: string } = {
    id: fieldAt⟨i32⟩(c, at[0], path + "/" + "id") as i32,
    name: fieldAt⟨string⟩(c, at[1], path + "/" + "name") as string,
  }
  c.i = end
  return out
}
```

`fieldAt⟨i32⟩` is its `else` branch followed by `return read⟨i32⟩(c, path)`, and `read⟨i32⟩` is the
one line `return int32(c, path)`. Small expansions like these are candidates for the inliner, so
the decoder for a flat record is one function of byte compares and leaf reads.
