# Lexical structure

## 1. Source text

<a id="l1-1"></a>**L1.1** A source file is UTF-8 text. CRLF and a lone CR each count as one line break.
Diagnostics report a 1-based line and column.

<a id="l1-2"></a>**L1.2** Non-ASCII characters may appear only inside string literals, char literals and
comments. Anywhere else, one is refused.

```vl
const café = 1   // refused: Unexpected character 'é'
```

## 2. Comments

<a id="l2-1"></a>**L2.1** `//` starts a comment that runs to the end of the line. `///` starts a doc comment,
which attaches to the declaration that follows it (`docs/guide/doc-comments.md`).

```vl layout
/// adds one
function inc(x: i32): i32 { return x + 1 }   // trailing comment
print(inc(1))                         // prints 2
```

<a id="l2-2"></a>**L2.2** There are no block comments: VL has one comment form. `/*` is refused, with a message
saying to start each line with `//`.

> Status: the refusal reads "expected an expression but found SLASH" (D18504).

```vl
// diverges: D18504
/* block */   // refused: VL has no block comments; start each line with `//`
```

> Ruling: coordinator 2026-12-05 ([DECISIONS.md §"OPEN-QUESTIONS batch 2: four spec questions"](../../DECISIONS.md#open-questions-batch-2-four-spec-questions-coordinator-rulings-2026-12-05), Q1 (a)).

## 3. Identifiers and keywords

<a id="l3-1"></a>**L3.1** An identifier is `[A-Za-z_][A-Za-z0-9_]*`.

<a id="l3-2"></a>**L3.2** The following words are reserved and may not name anything:

    await break const continue else export extern false for function if
    import is let match null return true type while

```vl
let match = 1   // refused: `match` is a keyword and can't name a variable — rename it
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
| `readonly` | before a type with slots (a list, a record, a map or a set), or before a field name in a record type ([types.md §T4.9](types.md#t4-9)) |

```vl
let as = 6
let to = 2
let in = 3
print(as + to + in) // prints 11
```

```vl
type R = { readonly: i32 }
const r: R = { readonly: 3 }
print(r.readonly) // prints 3
```

## 4. Statement separation

<a id="l4-1"></a>**L4.1** A `;` always ends a statement. A newline ends one unless the next line continues it
([L4.2](#l4-2), [L4.3](#l4-3)). Neither is required: a statement also ends where the next token cannot
continue it, so statements may abut on one line. Most languages need a `;` between two statements
on one line (Swift, Kotlin, JavaScript, Rust, Zig); VL does not. Allowing abutment is one-way:
requiring a separator later would refuse `let a = 1 let b = 2`.

```vl layout
let a = 1; let b = 2; print(a + b)   // prints 3
```

```vl layout
let a = 1 let b = 2
print(a + b) // prints 3
```

A token that can continue the statement does: `-2` after `1` is a subtraction, not a new statement.

```vl layout
const a = 1 -2
print(a) // prints -1
```

> Why: a newline carries meaning only where leaving it out would be ambiguous, so the author
> never has to separate statements that cannot be read as one.

<a id="l4-2"></a>**L4.2** A newline does not end an expression when the next line begins with a token that
cannot begin an expression: a binary operator other than `-`, `.`, or `?.`. The line
continues the previous expression.

```vl layout
const a = 1
  + 2
const s = "abc"
  .length
print(a + s)   // prints 6
```

> Ruling: owner 2026-09-02, [DECISIONS.md §"A leading `.` on a new line continues the chain"](../../DECISIONS.md#a-leading--on-a-new-line-continues-the-chain-owner-2026-09-02);
> owner 2026-09-04 ("B"), §"A line beginning with a token that cannot start an expression
> continues the previous expression".

<a id="l4-3"></a>**L4.3** A line beginning with `-` continues the previous expression only when whitespace
follows the `-`. A `-` touching its operand starts a new statement.

```vl layout
function f(): i32 {
  const a = 10
    - 2          // binary: a is 8
  return -a             // a new statement, the block's value
}
print(f())       // prints -8
```

> Ruling: owner 2026-10-05 (sunpa SP-040), [DECISIONS.md §"A line-leading `-` continues only
> when whitespace follows it"](../../DECISIONS.md#a-line-leading---continues-only-when-whitespace-follows-it-d3698-2026-10-05) (D3698).

<a id="l4-4"></a>**L4.4** Inside an open `(`, `[` or object-literal `{`, a newline before a binary operator
is whitespace.

> Ruling: [DECISIONS.md §"Newlines inside brackets are whitespace before a binary operator"](../../DECISIONS.md#newlines-inside-brackets-are-whitespace-before-a-binary-operator-d1581-2026-09-04)
> (D1581).

## 5. Numeric literals

<a id="l5-1"></a>**L5.1** A decimal integer literal is digits, optionally separated by single `_`. A `_` may
appear only between two digits. A leading `0` does not make a literal octal.

```vl
print(1_000)   // prints 1000
print(017)     // prints 17
print(1__0)    // refused: `_` may only separate digits in a numeric literal
```

<a id="l5-2"></a>**L5.2** A radix literal is `0x`, `0b` or `0o` followed by digits of that base. The prefix
letter may be either case. Its type and value follow the bit-pattern rule ([types.md §T2.3](types.md#t2-3)).

```vl
print(0x10 + 0b11 + 0o7) // prints 26
print(0XFF)              // prints 255
```

<a id="l5-3"></a>**L5.3** A float literal has a fraction (`1.5`), an exponent (`1e3`, `2.5E-1`), or both.
The fraction needs a digit on each side of the `.`.

```vl
print(1.5e2)   // prints 150
print(.5)      // refused: expected an expression but found DOT
```

<a id="l5-4"></a>**L5.4** A literal's type comes from its context ([types.md §T2](types.md#t2)).

## 6. Char literals

<a id="l6-1"></a>**L6.1** `'c'` is exactly one character between single quotes, on one line. Its value is
the character's Unicode code point, as an `i32`. Char literals take the same escapes as
strings.

```vl
print('a')    // prints 97
print('é')    // prints 233
print('ab')   // refused: Char literal must contain exactly one character
print('')     // refused: Empty char literal
```

## 7. String literals

<a id="l7-1"></a>**L7.1** A string literal is enclosed in `"`. It may span lines, and a raw line break inside
it is part of the string. A `\` immediately before a line break removes the break and the
next line's leading whitespace.

```vl
const t = "joined \
    here"
print(t) // prints joined here
```

<a id="l7-2"></a>**L7.2** The escapes are `\n \t \r \\ \" \' \0 \b \f \v`, `\xHH`, `\uHHHH` and `\u{H…}`
(one to six hex digits, at most `0x10FFFF`). Any other character after `\` is refused.

```vl
print("a\qb")   // refused: Unknown escape sequence
```

<a id="l7-3"></a>**L7.3** `\{expr}` inside a string interpolates the value of `expr`. `${…}` has no meaning
and is ordinary text.

```vl
const x = 3
print("a\{x}b")        // prints a3b
print("${x} costs $5") // prints ${x} costs $5
```

> Ruling: owner 2026-09-01, [DECISIONS.md §"ONE hole syntax, `\{expr}`"](../../DECISIONS.md#one-hole-syntax-expr-in-both-quoted-forms--the-trigger-lives-in-the-escape-namespace-owner-2026-09-01-ok-do-).

<a id="l7-3a"></a>**L7.3a** A hole renders a `string` as itself, and every numeric primitive (`i32`, `i64`,
`f32`, `f64`) and `boolean` through `std:fmt`, whatever the file imports or declares. A hole over a declared record, newtype or
union calls that type's home renderer: the `toString(self: T)` declared in the module that
declares `T`, with `self` its one parameter. It needs no import or export. A union with no
renderer of its own renders by the member the value is. Any other hole is refused, a nullable
one included.

```vl
type P = { x: i32 }
function toString(self: P): string { return "P" }
const p: P = { x: 1 }
print("p=\{p}") // prints p=P
const x: f32 = 2.5
print("x=\{x}") // prints x=2.5
```

> Ruling: coordinator 2026-12-05, every numeric primitive renders in a hole, `f32` included.

> Ruling: coordinator 2026-12-03, [DECISIONS.md §"An interpolation hole over a user type calls
> the type's home renderer"](../../DECISIONS.md#an-interpolation-hole-over-a-user-type-calls-the-types-home-renderer-coordinator-ruled-2026-12-03).

<a id="l7-3b"></a>**L7.3b** A float renders, in a hole or through `print`, as the shortest decimal that reads back
as the same value at its own width: an `f32` at `f32`, an `f64` at `f64`. Rendered text is
observable output, so this rule is one-way.

```vl
print(0.1 as f32) // prints 0.1
```

> Ruling: coordinator 2026-12-05, after the owner's `print(0.1 as f32)`.

<a id="l7-4"></a>**L7.4** A backtick is not a string delimiter and is refused.

> Ruling: owner 2026-09-06, open-rulings.md §backtick-strings-second-form. VL has one string
> form, which may span lines.

## 8. Labels

<a id="l8-1"></a>**L8.1** `@name` is a label. It marks a block or loop and is the operand of `break` and
`continue` ([statements.md](statements.md)). A bare `@` is refused.

```vl
let n = 0
@outer while n < 10 {
  n += 1
  if n == 3 { break @outer }
}
print(n) // prints 3
```

> Ruling: owner 2026-09-30, [DECISIONS.md §"A label is `@name`, and `{ name: … }` is always an
> object"](../../DECISIONS.md#a-label-is-name-and--name---is-always-an-object-owner-ruling-2026-09-30--d3374) (D3374).

## 9. Operators and punctuation

<a id="l9-1"></a>**L9.1** The operator and punctuation tokens are:

    +  -  *  /  %  ^  =  !  >  <  (  )  {  }  [  ]  ,  ;  .  :  |  &  ?  ~
    ++  --  +=  -=  *=  /=  %=  &=  |=  ^=  <<  >>  &&  ||  ?.  ??  ==  !=  >=  <=
    <<=  >>=  >>>  ...  >>>=  ===  !==

Where several tokens could match, the lexer takes the longest. The lone `?` is used only
for an optional parameter (`b?: i32`). Their meanings are given in [expressions.md](expressions.md).

The arrow of a function type and a lambda, and of a `match` arm, is the one token `=>`. `= >`
with a space between is refused, as `= =` is.

> Status: `=>` is lexed as `=` then `>`, so `= >` is accepted (D18503).

```vl
// diverges: D18503
const f = (x: i32): i32 = > x + 1   // refused: expected an expression but found `>`
```

> Ruling: coordinator 2026-12-05 ([DECISIONS.md §"OPEN-QUESTIONS batch 2: four spec questions"](../../DECISIONS.md#open-questions-batch-2-four-spec-questions-coordinator-rulings-2026-12-05), Q6 (a)).

<a id="l9-2"></a>**L9.2** `===` and `!==` are reference identity ([expressions.md §E3.4](expressions.md#e3-4)).

```vl
const a = [1]
const b = [1]
print(a === b) // prints false
print(a === a) // prints true
```

> Ruling: owner 2026-09-01, [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "Referential identity is
> `===`/`!==`"; built 2026-11-14 (D15975).
