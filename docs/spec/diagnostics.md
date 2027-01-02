# Diagnostics

This chapter says what `vl check` reports about a program, which reports make a program illegal,
what each command's exit code means, and what happens when a running program stops on an error. The
other chapters say which programs are legal.

In an example, a `// warns:`, `// info:` or `// hint:` comment gives the start of the message that
`vl check` reports on that line.

Some messages end in a note about a name that was removed or renamed ("is not a builtin any more",
"was renamed to"). These notes are not part of the spec. They all go at v1, and the spec quotes
messages without them.

## <a id="d1"></a>D1. Severities

### <a id="d1-1"></a>**D1.1** Only errors stop a program

A message is an `error`, a `warning`, an `info` or a `hint`. Only an error makes a program illegal.
With any number of the others, it builds and runs:

```vl
let a = 4 // info: `a` is never reassigned
const b: i32 = a * 2 // hint: redundant type annotation
print(b) // prints 8
```

### <a id="d1-2"></a>**D1.2** What each severity means

| severity | meaning |
| --- | --- |
| `error` | the program is refused |
| `warning` | the program is legal and probably wrong |
| `info` | the program is legal, and there is a plainer way to write it |
| `hint` | the program is legal, and this is advice that you may ignore |

### <a id="d1-3"></a>**D1.3** Following advice is safe

A warning, info or hint never changes what a program means. If you do what an info or a hint says,
by hand or with `vl check --fix`, the program still builds and prints the same.

> Status: partial: `redundant-type` can be reported for `const m: Map<string, i64> = Map()` in a block where `m.set("a", g())` takes the result of a `g` with no written result type, though the annotation makes that an `i64`. `prefer-const` can be reported for a top-level `let n: i32 = 2` that a function narrows with `n == 2`, which a `const` doesn't do yet. `redundant-type` can be reported for a number whose first value is read from a shared list or map with no written type, or given by a call that reads one, where that list or map later gets the number.

## <a id="d2"></a>D2. Errors

### <a id="d2-1"></a>**D2.1** Every error is reported

A program that breaks a rule of the other chapters is refused. The error gives the line and column
of what broke the rule. You see every error in the code that the check reads ([D4.7](#d4-7)), not
just the first:

```vl
const a: i32 = "x" // refused: `a`: expected i32, got "x"
const b: string = 1 // refused: `b`: expected string, got 1
```

### <a id="d2-2"></a>**D2.2** Errors in the syntax

A syntax error is an error like any other. If VL can go on without guessing, it does, and checks the
rest of the file too. The summary names the first stage that failed: `(parse error)` or
`(type error)`.

```vl
const a = (1 // refused: expected `)` but found end of input
```

> Why: If VL guessed what you meant, later messages would be about a program that nobody wrote.

### <a id="d2-3"></a>**D2.3** Errors in constants

A constant expression is computed during the check. If it has no value, that is an error, and the
program does not get to run:

```vl
const a = 0
print(10 ~/ a) // refused: integer division by zero: the divisor of `~/` is a constant equal to 0
```

### <a id="d2-4"></a>**D2.4** What passes the check builds and runs

If `vl check` finds no error, the program builds and runs. If the build refuses it all the same,
that is a defect in the compiler and not a rule: either the program is legal and must build, or
`vl check` should have reported the error.

A refusal because of the host is no such defect: `vl check` knows neither the host nor whether a file is the entry module. So a build
alone refuses what `--target` names ([std.md §STD2.7](std.md#std2-7)) and an export that gives a task
([modules.md §M2.5](modules.md#m2-5)).

> Why: A check promises two things: no value ever has the wrong type when the program runs, and nothing is
> refused because the compiler cannot do it yet.

> Status: partial: some programs `vl check` accepts are refused at build; `vl check --codegen` runs the build and reports them.

### <a id="d2-5"></a>**D2.5** Every command reports errors in the same way

`vl build`, `vl run` and `vl test` print a refused program's errors as `vl check` does: with
severity, file, line and column, and in the same order ([D4.6](#d4-6)). Then comes `Found N errors.`
with the stage that failed: `(parse error)`, `(type error)`, or `(emit error)` if `vl check` had
accepted the program ([D2.4](#d2-4)). They report only errors ([D4.3](#d4-3)).

`--concise` gives one line for each error, as in `vl check`:

```vl
const a: i32 = "x" // refused: `a`: expected i32, got "x"
print(a)
```

With `--concise`, `vl build`, `vl run` and `vl check` each print the line `<file>: error [1:16]`
with that message, then `Found 1 error. (type error)`, and exit with 1.

`vl test` prints the report indented, under the file that failed. `vl fmt` is different: it only
says that it did not format the file.

> Why: A script that reads the report of one command can then read them all. For scripts, use `--concise`.

### <a id="d2-6"></a>**D2.6** When a `return` was forgotten

If a function without a return type ends in a value that it does not return ([expressions.md
§E13.1](expressions.md#e13-1)), every error about its missing result names the function and says to
write `return`. A call at the end counts as such a value.

```vl
function make(a: i32) {
  const r = { v: a }
  r // warns: this value is discarded; did you mean `return …`?
}
const m = make(1) // refused: `make(…)` returns no value (`void`), so it cannot initialize `m` — `make` ends in a value with no `return`
print(make(2).v) // refused: this call gives no value — `make` ends in a value with no `return`
```

If the function ends in a statement, there is no value to return, and no such note:

```vl
function g(a: i32) { print(a) }
const x = g(1) // refused: `g(…)` returns no value (`void`), so it cannot initialize `x`
```

> Status: partial: after `if a == 0 { return 0 }`, `return make(a)` gives `null`, and an error about that `null` does not name `make`.

> Why: The errors show up at the callers, often many of them and far from the function. The one mistake is in
> the function, so each error must say where.

### <a id="d2-7"></a>**D2.7** Notes for habits from other languages

Some errors carry a note that shows how VL writes it. A note never changes what is refused.

**A type used as a value**, as `T` or as `T.m` where `T` is not `flat`. The note says that the name is
a type.
- If `T` is a union of string literals and `m` is not `size`, the note on `T.m` also gives the literal that `m` spells, in
  capitals or not, or else the first four.
- If `m` is `size` or a field of the record `T`, the note says instead that only a `flat` type has a
  layout.

```vl
type FileKind = "file" | "dir"
const k: FileKind = FileKind.Dir // refused: `FileKind` names a type, not a value, so `FileKind.Dir` reads nothing
```

```vl
flat type P = { x: i32 }
print(P.size)
```

**A name from another language**, such as `Math`, `round`, `String` or `fromCharCode`, if nothing
with that name is declared. The note gives VL's name:

```vl
print(fromCharCode(72)) // refused: undeclared identifier 'fromCharCode' — VL builds a string from code points with `fromCodePoint(c)`
```

**A string method on a char literal**, `toString` or `charCodeAt`. A char literal is a number
([lexical.md §L6.1](lexical.md#l6-1)). This goes for a `const` that holds one without an annotation
too. There is no note if a function with that name is in scope.

```vl
print('a'.toString()) // refused: no method '.toString' on i32
```

**A cast of a new literal** to a type that it could simply be given. The note says that a literal
takes its type from where it is used, since a cast does not give it one ([expressions.md
§E8.1a](expressions.md#e8-1a)). It goes for every cast form, for a record, list or `null` literal,
and for an `if`, `match` or block that gives only such literals.

```vl
type F = { x: f64 }
const a = { x: 1 } as F // refused: `as` supports numeric conversions only
```

```vl
type F = { x: f64 }
const a: F = { x: 1 }
print(a.x) // prints 1
```

> Why: You write what you know from another language first, and learn VL's way from the error.

> Status: partial: the note on a union of string literals gives no literal, a string method on a char literal gets the error of any number, and a cast of a record literal that leaves out a nullable field of the target gets no note.

## <a id="d3"></a>D3. Findings

### <a id="d3-1"></a>**D3.1** The findings

A warning, an info or a hint is called a finding. Each has a `code`, a name that stays the same and that
`vl check --json` reports.

| code | severity | reported for |
| --- | --- | --- |
| `unused-variable` | warning | a variable or parameter that is never read or named by `typeof` ([D3.5](#d3-5)), other than `self`, and a variable that holds a task and is only used for `onEnd` ([statements.md §S1.2a](statements.md#s1-2a)) |
| `unused-function` | warning | a function that is not exported and never called, used or named by `typeof` ([D3.5](#d3-5)) |
| `unused-field` | warning | a record field that is never read or named by `typeof` ([D3.5](#d3-5)) |
| `unused-container` | warning | a list, map or set that is written but never read or named by `typeof` ([D3.5](#d3-5)) |
| `unused-import` | warning | an imported name that is never used |
| `duplicate-import` | warning | a name imported twice from one module |
| `unreachable-code` | warning | a statement after a `return`, a `break` or a branch that never comes back |
| `dead-test` | warning | an `is` test, `==` or `match` arm that only what came before makes impossible: a test, an assignment, or an arm that covers it |
| `constant-condition` | warning | an `if` or `while` whose condition is a literal `true` or `false`, if a branch or body then never runs; so `while true` is not reported |
| `divide-by-zero` | warning | a float `/` or `%` by a literal zero ([D6.3](#d6-3)) |
| `fraction-exact-cast` | warning | an `as!` to an integer type of a float that comes from a `/` or `%` ([D3.1c](#d3-1c)) |
| `range-inclusive-length` | warning | `0 to xs.length`, which goes one past the last index |
| `unconditional-recursion` | warning | a function that calls itself again on every path |
| `unused-pure-expression` | warning | a value that is computed and dropped ([D3.1a](#d3-1a)) |
| `discarded-tail-value` | warning | a pure expression at the end of the body of a function that returns no value ([expressions.md §E13.1](expressions.md#e13-1)) |
| `return-void-value` | warning | a `return` of a `void` value as the last statement of a body, where the call alone does the same; an earlier one is not reported |
| `shadowed-local` | warning | a variable in a block that hides one of the same function |
| `shadowed-function` | warning | a variable that hides a function which the same function calls above the variable's block |
| `byte-as-code-point` | warning | a byte `s[i]` of a string, passed where a code point is expected |
| `dollar-brace-hole` | warning | `${…}` in a string, where `\{…}` was probably meant ([D3.1d](#d3-1d)) |
| `comment-cuts-expression` | warning | a number followed by a comment that reads as its divisor, as in `(lo + hi) // 2` ([D3.1f](#d3-1f)) |
| `dead-coalesce-default` | warning | `x ?? d` where `x` cannot be `null`, so `d` is never used |
| `dead-coalesce-left` | warning | `x ?? d` where `x` is only ever `null`, so the result is always `d` |
| `dead-optional-chain` | warning | `x?.f` or `x?.f(…)` where `x` is only ever `null`, so the result is always `null` |
| `dead-non-null-assertion` | warning | `x!` where `x` cannot be `null` ([expressions.md §E8.8](expressions.md#e8-8)) |
| `dead-null-test` | warning | `x == null` or `x != null` where `x` cannot be `null`, so the answer is always the same |
| `same-type-members` | warning | a union of two record types with the same fields, which count as one member ([records.md §T4.1](records.md#t4-1)) |
| `test-cannot-tell` | warning | `x is T` or an arm `T`, where another member of the union is the same type as `T`, so that the test cannot tell them apart ([records.md §T4.1](records.md#t4-1)) |
| `deep-record-compare` | warning | `==` or `!=` between records that hold a list, which can take long. See below the table |
| `filled-shares-value` | warning | `filled(n, v)` or `xs.fill(v)` from `std:array` with a list, map, set or record `v` that can be changed: every slot holds the same one |
| `debug-call` | warning | a call of `debug` from `std:debug`, which is for trying something out |
| `non-home-to-string` | warning | a `toString(self: T)` outside the module that declares `T`, in a file that puts a `T` into a string, where the one of that module is used |
| `prefer-const` | info | a `let` that is never assigned again, unless a `const` could change a number ([D3.3a](#d3-3a)) |
| `prefer-interpolation` | info | a string built with `+` that has three or more string literals among its pieces |
| `map-has-guard-reread` | info | a `has` test that guards a read of the same key, `m[k]` or `m[k] as!` |
| `union-let-no-melt` | info | a `let` with a union type that is written on more than one path inside a loop |
| `collapsed-arm-value-test` | hint | `x is L` for a literal `L`, where the union of `x` also names the whole type of `L`, as `"a" \| string` does. The test then compares the value, as `==` does |
| `contained-arm-is-test` | hint | `x is T` for a record type `T`, where every `T` also fits another record type of the union. So every `{ x: i32, y: i32 }` fits `{ x: i32 }`, and every `{ k: i32 }` fits `{ k: i32 \| string }`. The test then looks at the value |
| `redundant-type` | hint | an annotation of a `let` or `const` that says what VL works out anyway ([D3.3](#d3-3), [D3.3a](#d3-3a)) |
| `prefer-match` | hint | an `if` chain that a `match` could replace ([D3.1e](#d3-1e)) |
| `prefer-filled` | hint | a variable without an annotation that starts as `[]` and is filled by `for _ in 0 until k`, where `k` is an integer literal and the body only pushes one literal value other than `null`; `filled(k, v)` from `std:array` builds the same list in one call |
| `identity-null-test` | hint | `x === null` or `x !== null`, for which `==` is the usual form |
| `float-list-as-vector` | hint | a list of 2 to 4 floats that is only used at fixed indexes |
| `shift-mask-is-logical-shift` | hint | `(x >> k) & mask` that is exactly `x >>> k` |
| `inferred-export-param` | hint | an exported function that nobody calls, with a parameter whose type VL worked out from the body |

Some examples:

```vl
function f(a: i32) {
  let b = a // info: `b` is never reassigned
  if b > 0 {
    let b = 2 // warns: `b` shadows the `b` declared at 2:7
    return b
  }
  return b
}
print(f(1)) // prints 2
```

```vl
type R = { xs: i32[] }
const a: R = { xs: [1, 2] }
const b: R = { xs: [1, 2] }
const same = a == b // warns: `==` on `R` compares every element of its list field `xs`
print(same) // prints true
```

```vl
import { filled } from "std:array"

const rows = filled(2, [0]) // warns: `filled` puts this one `i32[]` into every slot
rows[0].push(1)
print(rows[1].length) // prints 2
```

- **`deep-record-compare`** goes by the types: it is reported for records that hold a list. `==` compares every
  element, which can take long. This is reported even if one side is written out in place, as in
  `a == { xs: [1] }`. It is not reported if one side is `null`, or in a generic function for a value whose type
  comes from the caller.
- **`filled-shares-value`** goes by the types: it is reported if the value, or something inside it, can be
  changed through the list. In a generic function, a value whose type comes from the caller is not
  reported. `filled(n, 0).map(() => [])` makes a new list for each slot, and
  `filled(n, 0).map(() => shared)` shares one on purpose.
- **There may be new findings** in later versions. A new one is never an error, so it never makes a
  legal program illegal.
- **Findings about VL's own sources** (`compiler/`, `std/`) are not listed. They report nothing on
  other programs.

> Why: An `is` test that cannot succeed is a warning and not an error. An element's type can come from a
> write anywhere, so an error at the test would be far from its cause. `deep-record-compare` is there
> because a reader may think that `==` asks for the same object ([expressions.md §E3.1](expressions.md#e3-1)),
> and with a list it can take long.

### <a id="d3-1a"></a>**D3.1a** `unused-pure-expression`

This is for a value that is computed and dropped: `xs.reversed()` below makes a copy that nobody
uses. `xs.reverse()` is fine, since it changes `xs`.

```vl
const xs = [1, 2]
xs.reversed()
xs.reverse()
print(xs[0]) // prints 2
```

**An expression without effects that is not a call** is reported:
- as a statement that is not the last one of its block;
- as the last one of a block whose value is dropped, such as a loop's body or a branch of an `if`
  statement, and so on for blocks inside.

**A call** is reported wherever its result is dropped, if it does nothing else. It does something
else if it, or anything it runs:
- changes an object or variable that exists outside the call;
- uses the host;
- may stop the program at a `!`, an `as!` or a function that returns `never`, written outside std.
  The call may be there for that.

An index or a division that may fail, and a loop that may not end, do not count. A call of a
function value is not reported if VL does not know which function it holds.

A function that exists only to [`refuse`](functions.md#t9-11a) some types should return nothing. If it
returns a value, a call that ignores the value is reported.

### <a id="d3-1b"></a>**D3.1b** Findings about `null`

`dead-coalesce-default`, `dead-coalesce-left`, `dead-optional-chain`, `dead-non-null-assertion` and
`dead-null-test` look at the type that the value has at that point, after the tests above it, as
`dead-test` does:

```vl
function f(n: i32 | null): i32 {
  if n == null { return 1 }
  return n ?? 0 // warns: this `??` default is never used
}
const x = null
const y = x ?? 2 // warns: this `??` always takes its default
print(f(3) + y) // prints 5
```

Inside a generic function, or one without annotations, they are not reported for a value whose type
comes from the caller ([functions.md §T9.5](functions.md#t9-5)).

> Why: The operator does nothing there, and a reader would think that it does.

### <a id="d3-1c"></a>**D3.1c** `fraction-exact-cast`

`q as! i32` stops the program if `q` has a fraction ([expressions.md §E8.1](expressions.md#e8-1)).
So a cast of a float that comes from a `/` or `%` is reported, and the note names the functions that
round ([expressions.md §E8.2](expressions.md#e8-2)):

```vl
import { floor } from "std:math"

function cells(x: f64): i32 {
  return (x / 32.0) as! i32 // warns: a float quotient is whole only by chance
}
function rounded(x: f64): i32 { return floor(x / 32.0) as! i32 }
function maybe(x: f64): i32 | null { return (x / 32.0) as? i32 }
function shrink(x: f64): i32 {
  let q = x
  q /= 4.0
  return q as! i32 // warns: a float quotient is whole only by chance
}
function half(x: f64): f64 { return x / 2.0 }
function halved(x: f64): i32 { return half(x) as! i32 } // no warning: the call carries no fact
print(cells(64.0) + rounded(40.0) + shrink(8.0) + halved(4.0)) // prints 7
print(maybe(40.0)) // prints null
```

**The value comes from a `/` or `%`** if there is one in the expression itself, also inside
parentheses, after a `-`, in a `+`, `-` or `*`, or in a branch of an `if` or `match`. It is followed
through variables too:
- one that is never assigned again, if its first value comes from one;
- one that is assigned later, if every value assigned to it does. Its first value then does not
  matter, as in `shrink` above. `x op= e` counts as `x = x op (e)` ([expressions.md
  §E7.2](expressions.md#e7-2)).

A variable does not count through itself. With `q = q + 1.0` or `q = q - 1.0` among the assignments,
`q` is not reported, because `q + 1.0` has no `/` or `%` of its own. With only `q = q + x / 4.0`, it is
reported.

**Not reported:**
- a value that comes from a call, even if the function divides;
- a constant, such as `const w = 10.0 / 2.0`, because VL knows its value ([expressions.md
  §E8.2](expressions.md#e8-2));
- inside a generic function, or one without annotations, a value whose type comes from the caller,
  as in [D3.1b](#d3-1b).

> Why: In other languages such a cast drops the fraction. In VL it stops the program, and the result
> of a float `/` or `%` often has a fraction. An assigned variable counts only if every value does,
> since VL does not track which one reaches the cast, and a warning about a value that was replaced would be
> false.

### <a id="d3-1d"></a>**D3.1d** `dollar-brace-hole`

`${n}` is plain text in VL, and a value is written `\{n}` ([lexical.md §L7.3](lexical.md#l7-3)). It
is reported where it looks like a value:

```vl
const n = 3
const m = 4
print("n is ${n}") // warns: `${n}` is plain text here
print("${n} ${m}") // warns twice, once for each
print("$5 is ${n}") // no finding: the first `$` opens no `${…}`
```

**What looks like a value** is an expression with at least one name, made only of:
- names of values in scope, and their members. A function counts only where it is called: `${f()}`
  does, and `${f}` does not;
- numbers;
- `+ - * / . , ( ) [ ]`. So `${n > 1}` does not look like a value.

**If the text has any other `$`**, nothing in it is reported, because it may be a shell script. So
there is no warning for `"${n} costs $5"`, nor for `"${n} ${m}"` if there is no `m`. Two things do not
count as another `$`:
- any that stand directly before a `${`, as in `"$${n}"` or `"$$${n}"`;
- one on the other side of a `\{…}`, as in `"$5 \{n} ${n}"`.

A variable or field in a reported `${…}` counts as used, so there is no second warning about it.

### <a id="d3-1e"></a>**D3.1e** `prefer-match`

An `if`/`else if` chain is reported if it has three or more branches, each compares one name with
`==` to a literal, and a `match` on that name could take each literal as a pattern:

```vl layout
function f(n: i32): i32 {
  if n == 1 { return 10 } // hint: these 3 `if` arms each compare `n` with a constant
  else if n == 2 { return 20 }
  else if n == 3 { return 30 }
  return 0
}
function g(x: f64): i32 {
  if x == 1 { return 10 }
  else if x == 2 { return 20 }
  else if x == 3 { return 30 }
  return 0
}
print(f(2) + g(2.0)) // prints 40
```

- **The literals can be** integers that fit the integer type of the name, strings for a string, or
  members of a union of integer literals or of string literals, `null` included ([statements.md
  §S7.3](statements.md#s7-3)).
- **A `const`** that holds an integer literal counts as the literal ([statements.md
  §S7.6](statements.md#s7-6)).
- **Not reported:** a union with both integer and string literals, and a `const` that holds a string
  literal.

> Why: A `match` names the value once, and reports a literal that comes twice
> ([statements.md §S7.7](statements.md#s7-7)).

### <a id="d3-1f"></a>**D3.1f** `comment-cuts-expression`

`//` starts a comment, so `const mid = (lo + hi) // 2` gives `mid` the sum. The warning says what to
write instead: `~/ 2` between two integers, `/ 2` where one side is a float, or the comment in words.

```vl
function mid(lo: i32, hi: i32): i32 {
  return (lo + hi) // 2
  // warns: `// 2` is a comment here and divides nothing
}
function area(w: i32, h: i32): i32 {
  return w * h // 2 sides
}
print(mid(2, 4) + area(1, 3)) // prints 9
```

It is reported if the line ends in a number that is used, and the whole comment reads as a divisor:
- a whole number from 2 up, as in `// 2`;
- the name of a number, such as a parameter: `// size`;
- a calculation in parentheses: `// (w + h)`.

`n //= 2` is reported too.

**Not reported:**
- a comment that states what the value comes to, as in `W * H // 4800`;
- a comment behind a number that is made only of number literals and of `const`s that hold such numbers. The
  `const`s may have a written type or not. It is reported all the same if parentheses surround the whole
  number, as in `(80 + 60) // 2`.

Behind such constants the comment often gives a size, as in this table of offsets:

```vl
const HEAD: i64 = 16
const BODY = HEAD + 8 // 40
const TAIL = BODY + 40 // 8
```

> Status: partial: `vl check` does not report it where a function's
> comment names a module variable that is not a constant, in a function without parameter types that
> nothing calls, or behind a call on constants alone, as in `align(8, 4) // 16`. It also reports
> `xs.length // 3` where the comment states the length.

### <a id="d3-2"></a>**D3.2** Unused on purpose

If a name starts with `_`, it is never reported as unused. This goes for variables, parameters and
functions. An unused `self` is not reported either.

```vl
function f(_x: i32, y: i32) { // warns: Unused parameter `y`
  let _a = 1
  return 0
}
print(f(1, 2)) // prints 0
```

> Why: The `_` says that it is on purpose. `self` is there to make the function a method.

### <a id="d3-3"></a>**D3.3** Unneeded annotations

`redundant-type` is reported only for the annotation of a `let` or `const`. The type of an exported
variable, or what a function or lambda returns, is never reported:

```vl
export const k: i32 = 1
const j: i32 = 2 // hint: redundant type annotation: `j` is inferred as `i32`
function g(): i32 { return 3 }
print(k + j + g()) // prints 6
```

> Why: Those tell others how to use it.

### <a id="d3-3a"></a>**D3.3a** Numbers that need their `let` or annotation

A `let`, or a `const` with an annotation, gives its number a type. A `const` without one is exact
([expressions.md §E9.1](expressions.md#e9-1)), so a calculation or a cast that reads it can have
another result. Where it could, neither `prefer-const` nor `redundant-type` is reported:

```vl
let m = 100000 // no finding: as a `const`, `big` would be 10000000000
const big: i64 = m * 100000
print(big) // prints 1410065408
let k = 1000 // info: `k` is never reassigned; use `const` instead of `let`
print(k * 2) // prints 2000
```

A finding can also be missing where the program would print the same.

### <a id="d3-4"></a>**D3.4** `step 0`

A range with `step 0` is an error and not a finding ([statements.md §S5.3](statements.md#s5-3)). It
is reported once and, like every error, without a code ([D4.4](#d4-4)).

### <a id="d3-5"></a>**D3.5** `typeof` counts as a use

`typeof x` counts as a read of `x`, and `typeof x.f` as a read of `x` and of its field `f`
([functions.md §T11](functions.md#t11)). That goes for every finding about something unused:

```vl
const defaults = { size: 3 }
const draft: typeof defaults = { size: 4 }
print(draft.size) // prints 4
```

```vl
const unused = { size: 3 } // warns: Unused variable `unused`
print(1) // prints 1
```

An annotation with `typeof` is never reported as `redundant-type`, and a `let` that a `typeof` names
never as `prefer-const`: a `const` can have a narrower type ([T11.2](functions.md#t11-2)).

The variable's value is still computed. If you only need a name for a type, use a `type`.

> Why: `typeof x` says that two things have the same type and should keep it. If it were removed, a later
> change to `x` would no longer reach the other.

## <a id="d4"></a>D4. What `vl check` shows and when it fails

### <a id="d4-1"></a>**D4.1** When it fails

`vl check` fails if there is an error. With `--severity warning`, `info` or `hint`, it also fails
for messages of that severity and above.

```vl
let x = 3
print(x) // prints 3
```

This program has one info. `vl check` shows it and exits with 0. `vl check --severity info` exits
with 1.

Without `--severity`, you see every message. With it, only those of that severity and above, so
`vl check --severity warning` shows nothing here and exits with 0.

> Status: partial: at `--severity info` or `hint` the summary of a failing file reads "Checked 1 file, no errors." and does not name the severity.

### <a id="d4-2"></a>**D4.2** Findings in other modules

**Errors** are shown for all code that the check reads ([D4.7](#d4-7)), and each names its module.

**Findings** are shown for the modules of your project. With `--skip-imports`, only for the file
that you named.

**Findings in a dependency** ([D4.7](#d4-7)) are not looked for, and the run says so: "(dependencies
not linted — --include-std lints them)". With `--include-std`, they are, in the code that the check
reads.

> Why: What to do about a finding in a dependency is up to those who write it. The flag is named after std
> because that was once the only dependency.

> Status: partial: findings are reported for a module under another root, the note names "std: modules", and `--include-std` looks at whole std modules.

### <a id="d4-3"></a>**D4.3** Other commands report only errors

`vl build`, `vl run` and `vl test` report errors and no findings.

### <a id="d4-4"></a>**D4.4** `--json`

`vl check --json` writes one record for each message:

| field | what it holds |
| --- | --- |
| `file`, `severity`, `message` | |
| `stage` | `read`, `import`, `parse`, `type`, `emit`, `validate`, `lint` or `fix` |
| `line`, `col`, `endCol` | where it is, counted from 1 |
| `endLine` | only if it ends on a later line |
| `code` | only for a finding ([D3.1](#d3-1)), not for an error |

### <a id="d4-5"></a>**D4.5** `--fix`

`vl check --fix` makes the changes that findings and errors offer. It compiles the file before it
keeps a change, and drops one that would stop a building file from building.

- **Map types.** The refused `{[K]: V}` becomes `Map<K, V>` ([records.md §T7.1](records.md#t7-1)).
  It stays if the file has another syntax error or its own `Map` type, or if there is a comment
  beside its brackets.
- **Empty maps and sets.** In a file without errors, `const x: Map<K, V> = Map()` becomes
  `const x = Map<K, V>()`. The same goes for `let` and for `Set`. It stays if the file uses the name
  for something else.
- **Imports.** An unused import is removed, but a whole import only if it is from a `std:` module
  ([modules.md §M6.1](modules.md#m6-1)). An import that an error names is added. If several modules
  export the name, the one that fits the value is taken: `xs.lastIndexOf(1)` on a list gets the one
  from `std:array`, and on a string the one from `std:str`.
- **Variables.** A `let` that `prefer-const` reports becomes a `const`, and an annotation that
  `redundant-type` reports is removed.
- **Braces.** A body of an `if`, an `else` or a loop that begins on the same line gets its missing
  braces ([statements.md §S4.1](statements.md#s4-1)): `if (c) return x` becomes `if (c) { return x }`.
  It stays if there is another syntax error in it or right behind it.
- **Names that std had.** If std only renamed or moved something, or gave its arguments names, every use is
  rewritten: `indexOfFrom(s, x, i)` becomes `indexOf(s, x, from: i)`. All uses stay if one of them can't be
  rewritten, as where a function whose arguments changed is used as a value. They also stay if the file may have
  the new name for something else, or if `s.indexOfFrom(x, i)` may call something of your own. This goes at v1 with
  the notes it follows ([std.md §STD2.3](std.md#std2-3)).
- **Division.** A refused `/` or `/=` between two integers becomes `~/` or `~/=` if its result goes to a place whose type
  is `i32`, `i64`, `u32` or `u64`, as in `xs[n / 2]`, `ys.push(n / 2)` or `const half: i32 = n / 2`. Anywhere else it stays,
  because you may want the fraction ([expressions.md §E2.3](expressions.md#e2-3)): in a variable without a written type, in an
  assignment to a field or an element, and as a part of a larger expression, where `done / all * 100` would become 0.
- **Values in strings.** A reported `${n}` becomes `\{n}`, so the string then holds the value. This
  is the only change that makes the program do something else, and is made only in a file without
  errors.

> Status: partial: a refused `/` also stays in a function with type parameters, or with a parameter that has no written type.

### <a id="d4-6"></a>**D4.6** The order of messages

A report first lists the findings and then the errors, so the errors stand right above the summary.
Each group is in the order of the files, then of the lines and columns. This goes for `--concise`
too.

```vl
const unused = 1
const a: i32 = "x" // refused: `a`: expected i32, got "x"
print(a)
```

Here, `vl check --concise` prints the warning about `unused`, then the error, then
`Found 1 error, 1 warning. (type error)`.

- **A finding that explains an error** stands right before the first error that it explains. Today
  that is only the dropped value of [D2.6](#d2-6).
- **`--json`** keeps the order of files, lines and columns.
- **`vl build`, `vl run` and `vl test`** show only errors ([D4.3](#d4-3)).

> Why: You often see only the end of a report, and the errors are what you must act on. A tool that reads
> `--json` sorts for itself.

### <a id="d4-7"></a>**D4.7** Which code is checked

A check reads all of your project. Of a dependency, it reads only what your program can reach. An
error in another function of a dependency is not reported, and does not stop your program:

```vl
// file: lib/vl.json
// file: lib/lib.vl
export function used(): i32 { return 1 }
export function unused(a: Missing): i32 { return "not a number" }
// file: app/vl.json
// file: app/main.vl
import { used } from "../lib/lib"

print(used()) // prints 1
```

**Your project** is every module of the program with the same root as the entry ([modules.md
§M3.7](modules.md#m3-7)), std excepted. If the entry has no root, it is the modules without one. All
of it is checked, so a library's errors show up when you check the library:

```vl
function unused(): i32 { return "not a number" } // refused: return: expected i32
print(1)
```

**A dependency** is every other module of the program. So a `vl.json` or a `.git` in a directory
makes its modules a dependency of a project above it. If a module of std is itself the entry, it is
checked whole.

**What your program reaches** starts from all the code of your project, and the top-level
statements, types and variables of its dependencies. From there it goes on to:
- every function that this code names;
- every function that VL may choose by type where this code calls a method, uses an operator, reads a
  getter, puts a value into a string, or calls a function whose generic bound asks for one;
- every function that writes to a top-level variable or hands it on (passes, returns or stores it),
  if code that is reached names the variable and it gets its type that way ([statements.md
  §S2.2](statements.md#s2-2)). So the type of a declaration never depends on what an importer uses
  ([modules.md §M7.1](modules.md#m7-1)).

Here the call `p.show()` reaches `show` of the dependency. Without that call the program would run,
because having a value of a type is not enough to reach its methods:

```vl
// file: lib/vl.json
// file: lib/lib.vl
export type P = { n: i32 }
export function show(self: P): string { return 1 } // refused: return: expected string
// file: app/vl.json
// file: app/main.vl
import { P } from "../lib/lib"

const p: P = { n: 1 }
print(p.show())
```

**An error in a function that is not reached** can be in its name, its parameters, its result type
or its body. It can be a syntax error too, unless it hides where the function ends, as a missing
bracket does.

**[planned]** A module of a dependency is not even read, if its top level declares only functions
and types, it imports only modules that are not read either, and only functions that are not reached
use what it exports.

> Why: A dependency is checked whole in its own project, and std in VL's own tests. Checking functions that
> you never call would make every build slower. An error in one cannot change what your program does, so the
> promise of [D2.4](#d2-4) holds.

> Status: partial: the planned part is not built, and an error in a function that is not reached is still
> reported in three cases: when its module, or one that module imports, has a top-level variable whose
> type the compiler cannot settle without reading every function (an unannotated list, for one), when
> the program uses the function's name for something else, such as a field, or when the error is in a
> single token, such as an unknown escape.

## <a id="d5"></a>D5. Exit codes

### <a id="d5-1"></a>**D5.1** What each code means

| command | 0 | 1 | 2 | other |
| --- | --- | --- | --- | --- |
| `vl check` | nothing it fails for ([D4.1](#d4-1)) | something it fails for | wrong use of the command, or a file it cannot read | |
| `vl run` | the program ran to its end | a compile error, a program that needs something the host does not provide ([std.md §STD2.7](std.md#std2-7)), a file it cannot read, output it cannot write ([std.md §STD3.6b](std.md#std3-6b)) or input it cannot read ([std.md §STD3.6b](std.md#std3-6b)) | wrong use of the command | the code that the program gave to `exit`; 134 if it trapped ([D6.1](#d6-1)); 141 if whatever reads its output has gone ([std.md §STD3.6b](std.md#std3-6b)). A program can also give 134 or 141 to `exit` |
| `vl build` | wrote a valid module | it failed to compile or optimise, or could not read a file | wrong use of the command | |
| `vl test` | every selected test passed | a test failed | wrong use of the command | |
| `vl fmt` | the file is formatted, or already was | `--check` found a file to format | a syntax error other than a missing `;` between statements ([lexical.md §L4.1](lexical.md#l4-1)), input it cannot read, or wrong use of the command | 3: what the formatter wrote could not be parsed |

**Every command exits with 70** for a defect in the compiler: it crashed, it wrote a module that the
engine refuses as invalid, or it refused a program that `vl check` accepts ([D2.4](#d2-4)).

### <a id="d5-2"></a>**D5.2** `exit`

`exit(code)` from `std:process` ends the program at once, and `vl run` exits with `code`. Output
from before the call is kept.

```vl
import { exit } from "std:process"

print(1) // prints 1
exit(5)
print(2)
```

Here `vl run` prints `1` and exits with 5.

If the output cannot be sent at that point, the program exits with the code for that failure instead
([std.md §STD3.6b](std.md#std3-6b)).

## <a id="d6"></a>D6. When a running program stops

### <a id="d6-1"></a>**D6.1** Traps

When a running program does something that has no result, such as dividing an integer by zero, it
stops at that point. This is called a trap, and you cannot catch it.

```vl
function f(a: i32, b: i32): i32 { return a ~/ b }
print(1) // prints 1
print(f(4, 0)) // traps: integer divide by zero
```

```vl
const x: i64 = 5000000000
print(1) // prints 1
print(x as! i32) // traps: as! i32 at main.vl:3:13: 5000000000 is out of range
```

**What you see.** `vl run` exits with 134, as a native program does. To standard error it writes the engine's reason, the places
in your source from the inside out, and a note in words. Output from before the trap is sent first.
If that fails, this report stays the same ([std.md §STD3.6b](std.md#std3-6b)).

**The reason of a check.** `as!`, `__trap__(msg)` and the checks in std functions first give the
host their own reason. `vl run` writes it to standard error before the engine's, and `vl test` puts
it in the report of the failed test.

**For other hosts.** The reason goes through an import of its own, apart from the one of `print`. A
module has that import only if its program contains such a check, called or not. A host that
provides imports itself must then provide it.

**A trap is for a bug.** If something can be missing in a correct program, the result is `T | null`.
If it can fail for a reason, the result is a union with an error.

> Why: A trap is a bug, so it has an exit code of its own, the one that a shell shows after `abort`, and a script can tell it
> from a compile error. Its reason is not the program's output, so it must not end up in a pipe. A division that gives `null` would make every caller test
> for something that a correct program never has.

> Status: partial: the range checks of `std:buffer`'s views and two of `std:test`'s stop with no reason.

### <a id="d6-2"></a>**D6.2** What traps

| operation | rule |
| --- | --- |
| an integer `~/` or `%` by zero, and `~/` of the smallest integer by -1 | [types.md §T1.2](types.md#t1-2), [expressions.md §E2.3](expressions.md#e2-3) |
| a list or string index that is out of range | [records.md §T6.1](records.md#t6-1), [expressions.md §E12.1](expressions.md#e12-1), [types.md §T1.7](types.md#t1-7) |
| `as!` of a value that does not fit | [expressions.md §E8](expressions.md#e8) |
| `x!` when `x` is `null` | [expressions.md §E8.8](expressions.md#e8-8) |
| `panic(msg)` and `__trap__(msg)`; another `never` function may also end the program with `exit`, or run for ever | [statements.md §S8.2](statements.md#s8-2) |
| a check in a std function, such as `Buffer(n)` with more than the memory holds, or `storeBytes` past the end of a buffer | [std.md §STD2.4](std.md#std2-4) |
| calls that are nested too deep, or more memory than the host gives | [D6.6](#d6-6) |

### <a id="d6-3"></a>**D6.3** Dividing a float by zero

This does not trap. It gives Infinity or NaN ([expressions.md §E2.4](expressions.md#e2-4)):

```vl
print(1.0 / 0.0) // prints Infinity
```

If the divisor is a literal zero (`0.0`, `-0.0`, or one in parentheses), VL warns
(`divide-by-zero`): "dividing by `0.0` gives Infinity or NaN". It never warns about a variable or a
computed value. To get the values themselves, use `INFINITY` and `NAN` from `std:math`.

> Why: A literal zero there is nearly always a mistake, and the results have names of their own. A variable
> may be zero on purpose.

### <a id="d6-4"></a>**D6.4** Dividing an integer by a constant zero

An integer `~/` or `%` by a constant that is 0 is an error, whatever is divided ([types.md
§T2.4](types.md#t2-4), [expressions.md §E9](expressions.md#e9)). A `const` with an annotation is not
such a constant, so dividing by it stops the program when it runs. A float `0.0` is no error.

```vl
function f(a: i32): i32 { return a ~/ 0 } // refused: division by zero
```

> Why: Such a division never has a result.

### <a id="d6-5"></a>**D6.5** An index out of range

The reason names the index and the length, in every build: `index 5 is out of range for length 2`.
`vl run` and `vl test` report it where they report the other reasons ([D6.1](#d6-1)).

```vl
function at(xs: i32[], i: i32): i32 { return xs[i] }
print(at([7, 8], 1)) // prints 8
function byteAt(s: string, i: i32): i32 { return s[i] }
print(byteAt("hé", 2)) // prints 169
print(at([7, 8], 5)) // traps: index 5 is out of range for length 2
```

**For other hosts.** This needs no import. A module that can fail an index exports two `i32` globals
that the host can read and write:
- `__vl_trap_index__` is the index.
- `__vl_trap_length__` is the length of the list, or of the string in bytes. It is -1 if no index
  has failed.

After a call fails, a host reads them and then sets the length back to -1. The module never does that.

> Why: The index and the length usually show the bug. Most programs use an index, so with an import nearly
> every host would have to provide one. An export costs nothing to a host that ignores it.

> Status: partial: `std:wasm` gives no reason for a guest whose start function fails.

### <a id="d6-6"></a>**D6.6** Running out of stack or memory

A program stops, as at any trap, if its calls are nested too deep or if it needs more memory than the host
gives it:

```vl
function depth(n: i32): i32 { return 1 + depth(n + 1) }
print(depth(0)) // traps: call stack exhausted
```

How deep calls can go, and how much memory there is, is not fixed. It depends on the host, on the function and on how
the program was built. So use a loop for something that can have any length: a function that calls itself for
each element works on a short list, and may stop on a long one.

How deep a value is does not limit `==` ([expressions.md §E3.1](expressions.md#e3-1)).

> Why: Almost any call or literal could run out, so a value for it would be in the type of nearly every
> function. The limits are the host's, and VL cannot promise what each host gives.

## <a id="d7"></a>D7. Silencing findings

### <a id="d7-1"></a>**D7.1** No comment silences a finding

The only way to say that something is on purpose is a name that starts with `_` ([D3.2](#d3-2)), and
that covers only unused names. `_` alone declares no name and drops a value ([statements.md
§S2.7](statements.md#s2-7)), so nothing is reported of it.
