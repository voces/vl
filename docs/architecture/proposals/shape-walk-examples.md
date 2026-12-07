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

`std:json` would hold this. The cursor helpers (`ws`, `peek`, `open`, `more`, `colon`, `key`,
`lit`, `str`, `int32`, `int64`, `float`, `bool`, `fail`) are ordinary VL over the bytes, and
are not shown. `key(c, name)` compares the bytes at the cursor with `name` and builds no string.
Every helper stops at the first error: once `c.err` is set, `more` answers `false` and the
readers consume nothing.

```vl
export function fromJson<T>(s: string): T | JsonError {
  const c: Cur = { s: s, i: 0, err: null }
  const v = read<T>(c, "")
  ws(c)
  if c.err == null && c.i < s.length { fail(c, "syntax", "", "text after the value") }
  const e = c.err
  if e != null { return e }
  return v
}

function read<T>(c: Cur, path: string): T {
  if T is null {
    lit(c, "null", path)
    return null
  } else if T is (infer U) | null {
    ws(c)
    if peek(c) == 110 {
      lit(c, "null", path)
      return null
    }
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
    return str(c, path)
  } else if T is (infer E)[] {
    const out: E[] = []
    open(c, 91, path)
    while more(c, 93) { out.push(read<E>(c, path + "/" + toString(out.length))) }
    return out
  } else if T is {[string]: infer V} {
    const out: {[string]: V} = Map()
    open(c, 123, path)
    while more(c, 125) {
      const k = str(c, path)
      colon(c, path)
      out[k] = read<V>(c, path + "/" + k)
    }
    return out
  } else if T is {} {
    const out = zero<T>()
    const seen: boolean[] = []
    for field f: F in T { seen.push(false) }
    open(c, 123, path)
    while more(c, 125) {
      let hit = false
      for field f: F in T {
        if !hit && key(c, f.name) {
          hit = true
          if seen[f.index] { fail(c, "duplicate", path + "/" + f.name, "duplicate key") }
          seen[f.index] = true
          colon(c, path)
          out.[f] = read<F>(c, path + "/" + f.name)
        }
      }
      if !hit { fail(c, "shape", path, "unknown key") }
    }
    for field f: F in T {
      if !seen[f.index] {
        if F is (infer U) | null {
        } else {
          fail(c, "shape", path + "/" + f.name, "missing key")
        }
      }
    }
    return out
  }
}

function zero<T>(): T {
  if T is null {
    return null
  } else if T is (infer U) | null {
    return null
  } else if T is boolean {
    return false
  } else if T is i32 | i64 | f64 {
    return 0
  } else if T is string {
    return ""
  } else if T is (infer E)[] {
    const out: E[] = []
    return out
  } else if T is {[string]: infer V} {
    const out: {[string]: V} = Map()
    return out
  } else if T is {} {
    return { for field f: F in T: zero<F>() }
  }
}
```

A nested record with a list, a map, a nullable field and an `i64`:

```vl
import { fromJson } from "std:json"
type Order = {
  id: i64,
  lines: { sku: string, qty: i32 }[],
  tags: {[string]: string},
  note: string | null,
}
const r = fromJson<Order>(
  "{\"id\": 9007199254740993, \"lines\": [{\"sku\": \"a1\", \"qty\": 2}], \"tags\": {\"gift\": \"yes\"}}",
)
if r is Order {
  print(r.id) // prints 9007199254740993
  print(r.lines[0].qty) // prints 2
  print(r.tags["gift"] ?? "") // prints yes
  print(r.note ?? "none") // prints none
}
const bad = fromJson<Order>("{\"id\": 1, \"lines\": [], \"tags\": {}, \"extra\": 0}")
if bad is JsonError { print(bad.kind) } // prints shape
```

The `i64` keeps all its digits because it is read from its lexeme, never through `f64`. An absent
`note` reads as `null`, and an unknown key is an error with kind `"shape"`.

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
over one `T` can be written as a walk. `==` still does not move to std: it compares two values of
different representations (`i32` against `i64`, a packed list against a wider one), and a walk
over one `T` does not see that ([`shape-walk`](shape-walk.md), "What it does not delete").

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

A chain with no branch for the instance's type leaves no `return`:

```vl
import { toJson } from "std:json"
print(toJson((x: i32) => x))
```

```
[ERROR]: not all code paths return a value in 'toJson' (the body of `toJson`; T = (x: i32) => i32; no type test holds)
  at a.vl:2:7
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
function read⟨{ id: i32, name: string }⟩(c: Cur, path: string): { id: i32, name: string } {
  const out = zero⟨{ id: i32, name: string }⟩()
  const seen: boolean[] = []
  seen.push(false)
  seen.push(false)
  open(c, 123, path)
  while more(c, 125) {
    let hit = false
    if !hit && key(c, "id") {
      hit = true
      if seen[0] { fail(c, "duplicate", path + "/" + "id", "duplicate key") }
      seen[0] = true
      colon(c, path)
      out.id = read⟨i32⟩(c, path + "/" + "id")
    }
    if !hit && key(c, "name") {
      hit = true
      if seen[1] { fail(c, "duplicate", path + "/" + "name", "duplicate key") }
      seen[1] = true
      colon(c, path)
      out.name = read⟨string⟩(c, path + "/" + "name")
    }
    if !hit { fail(c, "shape", path, "unknown key") }
  }
  if !seen[0] {
    fail(c, "shape", path + "/" + "id", "missing key")
  }
  if !seen[1] {
    fail(c, "shape", path + "/" + "name", "missing key")
  }
  return out
}
```

`read⟨i32⟩` is the one branch `return int32(c, path)`. A small expansion like this is a candidate
for the inliner, so the decoder for a flat record is one function of byte compares and
leaf reads.
