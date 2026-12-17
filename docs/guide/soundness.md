# What the type checker guarantees

If `vl check` accepts a program with no errors, the program builds and runs correctly. No
operation ever sees a value of the wrong type, and the program never stops on a failure it did
not ask for. The few operations that can still stop a program are listed under
[What can still trap](#what-can-still-trap).

When the checker refuses a program, the refusal names a rule of the language. This guide shows
the rules a newcomer meets most often, each with a program the checker refuses. The precise
rules are in the [spec](../spec/README.md).

## There is no dynamic type

VL has no `any` and no `dynamic`. Every value has one concrete type, fixed before the program
runs. Where a value can be one of several types, its type is a union, and you test which member
it holds before you use it ([Unions](unions.md)).

A parameter with no annotation is not dynamic either. Each call compiles the function at that
call's argument types, so the checks at the call are as strict as if you had written the types:

```vl
import { stdout } from "std:io"
function add(a, b) { return a + b }
stdout.writeLine(add(1, 2))
stdout.writeLine(add(1, "x")) // refused: operator '+' is not defined for i32 and string
```

A type the checker has not worked out yet prints as `_` in a message. It is a slot waiting to be
filled, not a type you can write. Here `(x) => x` returns its argument, so it can never be a
function that returns a `string`:

```vl
import { stdout } from "std:io"
function g(f: (i32) => string): string { return f(1) }
const h = (x) => x
stdout.writeLine(g(h)) // refused: expected (i32) => string, got (_) => _
```

## A nullable value is tested before use

A value of type `T | null` cannot be used as a `T` until a test removes `null`. This holds for
a field path too:

```vl
type P = { x: i32 }
type O = { v: P | null }
function f(o: O): i32 { return o.v.x } // refused: member access '.x' on non-object P | null
```

Test it with `!= null`, or read it with `?.` and supply a default with `??`:

```vl
import { stdout } from "std:io"
type P = { x: i32 }
type O = { v: P | null }
function f(o: O): i32 {
  if o.v != null { return o.v.x }
  return 0
}
function g(o: O): i32 { return o.v?.x ?? 0 }
stdout.writeLine(f({ v: { x: 3 } })) // prints 3
stdout.writeLine(g({ v: null })) // prints 0
```

[Flow narrowing](narrowing.md) explains which tests narrow and for how long.

## A union is narrowed before use

A wider type is never delivered where a narrower one is expected. Every `string` is a
`string | i32`, but not the other way round:

```vl
const s: string | i32 = "a"
const t: string = s // refused: `t`: expected string, got string | i32
```

An `if` chain that tests the members of a union must cover them all when its result is used.
A missing case is refused rather than falling through with no value:

```vl
type A = { kind: "a" }
type B = { kind: "b" }
type C = { kind: "c" }
function f(u: A | B | C): string {
  if u is A { return "a" }
  if u is B { return "b" }
} // refused: non-exhaustive `is`-chain falls through with no `else` — missing C
```

A `match` over a union is held to the same rule.

## Literal types are closed sets

A union of literals, such as `"n" | "s"`, accepts only its members. That holds for an argument,
an assignment and a comparison:

```vl
import { stdout } from "std:io"
type Dir = "n" | "s"
function go(d: Dir): i32 { return if d == "n" { 1 } else { 2 } }
stdout.writeLine(go("e")) // refused: argument 1: expected Dir ("n" | "s"), got "e"
```

```vl
import { stdout } from "std:io"
type Dir = "n" | "s"
const d: Dir = "n"
stdout.writeLine(d == "e") // refused: cannot compare Dir with "e"
```

A literal type is a string or an integer, never a float. Float equality is not a good test of
set membership: `-0.0 == 0.0`, `NaN` never equals itself, and `1e0` and `1.0` are one value.
Write `f64`, or an integer literal if you meant an integer
([spec T3.3](../spec/types.md#t3-3)):

```vl
function f(x: 1 | 2.0): void {} // refused: a float literal cannot be a type: … the integer literal `2`
```

## A `const` string keeps its literal type

`const MODE = "debug"` has the type `"debug"`. A comparison with a string it can never equal is
refused, because its answer is always the same. This catches typos such as `"relaese"`:

```vl
import { stdout } from "std:io"
const MODE = "debug"
if MODE == "release" { stdout.writeLine("release") } // refused: MODE is always "debug" here, so this comparison is always false
```

If the constant is meant to take other values, declare them. The comparison is then an ordinary
test:

```vl
import { stdout } from "std:io"
const MODE: "debug" | "release" = "debug"
if MODE == "release" { stdout.writeLine("release") } else { stdout.writeLine("debug") } // prints debug
```

Declaring it `const MODE: string = "debug"` also works. A value typed `string` is never
affected. Today a `let` initialised by a string literal is a `string`, so the check does not
reach it; [spec T3.7](../spec/types.md#t3-7) states the rule, and
[T2.7](../spec/types.md#t2-7), planned, extends literal types to every inferred string.

## Equality needs comparable types

`==` and `!=` compare only values whose types overlap. VL has no cross-type equality that
quietly answers `false`:

```vl
import { stdout } from "std:io"
stdout.writeLine(1 == "a") // refused: cannot compare i32 with string
```

Comparing a nullable value with `null` is always allowed, and it narrows the value.

## Lists do not convert

A list is shared, not copied. So an `i32[]` is not an `f64[]`, even though every `i32`
converts to an `f64`: a write through the `f64[]` could put a non-integer into the `i32[]`.
A function that only reads a list can take `readonly f64[]` instead, which accepts both
([spec T6.2](../spec/records.md#t6-2)):

```vl
import { stdout } from "std:io"
function sum(xs: readonly f64[]): f64 { return xs[0] + xs[1] }
const ns: i32[] = [1, 2]
stdout.writeLine(sum(ns)) // prints 3
```

A list of records may be read as a list of a record with fewer fields. A write that would store
the smaller record into it is refused, since the list still holds the larger records:

```vl
type Animal = { a: string }
type Cat = { a: string, z: i32 }
const cats: Cat[] = [{ a: "c", z: 9 }]
const animals: Animal[] = cats
animals.push({ a: "dog" }) // refused: an existing list keeps its elements' own record layout
```

## A constant range must be able to run

`for i in a to b` counts up from `a` to `b` inclusive, and `a until b` stops before `b`. When the
bounds and step are all constants, a range that can never run is refused, and so is `step 0`
([spec S5.3](../spec/statements.md#s5-3)):

```vl
import { stdout } from "std:io"
for i in 3 to 0 { stdout.writeLine(i) } // refused: this range never runs: `3 to 0` counts up (step 1) from a start above its end
```

Write `3 to 0 step -1` to count down. An empty range such as `0 until 0` is legal and runs zero
times. A range whose bounds are not constants is never refused: if it is backwards, it runs
zero times.

An inclusive range up to a list's length reads one element past the end, so it draws a
warning. Write `0 until a.length`, or `for x in a`:

```vl
import { stdout } from "std:io"
const a = [1, 2]
for i in 0 to a.length { stdout.writeLine(a[i]) } // warns: use `until`
```

## What can still trap

A trap stops the program at the operation that cannot complete. It cannot be caught, and the
output printed before it is kept. These operations trap
([spec D6](../spec/diagnostics.md#d6)):

- integer `/` or `%` by zero, and the smallest integer divided by `-1`;
- a list index out of range;
- `as!` on a value that does not fit;
- a read of a module binding before its initializer has run;
- `panic(msg)` from `std:panic`, `x!` on `null`, or a call to a function whose result type is
  `never`.

```vl
import { stdout } from "std:io"
function f(a: i32, b: i32): i32 { return a / b }
stdout.writeLine(f(4, 2)) // prints 2
stdout.writeLine(f(4, 0)) // traps
```

Integer arithmetic does not trap on overflow; it wraps. A lookup that can miss, such as
`m[k]` on a map or `xs.pop()`, does not trap either: it returns `T | null`.

## Where the compiler falls short

The guarantee is the goal the compiler is held to. Where it does not yet meet a rule, the
spec rule carries a `Status:` line saying what happens today. If you find a program that
`vl check` accepts but that misbehaves when run, it is a bug in the compiler, not in your
program.
