# Objects and braces

A `{` opens one of two things: an **object literal** (`{ name: value, … }`) or a **block**
(`{ statement … }`). Which one depends on where it stands and what follows it.

## Object literals

```vl
import { stdout } from "std:io"
type Point = { x: i32, y: i32 }
const p: Point = { x: 1, y: 2 }
const q = { x: 3, y: 4 } // an anonymous record type, inferred
const x = 5
const s = { x, y: 0 } // `x` is short for `x: x`
stdout.writeLine(p.x + q.y + s.x) // prints 10
```

A field whose type admits `null` may be left out of a literal; it holds `null`:

```vl
import { stdout } from "std:io"
type Opt = { id: i32, label: string | null }
const o: Opt = { id: 1 }
stdout.writeLine(o.label ?? "none") // prints none
```

## Object or block?

- After a function signature, `{` always starts a block: the function's body.
- In an `if` or `else` branch, a `match` arm, or after a lambda's `=>`, `{` starts an object
  literal when a valid field list follows (`{ x: 1 }`, `{ x }`, `{ x, y: 2 }`), and a block
  otherwise.
- A label is always written `@name`, so `{ name: … }` is never a label
  ([Loops](loops.md#labels)).

```vl
import { stdout } from "std:io"
const flip = true
const p = if flip { x: 1, y: 0 } else { x: 0, y: 1 } // two objects
const n = 2
const m = if flip { n } else { 0 } // two blocks: `{ n }` has no `:`, so it is a block here
const mk = (v: i32) => { v } // after `=>`, `{ v }` is the object { v: v }
stdout.writeLine(p.x + m + mk(3).v) // prints 6
```

To return an object from a function with a block body, write `return { … }`. A block body
returns a value only through `return`.

## `{}` is the literal with every field left out

So `{}` is a value of any record whose fields all admit `null`, wherever that record is the
expected type: a binding, an argument, a return, a field, a list element, or the fallback of
`??`.

```vl
type Cfg = { verbose: boolean | null, out: string | null }
function run(c: Cfg) {}
function withDefaults(f: () => Cfg) {}
const loaded: Cfg | null = null
const c: Cfg = {} // both fields null
run({})
function defaults(): Cfg { return {} }
const cfg = loaded ?? {} // `loaded: Cfg | null`
withDefaults(() => ({})) // a callback declared `() => Cfg`
```

Into a union, `{}` is the first member, in declaration order, whose fields all admit `null`:
with `type Plain = { b: i32 }`, `const u: Plain | Cfg = {}` is a `Cfg`.

It is refused when the record has a field that may not be left out, and the message names it:

```vl
type P = { a: i32, b: string | null }
const x: P = {} // refused: `{}` leaves out `a`, a required field of P; only a field whose type admits `null` may be omitted
```

It is also refused when nothing says which record it is:

```vl
const o = {} // refused: `{}` has no record type here to complete — give its destination a record type whose fields admit `null`, or write its fields
```

`{}` is never a map or a set. An empty map is `Map()` and an empty set is `Set()`. A map's
type is spelled `Map<K, V>` or `{[K]: V}`, which are the same type. A set's type is `Set<T>`,
which is not a map, so a `Set()` does not fit `{[T]: boolean}`. A constructor can name its own
types: `Map<string, i32>()` is an empty map that needs no annotation.
[Lists, maps and sets](collections.md) has the details.

## There is no empty nested block

A `{}` standing on its own as a statement does nothing, so it is refused:

```vl
const ready = true
if ready {
  {} // refused: an empty block does nothing; remove it
}
```

Where a value is expected, as the last line of an `if` branch, the message says so (`a {} here
is an empty block; to produce an empty record write ({})`). Write `({})` there to mean the
literal:

```vl
import { stdout } from "std:io"
type Cfg = { verbose: boolean | null, out: string | null }
function pick(k: i32): Cfg | null { return if k == 0 { ({}) } else { null } }
stdout.writeLine(pick(0) != null) // prints true
```

The empty **body** of a construct is fine, and is how you write "do nothing":

```vl
function retry() {}
function poll(): boolean { return false }
function each(xs: i32[], f: (i32) => void) {}
function demo(ready: boolean, xs: i32[], n: i32) {
  if ready {} else { retry() }
  while poll() {}
  for _x in xs {}
  function noop() {}
  each(xs, (_x) => {}) // an empty-bodied lambda, not an empty object
  match n {
    0 => {}
    _ => {}
  }
}
```

A lambda that returns an empty record wraps it in parentheses: `() => ({})`.
