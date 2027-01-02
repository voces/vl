# Types

Every value in VL has one type, and `vl check` knows it before the program runs. VL compares records and
other types by what is in them, not by their names. You can leave out an annotation wherever VL can work
the type out.

> Why: Leaving out an annotation hides a type but does not leave it open. An unannotated variable still
> gets one exact type, and there is no `dynamic` type.

This chapter covers primitive types, literals and unions. Records, nullable types, lists and maps
are in [records.md](records.md); function types, generics, aliases, nominal types and `typeof` are
in [functions.md](functions.md).

## <a id="t1"></a>T1. Primitive types

### <a id="t1-1"></a>**T1.1** The primitive types

| type | values |
| --- | --- |
| `i32` | 32-bit signed integers |
| `i64` | 64-bit signed integers |
| `u32`, `u64` | 32- and 64-bit unsigned integers: 0 to 4294967295, and 0 to 18446744073709551615 ([T1.8](#t1-8)) |
| `f32` | 32-bit floating-point numbers (IEEE 754 single precision) |
| `f64` | 64-bit floating-point numbers (IEEE 754 double precision) |
| `boolean` | `true`, `false` |
| `string` | text that cannot be changed ([T1.7](#t1-7)); a string is a value, not a shared reference |
| `void` | the result of a function that returns nothing ([T1.4](#t1-4)) |
| `null` | the absence of a value ([T5](records.md#t5)) |
| `never` | no values ([T1.5](#t1-5)) |
| `u8`, `i8`, `u16`, `i16` | 8- and 16-bit integers ([T1.3](#t1-3)) |
| `v128` | a 128-bit SIMD vector, built with `std:simd` |

### <a id="t1-2"></a>**T1.2** Integer overflow

Integer arithmetic wraps around when a result does not fit. Dividing an integer by zero stops the program,
and so does dividing the smallest `i32` or `i64` by `-1`, because the result does not fit. Division is described
in [expressions.md §E2.3](expressions.md#e2-3).

> Why: Wrapping is what the hardware does and what systems languages do. A program that needs to detect or
> limit overflow calls a library function.

### <a id="t1-3"></a>**T1.3** Small integers: `u8`, `i8`, `u16`, `i16`

Use these for whole numbers in a small range, and to save memory in lists and `flat` records.

| type | holds |
| --- | --- |
| `u8` | 0 to 255 |
| `i8` | -128 to 127 |
| `u16` | 0 to 65535 |
| `i16` | -32768 to 32767 |

They can be used wherever a type can. In a list and in a `flat` record each number takes one or two bytes.
Anywhere else it takes as much room as an `i32`.

**A small integer can be used wherever an `i32` can.** An operator works on it as on an `i32`, and gives
an `i32`. For one beside a `u32` or a `u64`, see [T1.8a](#t1-8a):

```vl
function twice(b: u8): i32 { return b * 2 }
const bs: u8[] = [200]
print(twice(bs[0])) // prints 400
print(bs[0] + bs[0]) // prints 400
```

> Open question: whether arithmetic on two values of one small type should give that type. Today it gives an `i32`
> ([Q29](OPEN-QUESTIONS.md#q29)).

A `u8[]` is not an `i32[]`, not even a `readonly` one ([records.md §T6.2](records.md#t6-2)). `.map((x) => x)` makes an
`i32[]` of it.

### <a id="t1-3a"></a>**T1.3a** Storing a number in a small integer type

A number can be stored in a small type if its type or the code that gives it shows that it fits. These do:

- a value of a type that has no other numbers, such as a `u8` for an `i16`, or a `1 | 2` for a `u8`
- a constant in the range
- on 32-bit integers, `x & y`, `x | y`, `x ^ y`, `x % n` and `x >>> n`, and for a `u32` also `x >> n`, if the constants
  and types in it show that the result fits: `x & 255`, `x >>> 24`, or `128 | (x & 63)`. `x % 256` is enough for a
  `u32`, but not for an `i32`, which can be negative.
- an `if`, `match` or `??` that gives one of these in each branch

```vl
function low(x: i32): u8 { return x & 255 }
print(low(300)) // prints 44
const n: i8 = 128 // refused: constant 128 does not fit an `i8`: it holds -128 to 127
```

Any other number is refused, also one that a comparison such as `x < 256` has tested, and a `const` that began with
`x & 255`. Say with a cast what happens if it does not fit: `as!` stops the program
([expressions.md §E8.3](expressions.md#e8-3)), and `as%` keeps the low bits ([§E8.4](expressions.md#e8-4)). Or test
it with `is` ([T1.3c](#t1-3c)).

```vl
function put(bs: u8[], v: i32) { bs[0] = v } // refused: a `u8` holds 0 to 255: write `as! u8`
const bs: u8[] = [0]
put(bs, 300)
```

```vl
function put(bs: u8[], v: i32) { bs[0] = v as% u8 }
const bs: u8[] = [0]
put(bs, 300)
print(bs[0]) // prints 44
bs[0] += 1 // refused: a `u8` holds 0 to 255: write `as! u8`
```

> Why: A store that silently drops bits hides a mistake, and an `i64` is not cut to an `i32` either. Which of the
> two you want can't be guessed, so the cast says it.

### <a id="t1-3b"></a>**T1.3b** A small integer where no type is written

A place without a written type that can be written later takes an `i32` from a small integer:

- a `let`, and an unannotated parameter or a loop variable that the code assigns to
- an element, value or field of a new list, map or record

A `const`, another parameter or loop variable, and an inferred result keep the small type. So does a list made only of
whole lists of one small type: `[...bs]`, `[...bs, ...bs]` and `bs.slice(0, 2)` are `u8[]`s, and `[...bs, 7]` is an
`i32[]`.

```vl
const bs: u8[] = [200]
let sum = bs[0]
sum += 100
print(sum) // prints 300
const both = [bs[0], bs[0]]
both[0] = 1000
print(both[0]) // prints 1000
```

**Generic functions.** For a `u8[]`, the `T` of a `T[]` is `u8`, and the function works on bytes. A `T` that only
a single number decides is an `i32`, as in `id(bs[0])` for `function id<T>(x: T): T`. A type written at the call, or
at the place that takes the result, decides otherwise: `id<u8>(bs[0])`, or `const a: u8 = id(bs[0])`.

Inside such a function a variable that begins with a `T` holds `T`s, also a `let` or a loop variable. So a sum needs a
type that you name:

```vl
function sum<T>(xs: T[]): T {
  let t = xs[0]
  for i in 1 until xs.length { t = t + xs[i] }
  return t
}
print(sum([1, 2])) // prints 3
const bs: u8[] = [200, 100]
print(sum(bs)) // refused: `t`: expected u8, got i32
```

Without the `<T>`, as `function sum(xs)`, `t` is an `i32` and the sum is 300.

> Why: A sum that begins with a byte can grow past 255, so a place that can change makes room for it. In a generic
> function the name `T` promises the caller's own type.

### <a id="t1-3c"></a>**T1.3c** Testing for a small integer

For an `i32`, `x is u8` tests the range, and `x` is a `u8` where it holds:

```vl
const bs: u8[] = [0]
function put(x: i32) {
  if x is u8 { bs[0] = x }
  print(bs[0])
}
put(7) // prints 7
put(256) // prints 7
```

A small integer is also an `i32`, and any other small type that holds its value. An `i64`, a `u32`, a `u64` or a float is never a `u8`:
cast it with `as?` ([expressions.md §E8.3](expressions.md#e8-3)). In a `match` on a type, put the `u8` arm before the
`i32` arm, which takes a `u8` too:

```vl
function name<T>(_xs: T[]): string {
  return match T {
    u8 => "u8"
    i32 => "i32"
    _ => "other"
  }
}
const bs: u8[] = [1]
print(name(bs)) // prints u8
print(name([1])) // prints i32
```

### <a id="t1-4"></a>**T1.4** `void`: functions that return nothing

`void` is the result type of a function that returns nothing. You write a call to one as a
statement, and you cannot store its result.

```vl
function f() {}
const v = f() // refused: `f(…)` returns no value (`void`), so it cannot initialize `v`
```

- A function that returns any type can be used where a function returning `void` is expected, unless it may return a
  `Task`, which would be dropped ([statements.md §S1.2a](statements.md#s1-2a)):

```vl
import { Task } from "std:task"

export function f(each: ((i32) => void) => void, save: (i32) => Task<null>) {
  each((n) => save(n).detach())
  each((n) => save(n)) // refused: nobody waits for the task that this function gives
}
```

- A type parameter can be `void`:

```vl
function call<T>(f: () => T): T { return f() }
call(() => print(5)) // prints 5
```

- A named function or a lambda that returns nothing can be used where a function type allows `null` as the
  result. It gives `null` there, but for a `return f()` in a lambda with braces see
  [statements.md §S8.1](statements.md#s8-1). The same holds for a type parameter
  if the result of the called function is written as a union with it as a member, such as `T | Undone`, and every
  function that decides `T` returns nothing:

```vl
type Undone = new { why: string }
let saved = 0
function attempt<T>(f: () => T): T | Undone { return f() }
const r = attempt(() => { saved += 1 }) // `r` is a `null | Undone`
print(r is Undone) // prints false

const tick: () => void = () => 5
const n: i32 | Undone | null = attempt(tick) // refused: argument 1: expected () => null, got () => void
```

  A value of type `() => void` is refused there, because it may hold a function that returns something, as `tick` does.
  `() => tick()` can be used instead.
- `void` itself is not `null`, and nothing can hold it. There is no `void[]`, no `void | T`, and no `void`
  field or map value.

> Why: Because a type parameter can be `void`, a function such as `call` above takes one that returns nothing. Such a
> function gives `null` only where `null` is asked for, so a forgotten `return` is still an error wherever the type that is asked
> for has no `null`.

### <a id="t1-5"></a>**T1.5** `never`: functions that do not return

`never` is the result type of a function that never returns, because it always stops the program or
loops forever.

```vl
import { panic } from "std:panic"

function fail(msg: string): never { panic(msg) }
function f(c: boolean): i32 { return if c { 1 } else { fail("no") } }
print(f(true)) // prints 1
```

A call to such a function ends the path it is on. That is why `f` above gives an `i32`: the branch that
calls `fail` adds nothing to the type of the `if`.

**Where you can write it.** Only as a result: the declared return type of a function or an
`extern function`, or the result of a function type, as in `(string) => never`.

```vl
function f(x: never) {} // refused: `never` has no values
```

**What such a function must do.** Every path in it must end in a call that never returns, such as
`panic(msg)` ([statements.md §S8.2](statements.md#s8-2)), or in a `while true` that no `break` leaves.

> Why: VL never infers `never` as a function's result. Otherwise a function's type would change because its body happens to stop
> the program today.

**A list of `never`.** A type parameter can turn out to be `never` when the argument is an empty
list that nothing writes to. Reading an element of such a list stops the program, as any read past
the end does ([T6.1](records.md#t6-1)). This holds whatever type the value is needed at.

```vl
function first<T>(xs: T[]): T { return xs[0] }
const e = []
const v: i32 = first(e) // traps
print(v)
```

### <a id="t1-6"></a>**T1.6** `boolean` is not a number

No operator turns a `boolean` into a number for you. Write `b as i32`, which gives `0` or `1`.

```vl
const b = true
print((b as i32) + 1) // prints 2
```

```vl
const b = true
print(b + 1) // refused: operator '+' is not defined for boolean and i32
```

`as` works for every number type. There is no `as` from a number to `boolean`: write a comparison.

> Why: A boolean used as a count is usually a mistake. Which numbers count as true has more than one
> answer.

### <a id="t1-7"></a>**T1.7** Strings

A `string` is UTF-8 text. Its length and its indexes count bytes, not characters.

```vl
const s = "héllo"
print(s.length) // prints 6
print(s[1]) // prints 195
print(s.slice(0, 1)) // prints h
print(s.cpLen()) // prints 5
```

| expression | gives |
| --- | --- |
| `s.length` | the number of bytes |
| `s[i]` | the byte at index `i`, a `u8` |
| `s.slice(a, b)` | the text from byte `a` up to, but not including, byte `b` |
| `s.bytes()` | a new `u8[]` with the bytes |
| `s.cpLen()` | the number of code points; `codePoints` in `std:str` lists them |

A string cannot be changed:

```vl
let s = "abc"
s[0] = 65 // refused: index assignment on a string: strings are immutable
```

Reading at an index that is out of range stops the program:

```vl
const s = "abc"
print(s[5]) // traps: index 5 is out of range for length 3
```

**A string can hold bytes that are not valid UTF-8.** A literal and the result of `decodeUtf8` in
`std:utf8` are always valid, and so is what `+` or a `"\{…}"` hole makes from valid strings. These
may not be: a `slice` that cuts a code point in two, `decodeUtf8Unchecked` in `std:bytes`, and text
read with `std:io`. To check a string, call `isUtf8(s.bytes())`.

```vl
const cut = "é".slice(0, 1)
print(cut.length) // prints 1
print(cut[0]) // prints 195
print(cut.cpLen()) // prints 1
for c in cut { print(c) } // prints 65533
```

- **What works on bytes** keeps them as they are: `length`, `s[i]`, `slice`, `bytes()`, `+`, `==`, `<` and
  `print`.
- **What works on code points** reads U+FFFD (65533) for each byte that is not part of a valid code point:
  `cpLen()`, `for c in s` ([statements.md §S5.7](statements.md#s5-7)) and `codePoints`. Three or four bytes
  that have the form of one code point, but stand for none, give one U+FFFD together. The bytes of a
  surrogate are such a case.
- **A std function that gives a changed copy**, such as `toUpperAscii` or `join`, may write U+FFFD in place of
  such bytes. Do not rely on it to keep them.

> Why: Programs read text from start to end, or measure from its length, and rarely ask for the tenth
> character. Counting characters would make a loop over the indexes of non-English text very slow.

### <a id="t1-8"></a>**T1.8** Unsigned integers: `u32` and `u64`

Use these for numbers that are never negative and may be past the largest `i32` or `i64`, such as hashes, checksums
and sizes in a file format. A `u32` holds 0 to 4294967295, and a `u64` 0 to 18446744073709551615. The operators are the
ordinary ones, and work without a sign:

```vl
const a: u32 = 4000000000
print(a > 5) // prints true
print(a ~/ 3) // prints 1333333333
print(a + 500000000) // prints 205032704
print(a >> 4) // prints 250000000
print(~a) // prints 294967295
```

```vl
const b: u64 = 18446744073709551615
print(b ~/ 10) // prints 1844674407370955161
print(b + 2) // prints 1
```

- **Arithmetic wraps**, and dividing by zero stops the program, as for the other integers ([T1.2](#t1-2)).
- **`>>` and `>>>`** give the same, since there is no sign to keep.
- **`~a`** flips all 32 or 64 bits.
- **`-a` is refused.** Write `0 - a` for the number that wraps around:

```vl
const a: u32 = 5
print(0 - a) // prints 4294967291
print(-a) // refused: `-` is not defined for u32, which holds no number below zero
```

**An index, the start and end of a range, and a `length`** are `i32`s. Cast a `u32` that you use as one,
unless a calculation shows that it fits ([T1.8a](#t1-8a)):

```vl
const names = ["a", "b"]
const u: u32 = 1
print(names[u as! i32]) // prints b
print(names[u]) // refused: index: expected i32, got u32
```

**An `i32` is never a `u32`** for `is`, and a `u32` never an `i32`, whatever the number is. So `u32 | i32` is a union
like any other, and a `u32[]` is not an `i32[]`:

```vl
function name(x: u32 | i32): string {
  return if x is u32 { "u32" } else { "i32" }
}
print(name(5)) // prints i32
print(name(5 as u32)) // prints u32
```

> Why: Without these types, programs build unsigned arithmetic by hand and get it wrong.

> Status: partial: a number past the largest `i64` can't be a literal type, a pattern in a `match`, or stand after
> `is`.

### <a id="t1-8a"></a>**T1.8a** Unsigned integers beside other numbers

A `u32` or a `u64` can be used with another number if no number can be lost.

**A number written in the code** takes the unsigned type that is asked for, and has to be in its range. As the other
operand of a `u32` or a `u64` it takes that type too, and `-1` is refused there. In a shift, each side keeps its own type
([expressions.md §E6.1](expressions.md#e6-1)).

```vl
const a: u32 = 4000000000
print(a - 1) // prints 3999999999
print(a + -1) // refused: constant -1 overflows u32
```

A number that fits neither a `u32` nor an `i32`, such as `5000000000` or `-3000000000`, makes a calculation with a `u32`
one of `i64`s, and is never equal to a `u32`:

```vl
const a: u32 = 4000000000
print(a + 5000000000) // prints 9000000000
print(a == 5000000000) // prints false
```

**Beside another integer type**, arithmetic, `&`, `|`, `^` and `<` work only if one of the two converts to the type of the
other ([T2.6](#t2-6)): a `u32` and an `i64` are computed as `i64`s, and a `u8` or a `u16` beside a `u32` as a `u32`. Any
other such pair is refused, and a cast says what is meant:

```vl
function f(u: u32, i: i32) {
  print(u < i) // refused: operator '<' mixes u32 and i32 — both fit an `i64`: convert one side with `as i64`
}
f(1, 2)
```

```vl
function f(u: u32, i: i32) {
  print(u as i64 < i) // prints false
  print(u < i as% u32) // prints true
}
f(1, -1)
```

**`==` and `!=`** compare numbers of one type only, as always ([expressions.md §E3.1](expressions.md#e3-1)). A small
integer counts as an `i32` there, so a `u8` needs a cast to be compared with a `u32`:

```vl
function f(b: u8, u: u32) {
  print(b + u) // prints 6
  print(b as u32 == u) // prints false
  print(b == u) // refused: `==` compares numbers of one type, and this compares i32 with u32
}
f(5, 1)
```

**A calculation that shows the number to fit**, such as a mask or a shift, needs no cast where a number of the other
sign is asked for: where it is stored, passed or returned, or used as an index or as the start or end of a range. It is
shown as for small integers ([T1.3a](#t1-3a)). For a `u64` and an `i64` this works too, but a 64-bit number never becomes
a 32-bit one without a cast:

```vl
const table = [10, 20]
function at(u: u32): i32 { return table[u & 1] }
print(at(4000000001)) // prints 20
```

Beside a number of the other sign in an operator, it keeps the type it has and needs the cast. This goes for `==`, for
`+=`, and for `min` and `max` too. The cast cannot fail, so a plain `as` does:

```vl
function f(u: u32, i: i32) {
  print(u + ((i & 255) as u32)) // prints 10
  print(u + (i & 255)) // refused: operator '+' mixes u32 and i32 — write `u + ((i & 255) as u32)`
}
f(5, 261)
```

> Why: Neither `i32` nor `u32` holds every number of the other, so a mix that converted by itself would change some of
> them. What an operator computes follows from the types of its two sides and not from their values, so a number that fits
> needs the cast there too.

## <a id="t2"></a>T2. Literals and inference

### <a id="t2-1"></a>**T2.1** Whole numbers

A whole number is an `i32`, unless the place it goes to asks for another type. If it is too large for
`i32` but fits `i64`, it is an `i64`. One that does not fit `i64` either is refused, unless the place asks for a `u64`
or a float that holds it exactly, or it stands beside a number of such a type. A cast to `u64` and `as%` take it too
([expressions.md §E8.1a](expressions.md#e8-1a)).

```vl
let a = 0
let big = 3000000000
print(big) // prints 3000000000
```

```vl
const u: u64 = 9223372036854775808
print(u) // prints 9223372036854775808
print(9223372036854775808) // refused: integer literal … overflows i64
```

> Why: An unannotated number has a number type such as `i32`, not a literal type such as `3`. Literal
> number types come from an annotation such as `let x: 0 | 1`, from `typeof` of a constant
> ([T11.2](functions.md#t11-2)), or from a tested field of a new record ([T4.10](records.md#t4-10)). Strings
> are the other way round ([T2.7](#t2-7)), except in a record's fields.

### <a id="t2-2"></a>**T2.2** Numbers with a fraction or an exponent

A number written with a fraction or an exponent is an `f64`, unless an `f32` is asked for. As an
`f32`, it is rounded to the nearest one. A number too large for any `f32`, such as `1e40`, is
refused there.

```vl
const x: f32 = 0.1
print(x) // prints 0.1
```

It is rounded only once, straight from the decimal number you wrote. This also holds when the `f32`
comes from another value, as in `[0.1, x]` with `x: f32`.

```vl
const x: f32 = 1.000000178813934326171874999
print(x as f64) // prints 1.0000001192092896
```

**A whole number where a float is asked for** must be exact:

```vl
const x: f32 = 16777217 // refused: constant 16777217 is not exact at f32 — write it as a float literal to round it
```

To round it, write it as a float (`16777217.0`) or use `as f32`.

> Why: `0.1` has no exact `f32`, so asking for one would refuse it. A whole number looks exact, so
> rounding it without a word would be a surprise.

### <a id="t2-3"></a>**T2.3** Hexadecimal, binary and octal numbers

A number written as `0x…`, `0b…` or `0o…` is read for the type asked for:

| type asked for | how it is read |
| --- | --- |
| `i32`, `i64`, `u32`, `u64` | the integer with those bits; missing high bits are 0 |
| `u8`, `i8`, `u16`, `i16` | the number that the digits spell, which must fit: `0xFF` is no `i8` |
| `f32`, `f64` | the number that the digits spell |
| nothing | as for an `i32`; if a number in the calculation does not fit one, or it shifts by 32 or more, as for an `i64` |

```vl
const a: i32 = 0xFFFFFFFF
print(a) // prints -1
const m: i64 = 0xFFFFFFFF
print(m) // prints 4294967295
const f: f64 = 0xFFFFFFFF
print(f) // prints 4294967295
print(0xFFFFFFFF) // prints -1
print(0x1_0000_0000) // prints 4294967296
```

```vl
const u: u32 = 0xFFFFFFFF
print(u) // prints 4294967295
```

A number with more bits than the integer type is refused. A number of more than 64 bits is refused everywhere. A float
must hold the number exactly, as with a decimal one ([T2.2](#t2-2)):

```vl
const k: i32 = 0x1_0000_0000 // refused: 0x1_0000_0000 does not fit a 32-bit destination
const b: f32 = 0xFFFFFFFF // refused: constant 4294967295 is not exact at f32
```

A decimal number is never read as bits, so `const k: i32 = 3000000000` is refused.

**A calculation** takes each such number as read above, and then works as with decimal numbers
([E9.1](expressions.md#e9-1)): it is exact, and its result must fit. To keep only the low bits, use
`as%` ([E8.4a](expressions.md#e8-4a)):

```vl
print(0xFFFFFFFF * 2) // prints -2
const j: i32 = 0x7FFFFFFF + 1 // refused: constant 2147483648 overflows i32 — write `(…) as% i32`
const l = (0x7FFFFFFF + 1) as% i32
print(l) // prints -2147483648
```

- **If no type is asked for**, it must fit the type in the last row of the table. So `print(0x7FFFFFFF + 1)` is
  refused, although `print(2147483647 + 1)` is not.
- **A minus sign** negates the number that was read, so `-0x80000000` is refused at an `i32`. Write `0x80000000`.
- **Each decimal number** in it must fit the integer type asked for, so `2147483648 - 0x1` is refused at an `i32`. So
  must both sides of `~/` and `%`, and the left side of a shift. A `const` made from decimal numbers counts as the one
  number that it holds.
- **At a small integer type** ([T1.3a](#t1-3a)) a calculation is worked out as for an `i32`, and its result must fit:
  `256 - 0x1` is a `u8`. Beside a small integer, a number is read as beside an `i32`.
- **At a float**, a calculation with only whole numbers is worked out first, and the float must hold its result exactly,
  as with decimal numbers. The numbers in it may be larger. The same goes for such a part beside a float:

```vl
const q: f32 = 0x100 ~/ 0xFFFFFFFF
print(q) // prints 0
const h: f32 = (0xFFFFFFFF + 1) * 0.5
print(h) // prints 2147483600
const r: f32 = 0xFFFFFFFF * 0.5 // refused: constant 4294967295 is not exact at f32
```

- **The count of a shift** is a number of its own, so `1 << 0x1F` is a decimal calculation. The
  count is read as if no type were asked for, whatever type the shift is for, also under `as%`:

```vl
print((9 << (7 % 0xFFFFFFFF)) as% i64) // prints 9
print((7 % 0xFFFFFFFF) as% i64) // prints 7
```

- **`>>>` of a negative number** needs a size. In a calculation with a hexadecimal number, such as `(-1 >>> 1) + 0x1`, it
  is refused where a float, several number types or only literal types are asked for. Write `(-0x1 as i32) >>> 1`.

**In a union**, one number type is the type asked for, whatever else is in the union. For several, or for
literal types alone, the digits count, and the number takes the member that the decimal one would
([T3.1a](#t3-1a)). There it is refused if an `i32` or `i64` of the union would read it as a negative number:

```vl
const c: i32 | null = 0xFFFFFFFF
print(c) // prints -1
const d: 1 | 4294967295 = 0xFFFFFFFF
print(d) // prints 4294967295
const e: i32 | f64 = 0x1_0000_0000
print(e) // prints 4294967296
const g: i32 | f64 = 0xFFFFFFFF // refused: 0xFFFFFFFF may stand for its bits or its digits in i32 | f64 — write 0xFFFFFFFF as i32 or 4294967295
```

**Beside another value**, as an operand, with `==` or in a pattern, the type asked for is the one that the
other value has at that point. After `if x is i32`, that is `i32`. With an operator other than `==`
and `!=`, a number beside an `i32` is read as if no type were asked for, so one of more than 32 bits is an `i64`. One
beside a `u32` is read for the `u32`, and for an `i64` if it has more than 32 bits ([T1.8a](#t1-8a)):

```vl
function f(n: i32, u: i32 | f64) {
  print(n == 0xFFFFFFFF) // prints true
  print(n + 0x1_0000_0000) // prints 4294967295
  print(u < 0xFFFFFFFF) // refused: 0xFFFFFFFF may stand for its bits or its digits in i32 | f64
}
f(-1, 2.5)
```

**As an argument for a type parameter**, a number is read for the type that the parameter gets, which can come
from the place of the call ([functions.md §T9.6b](functions.md#t9-6b)). Where the type of a parameter is a union
of several number types, the rule for unions above holds:

```vl
import { toString } from "std:fmt"

print(toString(0xFFFFFFFF)) // refused: 0xFFFFFFFF may stand for its bits or its digits in i32 | i64 | boolean | f64 | f32
```

> Why: You write hex when you mean bits, so `const k: i32 = 0xb81a1aaa` needs no cast.

> Status: partial: these read the number as if nothing were asked for: `{ x: 0xFFFFFFFF }` as an `{ x: i32 } | { x: f64 }`; a number in a branch or a call on the left of `??`; a number that only a lambda gives for a type parameter, as in `run(() => 0xFFFFFFFF, l)` for an `i64` `l`. `[x] == [0xFFFFFFFF]` for an `x: 1 | 4294967295` is false where `x == 0xFFFFFFFF` is true. After `x == -1` for an `x: -1 | i64`, `0xFFFFFFFFFFFFFFFF` is refused, beside `==` and as a pattern.

### <a id="t2-4"></a>**T2.4** Constants

An unannotated `const` that holds a literal, or arithmetic on literals and other such constants, has no
fixed type. Each use works as if you had written the value there, and takes the type asked for there.

```vl
const n = 1000
const k: i32 = n
print(k) // prints 1000
```

- If the type asked for cannot hold the exact value, that use is refused.
- If no type is asked for, the constant has its default type ([T2.1](#t2-1), [T2.2](#t2-2)).
- An unannotated parameter, or one annotated with a type parameter that has no bound, asks for the type
  that the body needs ([functions.md §T9.5a](functions.md#t9-5a), [§T9.5b](functions.md#t9-5b), [§T9.5c](functions.md#t9-5c)).

**A float constant never becomes an integer by itself**, even when it is whole. That holds for a number
written with a fraction or an exponent, and for arithmetic with one.

```vl
const c = 1e3
const k: i32 = c // refused: is a float, so i32 cannot hold it
```

```vl
const d: i32 = 1e3 * 1 // refused: is a float, so i32 cannot hold it
```

```vl
const c = 2.5
const k: i32 = c // refused: constant 2.5 is a float, so i32 cannot hold it
```

Write it as a whole number, or convert it with `as`.

The operators that make a constant are in [expressions.md §E9](expressions.md#e9). For `typeof` of a
constant, see [T11.2](functions.md#t11-2).

> Why: How a number is written says whether it is an integer or a float, for a constant as for a variable
> ([T2.5](#t2-5)), so the answer does not depend on the value.

### <a id="t2-5"></a>**T2.5** The type of a `let` that starts with a number

How you write the first number decides whether the variable is an integer or a float. How you use the
variable decides only its size: `i32` or `i64`, `f32` or `f64`.

```vl
let n = 1
function g(x: f64): f64 { return x / 2 }
print(g(n)) // prints 0.5
```

- **These uses can make it larger:** passing or returning the variable, or putting it in a variable,
  field or element, where a type is written, and assigning to it with `x = e` or `x += e`. So `i32`
  can become `i64`, and `f32` can become `f64`.
- **Using it in arithmetic does not** change its type.
- **Using an integer where a float is needed** converts the value there. The variable stays an
  integer, as `n` does above.
- **Assigning the other kind of number** is refused:

```vl
let n = 1
n = 2.5 // refused: `n` is an integer (from `1`); write `let n = 1.0` to make it a float
```

- **No use makes it unsigned.** Write the type. (A literal passed to an unannotated parameter differs: [functions.md
  §T9.5c](functions.md#t9-5c).)

```vl
function put(u: u32) { print(u) }
let i = 0
i += 1
put(i) // refused: `i` is an `i32` (from `0`); write `let i: u32 = 0`
```

The same holds in a generic function. A call can make such a variable larger, but cannot turn an integer
into a float:

```vl
function sum(xs) {
  let t = 0
  for x in xs { t = t + x }
  return t
}
print(sum([1, 2])) // prints 3
print(sum([1.5, 2.5])) // refused: argument 1: `t`: expected i32, got f64
```

> Why: If arithmetic could change a variable's type, a calculation on one line could be refused because of
> another line, such as `b ~/ 3` beside `b * 0.5`.

> Status: partial: a use in a function value that nothing calls does not make the variable larger, and for a
> module's own variable neither does one in a function that another module passes in, or that the module hands
> out and only another calls. A variable whose own value also goes to an `i32` in the same function stays one.
> Arithmetic on it may then wrap.

### <a id="t2-6"></a>**T2.6** Automatic number conversions

VL converts a number for you only when no information can be lost. These conversions work everywhere a value goes to a
typed place and in arithmetic:

- `i32` to `i64` or `f64`
- `u32` to `u64`, `i64` or `f64`
- `f32` to `f64`

A small integer converts as the `i32` that it is ([T1.3](#t1-3)), so not to an `f32`. A `u8` or a `u16` also converts
to `u32` and `u64`.

```vl
const a: i32 = 3
const b: i64 = a
const c: f64 = a
const d: f32 = 1.5
const e: f64 = d
print(b) // prints 3
print(c) // prints 3
print(e) // prints 1.5
```

For every other conversion, write `as` ([expressions.md §E8](expressions.md#e8)).

```vl
const a: i64 = 5
const b: f64 = a // refused: `b`: expected f64, got i64 — the conversion is lossy
```

### <a id="t2-7"></a>**T2.7** String literals keep their exact type

Where you write no type, a string literal keeps its literal type, such as `"m"`, and
does not become `string`.

```vl
function k() { return "m" }
const r: "m" | "n" = k()
print(r) // prints m
```

This lets VL catch a misspelled string ([T3.7](#t3-7)):

```vl
// diverges: see Status
function mode() { return "debug" }
if mode() == "relaese" { print(1) } // refused: cannot compare "debug" with "relaese"
```

If you want any string to be allowed, write `: string`:

```vl
function mode(): string { return "debug" }
if mode() == "release" { print(1) } else { print(2) } // prints 2
```

**Where it holds.** An unannotated variable or return, the branches of an `if` or another construct
whose values meet ([T3.6](#t3-6), [expressions.md §E13.2a](expressions.md#e13-2a)), and the elements
of a list literal. Where a type is written, that type decides. A string in a field of a new record keeps
its exact type only where [records.md §T4.10](records.md#t4-10) says so, and is a `string` otherwise.

**An unannotated variable** gets the narrowest type that fits everything assigned to it and every
place it is used ([statements.md §S2.2](statements.md#s2-2)). So `let s = "a"; s = "b"` has the type
`"a" | "b"`.

**Using it as a `string`.** A value with a string literal type can be used wherever a `string` is
expected ([T3.2](#t3-2)). A list that a function returns without a declared result type does not convert
this way: if a function returns `["a"]` and declares no result, you cannot use its result as a
`string[]`. Declare the result as `string[]` ([T6.2](records.md#t6-2)). A record that the function
builds is new, so it can be used where a field is a `string` ([T4.5](records.md#t4-5)).

> Why: A `string` accepts every string, so a typo would go through. Programs lose little, since a literal
> type can be used as a `string`.

> Status: partial: a comparison of a call's result with a string that it never equals is not refused, as `mode()` is not above. A `let` that is assigned more than one literal is a `string`.

### <a id="t2-8"></a>**T2.8** A limit on inferred string unions

**[planned]** When VL infers a union of string literals, the union may have only a certain number of
members. A larger one is refused. The error suggests writing the union as a `type` or annotating
`string`, and a marker that lifts the limit if VL gets one.

Open question: the limit, whether a marker lifts it, and how the marker is written
([OPEN-QUESTIONS.md Q24](OPEN-QUESTIONS.md#q24)).

> Why: The union grows with every literal that a program assigns. A very long one is unreadable in an error
> message, and is not what the author meant.

> Status: partial: no limit exists.

## <a id="t3"></a>T3. Unions and literal types

### <a id="t3-1"></a>**T3.1** Unions

`A | B` is the type of a value that is an `A` or a `B`.

```vl
type R = { a: i32 }
const x: R | i32 = 3
const y: i32 | R = x
print(y is i32) // prints true
```

The order of the members does not matter. Writing a member twice changes nothing, and neither does
adding one that another member already includes, such as `"a"` in `string | "a"`. A record type with
more fields than another member stays a member of its own ([functions.md §T9.12a](functions.md#t9-12a)).

> Why: A union is a set of values. If `"a"` counted separately beside `string`, `is` and `==` could
> disagree about the same string. Refusing it would break a generic `T | "err"` when `T` is `string`.

### <a id="t3-1a"></a>**T3.1a** Which member of a union a value takes

A value may fit several members of a union. Its own type decides which one it takes, never the order of
the members.

```vl
const x: i32 = 3
const v: i64 | f64 = x
print(v is i64) // prints true
```

**Any value** takes the member with its own type. For `0.5` that is `f64`. If there is none, a number
takes the first of `i64`, `u32`, `u64` and `f64` that it converts to without loss ([T2.6](#t2-6)). A value of a
`new` type takes a literal of its base that it is equal to ([T10.2](functions.md#t10-2)).

**A whole number written in the code**, such as `1` or `-1`, takes the member that is that very literal,
if there is one. Otherwise it takes the first of these that is a member and holds the number: `i32`, a small integer
type, `i64`, `u32`, `u64`, a float. An unannotated constant counts as the
number written there ([T2.4](#t2-4)). A variable with the type `i32` does not, even if it holds the
same number:

```vl
let x: 1 | 2 | f64 = 2.5
x = 1
print(x is 1) // prints true
x = 3
print(x is f64) // prints true
const k: i32 = 1
x = k
print(x is f64) // prints true
```

```vl
let n: i32 | u32 | f64 = 1
print(n is i32) // prints true
n = 4000000000
print(n is u32) // prints true
n = -4000000000
print(n is f64) // prints true
```

**A whole-number constant that no integer member can hold** takes a float member that holds it exactly
([T2.2](#t2-2)), and `f64` if both `f32` and `f64` do. If none does, it is refused.

```vl
const w: f32 | f64 = 2147483648
print(w is f64) // prints true
```

```vl
const u: f32 | f64 = 9007199254740993 // refused: `u`: expected f32 | f64, got 9007199254740993
```

For a hexadecimal number, [T2.3](#t2-3) says which number it is.

**A list, map or set** takes, in this order:
1. the member with its own type;
2. the `readonly` form of its own type;
3. the member that its elements, or a map's values, would take.

If it fits several members and none of these picks one, it is refused.

**An empty list** needs a union with only one list type:

```vl
const v: i32[] | string = []
print(v is i32[]) // prints true
```

```vl
const v: i32[] | string[] = [] // refused: `v`: expected i32[] | string[], got an empty list
```

Another branch can decide the element type, as in `if c { [] } else { [1] }`, which is an `i32[]`.

**A function** takes the member that [T8.3](functions.md#t8-3) gives.

**An existing record, or a variable that holds a literal,** is all of the record members that it fits, and `is` is
true for each:

```vl
type A = { x: i32 }
type B = { y: i32 }
const r: { x: i32, y: i32, z: i32 } = { x: 1, y: 2, z: 3 }
const v: A | B = r
print(v is A) // prints true
print(v is B) // prints true
```

**A record literal** must fit a member that has all of its fields ([T4.4](records.md#t4-4)). Only such members
decide the types of its fields. `is` still goes by the value, so it can be true for a smaller member too:

```vl
type A = { x: i32 }
type Both = { x: i32, y: i32 }
const v: A | Both = { x: 1, y: 2 }
print(v is A) // prints true
print(v is Both) // prints true
```

```vl
type A = { x: i32 }
type B = { y: i32 }
const w: A | B = { x: 1, y: 2 } // refused: this object literal sets `y`, which A does not declare
```

**A field of a record literal** can have only one type. Where several such members give it different types, it
takes the type that its value would take in a union of those types. So `{ x: 1 }` as an
`{ x: i64 } | { x: f64 }` has an `i64`, as `1` has in an `i64 | f64`. It is then only the first of the two
members.

**A record literal that leaves out a field** ([T4.4](records.md#t4-4)) may fit several members that have
all the fields that it gives. If it has every field of one of them, no field is added. Otherwise, one of them
must have all the fields that are left out, or the literal is refused. You can write a field that only one of
them has, such as `email: null`:

```vl
type Person = { name: string, email: string | null }
type Company = { name: string, website: string | null }
const v: Person | Company = { name: "Ann" } // refused: this object literal fits Person and Company
```

**If a value fits several members and none of these rules picks one**, it is refused.

> Why: A union is a set, so the order you write it in should not matter. A literal states a value, so
> `x = 1; x is 1` should be true wherever `1` is a member. A constant that fits both float types takes
> `f64`, which loses nothing and is the default float.

> Status: partial: in a call of a generic function, a whole number in a record literal is an `i32` if any member has the field as an `i32`, also one that lacks another field of the literal. So is one in a literal inside another, where the Status of [T4.4](records.md#t4-4) says that an extra field can be accepted.

### <a id="t3-2"></a>**T3.2** Literal types

A string, a whole number (also a negative one), `true` or `false` can be used as a type. It allows
only that value. A union of them does what an `enum` does in other languages, and VL has no separate
`enum`.

```vl
type Dir = "n" | "s"
function go(d: Dir): i32 { return if d == "n" { 1 } else { 2 } }
print(go("s")) // prints 2
```

```vl
type Dir = "n" | "s"
function go(d: Dir) {}
go("e") // refused: argument 1: expected Dir ("n" | "s"), got "e"
```

**`true` and `false`** can tell the records of a union apart, as other literals can
([narrowing.md §N2.4](narrowing.md#n2-4)). They can also be patterns in a `match`, and two arms,
`true` and `false`, cover every `boolean` ([statements.md §S7.2](statements.md#s7-2)). Where no
literal type is asked for, `true` and `false` are `boolean`. In a field of a new record they can tell
records apart all the same ([records.md §T4.10](records.md#t4-10)).

```vl
type Sign = -1 | 0 | 1
type Ok = { ok: true, v: i32 }
type Err = { ok: false, e: string }
function f(r: Ok | Err): i32 { return if r.ok { r.v } else { -1 } }
const s: Sign = -1
print(s) // prints -1
print(f({ ok: true, v: 3 })) // prints 3
```

> Why: `{ ok: true, … } | { ok: false, … }` is a common way to write a result.

### <a id="t3-3"></a>**T3.3** Number literals as types and in `is`

A whole number can be a type, but a float cannot, and a type such as `2` does not accept a float.

```vl
type X = 1.5 // refused: a float literal is not a type
```

**`x is 2` looks at the type of `x`, then at the value.** Use the first line that applies:

| `x`'s type has | the test holds for | where it holds, `x` is |
| --- | --- | --- |
| the literal's own type (`i32` for `2`) | a value of that member equal to 2 | `2` |
| another integer type | a value of an integer member equal to 2 | that integer type |
| `f64`, and no integer type | an `f64` equal to 2 | `f64` |
| `f32`, and no other number type | an `f32` equal to 2 | `f32` |

```vl
const x: f64 = 2.0
print(x is 2) // prints true
const y: i32 | f64 = 2.0
print(y is 2) // prints false
const z: f64 = -0.0
print(z is 0) // prints true
```

So an `f32` in an `f32 | f64` is never `2`: the third line applies, and it asks for an `f64`.

The second line, with an `i64`:

```vl
type L = 1 | 2
function f(x: i64 | null) {
  if x is L {
    const y: i64 = x
    print(y)
  }
}
f(2) // prints 2
```

```vl
type L = 1 | 2
function g(x: i64 | null) {
  if x is L {
    const y: L = x // refused: `y`: expected L (1 | 2), got i64
  }
}
```

A union of whole numbers of one type, such as `x is 1 | 2`, works the same way.

**What counts is the type of `x` where you test it.** An `f64` passed as an `i32 | f64` is a float,
so it is not `2`. A type parameter counts as the type it stands for in that call. That is the whole `i32 | f64` if the
call passes one, even when the value is an `f64` ([expressions.md §E8.7](expressions.md#e8-7)).

```vl
type L = 1 | 2
function h(x: i32 | f64) {
  if x is L { print("hit") } else { print("miss") }
}
const d: f64 = 2.0
h(d) // prints miss
h(2) // prints hit
```

> Open question: a union that mixes integer types (`1 | 3000000000`) has no single type. A
> test for it on an integer is refused at build.

> Why: Literal types are compared by equality, and that does not work for floats: `-0.0 == 0.0`, and NaN
> equals nothing. If a float could match `2` beside an integer member, `x` would be narrowed to an integer
> that it is not.

### <a id="t3-4"></a>**T3.4** `is`: testing a type

`x is T` is true when the value of `x` fits `T`. It does not ask what type the value was declared
with. After the test, `x` has the narrower type ([narrowing.md](narrowing.md)). `x !is T` is the
opposite test.

```vl
function f(x: i32 | string): i32 {
  if x is i32 { return x + 1 }
  return x.length
}
print(f(1)) // prints 2
print(f("ab")) // prints 2
```

**Records.** A record fits a record type when it has the type's fields with fitting values. Extra
fields do not matter. So test for the type with more fields first: below, every `B` is also an `A`,
and the `else` is never reached. VL warns about it ([diagnostics.md §D3.1](diagnostics.md#d3-1)).

```vl
type A = { x: i32 }
type B = { x: i32, y: i32 }
function g(v: A | B): i32 {
  if v is A { return 1 } else { return v.y } // warns: this `else` can never run
}
const b: B = { x: 1, y: 2 }
const a1: A = b
print(g(a1)) // prints 1
```

In that example, `a1 is B` would be refused, because `a1` is declared as an `A` and `A` has no field `y`
([narrowing.md §N2.2a](narrowing.md#n2-2a)).

**Numbers: `is` and `==` agree.** `x is 2` tests for a value, as [T3.3](#t3-3) says, and `x == 2`
picks the same member of `x`'s type and compares there ([expressions.md
§E3.1](expressions.md#e3-1)). Beside an integer member, a float that holds `2.0` is neither:

```vl
const y: i32 | f64 = 2.0
print(y == 2) // prints false
print(y is 2) // prints false
print(y == 2.0) // prints true
```

With two float types and no integer type, the literal is an `f64`, so an `f32` that holds `2.0` is
neither:

```vl
function g(): f32 | f64 {
  const f: f32 = 2.0
  return f
}
function h(): f32 | f64 {
  const f: f64 = 2.0
  return f
}
print(g() == 2) // prints false
print(g() is 2) // prints false
print(h() == 2) // prints true
const x = h()
if x is 2 {
  const y: f64 = x
  print(y) // prints 2
}
```

A number used as a map key follows the same rule ([records.md §T7.3](records.md#t7-3)).

`is` narrows a number as above, and `==` with a literal narrows in the same way
([narrowing.md §N2.3](narrowing.md#n2-3)). `==` also narrows a record by one of its fields
([narrowing.md §N2.4](narrowing.md#n2-4)). Comparing with another variable narrows neither, unless it is
a constant that stands for a literal ([T2.4](#t2-4)).

> Why: Two records with the same fields have the same type in VL, so `is` could not tell which name one was
> declared with. If extra fields did matter, a `{ x, z }` passed as an `A` would fit no member of `A | B`,
> and the `else` would read a field that is not there. `==` does not compare different number types, because
> `i32` 2 and `f64` 2.0 are two different map keys.

> Status: partial: after `is`, a hexadecimal number is the number that its digits spell, so for an `i32` `x` that is -1, `x == 0xFFFFFFFF` is true and `x is 0xFFFFFFFF` is false. Where a union has a `new` type of `i32` or `i64` beside another number type, `is` can ask the `new` type where `==` asks the other one: for a `v: Id | f64` with `type Id = new i64` that holds the `f64` 5.0, `v == 5` is true and `v is 5` is false.

### <a id="t3-5"></a>**T3.5** `A & B` and `!T`

`A & B` is the type of a value that is both an `A` and a `B`. `!T` means "not a `T`", and is used to
remove values from a union of literals.

```vl
type Small = (0 | 1 | 2) & !2
const s: Small = 1
print(s) // prints 1
```

You can write `!T` only there. To test that a value is not a `T`, write `x !is T` ([T3.4](#t3-4)).
Anywhere else `!T` is refused:

```vl
type N = !string // refused: says what a value is not
```

> Why: `!T` says what a value is not, so it needs a known set to take away from. On its own it would allow
> almost anything.

### <a id="t3-6"></a>**T3.6** Numbers that meet

When several values can end up in one place, as in the branches of an `if`, VL gives them one type. Two
number types become the wider one if it holds every value of the other. Otherwise the type is a union.

This is called a *join*. It happens in:
- the branches of `if` and `match`;
- `??`;
- the elements of a list literal;
- the values of `break` ([statements.md §S6.4](statements.md#s6-4));
- the returns of a function with no written result type;
- a call that may run several functions ([functions.md §T9.14](functions.md#t9-14)).

Records join by [records.md §T4.10](records.md#t4-10).

**When no type is asked for:**

| values | type | because |
| --- | --- | --- |
| `i32`, `f64` | `f64` | `f64` holds every `i32` |
| `i32`, `i64` | `i64` | `i64` holds every `i32` |
| `i64`, `f64` | `i64 \| f64` | neither converts to the other exactly |
| `u32`, `i64` | `i64` | `i64` holds every `u32` |
| `u32`, `u64` | `u64` | `u64` holds every `u32` |
| `u32`, `i32` | `u32 \| i32` | neither holds every value of the other |
| `u32`, `u8` | `u32` | `u32` holds every `u8` |
| `u32`, `-1` | `u32 \| i32` | `-1` does not fit `u32`, so it is an `i32` |
| `i32`, `f32` | `i32 \| f32` | neither converts to the other exactly |
| `u8`, `i16` | `i16` | `i16` holds every `u8` |
| `u8`, `7` | `u8` | the literal fits a `u8`; `300` gives an `i32` |
| `u8`, `i8` | `u8 \| i8` | neither holds every value of the other |
| `f32`, `0.1` | `f32` | the literal takes the `f32`, rounded as in `let x: f32 = 0.1` ([T2.2](#t2-2)) |
| `i32`, `2.5` | `f64` | `2.5` does not fit `i32`, so it is an `f64`, and `i32` converts to that |
| `f32`, `9000000000` | `i64 \| f32` | the literal does not fit `f32` exactly, so it is an `i64` |

```vl
function show(c: boolean, i: i32, s: f32, l: i64) {
  const a = if c { 5 } else { s }
  print(a is f32) // prints true
  const h = [0.1, s]
  print(h[0] is f32) // prints true
  const b = if c { i } else { 2.5 }
  print(b is f64) // prints true
  const d = if c { i } else { 3000000000 }
  print(d is i64) // prints true
  const e = if c { l } else { 2.5 }
  print(e is i64) // prints true
  const g = if c { 9000000000 } else { s }
  print(g is i64) // prints true
}
show(true, 3, 1.5, 7)
```

The elements of a list literal join in the same way, and then a small integer becomes an `i32`
([T1.3b](#t1-3b)): `[b, 7]` for a `u8` `b` is an `i32[]`.

- **A number with a type** converts as in [T2.6](#t2-6). An `i32` beside both an `i64` and an `f64`
  becomes the `i64`.
- **A literal** takes the type of a typed value beside it if it fits. Otherwise it has its default type
  ([T2.1](#t2-1), [T2.2](#t2-2)) and joins as a typed number.
- **A hexadecimal number** is read for the type of the numbers beside it, or for the union of their types
  ([T2.3](#t2-3)). Beside literals only, it is read as in one calculation with them. It is an `i64` if it has more
  than 32 bits and stands beside an `i32` and no float, or if an `f32` beside it does not hold it exactly:

```vl
function f(l: i64, d: f64) {
  print([l, 0xFFFFFFFF][1]) // prints 4294967295
  print([d, 0xFFFFFFFF][1]) // prints 4294967295
  print([1, 0xFFFFFFFF][1]) // prints -1
}
f(1, 1.5)
```

- **A function's result** counts as typed, even if the function returns a literal.
- **A value that is already a union of numbers** keeps its members, since someone chose them. A number
  beside it takes the member its own type picks ([T3.1a](#t3-1a)).
- **Other types**, such as `null` or `string`, stay in the union.

**When a type is asked for**, each value goes to it on its own
([expressions.md §E13.2](expressions.md#e13-2)):

```vl
function which(c: boolean, a: i32, b: f64) {
  const v: i32 | f64 = if c { a } else { b } // the annotation keeps both types
  print(v is i32) // prints true
}
which(true, 3, 0.5)
```

```vl
function run(r: f64 | null, k: i32) {
  const x: 1 | 2 | f64 = if r != null { r } else { 1 } // 1 is a member: it lands there
  print(x is 1) // prints true
  const y: i32 | f64 = if r != null { r } else { 7 } // 7 takes the join's f64
  print(y is f64) // prints true
  const z: i64 | f64 = if r != null { r } else { k } // a typed arm lands at its own member
  print(z is i64) // prints true
  const w: i32 | f64 = if r == null { 3 } else { 2.5 } // literal arms alone: each at its member
  print(w is i32) // prints true
}
run(null, 3)
```

- **A value with a type** takes the member its own type picks ([T3.1a](#t3-1a)), as `k` does.
- **Literals only:** each takes its own member, so `3` is an `i32` in the last test above.
- **A hexadecimal number** is read for the type that is asked for, whatever stands beside it
  ([T2.3](#t2-3)). It then takes its member as the decimal number does.
- **A literal beside a value with a type** takes the first of these that exists:
  1. the member that is that very literal, as `1` does;
  2. the type that the whole join would have if no type were asked for, as `7` does. An `f64` and a
     `7` join as `f64`, so `7` is an `f64` here too, although `i32` is a member.

Where the place has only one number type, a whole number is read for that type, whatever stands beside it. For a `u32`
`u`, `if c { ~0 } else { u }` is -1 as an `i64` and 18446744073709551615 as a `u64`. Without a type it is a `u32`, so
where a variable without a written type holds it first, the `i64` gets 4294967295.

A float is never a literal type ([T3.3](#t3-3)), so only the second line can apply to it. `0.1` beside
an `f32` is an `f32`, even where an `f64` is asked for. Write `0.1 as f64` to keep it exact.

```vl
function x32(): f32 { return 1.5 }
function run(c: boolean) {
  const a: 1 | f64 | f32 = if c { 0.1 } else { x32() } // 0.1 takes the join's f32
  print(a is f32) // prints true
  const b: (1 | f64 | f32)[] = [0.1, x32()]
  print(b[0] is f32) // prints true
  const g: f64 | f32 = if c { 1e40 } else { x32() } // 1e40 does not fit f32: keeps f64
  print(g is f64) // prints true
}
run(true)
```

**A join inside a join** is worked out first, as if you had stored it in a `const`. An example is an
`else if` that gives numbers, or a `??`, `if` or `match` that gives numbers as the value of a
branch. A hexadecimal number in it is still read for the type that is asked for.

Below, the inner join of `2` and `a` is an `f64`. It is the value with a type beside `1`, so `1` is
an `f64` too:

```vl
function pick(c: boolean, d: boolean, a: f64) {
  const v: i32 | f64 = if c { 1 } else if d { 2 } else { a }
  print(v is f64) // prints true
}
pick(true, true, 0.5)
```

**A union of numbers where one number type is asked for** is accepted only if every member converts
exactly:

```vl
function f(c: boolean, a: i64, b: f64): f64 {
  const v = if c { a } else { b }
  return v // refused: return: expected f64, got i64 | f64
}
```

Arithmetic on such a union is in [expressions.md](expressions.md).

> Why: With an `i32` `a` and an `f64` `b`, `(if c { a } else { b }) / 2` should divide as
> `(a + b) / 2` does. With one rule for every form, rewriting `??` as an `if` never changes what a
> program prints.

> Status: partial: a float literal that `f32` cannot hold is refused beside an `f32` where no type is asked for. A new list whose literals have no common type, such as `[0x8000000000000000, 2.5]`, is refused. A hexadecimal number that the `f32` beside it cannot hold is refused at an `f64` or `f64 | null` where it meets a literal such as `2.5` before the `f32`, and at `f64 | null` where it meets another whole literal before it. In a new list, or in the returns of a function, with a typed `i32` `n` and a literal such as `2.5`, a decimal number that needs an `i64` takes its type by its position, and `0x8000000000000000` is refused. Where no type is asked for, a hexadecimal number in an inner join of only literals is read by what stands beside the inner join, so `if c { 2.5 } else if d { 1 } else { 0xFFFFFFFF }` can be 4294967295 and not -1. Beside a typed `f32` or `f64`, where a union with a float and another number type is asked for, a whole number that does not fit `i32` can take one member in a list and another in an `if`: `[d, 0xFFFFFFFF]` as an `(i64 | f64)[]` holds an `f64` for an `f64` `d`, and the same `if` gives an `i64`. In a list with a type asked for, a literal beside a typed value and a float literal takes the typed value's type, so `[n, 2.5, 7]` as an `(i32 | f64)[]` has an `i32` 7 for an `i32` `n`. Where a type is asked for and a join and the join inside it hold only literals, each literal takes its own member, so `const v: i32 | f64 = if c { 1 } else if d { 2 } else { 2.5 }` can be an `i32`.

### <a id="t3-7"></a>**T3.7** Operators on literal types

A value with a literal type, or a union of literals of one type, can be used with every operator of that
type. The result has the ordinary type, such as `string` or `i32`.

```vl
type K = "a" | "b"
const k: K = "a"
print(k + "x") // prints ax
type N = 1 | 2
const n: N = 2
print(n * 3) // prints 6
```

Comparing it with `==` or `!=` against a literal that it can never be is refused
([expressions.md §E3.1a](expressions.md#e3-1a)):

```vl
type K = "a" | "b"
const k: K = "a"
print(k == "z") // refused: cannot compare K with "z"
```

> Why: The answer is already known, so the comparison is almost always a typo or left over from an earlier
> version.
