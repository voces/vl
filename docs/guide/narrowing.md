# Flow narrowing

A test such as `x != null` or `x is T` gives `x` a narrower type in the code that runs only when
the test held, and in the code that runs only when it failed. This is how you use a value of a
union or nullable type. The precise rules are in the spec chapter
[Narrowing](../spec/narrowing.md).

```vl
import { stdout } from "std:io"
function len(s: string | null): i32 {
  if s == null { return 0 }
  return s.length // s is a string here
}
stdout.writeLine(len("abc")) // prints 3
```

## What can be narrowed

A narrowing is a fact about a **place**. A place is a name (`x`), a field path built on one
(`o.v`, `a.b.c`), or a list element at a literal index (`xs[0]`):

```vl
import { stdout } from "std:io"
type O = { v: i32 | null }
function f(o: O): i32 {
  if o.v != null { return o.v + 1 }
  return 0
}
stdout.writeLine(f({ v: 4 })) // prints 5
```

An element at a computed index, `xs[i]`, is not a place, so a test on it narrows nothing. Copy
it into a `const` and test that:

```vl
function f(xs: (i32 | null)[], i: i32): i32 {
  if xs[i] != null { return xs[i] + 1 } // refused: operator '+' is not defined for i32 | null and i32
  return 0
}
```

```vl
import { stdout } from "std:io"
function f(xs: (i32 | null)[], i: i32): i32 {
  const x = xs[i]
  if x != null { return x + 1 }
  return 0
}
stdout.writeLine(f([null, 2], 1)) // prints 3
```

## Tests that narrow

**`x != null` and `x == null`** remove or keep `null`.

**`x is T`** narrows `x` to the members of its type that fit `T`, and to the members left over
where it fails. `x !is T` is the same test reversed:

```vl
import { stdout } from "std:io"
function f(x: i32 | string): i32 {
  if x !is i32 { return x.length }
  return x + 1
}
stdout.writeLine(f("abc")) // prints 3
stdout.writeLine(f(4)) // prints 5
```

**A compare with a literal**, `k == "a"`, narrows a literal union exactly as `k is "a"` does:

```vl
import { stdout } from "std:io"
type K = "a" | "b" | "c"
function f(k: K): string {
  if k == "a" { return "A" }
  const j: "b" | "c" = k
  return j
}
stdout.writeLine(f("c")) // prints c
```

**A compare of a literal field**, `c.kind == "m"`, narrows a union of records to the members
whose field can hold that literal ([Unions](unions.md#a-discriminant-field)):

```vl
import { stdout } from "std:io"
type M = { kind: "m", x: i32 }
type Q = { kind: "q" }
function f(c: M | Q): i32 {
  if c.kind == "m" { return c.x }
  return 0
}
stdout.writeLine(f({ kind: "m", x: 6 })) // prints 6
```

**`&&`, `||` and `!`** combine tests. The right side of `a && b` is checked with `a`'s facts,
so it can read what `a` proved:

```vl
import { stdout } from "std:io"
type P = { y: i32 | null }
function f(x: P | null): i32 {
  if x != null && x.y != null && x.y > 0 { return x.y }
  return 0
}
stdout.writeLine(f({ y: 4 })) // prints 4
```

After `if a == null || b == null { return }`, both are non-null:

```vl
import { stdout } from "std:io"
function f(a: i32 | null, b: i32 | null): i32 {
  if a == null || b == null { return 0 }
  return a + b
}
stdout.writeLine(f(2, 3)) // prints 5
```

**`x?.y is T`** narrows `x` to non-null and `x.y` to `T`:

```vl
import { stdout } from "std:io"
type I = { y: i32 | string }
function f(x: I | null): i32 {
  if x?.y is i32 { return x.y + 1 }
  return 0
}
stdout.writeLine(f({ y: 4 })) // prints 5
```

**`y is T` in a generic function** tests against the type `T` stands for at that call:

```vl
import { stdout } from "std:io"
function pick<T>(x: T, y: T | null): T {
  if y is T { return y }
  return x
}
stdout.writeLine(pick(1, null)) // prints 1
stdout.writeLine(pick(1, 5)) // prints 5
```

**`k.length > 0`** (also `!= 0`, `>= 1` and `0 < k.length`) makes the first `k.pop()` inside
the branch or loop return the element type rather than `T | null`. A second pop, or any call
that may change `k`, ends that fact:

```vl
import { stdout } from "std:io"
function sum(k: i32[]): i32 {
  let t = 0
  while k.length > 0 { t += k.pop() }
  return t
}
stdout.writeLine(sum([1, 2, 3])) // prints 6
```

A `match` narrows its subject in each arm the same way.

## Where a fact holds

A test's facts hold in the branch that runs when it held, and the reversed facts in the `else`.
An `else if` starts from the facts of the tests before it failing.

When a branch always leaves, by `return`, `break`, `continue` or a call that never returns, the
other branch's facts hold after the `if`, to the end of the block. Successive guards add up:

```vl
import { stdout } from "std:io"
type A = { kind: "a", n: i32 }
type B = { kind: "b", s: string }
type C = { kind: "c", z: i32 }
function f(u: A | B | C): i32 {
  if u is A { return u.n }
  if u is B { return u.s.length }
  return u.z // only C is left
}
stdout.writeLine(f({ kind: "c", z: 9 })) // prints 9
```

```vl
import { stdout } from "std:io"
const xs: (i32 | null)[] = [1, null, 3]
let t = 0
for x in xs {
  if x == null { continue }
  t += x
}
stdout.writeLine(t) // prints 4
```

A `while` condition's facts hold in its body, and are tested again before every iteration:

```vl
import { stdout } from "std:io"
let y: i64 | boolean = 3
while y is i64 {
  stdout.writeLine(y + 1)
  y = true
}
stdout.writeLine(y)
// prints 4, true
```

A chain of `if` and `else if` that leaves the tested place no member has no path past its end,
so it needs no final `else`. Writing the last test out, rather than a bare `else`, means that
adding a member to the union later makes the chain fail to compile instead of silently taking
the new member:

```vl
import { stdout } from "std:io"
type A = { kind: "a", n: i32 }
type B = { kind: "b" }
function f(u: A | B): i32 { return if u is A { u.n } else if u is B { 0 } }
stdout.writeLine(f({ kind: "a", n: 3 })) // prints 3
```

## Calls that never return

A function whose declared result is `never` never returns: every path ends in a call such as
`std:panic`'s `panic("reason")`, `std:process`'s `exit(code)`, or another `never` function. A
call to it ends its path, exactly as `return` does:

```vl
import { stdout } from "std:io"
import { panic } from "std:panic"

function fail(msg: string): never { panic(msg) }

function half(x: i32 | null): i32 {
  if x == null { fail("no value") }
  return x / 2 // x is i32 here
}

stdout.writeLine(half(8)) // prints 4
const n = if half(2) > 0 { 10 } else { fail("negative") } // n is i32
stdout.writeLine(n) // prints 10
```

- `never` is written only as a result type. A parameter, field or binding of type `never` is
  refused, since no value has that type.
- A `: never` function that can fall off its end or `return` is refused: "`fail` is declared
  `never` but can return".
- `never` is never inferred. A function with no annotation whose body only traps has result
  `void`, and a call to it does not end a path. The annotation is the contract.
- A call to a `never` function cannot initialise an un-annotated binding, a field or a list
  element. Call it as a statement.

A `while true` that no `break` leaves also ends its path.

## Writes

A narrowing changes what a place **reads as**, never what it **accepts**. A write is checked
against the declared type, and then the place reads as the type of the value written:

```vl
import { stdout } from "std:io"
let x: i64 | boolean = 3
if x is i64 {
  stdout.writeLine(x + 1) // reads as i64
  x = true // checked against i64 | boolean
  stdout.writeLine(x) // reads as boolean
}
// prints 4, true
```

A write the declared type does not admit is refused, and the message names the declared type:

```vl
let x: i64 | boolean = 3
if x is i64 {
  x = "s" // refused: `x`: expected i64 | boolean, got "s"
}
```

After an `if`, a place reads as the union of what each path left it at. A path that always
leaves adds nothing, and an `if` with no `else` has a path that skips the branch:

```vl
import { stdout } from "std:io"
function f(s: string | null): i32 {
  let t = s
  if t == null { t = "fresh" }
  return t.length // both paths left a string
}
stdout.writeLine(f(null)) // prints 5
```

```vl
function f(c: boolean): boolean {
  let x: i64 | boolean = 3
  if x is i64 {
    if c { x = true }
    return x // refused: return: expected boolean, got i64 | boolean
  }
  return false
}
```

## What ends a fact

**A call that may write the place.** If a function that assigns the place may run during a
call, the fact ends at that call, and the code after it reads the place at its declared type.
Test it again after the call:

```vl
import { stdout } from "std:io"
let v: f64 | boolean = 1.5
const k = () => {
  return v = true
}
if v is f64 {
  k()
  stdout.writeLine(v * 2.0) // refused: 'v' is no longer narrowed to f64: the call to 'k' on line 6 may reassign it
}
```

```vl
import { stdout } from "std:io"
let v: f64 | boolean = 1.5
const k = () => {
  return v = true
}
if v is f64 {
  k()
  if v is f64 { stdout.writeLine(v) } else { stdout.writeLine("flipped") }
}
// prints flipped
```

A call that cannot reach such a function, such as `xs.map((x) => x + 1)`, keeps the fact.

**A write in a loop.** Inside a loop, a fact from outside the loop is refused at its reads if a
write in the loop may falsify it, since the read runs again after the write. Test inside the
loop instead:

```vl
function f(x: i32 | null): i32 {
  let v = x
  if v != null {
    let t = 0
    for i in 0 until 2 {
      t += v // refused: 'v' is no longer narrowed to i32
      v = null
    }
    return t
  }
  return 0
}
```

**A closure that escapes.** A closure keeps the facts it captured while it is called locally by
name. One that is returned, stored or passed on loses its facts about field paths, and about
any name assigned anywhere:

```vl
import { stdout } from "std:io"
type O = { v: i32 | null }
function f(o: O): i32 {
  if o.v != null {
    const g = () => o.v + 1
    return g()
  }
  return 0
}
stdout.writeLine(f({ v: 1 })) // prints 2
```

```vl
type O = { v: i32 | null }
function f(o: O): () => i32 {
  if o.v != null {
    return (): i32 => o.v + 1 // refused: 'o.v' is not narrowed inside the function
  }
  return (): i32 => 0
}
```

## A narrowed record is read, not delivered

A record, list or map narrowed by `is` to a narrower type is read at that type, but it is not
passed, stored or returned as it. The value is shared, and another holder of the declared type
could later write a value the narrowed type does not allow. Copy it instead:

```vl
import { stdout } from "std:io"
type A = { x: i32 }
type B = { x: 1 | 2 }
const keep: B[] = []
function stash(a: A) {
  if a is B { keep.push({ x: a.x }) } // a copy, not `a` itself
}
stash({ x: 2 })
stash({ x: 7 })
stdout.writeLine(keep.length) // prints 1
```
