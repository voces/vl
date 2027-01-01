# Operators

What each operator does, which operand types it takes, and what it produces. The precise rules
are in the spec's [Expressions](../spec/expressions.md) chapter.

## Precedence

Binary operators bind as follows, loosest first. Every level is left-associative
([spec E1.1](../spec/expressions.md#e1-1)):

```text
??  ||   <   &&   <   ==  !=   <   <  <=  >  >=   <   |   <   ^   <   &   <   <<  >>  >>>   <   +  -   <   *  /  ~/  %
```

`&`, `|` and `^` bind tighter than comparisons, so `a & mask == 0` is `(a & mask) == 0`. C and
JavaScript read it the other way.

`??` next to `||`, `&&`, a comparison or `is` needs parentheses, since readers would disagree on what
`n ?? 0 == 5` means: write `(n ?? 0) == 5` or `n ?? (0 == 5)`.

Assignment (`=`, and the compound forms `+= -= *= /= ~/= %= &= |= ^= <<= >>= >>>=`) binds loosest
of all and is right-associative. Above the binary operators, tighter each step:

```text
…   <   *  /  ~/  %   <   as  as?  as!  as%   <   -x  !x  ~x  ++x  --x   <   x.f  x[i]  x(…)  x++
```

So `a + b as! i32` is `a + (b as! i32)`, and `-x as T` is `(-x) as T`, as in Rust. Member
access, indexing, calls and `x++` bind tightest.

A type test `x is T` takes a whole cast chain on its left, and a prefix `!` applies to the
whole test: `!x is T` is `!(x is T)`, and `x as T is U` is `(x as T) is U`.

Because a prefix operator binds before a cast, the negation happens at the operand's own width:

```vl
const m: i32 = -2147483648
print(-m as i64) // prints -2147483648
print(-(m as i64)) // prints 2147483648
```

In the first line `-m` is negated as an `i32`, which wraps, and only then widened. A negative
literal is one constant, so `-1 as u8` is refused (no byte holds -1) while `-1 as% u8` is 255
([spec E1.3](../spec/expressions.md#e1-3)).

## Arithmetic

| operator | operands | result | notes |
| --- | --- | --- | --- |
| `+` | two numbers | the wider of the two | also `string + string` (concatenation) and `T[] + T[]` (a new list) |
| `-` `*` | two numbers | the wider of the two | integer overflow wraps (below) |
| `~/` | two integers | that integer type | truncates toward zero: `-7 ~/ 2` is `-3`; traps on a zero divisor and on `MIN ~/ -1` |
| `/` | two numbers, at least one a float | the float type | IEEE division: `1.0 / 0.0` is `Infinity`; between two integers it is refused: write `~/`, or `a as f64 / b` to keep the fraction |
| `%` | two numbers | the wider of the two | the truncated remainder (below) |
| unary `-` | a number | the same type | |

Two operands of different numeric types meet at the wider type: `i32` with `i64` gives `i64`,
`i32` with `f64` gives `f64`, and `f32` with `f64` gives `f64`. `i32` with `f32`, and `i64`
with `f64`, are refused, because the conversion could lose information; write the cast you
mean. Nothing narrows implicitly: `x as! i32` goes the other way and fails if the value does
not fit (see [Casts](#casts) below).

`vl check --fix` writes `~/` for a refused `/` whose result goes straight to an integer's place, such as an index or a variable
typed `i32`. Elsewhere you choose between `~/` and a float. For a program written with `/` between integers, a script writes `~/` wherever the compiler refuses the `/`. It changes the
files in place, and lists what you have to decide yourself. It doesn't find a `/` in a function that nothing calls:

```sh
curl -LO https://raw.githubusercontent.com/voces/vl/master/scripts/migrate-division.vl
vl run migrate-division.vl -- src/
```

### Integer overflow wraps

`+`, `-` and `*` on `i32` or `i64` wrap on overflow: the result is the low 32 (or 64) bits of the
true result. This is what WebAssembly's add, subtract and multiply instructions do, and what
Rust does in release builds. There is no warning and no trap:

```vl
function addI32(a: i32, b: i32): i32 { return a + b }
print(addI32(2147483647, 1)) // prints -2147483648
print(addI32(-2147483648, -1)) // prints 2147483647

const a: i64 = 9223372036854775807
print(a + 1) // prints -9223372036854775808
```

A sum of two `i32` values stays an `i32`; it does not become an `i64`. If a program needs to
detect or clamp an overflow, it writes that check itself.

`~/` and `%` do not wrap. They trap on a zero divisor. `~/` also traps on the one quotient that does not
fit back in its width, `i32` minimum divided by `-1` (and the same for `i64`), while `%` of the same two
is 0:

```vl
function remI32(a: i32, b: i32): i32 { return a % b }
print(remI32(-2147483648, -1)) // prints 0
function divI32(a: i32, b: i32): i32 { return a ~/ b }
print(divI32(-2147483648, -1)) // traps
```

The intrinsics `abs`, `min` and `max` keep an integer operand's width: over `i32` they return
an `i32`. A float operand makes the result a float. `abs` of the minimum integer wraps to
itself, as `0 - x` does:

```vl
import { abs } from "std:math"

const n: i32 = -5
print(abs(n) ~/ 2) // prints 2
const m: i32 = -2147483648
print(abs(m)) // prints -2147483648
print(abs(-2.5)) // prints 2.5
```

### `%` is the truncated remainder

`a % b` is `a - b * (a ~/ b)` for integers and `a - b * trunc(a / b)` for floats, so its sign is the sign of the dividend. This is the same
`%` as in Rust, JavaScript and C:

```vl
print(7 % 2) // prints 1
print(-7 % 2) // prints -1
print(7.5 % 2.0) // prints 1.5
print(-7.5 % 2.0) // prints -1.5
```

It is not the mathematical modulus. For a non-negative answer with a negative dividend, write
`((a % b) + b) % b`.

Integer `x % 0` traps, as `x ~/ 0` does. Float `%` is C's `fmod`: `x % 0.0` is `NaN`,
`Infinity % b` is `NaN`, and `a % Infinity` is `a`. It is exact, so `1e308 % 3.0` is `2`.

## Numeric literals in `let` and `const`

A bare numeric literal is an `i32` (an integer) or an `f64` (with a `.` or an exponent) unless
its context asks for another type. A binding it initialises follows two rules.

**A `const` is its literal at every read.** Each read takes the type the literal would take
written there, so one `const` can be an `f32` in one place and an `i64` in another
([spec T2.4](../spec/types.md#t2-4)):

```vl
const h = 0.5
function lerp(a: f32): f32 { return a * h + 7.0 } // h is the f32 0.5 here
const K = 7
function take64(x: i64): i64 { return x }
print(take64(K) * 1000000000) // prints 7000000000
print(K * 1000000000) // prints 7000000000
```

The last line works because arithmetic over constants is exact. A read that cannot hold the
value is refused there: `const B = 3000000000` passed to an `i32` parameter is
`constant 3000000000 overflows i32`. Annotate a `const` (`const K: i64 = 7`) to give it one
type everywhere.

**A `let` takes its type from what it is stored into and what is stored into it**, within its
literal's kind: an integer literal can widen to `i64`, a float literal to `f64`, and a binding
never changes kind ([spec T2.5](../spec/types.md#t2-5)):

```vl
function takeF64(x: f64) {}
function demo(xs: i64[]) {
  let s = 0
  for x in xs { s += x } // xs is i64[], so s is an i64
  let n = 0
  n = 5 // only literals: n stays an i32
  let b = 7
  takeF64(b) // converted at this call; b stays an i32
  print(b ~/ 2)
}
demo([1]) // prints 3
```

"Stored into" means any typed place: a parameter, a typed binding, a return, a field or element
of a typed record or list, a map value. Operands never choose: `s < big`, `s + 0.5` or
`take64(s + 1)` do not change `s`'s type.

## Porting numeric code from JS/TS

A float literal adapts to the other operand. Beside an `f32` it is an `f32`, and the whole
operation runs in `f32`, so `x * 0.5` in `f32` code stays `f32`. JavaScript reads a
`Float32Array` element as a double, so a line-by-line port can change results without a warning:

```vl
const a: f32[] = [0.1]
print((a[0] + 1e-3) as f64) // prints 0.10100000351667404
print(a[0] as f64 + 1e-3) // prints 0.10100000149011612
```

The first sum is computed in `f32`; the second is what JavaScript computes. To store `f32` and
compute in `f64`, write `a[k] as f64` at each read, or keep the list an `f64[]`.

## Comparison and logic

| operator | operands | result | notes |
| --- | --- | --- | --- |
| `==` `!=` | two values whose types overlap | `boolean` | lists, records, maps and sets compare by value |
| `===` `!==` | two records, lists, maps or function values | `boolean` | the same object in memory |
| `<` `<=` `>` `>=` | two numbers, or two strings | `boolean` | strings compare by code point |
| `&&` `\|\|` | two booleans | `boolean` | the right side runs only when needed |
| `!` | a boolean | `boolean` | |
| `??` | a nullable and a fallback | the non-null type | `a ?? b` is `b` only when `a` is `null` |
| `x!` (postfix) | a nullable | the non-null type | traps when `x` is `null`; it does not narrow `x` ([spec E8.8](../spec/expressions.md#e8-8)) |

`<`, `<=`, `>` and `>=` take two numbers of different types where arithmetic would let them meet.
`==` and `!=` do not: an `i32` and an `i64` compare only after a cast, and `1 == "1"` is refused
too. A condition must be a `boolean`: there is no truthiness, and `if n { … }` with a number is refused.
Comparisons do not chain, so `1 < 2 < 3` is refused. See
[spec E3](../spec/expressions.md#e3) for the full rules.

VL has no `c ? a : b`; write `if c { a } else { b }`, which is an expression.

There is no `in` operator. `in` belongs to the `for` head (`for x in xs`) and nothing else, and
`a in b` in an expression is refused with the call to write instead: `xs.includes(x)` for a
value in a list, `i < xs.length` for an index, `m.has(k)` for a map or a `Set`.

## Bitwise and shifts: integers only

| operator | meaning |
| --- | --- |
| `&` `\|` `^` | and, or, xor |
| `<<` | shift left |
| `>>` | arithmetic shift right, which copies the sign bit: `-16 >> 2` is `-4` |
| `>>>` | logical shift right, which shifts in zeros: `-16 >>> 28` is `15` |
| `~` | bitwise not |

A shift's result has the type of its left operand. A count known only at run time is taken
modulo the width (`32` for an `i32`). A constant count at or above the width is refused, except
that a bare literal widens to fit: `1 << 40` is an `i64` ([spec E6](../spec/expressions.md#e6)).

### Unsigned shift / logical shift right: `>>>`

VL has JavaScript's and Java's `>>>`: the unsigned, or logical, shift right. Rust and C spell
it `>>` on an unsigned type. It shifts in zeros, where `>>` shifts in copies of the sign bit. It
works on `i32` and `i64` at the operand's own width, and has a compound form `>>>=`. On a `u32` or
`u64` it is the same as `>>`.

```vl
const h = -123456789
print(h >> 13) // prints -15071
print(h >>> 13) // prints 509217
print((h >> 13) & 0x7ffff) // prints 509217
const big: i64 = -1
print(big >>> 60) // prints 15
```

The third line is `>>>` written the long way: an arithmetic shift masked to its low bits. For a
value that is not a constant, `vl check` points this out.

These operators work on bit patterns, so a float operand is refused:

```vl
print(1.0 & 2) // refused: operator '&' is integer-only, got f64 and i32
```

`%` is not in this family: a float remainder is a meaningful number, and VL computes it.

## Compound assignment

Every arithmetic, bitwise and shift operator has a compound form: `+= -= *= /= ~/= %=`,
`&= |= ^=` and `<<= >>= >>>=`. `x op= y` means `x = x op (y)`: the whole right-hand side is the
operand, so `x <<= a | b` shifts by `a | b`. It takes the same operand types and is refused for
the same reasons as the spelled-out form. For example, with `x: i32` and `w: i64`, `x += w` is
refused because `x + w` is an `i64` and `x` is an `i32`.

The place is evaluated once, before the right-hand side. In `xs[next()] += 5`, `next()` runs
once, and the read and the write go to the same slot. This also holds for `++x` and for a type
with its own `"[]"` and `"[]="` operators.

```vl
let flags = 0
flags |= 4
flags ^= 5
let h: i64 = 1
h <<= 40
const xs = [8, 16]
xs[flags] >>>= 1
print(flags) // prints 1
print(h) // prints 1099511627776
print(xs[1]) // prints 8
```

There is no `&&=`, `||=` or `??=`.

## Operators on your own types

`function "+"(self: T, other: U): R` declares `+` for the type `T`. The name goes in double
quotes, the first parameter is `self` with its type written, and it is the left operand. The
operators you can declare are `+ - * / ~/ % ^ < <= > >=`, and `"[]"` and `"[]="` for reading and
writing by index.

```vl
type V = { x: f64, y: f64 }
function "+"(self: V, o: V): V { return { x: self.x + o.x, y: self.y + o.y } }
function "*"(self: V, k: f64): V { return { x: self.x * k, y: self.y * k } }

const p: V = { x: 1.0, y: 2.0 }
print((p + p * 3.0).y) // prints 8
```

`k * p` with the number first is not covered by this declaration, because a number's operators
are the language's own. `==` and `!=` cannot be declared: records compare by value already. An
operator is found the way a method is ([methods](methods.md)), so one exported beside its type
needs no import. The rules are [spec E17](../spec/expressions.md#e17).

## Casts

`as`, `as?`, `as!` and `as%` convert between numeric types.

A cast to a float type rounds and cannot fail. A cast to an integer type is exact or fails: it
succeeds only when the value is a whole number in the target's range. The suffix says what
happens on failure, and the three spellings are three different programs. The fourth, `as%`,
never fails and has its own section below.

| spelling | on success | on failure |
| --- | --- | --- |
| `x as! T` | `T` | traps, with `as! T at <file>:<line>:<col>: <why>` |
| `x as? T` | `T` | `null`; the expression's type is `T \| null` |
| `x as T` | `T` | returns `null` from the enclosing function, which must return `\| null` |

`<why>` says what went wrong: `1.5 is not a whole number`, `300 is out of range`, or
`not of that type` where the value is not one of the target's, as when a union holds something else.

```vl
function toI32(d: f64): i32 | null { return d as? i32 }
print(toI32(3.9)) // prints null
print(toI32(3.0)) // prints 3
print(toI32(5000000000.0)) // prints null
```

A cast of a constant that can never succeed is refused:

```vl
const x = 3.9 as? i32 // refused: constant 3.9 is not a whole number, so `i32` cannot hold it
```

A float-to-integer cast never rounds, so a fraction fails just as an out-of-range value does.
`2.5 as! i32` traps and `2.5 as? i32` is `null`, while `2.0 as! i32` is `2`. To drop the
fraction on purpose, round first with `trunc`, `floor`, `ceil`,
`nearest` or `roundHalfUp`:

```vl
import { floor, roundHalfUp, trunc } from "std:math"

print(trunc(2.7) as! i32) // prints 2
print(floor(-2.5) as! i32) // prints -3
print(roundHalfUp(2.5) as! i32) // prints 3
```

`x as u8` is the same cast with the range 0 to 255, and `as i8`, `as u16` and `as i16` have
the ranges of those types. The result is a `u8`, which can be used wherever an `i32` can. Any
number can fail it, an `i32` included, because 300 is a fine `i32` but not a byte:

```vl
const v: i32 = 300
print(v as? u8) // prints null
print(200 as! u8) // prints 200
```

A place for a `u8` takes a number only if it is shown to fit, as `x & 255` is. Any other needs
`as!` or `as%`, and the error names both; [Lists, maps and sets](collections.md#bytes)
covers byte lists.

A `boolean` converts to a number only through `as`: `true` is 1 and `false` is 0, for every
numeric target. This cannot fail. A `boolean` is never accepted where a number is expected
without the cast, and the error names the cast to write. Counting is the usual use:

```vl
function count(results: boolean[]): i32 {
  let n = 0
  for ok in results { n = n + ok as i32 }
  return n
}
print(count([true, false, true])) // prints 2
```

There is no cast from a number to a `boolean`; write the comparison you mean (`n != 0`).

A cast whose operand is a union picks a member, with the same three suffixes: `u as? i32` is
the `i32` member, or `null`. A bare `u as T` over a union returns the operand's other members
from the enclosing function, which makes it the way to pass an error value up to the caller
([spec E8.6](../spec/expressions.md#e8-6)).

### `as%` wraps

`as%` keeps the target width's low bits instead of checking them, so it never fails: no
`null`, no trap. It is how a bit pattern is written down.

| spelling | result |
| --- | --- |
| `i64 as% i32` | the low 32 bits, two's complement |
| `i32 as% u8`, `i64 as% u8` | the low 8 bits, a `u8` |
| the same `as% i8`, `as% u16`, `as% i16` | the low 8 or 16 bits, as that type |
| `i32 as% i64` | sign-extended, the same as `as` |
| `i32 as% i32`, `i64 as% i64` | unchanged |

```vl
print(0xb81a1aaa as% i32) // prints -1206248790
print(300 as% u8) // prints 44
print(-1 as% u8) // prints 255
```

`as%` takes integers only. A float is refused with a message naming `as!` and `as?`, the
spellings that convert one, and so is a `boolean`, which has no width to wrap:

```vl
const f: f64 = 1.5
print(f as% i32) // refused: `as%` wraps between integer widths, and f64 is a float
```

A literal operand is folded, so `0xb81a1aaa as% i32` is a constant. The `%` is read as part of
the cast only directly after `as`, so `a % b` keeps its meaning.

## Breaking a long expression across lines

A newline ends a statement, except when the next line begins with a token that cannot begin an
expression. Then that line continues the previous one ([spec L4](../spec/lexical.md#l4-2)). So
an operator may go at the end of a line or at the start of the next, and both mean what the
one-line form means:

```vl layout
const a = 1
const b = 2
const ok = a == 1 ||
  b == 2
const ok2 = a == 1
  || b == 2
print(ok) // prints true
print(ok2) // prints true
```

Every binary operator continues a line this way, as do `.`, `?.`, `is` and the four `as` casts;
`=` does not. Precedence is unchanged: the operator binds exactly as if the newline were a space.
Blank lines and comment lines between the two halves are allowed.

**A leading `-` continues a line only when a space follows it.** `- x` is a subtraction from
the line above. `-x`, with the minus touching its operand, starts a new statement:

```vl layout
function f(): i32 {
  const total = 120
  const used = 30
  const left = total
    - used
    - total // a subtraction: left is -30
  return -left // a new statement
}
print(f()) // prints 30
```

A line beginning with `!`, `(`, `[`, `{`, a name or a literal can start a statement, so it does.
Inside an open `(`, `[` or object-literal `{`, no statement can end, so a newline there is just
whitespace.

`vl fmt` breaks a chain that is too long with the operator at the start of each continuation
line, one operand per line:

```vl layout
function describe(v: i32): string { return if v == 1 { "first" } else { "other" } }
const prefix = "a fairly long label prefix"
const label = prefix
  + ": "
  + describe(1)
  + " and a second description that pushes the line past its limit"
print(label.length > 0) // prints true
```
