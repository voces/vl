# Lexical structure

How the text of a program is read: comments, names, literals, and where a statement ends.

## 1. Source text

### <a id="l1-1"></a>**L1.1** Files

A source file is UTF-8 text. CRLF and a single CR each count as one line break. Messages give the
line and column, counted from 1.

### <a id="l1-2"></a>**L1.2** Characters beyond ASCII

These may stand only in strings, char literals and comments. Anywhere else they are refused:

```vl
const café = 1 // refused: Unexpected character 'é'
```

## 2. Comments

### <a id="l2-1"></a>**L2.1** `//` and `///`

`//` starts a comment that runs to the end of the line. `///` starts a doc comment, which belongs to
the declaration below it (`docs/guide/doc-comments.md`).

```vl
/// adds one
function inc(x: i32): i32 { return x + 1 } // trailing comment
print(inc(1)) // prints 2
```

### <a id="l2-2"></a>**L2.2** No block comments

`/* … */` is refused. Start each line with `//`.

```vl
/* block */ // refused: VL has no block comments; start each line with `//`
```

> Why: With one form, every line can be read by itself, and the formatter, doc comments and checks of
> comments stay simple.

## 3. Names and keywords

### <a id="l3-1"></a>**L3.1** Names

A name starts with a letter or `_`, and goes on with letters, digits or `_`. Only the letters `A` to
`Z` and `a` to `z` count.

### <a id="l3-2"></a>**L3.2** Keywords

These words cannot be used as names:

    await break const continue else export extern false for function if
    import is let match null return true type while

A label may still use one, as in `@for` ([L8.1](#l8-1)), and `type`, `is` and `match` may name a field
([grammar.md G7](grammar.md#g7)).

```vl
let match = 1 // refused: `match` is a keyword and can't name a variable — rename it
```

### <a id="l3-3"></a>**L3.3** Words with a meaning in one place

These words mean something only in the place shown. Elsewhere they are ordinary names:

| word | place |
| --- | --- |
| `as` | after an expression, for a cast |
| `in` | the head of a `for` loop |
| `to`, `until`, `step` | the range of a `for` loop |
| `from` | an `import` or re-export |
| `new` | after `=` in a `type` declaration |
| `flat` | before `type` |
| `typeof` | before a name where a type is expected ([functions.md §T11.1](functions.md#t11-1)) |
| `readonly` | before the type of a list, record, map or set, before a field name in a record type ([records.md §T4.9](records.md#t4-9)), or between `export` and `let` ([modules.md §M2.3a](modules.md#m2-3a)) |
| `field` | after `for` when a name other than `in` follows it, in a statement or a record literal ([functions.md §T9.12](functions.md#t9-12)) |
| `member` | after `for` when a name other than `in` follows it ([functions.md §T9.12a](functions.md#t9-12a)) |
| `infer` | before a name in the pattern of a type match ([functions.md §T9.11](functions.md#t9-11)) |
| `refuse` | before a string literal, as the body of an arm in a type match, or as the whole block of a branch of a type test; `refuse(` is a call ([functions.md §T9.11](functions.md#t9-11)) |
| `record`, `union` | as a pattern in a type match ([functions.md §T9.11](functions.md#t9-11)) |
| `finish` | before the name of a record that is being built; `finish(` is a call ([statements.md §S2.3a](statements.md#s2-3a)) |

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

## 4. Where a statement ends

### <a id="l4-1"></a>**L4.1** At a `;` or a new line

A `;` or the end of the line ends a statement, unless the next line continues it ([L4.2](#l4-2),
[L4.3](#l4-3)).

```vl
const a = 1; const b = 2; print(a + b) // prints 3
```

Two statements on one line need a `;`. `vl fmt` adds it to this example:

```vl layout
const a = 1 const b = 2 // refused: expected `;` or a newline between two statements on one line
```

On one line, whatever can continue the statement does. So `-2` after `1` is a subtraction. `vl fmt`
writes this one as `1 - 2`:

```vl layout
const a = 1 -2
print(a) // prints -1
```

> Why: Two statements with nothing between them look like one. There is no exception after a `}`. If an
> operator was forgotten, as in `price tax()`, a `;` is the wrong fix. The error shows that before the
> formatter runs.

### <a id="l4-2"></a>**L4.2** Lines that continue the one above

If a line starts with something that cannot start an expression, it continues the line above. That
is `.`, `?.`, or an operator that stands between two operands, such as `+`, `&&` or `is`. The one
exception is `-` ([L4.3](#l4-3)). A line that ends in an operator between two
values, such as `+` or `&&`, or in `=>` goes on in the next line too.

```vl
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
print(remaining) // prints 270
print(chained) // prints 31
```

If the line above could end there, a line that starts with `!`, `(`, `[`, `{`, a name or a literal
starts a new statement.

> Why: A long chain or condition can then be split over lines. Such a line could mean nothing by itself, so
> there is no doubt about it.

### <a id="l4-3"></a>**L4.3** Lines that start with `-`

With white space after the `-`, the line continues the one above, as a subtraction. Without one, it
starts a new statement:

```vl
function f(): i32 {
  const totalWidthOfEverything = 120
  const anotherQuiteLongMeasurement = 30
  const difference = totalWidthOfEverything
    - anotherQuiteLongMeasurement
    - totalWidthOfEverything // binary: difference is -30
  return difference
}
print(f()) // prints -30
```

```vl
function g(n: i32): i32 {
  const opposite = if n > 0 {
    print("positive")
    -n // a new statement, and the value of the block
  } else { 0 }
  return opposite
}
print(g(3)) // prints positive, -3
```

> Why: `-x` on its own line is a statement, and may be the value of a block. If every `-` continued the line
> above, `f()` followed by `-x` would silently become a subtraction. Nobody writes a negative number as
> `- x`.

### <a id="l4-4"></a>**L4.4** Inside brackets

Inside an open `(`, `[` or the `{` of a record literal, a line break before an operator between two
values means nothing. Inside such brackets, a `-` that starts a line is a subtraction, even without white space
after it:

```vl layout
const width = (10
  -2)
print(width) // prints 8
```

In a `{ }` block inside such brackets, the ordinary rules apply again.

> Why: No statement can end inside brackets, and a line break never separates elements there.

## 5. Number literals

### <a id="l5-1"></a>**L5.1** Whole numbers

A whole number is written in digits. You can put a single `_` between two digits. A `0` in front has
no special meaning.

```vl
print(1_000) // prints 1000
print(017) // prints 17
print(1__0) // refused: `_` may only separate digits in a numeric literal
```

### <a id="l5-2"></a>**L5.2** Hex, binary and octal

These start with `0x`, `0b` or `0o`, followed by digits of that base. The letter can also be a
capital. They stand for bits, and [types.md §T2.3](types.md#t2-3) says what type and value they
have.

```vl
print(0x10 + 0b11 + 0o7) // prints 26
print(0XFF) // prints 255
```

### <a id="l5-3"></a>**L5.3** Floats

A float has a fraction (`1.5`), an exponent (`1e3`, `2.5E-1`), or both. There must be a digit on
each side of the `.`.

```vl
print(1.5e2) // prints 150
print(.5) // refused: expected an expression but found `.`
```

### <a id="l5-4"></a>**L5.4** The type of a number

It depends on where the number is used ([types.md §T2](types.md#t2)).

## 6. Char literals

### <a id="l6-1"></a>**L6.1** `'c'`

One character between single quotes is an `i32`: the character's Unicode code point. It must be
exactly one, on one line. The escapes are those of strings ([L7.2](#l7-2)).

```vl
print('a') // prints 97
print('é') // prints 233
print('ab') // refused: Char literal must contain exactly one character
print('') // refused: Empty char literal
```

## 7. String literals

### <a id="l7-1"></a>**L7.1** Strings and line breaks

A string is written between `"` and `"`. It can run over several lines, and the line breaks are then
part of it. A `\` at the end of a line removes the line break and the white space at the start of
the next line:

```vl
const t = "joined \
    here"
print(t) // prints joined here
```

> Why: You can then lay out a long string together with the code around it, without changing the string.

### <a id="l7-2"></a>**L7.2** Escapes

| escape | stands for |
| --- | --- |
| `\n` `\t` `\r` `\b` `\f` `\v` `\0` | control characters |
| `\\` `\"` `\'` | the character itself |
| `\xHH`, `\uHHHH` | the character with that hex code |
| `\u{H…}` | the same, with one to six hex digits, up to `0x10FFFF` |

Any other character after a `\` is refused:

```vl
print("a\qb") // refused: Unknown escape sequence
```

The numbers `0xD800` to `0xDFFF` stand for no character, so an escape with one is refused. JavaScript and JSON write
a character above `0xFFFF` as two of them. In VL it is one escape:

```vl
print("\u{1F600}".cpLen()) // prints 1
```

```vl
print("\uD83D\uDE00") // refused: a surrogate (0xD800 to 0xDFFF) is half of a character
```

For the number itself, write `0xD83D`, not a char literal.

> Why: A string literal is always valid UTF-8 ([types.md §T1.7](types.md#t1-7)), which has no form for half a character.
> Reading a pair as one character would be a second way to write it.

### <a id="l7-3"></a>**L7.3** Values in a string

`\{expr}` puts the value of `expr` into the string:

```vl
const x = 3
print("a\{x}b") // prints a3b
print("${x} costs $5") // prints ${x} costs $5
print("\{0xFFFFFFFF}") // prints -1
```

- **A number literal there** has the type that it has where no type is asked for ([types.md
  §T2.1](types.md#t2-1), [§T2.3](types.md#t2-3)).
- **`${…}`** is ordinary text.

> Why: `\{` is not used for anything else, so strings with `{` or `$` in them, such as JSON or formats, need
> no escapes.

### <a id="l7-3a"></a>**L7.3a** How a value is written

- **A `string`** is put in as it is.
- **A number or a `boolean`** is written as `std:fmt` writes it, whatever the file imports or
  declares. This goes for `i32`, `i64`, `u32`, `u64`, `f32`, `f64` and `boolean`.
- **A declared record, `new` type or union** is written by its own `toString(self: T)`: a function
  with that one parameter, in the module that declares `T`. You need not export or import it.
- **A union without a `toString` of its own** is written as the member that the value is. Each of its
  members must be one that a string takes. If a member is a declared union with a `toString`, that
  writes it.

```vl
type P = { x: i32 }
function toString(self: P): string { return "P" }
const p: P = { x: 1 }
print("p=\{p}") // prints p=P
const x: f32 = 2.5
print("x=\{x}") // prints x=2.5
```

```vl
function show(v: i32 | string): string { return "<\{v}>" }
print(show(4)) // prints <4>
```

Everything else is refused, also a value that may be `null`.

```vl
function f(v: i32 | i32[]): string { return "\{v}" } // refused: an interpolation hole is `string`, … or a type whose own module declares `toString(self: T): string`
```

For the text of any value while you debug, use `inspect` ([std.md §STD3.6c](std.md#std3-6c)).

> Why: What a string means should not depend on the file's imports. In the whole program there is one
> `toString` that counts for a type. One declared elsewhere works as a method in its file, but never changes
> how a string is written.

> Status: partial: a union that holds a declared union with a `toString` of its own beside another type is refused.

### <a id="l7-3b"></a>**L7.3b** How a float is written

A float is written with as few digits as are needed to read the same value back. For an `f32`, that
means the same `f32`, and for an `f64` the same `f64`. This goes for `print` as well as for `\{…}`
(**[planned]** for `\{…}` alone).

```vl
print(0.1 as f32) // prints 0.1
```

> Why: You get back the text that you wrote. If an `f32` were written with the digits of an `f64`, `0.1` would
> print as `0.10000000149011612`.

### <a id="l7-4"></a>**L7.4** No backtick strings

A backtick does not start a string, and is refused.

> Why: The only thing it would add is a line break in a string, and `"…"` can have those.

## 8. Labels

### <a id="l8-1"></a>**L8.1** `@name`

`@name` is a label. It stands before a loop or block, and after `break` or `continue`
([statements.md](statements.md)). The name may be a keyword, as in `@for while …`, because
the `@` already marks it as a label. An `@` by itself is refused.

```vl
let n = 0
@outer while n < 10 {
  n += 1
  if n == 3 { break @outer }
}
print(n) // prints 3
```

> Why: If labels were written `name:`, `{ a: { b } }` could be a record or a block. `@` is not used for
> anything else, so `{ name: … }` is always a record.

## 9. Operators and punctuation

### <a id="l9-1"></a>**L9.1** The symbols

    +  -  *  /  %  ^  =  !  >  <  (  )  {  }  [  ]  ,  ;  .  :  |  &  ?  ~
    ++  --  +=  -=  *=  /=  %=  &=  |=  ^=  <<  >>  &&  ||  ?.  ??  ==  !=  >=  <=
    ~/  ~/=  <<=  >>=  >>>  ...  >>>=  ===  !==

[expressions.md](expressions.md) says what they mean. Where several could be read, VL takes the
longest. A single `?` is only for an optional parameter (`b?: i32`).

The arrow of a function type, a lambda or a `match` arm is one symbol, `=>`. You cannot put a space
in it, and neither can you in `==`:

```vl
const f = (x: i32): i32 = > x + 1 // refused: the arrow is the one token `=>`: write `=` and `>` with nothing between them
```

> Why: Every other operator of several characters is one symbol, so the arrow is too.

### <a id="l9-2"></a>**L9.2** `===`

`===` and `!==` ask whether two values are the very same object ([expressions.md
§E3.4](expressions.md#e3-4)).

```vl
const a = [1]
const b = [1]
print(a === b) // prints false
print(a === a) // prints true
```

> Why: `==` compares what is inside, so this question needs its own operator. Readers know this one from other
> languages.
