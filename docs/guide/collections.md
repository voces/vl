# Lists, maps and sets

VL has three collections. A list is an ordered sequence you can grow and index. A map
stores a value for each key. A set holds each value at most once.

| you want | the type | a value |
| --- | --- | --- |
| a list | `T[]`, such as `string[]` or `i32[][]` | `["a", "b"]`, `[]` |
| a list of bytes | `u8[]` | `zeroBytes(n)` from `std:bytes`, `readFile` from `std:fs` |
| a map | `Map<K, V>` | `Map()` |
| a set | `Set<T>` | `Set()` |

What each operation costs is on [the cost page](costs.md).

## Lists

```vl
const xs = [3, 1, 2]
xs.push(4)
print(xs.length) // prints 4
print(xs[0]) // prints 3
```

Reading or writing past the end traps. `xs.pop()` removes the last element and `xs.clear()`
empties the list.

`a + b` builds a new list. `map`, `filter` and `slice` also build a new list:

```vl
const xs = [1, 2, 3]
const doubled = xs.map((x) => x * 2)
print(doubled[2]) // prints 6
print((xs + [4]).length) // prints 4
```

An empty `[]` takes its element type from how you use it.

## Maps

`Map<K, V>` is a map's type. A key can be any type `==` compares by
value, such as a string, a number, a record or a list ([spec T7.3](../spec/records.md#t7-3)).

```vl
const ages = Map()
ages["ada"] = 36
ages["alan"] = 41
print(ages.length) // prints 2
print(ages["ada"] ?? 0) // prints 36
print(ages.has("grace")) // prints false
```

Reading a key gives `V | null`, because the key may be missing; `??` supplies a default.

`Map()` takes its key and value types from its first use. A later use of another type is
refused, and the error names the spelling that holds both:

```vl
const m = Map()
m["a"] = 1
m["b"] = "x" // refused: expected i32, got "x"; … first use
```

Write the types yourself when a value can be one of several types, `null` included:
`Map<string, i32 | null>()`.

A map is an ordinary field type:

```vl
type Interner = { names: string[], index: Map<string, i32> }
const it: Interner = { names: [], index: Map() }
it.index.set("main", 0)
print(it.index["main"] ?? -1) // prints 0
```

## Sets

A `Set<T>` has `add`, `has`, `delete`, `clear()` and `length`, and `for x in s` walks it.
It has no index. A set is not a list or a map, so it does not flow into either.

```vl
const seen = Set()
seen.add("a")
seen.add("a")
seen.add("b")
print(seen.length) // prints 2
print(seen.has("b")) // prints true
```

## Finding an object, not equal content

A `Map` and a `Set` compare keys with `==`, so two records with the same content are one key.
`IdentityMap<K, V>` and `IdentitySet<T>` compare them with `===`: each object is a key of its own,
and it stays the same key when its fields change.

```vl
type Unit = { hp: i32 }
const a: Unit = { hp: 5 }
const b: Unit = { hp: 5 }
const hit = IdentitySet<Unit>()
hit.add(a)
a.hp = 3
print(hit.has(a)) // prints true
print(hit.has(b)) // prints false
```

A lookup of a record takes the same time in a map of any size. Keys that are lists, maps, sets,
functions or `flat` records work too, but each lookup goes through all entries.

## `.length` is the one size

A list, a map, a set and a string all answer `.length`. Spellings from other languages are
refused with the VL name in the message:

| you wrote | use |
| --- | --- |
| `xs.size`, `xs.count` | `xs.length` |
| `len(xs)` | `xs.length` |
| `xs.contains(x)` | `xs.includes(x)` |
| `"a" in m` | `m.has("a")` |
| `Array<i32>` | `i32[]` |
| `Record<string, i32>` | `Map<string, i32>` |

These names are still yours to use. A field called `size` or a function called `len` works,
and the hint appears only when nothing in scope has the name.

## Walking a collection

Reach for the element first. It needs no bound and cannot run off the end:

```vl
const xs = [10, 20]
for x in xs { print(x) } // prints 10, 20 (one per line)
for x, i in xs { print(i) } // prints 0, 1 (one per line)
const m = Map()
m["a"] = 1
for k, v in m { print("\{k}=\{v}") } // prints a=1
```

The list form gives the value first and the index second. A map walks its keys in the order
they were inserted.

When you need numbers rather than elements, `until` stops before its bound and `to` includes
it:

```vl
for i in 0 until 3 { print(i) } // prints 0, 1, 2 (one per line)
for d in 1 to 3 { print(d) } // prints 1, 2, 3 (one per line)
```

So `for i in 0 until xs.length` visits every index. `0 to xs.length` would read one past the
end, and the compiler warns about that shape. [Loops](loops.md) covers labels and loop values.

A walk checks the list's length on every step, so an element pushed during the walk is
visited, and a `pop` ends the walk early.

## Strings and characters

A string holds UTF-8 text. `s[i]` and `.length` count its bytes, and `for c in s` walks its
characters. Either way a character is a number, its code, written in single quotes as `'n'`.
Comparing one with `"n"` is an error.

```vl
import { codePoints, split } from "std:str"

const s = "né&3"
print(s.length) // prints 5
print(s[0] == 'n') // prints true
for c in s {
  if c > 127 { print(fromCodePoint(c)) }
} // prints é
print("\{s[0]}") // prints 110
print(s.slice(0, 1)) // prints n
print(s.codePoints().length) // prints 4
print(s.split("")[1]) // prints é
```

`fromCodePoint(c)` turns a character into text, where `"\{c}"` writes its number. `s.slice(from, to)`
takes both ends, as byte positions.

A string can span lines, and `\{…}` works inside it, so a block of HTML needs no `\n`:

```vl
const name = "Dune"
const card = "<div>
  <b>\{name}</b>
</div>"
print(card.split("\n").length) // prints 3
```

## Read-only lists and maps

`readonly T[]` is a view of a list that cannot write to it. Passing a `T[]` where a
`readonly T[]` is wanted costs nothing; it is the same list. A view at a wider element type, as
below, still shows every write to the list, but making one costs O(n).

```vl
type Circle = { r: i32 }
type Shape = Circle | { s: i32 }
function total(xs: readonly Shape[]): i32 { return xs.length }
const circles: Circle[] = [{ r: 7 }]
print(total(circles)) // prints 1
```

* A view refuses `push`, `pop`, `clear` and `xs[i] = v`. `map`, `filter` and `slice` still
  work and return an ordinary list.
* A view is shallow. `xs[0].r = 2` is allowed, and every holder of the list sees it.
* A `readonly T[]` never converts back to `T[]`.

`readonly Map<K, V>` and `readonly Set<T>` are the same kind of view of a map or a set. They
refuse `m[k] = v`, `set`, `add`, `delete` and `clear`.

## A list or map does not widen on its own

An `i32[]` is not an `f64[]` or an `(i32 | null)[]`. Changing how elements are stored needs a
copy, and a hidden copy would stop sharing writes with the original. So you make the copy,
or build the list at the wider type from the start:

```vl
const counts: i32[] = [1, 2]
const scaled: f64[] = counts.map((x) => x as f64)
const wide: f64[] = [1, 2]
print(scaled[1] + wide[0]) // prints 3
```

The one exception is a read-only view, which is safe to widen because nothing writes through
it. That is why `total` above accepts a `Circle[]` for a `readonly Shape[]`.

Maps follow the same rule. A `Map<string, string>` is not a `Map<string, string | null>`, but
it can be read as one:

```vl
function filled(m: readonly Map<string, string | null>): i32 {
  let n = 0
  for v in m.values() {
    if v != null { n += 1 }
  }
  return n
}
const names = Map<string, string>()
names["a"] = "Ada"
print(filled(names)) // prints 1
```

A set can be read the same way. A `Set<string>` passed as a `readonly Set<string | null>` is the same set, and
`has(null)` on it is `false`.

An `i32` is stored differently from an `i32 | null`, so a map or set of one is not viewed as a map
or set of the other. Build it at the wider type instead. Viewing a map of `i32` as `f64`, as a list can be,
is not built yet.

## Spread and rest parameters

`...` before a list unpacks it:

| you write | what it does |
| --- | --- |
| `function f(a: i32, ...xs: i32[])` | the extra arguments are collected into `xs` |
| `f(1, ...ys)` | the elements of `ys` are passed as arguments |
| `[...a, 9, ...b]` | a new list: the elements of `a`, then `9`, then the elements of `b` |
| `xs.push(...ys)` | appends every element of `ys` |

```vl
function sum(...xs: i32[]): i32 {
  let t = 0
  for x in xs { t = t + x }
  return t
}
const ys = [2, 3]
print(sum(1, ...ys)) // prints 6
```

A rest parameter comes last, and there is at most one. A spread only ever fills a rest parameter:
VL has no tuple type, so a list's length is never known at the call. A spread always copies, but
only one level deep: the elements themselves are shared.

## Bytes

A `u8[]` stores one byte per element, and reading one gives a `u8`, from 0 to 255, which can be used
wherever an `i32` can. What you store must be shown to fit. Otherwise write `v as! u8`, which stops
the program where `v` is not a byte, or `v as% u8`, which keeps its low byte.

```vl
function store(b: u8[], v: i32): void { b.push(v as% u8) }
const b: u8[] = [1, 2]
store(b, 300)
print(b[2]) // prints 44
b.push(b[0] + b[1]) // refused: a `u8` holds 0 to 255: write `as! u8`
```

Arithmetic on bytes gives an `i32`, so the last line needs a cast too.
A list literal of numbers is an `i32[]`, so annotate it to get bytes, as above.
[Reading binary data](bytes.md) covers the reads `std:bytes` offers.
