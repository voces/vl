# Lexical structure

## 1. Source text

<a id="l1-1"></a>**L1.1** A source file is UTF-8 text. CRLF and a lone CR each count as one line break.
Diagnostics report a 1-based line and column.

<a id="l1-2"></a>**L1.2** Non-ASCII characters may appear only inside string literals, char literals and
comments. Anywhere else, one is refused.

```vl
const café = 1 // refused: Unexpected character 'é'
```

## 2. Comments

<a id="l2-1"></a>**L2.1** `//` starts a comment that runs to the end of the line. `///` starts a doc comment,
which attaches to the declaration that follows it (`docs/guide/doc-comments.md`).

```vl
/// adds one
import { stdout } from "std:io"
function inc(x: i32): i32 { return x + 1 } // trailing comment
stdout.writeLine(inc(1)) // prints 2
```

<a id="l2-2"></a>**L2.2** There are no block comments: VL has one comment form. `/*` is refused, with a message
saying to start each line with `//`.

> Status: the refusal reads "expected an expression but found SLASH" (D18504).

```vl
// diverges: D18504
/* block */ // refused: VL has no block comments; start each line with `//`
```

> Why: One comment form keeps `vl fmt`, `///` doc comments and the comment lints simple, and every
> line tokenises out of context, as in Zig.

## 3. Identifiers and keywords

<a id="l3-1"></a>**L3.1** An identifier is `[A-Za-z_][A-Za-z0-9_]*`.

<a id="l3-2"></a>**L3.2** The following words are reserved and may not name anything:

    await break const continue else export extern false for function if
    import is let match null return true type while

```vl
let match = 1 // refused: `match` is a keyword and can't name a variable — rename it
```

<a id="l3-3"></a>**L3.3** Some words have a meaning only in a particular position and are ordinary
identifiers elsewhere:

| word | position |
| --- | --- |
| `as` | cast operator after an expression |
| `in` | a `for` loop head |
| `to`, `until`, `step` | a `for` range |
| `from` | an `import` or re-export |
| `new` | after `=` in a `type` declaration |
| `flat` | before `type` |
| `typeof` | before a name where a type is expected ([functions.md §T11.1](functions.md#t11-1)) |
| `readonly` | before a type with slots (a list, a record, a map or a set), or before a field name in a record type ([records.md §T4.9](records.md#t4-9)) |
| `field` | after `for` when a name follows it, in a statement or a record literal ([functions.md §T9.12](functions.md#t9-12)) |
| `infer` | before a name in the pattern of a type match ([functions.md §T9.11](functions.md#t9-11)) |
| `refuse` | before a string literal as an arm's body in a type match, or as the whole block of a branch of a type test; `refuse(` is a call ([functions.md §T9.11](functions.md#t9-11)) |
| `record` | as a pattern in a type match ([functions.md §T9.11](functions.md#t9-11)) |
| `finish` | before the name of a record under construction; `finish(` is a call ([statements.md §S2.3](statements.md#s2-3)) |

```vl
import { stdout } from "std:io"
let as = 6
let to = 2
let in = 3
stdout.writeLine(as + to + in) // prints 11
```

```vl
import { stdout } from "std:io"
type R = { readonly: i32 }
const r: R = { readonly: 3 }
stdout.writeLine(r.readonly) // prints 3
```

## 4. Statement separation

<a id="l4-1"></a>**L4.1** A statement ends at a `;` or at a newline, unless the next line continues it
([L4.2](#l4-2), [L4.3](#l4-3)). Two statements or declarations on one line with neither between them
are refused, and `vl fmt` inserts the `;`.

```vl
import { stdout } from "std:io"
const a = 1; const b = 2; stdout.writeLine(a + b) // prints 3
```

`vl fmt` rewrites this example: it separates the two statements with `;`.

```vl layout
const a = 1 const b = 2 // refused: expected `;` or a newline between two statements on one line
```

A token that can continue the statement does: `-2` after `1` is a subtraction, not a new statement.

`vl fmt` rewrites this example: it spaces the operator, `1 - 2`.

```vl layout
const a = 1 -2
print(a) // prints -1
```

> Why: two statements with nothing between them read as one, and VL ships wasm, not source, so
> leaving the separator out saves nothing. Go, Swift and Python refuse it everywhere; TypeScript,
> Rust and Zig refuse it only after a statement that does not end in `}`, and VL makes no such
> exception. `vl fmt`'s `;` is the wrong fix where an operator was dropped (`price tax()`), which
> the refusal shows before the formatter runs.

<a id="l4-2"></a>**L4.2** A newline does not end an expression when the next line begins with a token that
cannot begin an expression: a binary operator other than `-`, `.`, or `?.`. The line
continues the previous expression.

```vl
import { stdout } from "std:io"
function doubled(self: i32): i32 { return self * 2 }
function plusOne(self: i32): i32 { return self + 1 }
const totalWidthOfEverything = 120
const anotherQuiteLongMeasurement = 30
const remaining = totalWidthOfEverything
  + anotherQuiteLongMeasurement
  + totalWidthOfEverything
const startingValue = 3
const chained = startingValue
  .doubled()
  .plusOne()
  .doubled()
  .plusOne()
  .doubled()
  .plusOne()
stdout.writeLine(remaining) // prints 270
stdout.writeLine(chained) // prints 31
```

> Why: The continuing tokens are exactly those that can never begin an expression, so every line
> they join was a parse error before and no program changes meaning, while a long chain or condition
> can break across lines. `!`, `(`, `[`, `{`, an identifier and a literal can each begin a
> statement, so a line starting with one does not continue.

<a id="l4-3"></a>**L4.3** A line beginning with `-` continues the previous expression only when whitespace
follows the `-`. A `-` touching its operand starts a new statement.

```vl
import { stdout } from "std:io"
function f(): i32 {
  const totalWidthOfEverything = 120
  const anotherQuiteLongMeasurement = 30
  const difference = totalWidthOfEverything
    - anotherQuiteLongMeasurement
    - totalWidthOfEverything // binary: difference is -30
  return -difference // a new statement, the block's value
}
stdout.writeLine(f()) // prints 30
```

> Why: A `-x` line is a legal statement, and a block's last statement is its value, so continuing on
> every leading `-` would silently turn `f()` then `-x` into a subtraction. Spacing tells the two
> apart: nobody writes a negation as `- x`, and nobody writes a broken subtraction as `-x`, and
> Swift and Scala 3 decide the same way.

<a id="l4-4"></a>**L4.4** Inside an open `(`, `[` or object-literal `{`, a newline before a binary operator
is whitespace.

> Why: Inside an open bracket no statement can end and a newline never separates elements, so
> reading a newline before a binary operator as whitespace reinterprets no legal program. A `{ }`
> block inside the bracket holds statements again, so the rule stops there.

## 5. Numeric literals

<a id="l5-1"></a>**L5.1** A decimal integer literal is digits, optionally separated by single `_`. A `_` may
appear only between two digits. A leading `0` does not make a literal octal.

```vl
import { stdout } from "std:io"
stdout.writeLine(1_000) // prints 1000
stdout.writeLine(017) // prints 17
stdout.writeLine(1__0) // refused: `_` may only separate digits in a numeric literal
```

<a id="l5-2"></a>**L5.2** A radix literal is `0x`, `0b` or `0o` followed by digits of that base. The prefix
letter may be either case. Its type and value follow the bit-pattern rule ([types.md §T2.3](types.md#t2-3)).

```vl
import { stdout } from "std:io"
stdout.writeLine(0x10 + 0b11 + 0o7) // prints 26
stdout.writeLine(0XFF) // prints 255
```

<a id="l5-3"></a>**L5.3** A float literal has a fraction (`1.5`), an exponent (`1e3`, `2.5E-1`), or both.
The fraction needs a digit on each side of the `.`.

```vl
import { stdout } from "std:io"
stdout.writeLine(1.5e2) // prints 150
stdout.writeLine(.5) // refused: expected an expression but found DOT
```

<a id="l5-4"></a>**L5.4** A literal's type comes from its context ([types.md §T2](types.md#t2)).

## 6. Char literals

<a id="l6-1"></a>**L6.1** `'c'` is exactly one character between single quotes, on one line. Its value is
the character's Unicode code point, as an `i32`. Char literals take the same escapes as
strings.

```vl
import { stdout } from "std:io"
stdout.writeLine('a') // prints 97
stdout.writeLine('é') // prints 233
stdout.writeLine('ab') // refused: Char literal must contain exactly one character
stdout.writeLine('') // refused: Empty char literal
```

## 7. String literals

<a id="l7-1"></a>**L7.1** A string literal is enclosed in `"`. It may span lines, and a raw line break inside
it is part of the string. A `\` immediately before a line break removes the break and the
next line's leading whitespace.

```vl
import { stdout } from "std:io"
const t = "joined \
    here"
stdout.writeLine(t) // prints joined here
```

> Why: The line-continuation rule is Rust's: a long literal can be laid out with the code that holds
> it without the layout becoming part of the string.

<a id="l7-2"></a>**L7.2** The escapes are `\n \t \r \\ \" \' \0 \b \f \v`, `\xHH`, `\uHHHH` and `\u{H…}`
(one to six hex digits, at most `0x10FFFF`). Any other character after `\` is refused.

```vl
import { stdout } from "std:io"
stdout.writeLine("a\qb") // refused: Unknown escape sequence
```

<a id="l7-3"></a>**L7.3** `\{expr}` inside a string interpolates the value of `expr`. `${…}` has no meaning
and is ordinary text.

```vl
import { stdout } from "std:io"
const x = 3
stdout.writeLine("a\{x}b") // prints a3b
stdout.writeLine("${x} costs $5") // prints ${x} costs $5
```

> Why: The hole trigger lives in the escape namespace, as Swift's does: `\{` is otherwise an invalid
> escape, so holes change the meaning of no other string, and `{` and `$` stay ordinary characters
> that no JSON or format literal has to escape.

<a id="l7-3a"></a>**L7.3a** A hole renders a `string` as itself, and every numeric primitive (`i32`, `i64`,
`f32`, `f64`) and `boolean` through `std:fmt`, whatever the file imports or declares. A hole over a declared record, newtype or
union calls that type's home renderer: the `toString(self: T)` declared in the module that
declares `T`, with `self` its one parameter. It needs no import or export. A union with no
renderer of its own renders by the member the value is. Any other hole is refused, a nullable
one included.

```vl
import { stdout } from "std:io"
type P = { x: i32 }
function toString(self: P): string { return "P" }
const p: P = { x: 1 }
stdout.writeLine("p=\{p}") // prints p=P
const x: f32 = 2.5
stdout.writeLine("x=\{x}") // prints x=2.5
```

> Why: A literal's meaning must not depend on the file's imports, so a hole is not resolved like a
> call: a primitive renders through `std:fmt`, and a user type through the renderer in its declaring
> module, which is unique program-wide. A `toString(self: T)` elsewhere serves that file's method
> calls, never a hole, so an import or a local function cannot change a message.

<a id="l7-3b"></a>**L7.3b** A float renders, in a hole or through `print` (**[planned]** in a hole alone), as the shortest decimal that reads back
as the same value at its own width: an `f32` at `f32`, an `f64` at `f64`. Rendered text is
observable output, so this rule is one-way.

```vl
import { stdout } from "std:io"
stdout.writeLine(0.1 as f32) // prints 0.1
```

> Why: Rendering an `f32` at `f64` width would print `0.10000000149011612` for a value written
> `0.1`. The shortest decimal that reads back at the value's own width is the text the author wrote,
> and it still round-trips.

<a id="l7-4"></a>**L7.4** A backtick is not a string delimiter and is refused.

> Why: A backtick literal added nothing but a literal newline, which `"…"` holds, so VL has one
> string form and one string grammar.

## 8. Labels

<a id="l8-1"></a>**L8.1** `@name` is a label. It marks a block or loop and is the operand of `break` and
`continue` ([statements.md](statements.md)). A bare `@` is refused.

```vl
import { stdout } from "std:io"
let n = 0
@outer while n < 10 {
  n += 1
  if n == 3 { break @outer }
}
stdout.writeLine(n) // prints 3
```

> Why: With `name:` as a label, `{ a: { b } }` needs a rule to tell a label from an object field,
> and every such rule misreads some program. `@` is otherwise unused (`'` is VL's character quote),
> so a label is lexically distinct and `{ name: … }` is always an object literal.

## 9. Operators and punctuation

<a id="l9-1"></a>**L9.1** The operator and punctuation tokens are:

    +  -  *  /  %  ^  =  !  >  <  (  )  {  }  [  ]  ,  ;  .  :  |  &  ?  ~
    ++  --  +=  -=  *=  /=  %=  &=  |=  ^=  <<  >>  &&  ||  ?.  ??  ==  !=  >=  <=
    <<=  >>=  >>>  ...  >>>=  ===  !==

Where several tokens could match, the lexer takes the longest. The lone `?` is used only
for an optional parameter (`b?: i32`). Their meanings are given in [expressions.md](expressions.md).

The arrow of a function type and a lambda, and of a `match` arm, is the one token `=>`. `= >`
with a space between is refused, as `= =` is.

```vl
const f = (x: i32): i32 = > x + 1 // refused: the arrow is the one token `=>`: write `=` and `>` with nothing between them
```

> Why: Every other multi-character operator is one token, so `=>` is one too, and a space inside it
> is refused as it is inside `==`.

<a id="l9-2"></a>**L9.2** `===` and `!==` are reference identity ([expressions.md §E3.4](expressions.md#e3-4)).

```vl
import { stdout } from "std:io"
const a = [1]
const b = [1]
stdout.writeLine(a === b) // prints false
stdout.writeLine(a === a) // prints true
```

> Why: `==` compares values, so asking whether two names hold the same object needs its own
> operator, and `===` is the spelling JavaScript and Kotlin readers already know.
