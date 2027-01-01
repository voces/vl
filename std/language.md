# VL on one page

VL reads like TypeScript, compiles to WebAssembly and infers nearly every type. This page has what
differs and what is easy to get wrong. Each `*.vl` file beside it is a module of the standard
library: `str.vl` is `std:str`, with a comment above each function. To find one:
`grep -n "export function" str.vl`.

`vl run main.vl a b` runs a program, `vl check main.vl` finds mistakes, `vl fmt -w main.vl` formats.

## Variables, functions, text

```vl
const name = "Ada" // `let` for a variable that changes
function greet(who: string, loud: boolean = false): string {
  const end = if loud { "!" } else { "." } // `if` gives a value; there is no `a ? b : c`
  return "Hello, \{who}\{end}" // `\{…}` in "…" holds any expression
}
print(greet(name)) // prints Hello, Ada.
print(greet(name, loud: true)) // prints Hello, Ada!
```

- `print` takes one number, string or boolean. Types of parameters may be left out.
- A lambda is `(x) => x + 1` or `(x) => { return x + 1 }`.
- No parentheses are needed around a condition, and `{ }` are always needed after it.
- `==` compares content, also of records and lists. `===` asks if two are the same object.
- There are no classes, exceptions, `undefined`, `var`, `switch` or `async`.

## Numbers

Whole numbers are `i32` or `i64`, and numbers with a point `f64`.

```vl
import { trunc } from "std:math"

const n = 7
print(n ~/ 2) // prints 3
const half = n as f64 / 2
print(half) // prints 3.5
print(trunc(half) as! i32) // prints 3
print((half as? i32) ?? -1) // prints -1
```

- `/` on two whole numbers is refused: `~/` drops the fraction.
- `as` converts where nothing is lost. `as!` stops the program if the value doesn't fit, `as?` gives
  `null` then. To drop or round a fraction, call `trunc`, `floor` or `roundHalfUp` of
  `std:math` first.
- `std:fmt` has `parseI32`, `parseF64` (both give `null` for bad text) and `toFixed`.

## Lists and loops

```vl
const xs = [3, 1, 2]
xs.push(4)
print(xs[xs.length - 1]) // prints 4
for x, i in xs.slice(0, 2) { print("\{i}: \{x}") } // prints 0: 3, 1: 1 (one per line)
for i in 0 until 2 { print(i) } // prints 0, 1 (one per line)
for i in 1 to 2 { print(i) } // prints 1, 2 (one per line)
const big = xs.filter((x) => x > 1).map((x) => x * 10)
print(big.sorted((a, b) => a < b).length) // prints 3
```

- `for x in xs` walks a list. `[]` and `Map()` take their type from their use, so
  `const names = []` needs no annotation.
- `until` leaves out the end and `to` has it. There is no `0..n` and no `for (;;)`; `while` exists.
- The function given to `sort` and `sorted` says whether `a` comes before `b`. `sort` changes the list.
- `xs[i]` past the end stops the program.

## Maps and sets

```vl
const counts = Map()
for w in ["a", "b", "a"] { counts[w] = (counts[w] ?? 0) + 1 }
for word, n in counts { print("\{word} \{n}") } // prints a 2, b 1 (one per line)
print(counts.has("c")) // prints false
```

Reading a key gives `null` if it is missing. `counts.keys()`, `.values()`, `.delete(k)` and `.length`
exist. A set is `Set()` with `add`, `has` and `delete`.

## Strings are bytes

```vl
const s = "né,b"
print(s.length) // prints 5
print(s[0] == 'n') // prints true
print(s.split(",").join("+")) // prints né+b
print(s.slice(0, 1)) // prints n
```

`s[i]` is a number, a byte of the UTF-8 text, and `'n'` is the number of a character. `codePoints` of
`std:str` gives the characters.

## Records, unions, null

```vl
type Shape = { kind: "circle", r: f64 } | { kind: "box", w: f64, h: f64 }
type User = { name: string, email: string | null }

function area(s: Shape): f64 {
  return match s.kind {
    "circle" => 3.0 * s.r * s.r
    "box" => s.w * s.h
  }
}
const u: User = { name: "Ada", email: null }
print(area({ kind: "box", w: 2.0, h: 3.0 })) // prints 6
print("\{u.name}: \{u.email ?? "none"}") // prints Ada: none

function show(v: i32 | string | null): string {
  if v == null { return "nothing" }
  if v is string { return v }
  return "\{v + 1}"
}
print(show(1)) // prints 2
```

- `v is T` tests a type, and the code after it knows the answer. The opposite is `!(v is T)`.
- A field that can be `null` may be left out of a literal.

## Errors are values

```vl
import { IoError, readTextFile } from "std:fs"
import { stderr, writeLine } from "std:io"

const text = readTextFile("/no/such/file")
if text is IoError {
  stderr.writeLine(text.msg)
  print("failed") // prints failed
} else {
  print(text.length)
}
```

A function that can fail returns its result or an error, so test it before use. `exit(1)` of
`std:process` ends the program, and `programArgs()` of `std:args` gives its arguments.

## Waiting

- `const r = await t` waits for a `Task<T>`, work that runs already, and gives its `T`. There is no `async`: a function with an `await`
  in its body returns a `Task`, so a written result type is `Task<T>`.
- Wait for a task, keep it, or write `.detach()`. End a file with `main().detach()`: there is no `await` at the top level.
- `total += await f()` is refused if others can change `total`: write `const x = await f()` on a line before.
- When a function with an `await` ends, the tasks that it kept in its own variables are cancelled. One that others may have runs on.
- A function that waits for a cancelled task ends too. Clean up in `t.onEnd(() => { … })`.

## Imports, methods, tests

```vl
// file: shapes.vl
export type Box = { w: i32, h: i32 }
export function area(self: Box): i32 { return self.w * self.h }
// file: main.vl
import { Box, area } from "./shapes"
import { toFixed } from "std:fmt"

const b: Box = { w: 2, h: 3 }
print(b.area()) // prints 6
print((1.0 / 3.0).toFixed(2)) // prints 0.33
```

A function whose first parameter is `self` can be called with a dot. Such a call needs an import,
except for functions of `std:array`, `std:str` and `std:math`. Types are imported like functions.

Tests stand in files named `*.test.vl`, and `vl test` runs them:

```vl
import { expect, it } from "std:test"

it("adds", () => {
  expect(1 + 1).toEqual(2)
})
```
