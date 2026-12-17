# Shape functions by example (`shape-walk`)

[Architecture](../README.md) › [Proposals](README.md) › [`shape-walk`](shape-walk.md) › examples

**Status:** planned

These programs are written against the planned rules [functions.md §T9.11](../../spec/functions.md#t9-11),
[§T9.12](../../spec/functions.md#t9-12) and [§T9.13](../../spec/functions.md#t9-13). None runs today. Each
states the output it will print, or the refusal it will raise. A refusal at a call follows
today's form for a body checked at a call ([T9.1](../../spec/functions.md#t9-1)): the error stands at
the call, and the parenthesis names the site in the body, the call's type arguments and the step
that produced it (the arm taken, the field walked).

Field walks visit fields in ascending byte order of their names, so output shows fields in that
order, not in the order they are written.

## 1. `fromJson<T>`: text to a typed value, with no `Json` tree

`std:json` would hold this. The cursor helpers are ordinary VL over the bytes and are not shown:
`ws`, `peek`, `open`, `more`, `colon`, `key`, `skipKey`, `skip`, `nul`, `bool`, `int32`, `int64`,
`float`, `str`, `hasKey` and `fail`. None returns an error. A helper that fails calls `fail`, which
keeps the first error in the cursor's `err` slot, and returns a plain value (`false`, `0`, `""`)
that its caller discards. `key(c, name)` compares the bytes at the cursor with `name`, quotes
included, consumes them on a match and builds no string. `open` and `more` count the nesting depth
and fail past `std:json`'s cap of 128, as `parseJson` does, and `skip` goes through them, so
hostile input is an error, not a trap. A key that holds a backslash escape takes a decoding slow
path in `key`, so `"\u0069d"` matches `id` as `str` would read it.

```vl
import { toString } from "std:fmt"

export type JsonError = {
  at: i32,
  kind: "syntax" | "duplicate" | "depth" | "nonfinite" | "shape",
  path: string,
  msg: string,
}

type Cur = { s: string, i: i32, depth: i32, err: JsonError | null, path: string[] }

export function fromJson<T>(s: string): { value: T } | JsonError {
  const c: Cur = { s: s, i: 0, depth: 0, err: null, path: [] }
  const one: T[] = []
  pushOne<T>(c, one)
  if c.err == null {
    ws(c)
    if c.i < s.length { fail(c, "syntax", "text after the value") }
  }
  const e = c.err
  if e != null { return withPath(e, c.path) }
  return { value: one[0] }
}

// Reads one value at the cursor and appends it to `out`. On an error it appends nothing.
function pushOne<E>(c: Cur, out: E[]) {
  ws(c)
  if peek(c) == 110 {
    nul(c)
    if null is E { out.push(null) } else { fail(c, "shape", "null where the type is not nullable") }
    return
  }
  match E {
    null => fail(c, "shape", "a value where the type is null")
    boolean | null => {
      const v = bool(c)
      if v is E { out.push(v) } else { fail(c, "shape", "a boolean outside the type") }
    }
    i32 | null => {
      const v = int32(c)
      if v is E { out.push(v) } else { fail(c, "shape", "a number outside the type") }
    }
    i64 | null => {
      const v = int64(c)
      if v is E { out.push(v) } else { fail(c, "shape", "a number outside the type") }
    }
    f64 | null => {
      const v = float(c)
      if v is E { out.push(v) } else { fail(c, "shape", "a number outside the type") }
    }
    string | null => {
      const v = str(c)
      if v is E { out.push(v) } else { fail(c, "shape", "a string outside the type") }
    }
    (infer U) | null => {
      const v = read<U>(c)
      if v != null { out.push(v) }
    }
    _ => {
      const v = read<E>(c)
      if v != null { out.push(v) }
    }
  }
}

// A container at the cursor, or null after an error.
function read<T>(c: Cur): T | null {
  return match T {
    record => readRecord<T>(c)
    (infer E)[] => {
      const out: E[] = []
      if !open(c, 91) { return null }
      while more(c, 93) {
        pushOne<E>(c, out)
        if c.err != null {
          c.path.push(toString(out.length))
          return null
        }
      }
      out
    }
    {[infer K]: infer V} => {
      const out: {[K]: V} = Map()
      const one: V[] = []
      if !open(c, 123) { return null }
      while more(c, 125) {
        const k = str(c)
        if colon(c) { pushOne<V>(c, one) }
        if c.err != null {
          c.path.push(k)
          return null
        }
        const key = readKey<K>(c, k)
        if c.err != null { return null }
        out[key] = one[0]
        one.clear()
      }
      out
    }
    function => refuse "a function value cannot be read from JSON"
    _ => refuse "fromJson reads null, booleans, numbers, strings, lists, maps and records; a union other than `X | null` waits on the member walk, and a `new` type on its own module's codec"
  }
}

// A JSON object key is text; a map keyed by an integer reads it as serde_json does.
function readKey<K>(c: Cur, k: string): K {
  return match K {
    string => k
    i32 => {
      const n = parseI32(k)
      if n == null { fail(c, "shape", "a key that is not an i32") }
      n ?? 0
    }
    i64 => {
      const n = parseI64(k)
      if n == null { fail(c, "shape", "a key that is not an i64") }
      n ?? 0
    }
    _ => refuse "a JSON object key is a string, an i32 or an i64"
  }
}

function readRecord<T>(c: Cur): T | null {
  let out: T
  for field f: F in T {
    if null is F { out.[f] = null }
  }
  const start = c.i
  if !open(c, 123) { return null }
  while more(c, 125) {
    let hit = false
    for field f: F in T {
      if !hit && key(c, f.name) {
        hit = true
        if colon(c) {
          ws(c)
          if peek(c) == 110 {
            nul(c)
            if null is F { out.[f] = null } else { fail(c, "shape", "null where the field is not nullable") }
          } else {
            match F {
              null => fail(c, "shape", "a value where the field is null")
              boolean | null => {
                const v = bool(c)
                if v is F { out.[f] = v } else { fail(c, "shape", "a boolean outside the field's type") }
              }
              i32 | null => {
                const v = int32(c)
                if v is F { out.[f] = v } else { fail(c, "shape", "a number outside the field's type") }
              }
              i64 | null => {
                const v = int64(c)
                if v is F { out.[f] = v } else { fail(c, "shape", "a number outside the field's type") }
              }
              f64 | null => {
                const v = float(c)
                if v is F { out.[f] = v } else { fail(c, "shape", "a number outside the field's type") }
              }
              string | null => {
                const v = str(c)
                if v is F { out.[f] = v } else { fail(c, "shape", "a string outside the field's type") }
              }
              (infer U) | null => {
                const v = read<U>(c)
                if v != null { out.[f] = v }
              }
              _ => {
                const v = read<F>(c)
                if v != null { out.[f] = v }
              }
            }
          }
        }
        if c.err != null { c.path.push(f.name) }
      }
    }
    if !hit {
      skipKey(c)
      if colon(c) { skip(c) }
    }
    if c.err != null { return null }
  }
  const r = finish out
  if r == null {
    missing<T>(c, start)
    if c.err == null { fail(c, "shape", "missing key") }
  }
  return r
}

// Names the first non-nullable field the object at `start` lacks. It runs only on that error.
function missing<T>(c: Cur, start: i32) {
  for field f: F in T {
    if c.err == null && !(null is F) && !hasKey(c, start, f.name) {
      fail(c, "shape", "missing key")
      c.path.push(f.name)
    }
  }
}

// The path is pushed innermost first while the error unwinds, so it is reversed once here.
function withPath(e: JsonError, segs: string[]): JsonError {
  let p = ""
  let i = segs.length - 1
  while i >= 0 {
    p = p + "/" + segs[i]
    i = i - 1
  }
  const out: JsonError = { at: e.at, kind: e.kind, path: p, msg: e.msg }
  return out
}
```

How it reads:
- **One pass, any key order.** `readRecord` keeps the record under construction `out`
  ([statements.md §S2.3](../../spec/statements.md#s2-3)): one typed local per field, as serde's
  derive keeps one. Each key is matched against the field names, its value is decoded straight
  into its field, and `finish out` builds the record once at the end. A nested record is read by
  its own `readRecord` at its own position, so every byte is read once at every depth. Only an
  unknown key's value is skipped, and that skip is the only time its bytes are scanned.
- **No box per value.** A scalar is decoded where it is stored: into a field of `out`, or pushed
  onto a list. A container helper returns `T | null`, and a record, list or map with `null` is one
  nullable reference. Nothing travels as `T | JsonError`: the error lives in the cursor, and only
  `fromJson` returns the union. At `F = i32`, `v is F` holds for every value, so it is a
  constant and the field store is the whole arm (T9.11, value tests).
- **Literal types.** `v is F` at `F = "order"` is a run-time compare, and a string outside the
  literal is an error. No arm needs a value of `F` it does not have, so a literal type needs no
  special case.
- **Absent and repeated keys.** A nullable field starts as `null`, so an absent one reads as
  `null`. A repeated key keeps its last value, as `JSON.parse` does. `std:json` refuses a repeat
  today; a reader that refuses a repeat keeps a bit per field of its own. A missing key that is not
  nullable leaves `out` unfinished, `finish` returns `null`, and `missing` scans the object again
  to name the key, once per field it checks. That happens only on that error, and `readRecord`
  fails even if the scan finds nothing to name.
- **Errors and paths.** A failing helper leaves the cursor at the error, and each level returns as
  soon as `c.err` is set, pushing its own segment as it returns. The success path builds no path
  string.
- **The success is wrapped: `{ value: T } | JsonError`**
  ([std.md §STD2.4](../../spec/std.md#std2-4)). `JsonError` is a plain record, as every std
  error is. `{ value: T }` and `JsonError` share no field, so `r is JsonError` separates them at
  every `T`, including a `T` that is itself a `JsonError` or a record that fits it by width, and no
  instance is refused.

A nested record with a list, a map, a literal, a nullable field and an `i64`:

```vl
import { stdout } from "std:io"
import { JsonError, fromJson } from "std:json"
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
if r !is JsonError {
  const o = r.value
  stdout.writeLine(o.id) // prints 9007199254740993
  stdout.writeLine(o.lines[0].qty) // prints 2
  stdout.writeLine(o.tags["gift"] ?? "") // prints yes
  stdout.writeLine(o.note ?? "none") // prints none
}
const bad = fromJson<Order>("{\"id\": 1, \"kind\": \"order\", \"tags\": {}, \"extra\": 0}")
if bad is JsonError { stdout.writeLine(bad.kind + " " + bad.path) } // prints shape /lines
```

The `i64` keeps all its digits because it is read from its lexeme, never through `f64`. An absent
`note` reads as `null`, and a missing `lines` is an error with kind `"shape"` at its path. An
unknown key such as `extra` is skipped, as serde does by default; a strict decoder that refuses one
is a planned attribute.

## 2. `toJson<T>`

```vl
import { toString } from "std:fmt"

export function toJson<T>(x: T): string {
  return match T {
    null => "null"
    (infer U) | null => if x == null { "null" } else { toJson<U>(x) }
    boolean => if x { "true" } else { "false" }
    i32 | i64 | f64 => toString(x)
    string => quote(x)
    (infer E)[] => {
      let out = "["
      for v, i in x {
        if i > 0 { out = out + "," }
        out = out + toJson<E>(v)
      }
      out + "]"
    }
    {[infer K]: infer V} => {
      let out = "{"
      let n = 0
      for k, v in x {
        if n > 0 { out = out + "," }
        out = out + quote(writeKey<K>(k)) + ":" + toJson<V>(v)
        n = n + 1
      }
      out + "}"
    }
    Set<infer E> => {
      let out = "["
      let n = 0
      for v in x {
        if n > 0 { out = out + "," }
        out = out + toJson<E>(v)
        n = n + 1
      }
      out + "]"
    }
    record => {
      let out = "{"
      for field f: F in T {
        if f.index > 0 { out = out + "," }
        out = out + quote(f.name) + ":" + toJson<F>(x.[f])
      }
      out + "}"
    }
    function => refuse "a function value cannot be serialized"
    _ => refuse "toJson writes null, booleans, numbers, strings, lists, maps, sets and records; a union other than `X | null` waits on the member walk"
  }
}

function writeKey<K>(k: K): string {
  return match K {
    string => k
    i32 | i64 => toString(k)
    _ => refuse "a JSON object key must be a string or an integer"
  }
}
```

```vl
import { stdout } from "std:io"
import { toJson } from "std:json"
type P = { name: string, age: i32, email: string | null }
stdout.writeLine(toJson<P>({ name: "ana", age: 3, email: null })) // prints {"age":3,"email":null,"name":"ana"}
```

The std version would also return a `JsonError` for a non-finite `f64`. That is left out here.

## 3. `show<T>` as a std body

```vl
import { toString } from "std:fmt"

export function show<T>(x: T): string {
  return match T {
    null => "null"
    (infer U) | null => if x == null { "null" } else { show<U>(x) }
    string => x
    boolean | i32 | i64 | f64 => toString(x)
    (infer E)[] => {
      let out = "["
      for v, i in x {
        if i > 0 { out = out + ", " }
        out = out + show<E>(v)
      }
      out + "]"
    }
    record => {
      let out = "{ "
      for field f: F in T {
        if f.index > 0 { out = out + ", " }
        out = out + f.name + ": " + show<F>(x.[f])
      }
      out + " }"
    }
    _ => refuse "show renders null, booleans, numbers, strings, lists and records"
  }
}
```

```vl
import { stdout } from "std:io"
type Pt = { y: i32, x: i32, tag: string | null }
const p: Pt = { y: 2, x: 1, tag: null }
stdout.writeLine(show(p)) // prints { tag: null, x: 1, y: 2 }
```

`show` is what a template hole of a record would render.

Equality and hashing are not shape functions: `==` stays with `eq-plan`. An `eq<T>` written as a
walk would compare through the static view `T`, where `==` compares the concrete record
underneath ([records.md §T4.3](../../spec/records.md#t4-3)), so std exports none.

## 4. A user-written CSV row encoder

```vl
import { stdout } from "std:io"
import { toString } from "std:fmt"
import { replaceAll } from "std:str"

function cell<T>(x: T): string {
  return match T {
    string => {
      if x.indexOf(",") < 0 && x.indexOf("\"") < 0 { x } else { "\"" + replaceAll(x, "\"", "\"\"") + "\"" }
    }
    i32 | i64 | f64 => toString(x)
    boolean => if x { "true" } else { "false" }
    (infer U) | null => if x == null { "" } else { cell<U>(x) }
    _ => refuse "a CSV cell is a string, a number, a boolean or null"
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
stdout.writeLine(header<Sale>())
for s in sales { stdout.writeLine(row(s)) }
// prints note,price,region,units
// prints ,2.5,north,3
// prints rush,10,"south, east",1
```

## 5. A recursive type

```vl
import { stdout } from "std:io"
import { JsonError, fromJson, toJson } from "std:json"
type Tree = { label: string, kids: Tree[] }
const t: Tree = { label: "a", kids: [{ label: "b", kids: [] }] }
const s = toJson<Tree>(t)
stdout.writeLine(s) // prints {"kids":[{"kids":[],"label":"b"}],"label":"a"}
const back = fromJson<Tree>(s)
if back !is JsonError { stdout.writeLine(back.value.kids[0].label) } // prints b
```

`toJson<Tree>` walks `kids`, a part of `Tree`, and calls `toJson<Tree[]>`, whose list arm calls
`toJson<Tree>`. The discharge at the check memoizes that vector, and `inst` keys it once, so the
instance recurses as the type does. The result annotation is what lets that call be checked
before the instance's own arms are discharged.

## 6. A type match outside a walk: one body, a path per type

A union bound states every type the body is written for, so the match is checked once and a
caller's own bounded type parameter may be passed on.

```vl
import { stdout } from "std:io"
function sum<T: i32 | f64>(xs: T[]): T {
  return match T {
    i32 => {
      let s = 0
      for x in xs { s = s + x }
      s
    }
    f64 => {
      let s = 0.0
      for x in xs { s = s + x }
      s
    }
  }
}
function mean<T: i32 | f64>(xs: T[]): f64 { return (sum(xs) as f64) / (xs.length as f64) }
stdout.writeLine(sum([1, 2, 3])) // prints 6
stdout.writeLine(mean([1.0, 2.0])) // prints 1.5
```

Without a bound, a fast path for one type and a general path for the rest is a match with `_`:

```vl
import { stdout } from "std:io"
function describe<T>(xs: T[]): string {
  return match T {
    i32 => {
      let s = 0
      for x in xs { s = s + x }
      "sum " + toString(s)
    }
    _ => "count " + toString(xs.length)
  }
}
stdout.writeLine(describe([1, 2, 3])) // prints sum 6
stdout.writeLine(describe(["a", "b"])) // prints count 2
```

In the `i32` arm, `s + x` types through the bound `T ≤ i32`. Under `_`, `T` has no bound, so the
general path uses only what every list has.

`if T is X` specializes without listing every type: a counter whose code differs per instance, a
dense list when `T` is `i32` and a map otherwise. Its storage does not differ: `Counts<T>` holds
both fields at every instance, since no type is computed from `T` (Q25).

```vl
import { stdout } from "std:io"
type Counts<T> = { dense: i32[], sparse: {[T]: i32} }

function counts<T>(xs: T[]): Counts<T> {
  const out: Counts<T> = { dense: [], sparse: Map() }
  if T is i32 {
    for x in xs {
      while out.dense.length <= x { out.dense.push(0) }
      out.dense[x] = out.dense[x] + 1
    }
  } else {
    for x in xs { out.sparse[x] = (out.sparse[x] ?? 0) + 1 }
  }
  return out
}
stdout.writeLine(counts([2, 0, 2]).dense[2]) // prints 2
stdout.writeLine(counts(["a", "b", "a"]).sparse["a"] ?? 0) // prints 2
```

At `counts⟨i32⟩` the `else` branch is dead, so the map is built but never written. At
`counts⟨string⟩` the dense branch is dead. Each instance carries only its own loop.

Type matches and type tests are allowed in any generic function, not only around a walk. A function that has one
on its own type parameter is a shape function. With a bound it keeps T9.7 and is checked once.
Without a bound it is the per-call regime, and a generic that passes its own type parameter to it
is a shape function too.

## 7. What an author gets wrong

**An operator on a walk name.** A field's type has no bound inside the walk, so the walk cannot add
it. It is refused at the declaration:

```vl
function total<T>(x: T): i32 {
  let n = 0
  for field f: F in T { n = n + x.[f] }
  return n
}
```

```
[ERROR]: `F` is a walk name with no bound: match `F` first
  at a.vl:3:33
```

Matching `F` inline decides what each field adds, per field, and a field that is not a number
refuses the call that reaches it:

```vl
import { stdout } from "std:io"
function total<T>(x: T): i32 {
  let n = 0
  for field f: F in T {
    n = n + match F {
      i32 => x.[f]
      _ => refuse "total adds i32 fields"
    }
  }
  return n
}
stdout.writeLine(total({ a: 1, b: 2 })) // prints 3
stdout.writeLine(total({ a: 1, s: "x" }))
```

```
[ERROR]: total adds i32 fields (the body of `total`; T = {a: i32, s: string}; at field `s`)
  at a.vl:12:7
```

**No arm fits.** A type the library does not handle meets its `_ => refuse`, and the refusal names
the call chain:

```vl
import { toJson } from "std:json"
type Shape = { kind: "circle", r: f64 } | { kind: "square", side: f64 }
const s: Shape = { kind: "circle", r: 1.0 }
print(toJson(s))
```

```
[ERROR]: toJson writes null, booleans, numbers, strings, lists, maps, sets and records; a union other than `X | null` waits on the member walk (the body of `toJson`; T = Shape)
  at a.vl:4:7
```

**A function-typed field.** A walk that reads it is refused before any arm is chosen, because a
function value is not delivered per field yet. A walk over the names alone, such as a CSV header,
is not refused:

```vl
import { stdout } from "std:io"
import { toJson } from "std:json"
type Job = { name: string, run: () => i32 }
stdout.writeLine(toJson<Job>({ name: "a", run: () => 1 }))
```

```
[ERROR]: `x.[f]` at field `run` reads a function value, which a walk does not carry yet (the body of `toJson`; T = Job)
  at a.vl:3:7
```

Without a `_` arm, an unbounded match is refused at its declaration, since the set of primitive
types and kinds can grow:

```
[ERROR]: `toJson`'s match is over an unbounded `T`, so it ends with `_`
```

**A `new` type** is not seen through, so a branded field meets the same refusal. The brand's
owner converts at the call with `as`:

```vl
import { toJson } from "std:json"
type UserId = new i64
type User = { id: UserId, name: string }
const u: User = { id: 7 as UserId, name: "a" }
print(toJson(u))
print(toJson({ id: u.id as i64, name: u.name })) // prints {"id":7,"name":"a"}
```

```
[ERROR]: toJson writes null, booleans, numbers, strings, lists, maps, sets and records; a union other than `X | null` waits on the member walk (the body of `toJson`; T = UserId; reached from toJson<User> at field `id`)
  at a.vl:5:7
```

**A generic function that passes its own type parameter to a shape function** is a shape function
itself, so it is written with no marker, and an error in it is reported along the chain of calls
from the outermost call:

```vl
import { stdout } from "std:io"
import { toJson } from "std:json"
function save<U>(x: U): string { return "data=" + toJson(x) }
stdout.writeLine(save({ n: 1 })) // prints data={"n":1}
stdout.writeLine(save((x: i32) => x))
```

```
[ERROR]: toJson writes null, booleans, numbers, strings, lists, maps, sets and records; a union other than `X | null` waits on the member walk (the body of `toJson`; T = (x: i32) => i32; reached from save<(x: i32) => i32>)
  at a.vl:4:7
```

That is the cost the transitive rule pays, the same one C++ templates and Zig's `anytype` pay: the
error is at an instance, not at `save`'s declaration.

**A bounded match that misses a member:**

```vl
function half<T: i32 | f64>(x: T): T {
  return match T {
    i32 => x / 2
  }
}
```

```
[ERROR]: `half`'s match has no arm for `f64`, a member of its bound
```

**A missing result annotation:**

```vl
function first<T>(x: T) {
  return match T {
    string => 1
    _ => 0
  }
}
```

```
[ERROR]: `first` matches on its type parameter and returns a value, so its result is annotated: write `): <type>`
```

**`infer` in a signature or an alias:**

```vl
function elem<T>(xs: (infer E)[]): E { return xs[0] }
type Elems = (infer E)[]
```

```
[ERROR]: `infer` binds only in a type match's pattern
```

**Writing through `x.[f]`:**

```vl
function clear<T>(x: T): T {
  for field f: F in T { x.[f] = zero<F>() }
  return x
}
```

```
[ERROR]: `x.[f]` on a value only reads; assign the fields of a record under construction (`let r: T`), or build a `T` with `{ for field f: F in T: … }`
```

**`x.[f]` outside a walk:**

```vl
function get(x: { a: i32 }, k: string): i32 { return x.[k] }
```

```
[ERROR]: `x.[e]` reads a field only through a field walk's variable
```

**A type test outside an `if` condition:**

```vl
function isText<T>(x: T): boolean { return T is string }
```

```
[ERROR]: `T is X` is allowed only as the condition of an `if` or `else if`
```

## 8. What a call compiles to

A call is an `inst` instance at its key. An untaken arm is dead there, and a walk body is built once
per field. The blocks below write out what one instance computes; `name⟨T⟩` stands for the
instance, which has no name a program can write.

`row⟨Sale⟩`: the walk body is built once per field, in byte order, with `f.index` and `f.name` as
constants and `r.[f]` as a static field read.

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

The constant tests fold in the IR.

`cell⟨string | null⟩`: `string` does not fit, since `null` is not a string; `(infer U) | null`
fits with `U = string`, and every other arm is dead.

```vl
function cell⟨string | null⟩(x: string | null): string {
  return if x == null { "" } else { cell⟨string⟩(x) }
}
```

`readRecord⟨{ id: i32, name: string }⟩`: the key dispatch is a chain of byte compares against the
field names. At `F = i32`, `null is F` is false and `v is F` holds for every value, so each field's
code is one decode and one store. The record under construction is two locals and two assigned
bits, and `finish` tests the bits and builds the record once.

```vl
function readRecord⟨{ id: i32, name: string }⟩(c: Cur): { id: i32, name: string } | null {
  let out: { id: i32, name: string }
  const start = c.i
  if !open(c, 123) { return null }
  while more(c, 125) {
    let hit = false
    if !hit && key(c, "id") {
      hit = true
      if colon(c) {
        ws(c)
        if peek(c) == 110 {
          nul(c)
          fail(c, "shape", "null where the field is not nullable")
        } else {
          out.id = int32(c)
        }
      }
      if c.err != null { c.path.push("id") }
    }
    if !hit && key(c, "name") {
      hit = true
      if colon(c) {
        ws(c)
        if peek(c) == 110 {
          nul(c)
          fail(c, "shape", "null where the field is not nullable")
        } else {
          out.name = str(c)
        }
      }
      if c.err != null { c.path.push("name") }
    }
    if !hit {
      skipKey(c)
      if colon(c) { skip(c) }
    }
    if c.err != null { return null }
  }
  const r = finish out
  if r == null {
    missing⟨{ id: i32, name: string }⟩(c, start)
    if c.err == null { fail(c, "shape", "missing key") }
  }
  return r
}
```

This is the shape of `scripts/perf/typed-decode/onepass.vl`, with the record's fields as locals
where the prototype writes into a record it allocated first. The slice's acceptance measures the
decoder `std:json` writes from §1, not that prototype.

## 9. A binary codec

`toBytes<T>` and `fromBytes<T>` write and read a compact binary form: fixed-width little-endian
numbers, length-prefixed strings, lists and maps, a tag byte for a nullable, and records field by
field in the walk's order. The writer appends to a growable `Out` and the reader advances a `Cur`.
Their helpers (`u8`, `i32`, `i64`, `f64`, `bytes`, and the matching readers) are ordinary VL over
a `std:buffer` `Buffer`, and are not shown.

```vl
export function toBytes<T>(o: Out, x: T) {
  match T {
    boolean => putU8(o, if x { 1 } else { 0 })
    i32 => putI32(o, x)
    i64 => putI64(o, x)
    f64 => putF64(o, x)
    string => {
      putI32(o, x.length)
      putBytes(o, x)
    }
    (infer U) | null => {
      if x == null { putU8(o, 0) } else {
        putU8(o, 1)
        toBytes<U>(o, x)
      }
    }
    (infer E)[] => {
      putI32(o, x.length)
      for v in x { toBytes<E>(o, v) }
    }
    {[infer K]: infer V} => {
      putI32(o, x.length)
      for k, v in x {
        toBytes<K>(o, k)
        toBytes<V>(o, v)
      }
    }
    record => {
      for field f: F in T { toBytes<F>(o, x.[f]) }
    }
    _ => refuse "toBytes writes booleans, i32, i64, f64, strings, nullables, lists, maps and records"
  }
}

export function fromBytes<T>(c: Cur): T | BytesError {
  return match T {
    boolean => (getU8(c) as i32) != 0
    i32 => getI32(c)
    i64 => getI64(c)
    f64 => getF64(c)
    string => {
      const s = getString(c, getI32(c) as i32) as string
      if s is T { s } else { bytesErr(c, "a string outside the field's literal type") }
    }
    (infer U) | null => if (getU8(c) as i32) == 0 { null } else { fromBytes<U>(c) }
    (infer E)[] => {
      const n = getI32(c) as i32
      const out: E[] = []
      while out.length < n { out.push(fromBytes<E>(c) as E) }
      out
    }
    {[infer K]: infer V} => {
      const n = getI32(c) as i32
      const out: {[K]: V} = Map()
      let i = 0
      while i < n {
        const k = fromBytes<K>(c) as K
        out[k] = fromBytes<V>(c) as V
        i = i + 1
      }
      out
    }
    record => { for field f: F in T: fromBytes<F>(c) as F }
    _ => refuse "fromBytes reads booleans, i32, i64, f64, strings, nullables, lists, maps and records"
  }
}
```

```vl
import { stdout } from "std:io"
type Point = { y: f64, x: f64, label: string | null }
const o = newOut()
toBytes<Point[]>(o, [{ y: 2.0, x: 1.0, label: "a" }, { y: 4.0, x: 3.0, label: null }])
const back = fromBytes<Point[]>(cursor(o))
if back is Point[] { stdout.writeLine(back[1].x) } // prints 3
```

The record arm is one record walk. Its fields are read in the walk's order (T9.12), the same order
`toBytes` wrote them in, so the decoder streams with no field table and no second pass. A `Point`
is written as `label`, then `x`, then `y`.

What this layout fixes, and what it waits on:
- **The layout follows field names.** Fields are in ascending byte order of their names, so renaming
  a field, or adding one that sorts earlier, changes the wire format of every record after it.
  Stable field ids, the protobuf and bincode answer, belong to the planned field attributes
  (`f.attr("id")` read as a literal beside `f.name`).
- **Tagged unions wait on the member walk.** A union of records, such as
  `{ kind: "circle", r: f64 } | { kind: "square", side: f64 }`, fits no arm today and meets the
  `refuse`. The planned member walk would write a member index as the tag byte and then the member,
  and read the tag to pick the member to decode. That index comes from the order the walk visits a
  union's members in, which is the open question the member walk waits on, since a tag written by
  one program must be read by another.
