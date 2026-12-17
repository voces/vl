# Loops, labels and loop values

VL has three loops: `while`, the range loop `for i in a to b` (or `a until b`), and the
for-in loop `for x in xs`. It also has a labelled block. Any of them can produce a value. The
precise rules are in the spec, [S5 Loops](../spec/statements.md#s5) and
[S6 Labels](../spec/statements.md#s6).

## The three loops

```vl
import { stdout } from "std:io"
let n = 0
while n < 3 { n += 1 }
stdout.writeLine(n) // prints 3
```

`a to b` includes `b`; `a until b` stops before it. `step` sets the increment, which may be
negative:

```vl
import { stdout } from "std:io"
for i in 0 until 3 { stdout.writeLine(i) } // prints 0, 1, 2
for i in 0 to 6 step 2 { stdout.writeLine(i) } // prints 0, 2, 4, 6
for i in 3 to 0 step -1 { stdout.writeLine(i) } // prints 3, 2, 1, 0
```

A for-in loop walks a list in order. `for x, i in xs` also binds the index:

```vl
import { stdout } from "std:io"
for x, i in [10, 20] { stdout.writeLine(x + i) } // prints 10, 21
```

A for-in loop also walks a map's keys (`for k, v in m` for keys and values), a `Set`'s members,
and a string's code points. [Lists, maps and sets](collections.md) covers those.

## Labels

A label is one token, `@name`, spelled the same where it is declared and where a jump names it.
It goes before a `while`, a `for` or a `{`, on the same line:

```vl
import { stdout } from "std:io"
@outer for i in 0 until 3 {
  for j in 0 until 3 {
    if j == 1 { continue @outer } // next i
    if i == 2 { break @outer } // leave both loops
    stdout.writeLine(i * 10 + j)
  }
}
// prints 0, 10
```

- `break @B` leaves the loop or block labelled `B`.
- `continue @B` starts the next iteration of the loop labelled `B`.
- A bare `break` or `continue` acts on the innermost loop.
- A label names only a loop or block the jump is written inside, in the same function. A
  `break` inside a lambda does not reach a loop around the lambda.
- `@name` anywhere else is an error that says where a label goes.

Because a label always starts with `@`, `{ name: … }` is never a label. In an `if` or `else`
branch, a `match` arm or after a lambda's `=>`, it is an object literal:

```vl
import { stdout } from "std:io"
const flip = true
const p = if flip { x: 1, y: 0 } else { x: 0, y: 1 }
stdout.writeLine(p.x) // prints 1
```

A JavaScript-style label, `L: while …` or `B: { … }`, is refused, and the message gives the
`@` spelling to write instead.

## Labelled blocks

`@B { … }` runs its body once. `break @B` leaves it early; reaching its end leaves it too. This
is how a forward jump is written:

```vl
import { stdout } from "std:io"
function load(bad: boolean, ok: boolean) {
  @B {
    if bad { break @B }
    stdout.writeLine("parsed")
    if !ok { break @B }
    stdout.writeLine("committed")
  }
  stdout.writeLine("done") // both breaks land here
}
load(false, false)
// prints parsed, done (one per line)
```

`continue @B` on a labelled block is an error: there is nothing to continue.

Inside a labelled block, a jump must name what it leaves. A bare `break` or `continue` whose
way to its loop crosses a labelled block is refused, and the message gives both fixes:

```vl
for i in 0 to 3 {
  @B {
    if i == 1 { break } // refused: inside labelled block `@B`: write `break @B` to leave the block, or label the loop and write `break @L`
  }
}
```

This is the same rule as Rust's: inside a block, the reader never has to guess which one a jump
leaves.

## Loop values

`break v` leaves with a value, and the loop or block is then an expression:

```vl
import { stdout } from "std:io"
function demo(xs: i32[], n: i32) {
  const found = for x in xs {
    if x > 10 { break x }
  } // i32 | null

  const kind = @B {
    if n < 0 { break @B "negative" }
    if n == 0 { break @B "zero" }
    "positive" // the last expression is the value when nothing breaks
  } // string
  stdout.writeLine(found ?? "null")
  stdout.writeLine(kind)
}
demo([3, 12, 40], 5)
// prints 12, positive (one per line)
```

The value's type joins every `break` value that leaves the loop or block, and a block's last
expression too:

- A `while` or `for` that can finish without a `break v` (its condition fails, its range or list
  runs out, or a bare `break` leaves it) also gives `null`, so its type is `T | null`.
- `while true { … }`, with the literal `true`, cannot run out, so its type is plain `T`.
- A labelled block's value is its last expression or a `break @B v`.
- Different value types join to a union: `break @B 1` and a last expression `"s"` give
  `i32 | string`.
- A `break` whose value is `void` is an error.

```vl
import { stdout } from "std:io"
let i = 0
const v: i32 = while true {
  i += 1
  if i == 4 { break i * 2 }
}
stdout.writeLine(v) // prints 8
```

`break v` takes its value from the rest of the line, so a `break` followed by a newline has no
value. With a label, the value comes after it: `break @B v`. A labelled block used as the value
of a `break` goes in parentheses, `break (@C { … })`, because `break @C` would name a label.

A loop whose value nobody reads is an ordinary statement, and `break v` still evaluates `v`.

A loop or block value can go anywhere an expression can: a binding, a `return`, an argument
(`f(@B { … })`), a list element, a field, an `if` branch.
