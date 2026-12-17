# Unions

A union type `A | B` holds a value that is an `A` or a `B`. VL has no `enum` and no class
hierarchy, so unions do that work: a nullable value, a set of named constants and a tree of
node kinds are all unions. This guide shows how to write them and how to tell their members
apart. The precise rules are in the spec, [types.md §T3](../spec/types.md#t3).

## Testing a member with `is`

`x is T` is true when the value of `x` fits `T`. Inside the branch where it is true, `x` has
type `T`. After an `if` that returns, the rest of the function sees the remaining members.
`x !is T` is the negation. [Flow narrowing](narrowing.md) lists every test that narrows.

```vl
import { stdout } from "std:io"
function describe(x: i32 | string): string {
  if x is i32 { return "number \{x + 1}" }
  return "text of length \{x.length}"
}
stdout.writeLine(describe(41)) // prints number 42
stdout.writeLine(describe("hi")) // prints text of length 2
```

`null` is tested with `==`, and each test narrows what is left:

```vl
import { stdout } from "std:io"
function f(x: i32 | string | null): string {
  if x == null { return "none" }
  if x is string { return x }
  return "\{x * 2}"
}
stdout.writeLine(f(null)) // prints none
stdout.writeLine(f("s")) // prints s
stdout.writeLine(f(4)) // prints 8
```

`match` tests the members in turn, and each arm sees its own member:

```vl
import { stdout } from "std:io"
function f(x: i32 | string | null): string {
  return match x {
    null => "none"
    i32 => "int \{x + 1}"
    string => x
  }
}
stdout.writeLine(f(1)) // prints int 2
```

## A union is a set

Member order does not matter, and a member that another member contains adds nothing.
`string | "err"` is `string`.

```vl
import { stdout } from "std:io"
const a: i32 | string = "s"
const b: string | i32 = a
stdout.writeLine(b is string) // prints true
```

## Literal unions are enumerations

A string or integer literal is also a type with one value. A union of literals is VL's
enumeration, and `match` over it must cover every member. A value outside the set is refused
([Literal types are closed sets](soundness.md#literal-types-are-closed-sets)).

```vl
import { stdout } from "std:io"
type Dir = "north" | "south" | "east" | "west"
function turn(d: Dir): Dir {
  return match d {
    "north" => "east"
    "east" => "south"
    "south" => "west"
    "west" => "north"
  }
}
stdout.writeLine(turn("north")) // prints east
```

## Unions of records

Records are structural. A record type is its fields, not its name. A union of records with
different field names is told apart by those names, and `match` can name the arms:

```vl
import { stdout } from "std:io"
type Num = { n: i32 }
type Add = { l: i32, r: i32 }
function eval(e: Num | Add): i32 {
  return match e {
    Num => e.n
    Add => e.l + e.r
  }
}
stdout.writeLine(eval({ n: 4 })) // prints 4
stdout.writeLine(eval({ l: 1, r: 2 })) // prints 3
```

### A discriminant field

When the arms have the same field names, give each a literal-typed field, by convention
`kind`. `is` then reads that field's value, and a plain `==` test on the field narrows the
same way (`if s.kind == "circle"`):

```vl
import { stdout } from "std:io"
type Circle = { kind: "circle", r: f64 }
type Square = { kind: "square", r: f64 }
function area(s: Circle | Square): f64 {
  if s is Circle { return s.r * s.r * 3 }
  return s.r * s.r
}
stdout.writeLine(area({ kind: "circle", r: 1.0 })) // prints 3
stdout.writeLine(area({ kind: "square", r: 2.0 })) // prints 4
```

The answer depends on the value only. A `{ kind: "circle", r: 1.0 }` is a `Circle`
whether or not it was ever declared as one.

The arms' other fields may have different types too
(`{ kind: "a", v: i32 } | { kind: "b", v: string }`).

A discriminant is a convention, not a requirement. Arms with the same field names and no
literal field form a legal union as well, and `is` tests whether each field's value fits the
arm. When a value fits both arms, both tests are true:

```vl
import { stdout } from "std:io"
type A = { v: i32 }
type B = { v: boolean }
function f(s: A | B): string {
  if s is A { return "A" }
  return "B"
}
stdout.writeLine(f({ v: 3 })) // prints A
stdout.writeLine(f({ v: true })) // prints B

type Wide = { v: i32 | string }
type Text = { v: string }
const w: Wide = { v: "hi" }
const u: Wide | Text = w
stdout.writeLine(u is Text) // prints true
```

Inside `if u is Text` over arms like these, `u.v` reads as a `string`. But `u` itself cannot
be passed or stored as a `Text`: it may be a `Wide` that holds a string today, and another
holder of it could write a number into `v` later. Copy it, `{ v: u.v }`, where a `Text` is
needed ([Flow narrowing](narrowing.md#a-narrowed-record-is-read-not-delivered)).

### Two names for one shape are one type

Two record types with the same fields are the same type, whatever they are called. `A | B`
is then just `A`, and both `is A` and `is B` are true of every value.

```vl
import { stdout } from "std:io"
type A = { x: i32 }
type B = { x: i32 }
function f(v: A | B): string {
  if v is A { return "A" }
  return "B"
}
const b: B = { x: 1 }
stdout.writeLine(f(b)) // prints A
```

Records are structural, so a value carries no record of the name it was declared under.

### Overlapping arms

When one arm's values are all values of another, `is` still asks about the value. An `A`
whose field happens to lie in `B`'s literal set is a `B`:

```vl
import { stdout } from "std:io"
type A = { x: i32 }
type B = { x: 1 | 2 }
function f(v: A | B): string {
  if v is B { return "B" }
  return "A"
}
const a: A = { x: 1 }
stdout.writeLine(f(a)) // prints B
const c: A = { x: 7 }
stdout.writeLine(f(c)) // prints A
```

`vl check` adds a hint at such a test, "`B` is contained in `A`, so `is B` tests the value",
because it reads a value rather than telling two kinds apart.

Overlapping literal sets are legal too. A value in both sets is a member of both arms:

```vl
import { stdout } from "std:io"
type A = { k: "x" | "y" }
type B = { k: "y" | "z" }
function f(s: A | B): string {
  if s is A { return "A" }
  return "B"
}
const v: B = { k: "y" }
stdout.writeLine(f(v)) // prints A
const w: B = { k: "z" }
stdout.writeLine(f(w)) // prints B
```

### A record with more fields

A record with extra fields fits a record type with fewer
([spec T4.6](../spec/records.md#t4-6)). So over a union of `{ x }` and `{ x, y }`, test the arm
with more fields first. A `{ x, y }` value also answers `true` to `is A`:

```vl
import { stdout } from "std:io"
type A = { x: i32 }
type B = { x: i32, y: i32 }
function g(v: A | B): i32 {
  if v is B { return v.y }
  return v.x
}
const b: B = { x: 1, y: 2 }
stdout.writeLine(g(b)) // prints 2
stdout.writeLine(g({ x: 5 })) // prints 5
```

Testing `is A` first would leave nothing for the `else`, and the checker warns that the `else`
can never run.

## Reading a shared field

A field that every arm has can be read without narrowing first. Its type is the union of
the arms' field types.

```vl
import { stdout } from "std:io"
type Circle = { kind: "circle", r: f64 }
type Square = { kind: "square", side: f64 }
function k(s: Circle | Square): string { return s.kind }
stdout.writeLine(k({ kind: "square", side: 1.0 })) // prints square
```

## Numbers of different types

Two numeric values of different types that meet at an `if`, a `match`, a `??` or a list
literal have a union type. `is` tells them apart, and arithmetic works on each member at its own
type ([spec T3.6](../spec/types.md#t3-6)):

```vl
import { stdout } from "std:io"
function f(c: boolean, a: i32, b: f64) {
  const v = if c { a } else { b } // i32 | f64
  if v is i32 { stdout.writeLine("int") } else { stdout.writeLine("float") }
  stdout.writeLine(v + 1)
}
f(true, 1, 2.5)
f(false, 1, 2.5)
// prints int, 2, float, 3.5 (one per line)
```

## How a union is stored

The compiler chooses how a union value is stored, and a program cannot observe the choice.
The only promise is the one above: `is` and `==` answer from the value.
