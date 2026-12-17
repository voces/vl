# Getters

A getter is a read-only property of one of your own types: `v.x`, with no parentheses,
computed by a small function declared beside the type ([spec E11.5](../spec/expressions.md#e11-5)).

```vl
import { stdout } from "std:io"
type Color = new i32

get r(self: Color): i32 { return ((self as! i32) >> 16) & 255 }
get g(self: Color): i32 { return ((self as! i32) >> 8) & 255 }

const c = 0x123456 as! Color
stdout.writeLine(c.r) // prints 18
stdout.writeLine(c.g) // prints 52
```

A getter is declared like a `self`-function with `get` in place of `function`. `get` is a
keyword only there, at the start of a top-level declaration followed by a name and `(`. Every
other `get` is an ordinary name, so `const get = 7` and a map's `m.get(k)` are unaffected.

## The declaration

- **One parameter, `self`, typed with the receiver type**: `get x(self: T): R`.
- **The result type is required.** The body rules below check against it.
- **Top level only.** A getter inside a function body is refused.
- **Export it to use it from another module**: `export get x(self: T): R`. Inside its own
  module an unexported getter reads normally; from another module it is refused, and the
  message says to export it.

## Where a getter is found

A getter belongs to its receiver type and is found only through that type:

- **The receiver must be nominal**: a `type N = new …` over a number, a record, a string or
  anything else, generic ones included. A getter on a structural type (`type P = { a: i32 }`,
  or an inline `{ … }`) is refused.
- **Only the module that declares the type may declare its getters.**
- **A getter is never looked up by name.** You do not import it, and a local `x` can neither
  hide `v.x` nor clash with it. A module that imports only the type, or only a function
  returning it, can read `v.x`.
- **A field wins.** On a `new` record type, a getter with the same name as a field could never
  be read, so declaring one is an error. The same holds for a built-in member such as `length`.
- **No method of the same name.** A getter may not share its name with a built-in method of
  the receiver (`push` on a `new` list type), or with a `self`-function over the same type,
  since `v.x` and `v.x()` would then mean different things.

## What a getter is not

- **Not writable.** `v.x = 1` and `v.x += 1` are refused. There are no setters.
- **Not a method.** `v.x()` is refused, and the message says to drop the `()`.
- **Not read through `?.`.** `v?.x` on a nullable receiver is refused. Narrow the receiver
  instead: `if v != null { v.x }`.
- **Not a narrowing place.** `v.p` behaves like a call result, so `if v.p != null { v.p.z }`
  does not narrow the second read, and the error says so. Bind it to a local first:
  `const p = v.p`, then test `p != null`.
- **Not usable through a bound.** A getter `x` does not satisfy a `{ x: f32 }` record type or
  bound, and a value whose `x` is a getter cannot be passed where a `{ x: f32 }` record is
  expected. Nor does it satisfy the method bound `{ x(): f32 }`, because a getter is not read
  with `()`. So a getter is for code that names the receiver type. When generic code needs the
  value, declare it as a method instead:

```vl
import { stdout } from "std:io"
type Rgb = new i32
function r(self: Rgb): i32 { return ((self as! i32) >> 16) & 255 }
function red<T: { r(): i32 }>(t: T): i32 { return t.r() }
stdout.writeLine(red(0x123456 as! Rgb)) // prints 18
```

A type cannot have both a getter and a method named `x`, so this is a choice made once per
property.

## The body rules

A getter reads like a field, so its body must cost about what a field read costs. The checker
refuses a body that does not:

| rule | refused |
| --- | --- |
| no unbounded loops | `while`, and a `for` whose range is not constant (literal or `const` ends and step, and a loop variable the body does not assign) |
| no recursion | a getter that reads itself, directly or through other getters |
| no allocation | a record, list or closure literal; string `+`; string interpolation |
| no effects | an assignment to anything but its own locals; a read of a module `let` |
| only calls that qualify | a function that writes, allocates, prints or has no step bound (below); a built-in method such as `s.slice(…)`; a host `extern`; a function value |
| no hidden loops | `==`, `!=`, `<`, `<=`, `>`, `>=` between two strings, lists, maps or records; a map index; list `+`; float `%` |
| bounded | a body costing more than 16 steps (below) |

Allowed: `let` and `const` locals, a `for` over a constant range, `if` and `match`, reads of
`self`'s fields and of module `const`s, other getters, `as` conversions, comparisons of numbers
and of literal unions (`type K = "a" | "b"`), a test against `null`, a string's `.length` and
byte index, `==`, `!=` and `is` against a string literal, and the numeric intrinsics (`sqrt`,
`abs`, `floor`, `ceil`, `trunc`, `nearest`, `min`, `max` and the like). A trap, from `as!` or an
integer division by zero, is allowed: the program stops either way.

**Calling a function.** A getter may call an ordinary function, yours or std's, when that
function writes nothing, reads no module `let`, allocates nothing, calls no host function
(`print` included) and no function value, and has a step bound: no unbounded loop and no
recursion, through every function it calls in turn. The compiler works this out for each
function; you write nothing.

```vl
import { stdout } from "std:io"
type Knob = new { raw: f64 }
function clamp01(x: f64): f64 {
  return if x < 0.0 { 0.0 } else if x > 1.0 { 1.0 } else { x }
}
get level(self: Knob): f64 { return clamp01(self.raw) }
const k: Knob = { raw: 3.0 }
stdout.writeLine(k.level) // prints 1
```

A generic function is judged at the types the call uses: `same(self.n, 3)`, with
`function same<T>(a: T, b: T): boolean { return a == b }`, is fine at `i32` and refused at
`string`, where `==` walks the characters. A refusal names the fact and the path to it:

```text
the getter `g2` on V calls `viaBump`, which writes the module `let` `count` (viaBump() →
bump()), and a getter must not have side effects — make it a method: `function g2(self: V): i32`,
called as `.g2()`
```

Hovering a function name in the editor shows the same facts in one line:
`writes: none · reads: none · allocates: no · cost: 0 steps · I/O: none`.

**The step budget.** A getter may read other getters, so a small-looking body can do a lot of
work: four reads of a getter that reads four more is sixteen reads behind one `.x`. The checker
counts steps and refuses a getter over **16**:

- reading a getter costs 1 plus that getter's own cost;
- calling a function costs 1 plus that function's own cost;
- comparing with a string literal costs the literal's length;
- an `if` or `match` costs its dearest branch, not the sum;
- a constant-range `for` costs its body's cost per iteration, and at least 1 per iteration;
- arithmetic, field reads, conversions and intrinsics cost nothing.

The refusal names the path that made the total:

```text
the getter `a4` on C costs 340 steps (a4 → a3 (4×) → a2 (4×) → a1 (4×) → a0 (4×)), and a getter
must cost at most 16 steps — make it a method: `function a4(self: C): i32`, called as `.a4()`
```

A chain over the budget is one error, at the outermost getter.

**The result and local types.** Some values allocate with no allocating syntax at all, so the
result and every local must have a type that never needs a heap box: a number or a `new` type
over one, a literal union, an existing record, list, map or string, or a nullable record,
`string | null` or `boolean | null`. A value union such as `i32 | string`, or a nullable number
such as `i32 | null`, is refused. In short: a getter cannot return a nullable number, but
nullable strings, records and booleans are fine.

**When a body is refused, make it a method.** Every refusal names the construct, the rule it
breaks and the fix: the same declaration with `function` in place of `get`, read with `()`. A
method has no body rules.

```text
the getter `full` on Name concatenates strings, and a getter must not allocate — make it a
method: `function full(self: Name): string`, called as `.full()`
```

One mistake is one error: a `+` chain is refused once, and a function called three times once.

The rules are deliberately strict. They may relax later, never tighten.

## What it costs

Nothing beyond a function call: `v.x` compiles to a call of the getter, the same code a method
call `v.x()` would be if the getter were a method. A getter read also keeps source evaluation
order: an object literal holding one evaluates its fields in the order written.

## In the editor

A getter read is coloured as a read-only property. Completion after `v.` offers the getter
beside the fields, and go-to-definition on `.x` lands on the `get x` declaration.
