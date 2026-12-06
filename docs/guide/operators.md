# Operators

What each operator means, on what operand types, and what it produces. Every cell below was
run against the shipped compiler; where an answer is surprising the reason is stated rather
than left to be re-derived. The precedence ladder is the parser's own
(`compiler/parser.vl` §`binPrec`), looser to tighter:

```
??  ||   <   &&   <   |   <   ^   <   &   <   ==  !=   <   <  <=  >  >=   <   <<  >>  >>>   <   +  -   <   *  /  %
```

Assignment (`=`, and the compound forms `+= -= *= /= %= &= |= ^= <<= >>= >>>=`) binds
loosest of all and is right-associative. `as` / `as?` / `as!` / `as%` bind tighter than every binary operator, so
`a + b as! i32` is `a + (b as! i32)`. Every prefix operator — `-` `!` `~` `++` `--` — binds
tighter still, as in Rust, so `-x as T` is `(-x) as T` and `-x as T + y` is `((-x) as T) + y`;
postfix operators (`.f`, `[i]`, calls, `x++`) bind tightest. Continuing the ladder above:

```
…   <   *  /  %   <   as  as?  as!  as%   <   -x  !x  ~x  ++x  --x   <   x.f  x[i]  x(…)  x++
```

A type guard `x is T` / `x !is T` binds tighter than a prefix operator but takes a whole cast
chain: `!x is T` is `!(x is T)`, while `x as T is U` is `(x as T) is U`.

The prefix rule decides values at the edges, so they are worth stating. The negation happens at
the operand's own width, BEFORE the cast sees it: with `m: i32` holding `-2147483648`, `-m as
i64` is `-2147483648` (the `i32` negation wraps), and `-(m as i64)` is `2147483648`. A negative
literal is one constant: `-2147483648 as i32` is `i32`'s minimum, and `-1 as u8` and `-0.5 as
i32` are check errors naming `-1` and `-0.5`, while `-1 as% u8` is 255. ([spec
E1.3](../spec/expressions.md#e1-3).)

## Arithmetic

| operator | operands | result | notes |
| --- | --- | --- | --- |
| `+` | two numbers | the wider of the two | also `string + string` (concat) and `T[] + T[]` (a fresh list); **integer overflow WRAPS silently, see below** |
| `-` `*` | two numbers | the wider of the two | **integer overflow WRAPS silently, see below** |
| `/` | two integers | that integer type | TRUNCATES toward zero: `-7 / 2` is `-3`, not `-4`; traps on a zero divisor **or on `i32.MIN / -1` / `i64.MIN / -1`, see below** |
| `/` | with a float operand | the float type | ordinary IEEE division; `1.0 / 0.0` is `Infinity` |
| `%` | two numbers | the wider of the two | the TRUNCATED remainder — see below |
| unary `-` | a number | the same type | |

A mixed pair widens the narrower operand: `i32 op i64` is `i64`, anything with an `f64` is
`f64`, `f32 op f64` is `f64`. There is no implicit narrowing anywhere; `x as! i32` is how you
go the other way, and it is exact-or-fail (see `as`, below).

### Integer overflow wraps silently — this is the WASM default, not a VL choice

`+`, `-` and `*` on `i32` or `i64` **wrap on overflow**: the result is the low 32 (or 64) bits
of the true two's-complement sum, exactly what `i32.add`/`i32.sub`/`i32.mul` (and the `i64`
twins) compute — there is no trapping form of these instructions to opt into. This matches
Rust's release-mode arithmetic and C's unsigned-overflow behavior, and it is the default in
every numeric-adjacent language VL has looked to. Verified:

```vl
function addI32(a: i32, b: i32): i32 { return a + b }
print(addI32(2147483647, 1))    // -2147483648  — INT32_MAX + 1 wraps to INT32_MIN
print(addI32(-2147483648, -1))  // 2147483647   — wraps the other way

const a: i64 = 9223372036854775807
print(a + 1)                    // -9223372036854775808 — i64 wraps the same way
```

Nothing here checks for it: `2147483647 + 1` does not trap, does not become `i64`, and does
not warn — the literal typing rule that infers `i64` for an out-of-range decimal literal
([spec E8.1](../spec/expressions.md#e8-1)) only
applies to a bare literal, not to two `i32`-typed values computed at runtime. **If a program
needs to detect or clamp an overflow, write that check explicitly** — a checked or saturating
add is not a different operator, it is ordinary code (or, for the common cases, a future
`std:math` helper — `docs/internals/numeric-determinism-rulings.md` §3).

**`/` and `%` are not part of this rule — they trap instead of wrapping**, on a zero divisor
(as already documented above) and on the one input pair whose mathematical quotient does not
fit back in the source width, `i32.MIN / -1` and `i64.MIN / -1`:

```vl
function divI32(a: i32, b: i32): i32 { return a / b }
divI32(-2147483648, -1)   // wasm trap: integer overflow — 2147483648 does not fit in i32
```

This is `i32.div_s`/`i64.div_s`'s own trap; wasm has no wrapping division instruction, so a
divide that would overflow fails loudly the same way a divide by zero does, rather than
silently producing the wrong (wrapped) quotient.

**The numeric intrinsics `abs`, `min` and `max` keep an integer operand's width**: over `i32`
operands they compute and return `i32`, over an `i64` one `i64`, and only a float operand makes
them `f64` (or `f32`). A bare literal argument has no width of its own and adapts like any other
literal, so `const x: f64 = abs(-3)` is `3.0`. `abs` follows the wrap rule above, being `0 - x`
for a negative `x`: the one input with no positive counterpart comes back unchanged.

```vl
const n: i32 = -5
print(abs(n) / 2)           // 2 — an i32, so `/` is integer division
const m: i32 = -2147483648
print(abs(m))               // -2147483648 — INT32_MIN wraps, as `0 - m` does
print(abs(-2.5))            // 2.5
```

### `%` is the truncated remainder — the same one Rust, JavaScript and C compute

`a % b` has the value of `a - b * trunc(a / b)` and **takes the sign of the DIVIDEND**:

```vl
print(7 % 2)          // 1
print(-7 % 2)         // -1     — the dividend's sign, not the divisor's
print(7.5 % 2.0)      // 1.5
print(-7.5 % 2.0)     // -1.5
```

It is **not** the mathematical modulus. If you want a non-negative answer for a negative
dividend, write `((a % b) + b) % b`.

Over integers, `x % 0` **traps** (as `x / 0` does). Over floats it follows IEEE-754 and
C's `fmod` exactly: `x % 0.0` is `NaN`, `Infinity % b` is `NaN`, `a % Infinity` is `a`, and
`-0.0 % 1.0` is `-0.0`. The float form is computed by an exact scaled-subtraction intrinsic
rather than by evaluating the `a - b * trunc(a / b)` identity, which drifts by an ulp once
the quotient passes 2^53 — so `1e308 % 3.0` is `2`, not an approximation of it.

## Numeric literals in `let` and `const`

A bare numeric literal is an `i32` (an integer) or an `f64` (a `.` or exponent literal) unless
its context says otherwise, and a binding it initialises follows two rules — provisional, per
the owner's 2026-09-29 ruling ([spec T2.5](../spec/types.md#t2-5)).

**A `const` is its literal at every read.** Each read takes the type the literal written there
would take, so one `const` can be an `f32` in one place and an `i64` in another:

```vl
const h = 0.5
function lerp(a: f32): f32 { return a * h + 7.0 }   // h is the f32 0.5 here
const K = 7
function take64(x: i64): i64 { return x }
print(take64(K) * 1000000000)                 // 7000000000 — K is an i64 7 here
print(K * 1000000000)                         // 7000000000 — a tree of constants is computed exactly
```

A read the literal does not fit is the literal's own error there (`const B = 3000000000` read as
an `i32`). This holds wherever the read stands, above the declaration included, and a binding
that copies a literal `const` (`let n = K`, `const K2 = K`) holds the literal as if it were
written there. Annotate a `const` (`const K: i64 = 7`) to give it one type everywhere.

**A `let` takes its type from what it is stored into and what is stored into it**, within its
literal's kind — an integer becomes at most an `i64`, a float `f32` or `f64` — and keeps its
literal's type when nothing typed reaches it:

```vl
function takeF64(x: f64) {}
function demo(xs: i64[]) {
  let s = 0
  for x in xs { s += x }     // xs: i64[] → s is an i64
  let n = 0
  n = 5                      // only literals: n stays an i32
  let b = 7
  takeF64(b)                 // an f64 destination widens b there; b stays an i32
  print(b / 2)               // 3 — integer division
}
```

What it is stored into is any typed place: a parameter, a binding, a return, a field or element
of a literal delivered to a typed record or list (`const r: R = { v: s }`), a map value. Operands
never choose: `if s < n64`, `s + 0.5` or `take64(s + 1)` give `s` no type, and neither does an
argument to a type parameter (`id(s)`). Two deliveries or stores that no single type satisfies
are an error naming both.

## Porting numeric code from JS/TS

A float literal adapts to the other operand, so beside an `f32` it is an `f32` and the whole
operation runs in `f32` (this is deliberate: `x * 0.5` in `f32` code stays `f32`). JS reads a
`Float32Array` element as an `f64`, so a literal port changes results without a warning:

```vl
const a: f32[] = [0.1]
print(a[0] + 1e-3)          // 0.10100000351667404 — the sum is f32
print(a[0] as f64 + 1e-3)   // 0.10100000149011612 — what JS/TS computes
```

To store as `f32` and compute as `f64`, write `grid[k] as f64` at each read, or keep the grid an
`f64[]`. Every operand that meets other arithmetic needs the cast, not just the first.

## Comparison and logic

| operator | operands | result | notes |
| --- | --- | --- | --- |
| `==` `!=` | two values of compatible type | `boolean` | VL has no cross-type equality; structural for lists and structs |
| `<` `<=` `>` `>=` | two numbers, or two strings | `boolean` | strings compare by code point |
| `&&` `\|\|` | two booleans | `boolean` | short-circuiting |
| `!` | a boolean | `boolean` | |
| `??` | a nullable and a fallback | the non-null type | `a ?? b` yields `b` only when `a` is `null` |
| `x!` (postfix) | a nullable | the non-null type | traps with `! at <line>:<col>: null` when `x` is `null`; it does not narrow `x` ([spec E8.8](../spec/expressions.md#e8-8)) |

There is no `in` operator: `in` is a keyword of the `for` head (`for x in xs`) and nothing else.
`a in b` in an expression is refused with the membership test the receiver does have —
`m.has(k)` for a map, `s.has(x)` for a `Set`, `xs.includes(x)` (a value) or `i < xs.length` (an
index) for a list, `s.includes(x)` for a string. It parses at the comparisons' precedence, so `if x in xs && y` is one error.

## Bitwise and shifts — integers only

| operator | meaning |
| --- | --- |
| `&` `\|` `^` | and / or / xor |
| `<<` | shift left |
| `>>` | ARITHMETIC (signed, sign-propagating) shift right — `-16 >> 2` is `-4` |
| `>>>` | LOGICAL (unsigned, zero-filling) shift right — `-16 >>> 28` is `15` |
| `~` | bitwise not |

### Unsigned shift / logical shift right: `>>>`

VL has JavaScript's and Java's `>>>`: the unsigned shift right, also called the logical shift
(Rust and C spell it `>>` on an unsigned type; Go on a `uint`). It shifts in
zeros, where `>>` shifts in copies of the sign bit. It works on `i32` and `i64` alike, at the
operand's own width, and has a compound form `>>>=`.

```vl
const h = -123456789
print(h >> 13)              // -15071      the sign is copied in
print(h >>> 13)             // 509217      zeros are shifted in
print((h >> 13) & 0x7ffff)  // 509217      the same bits, written by hand
const big: i64 = -1
print(big >>> 60)           // 15
```

Masking an arithmetic shift down to its low `32 - k` bits (`64 - k` for an `i64`) is
`>>>` spelled the long way. `vl check` points it out with the hint
`shift-mask-is-logical-shift` wherever it can see that the shifted value is an `i32` or an
`i64`.

These are about BIT PATTERNS, so a float operand is refused: `1.0 & 2` is
`operator '&' is integer-only, got f64 and i32`, and `~2.5` is
`operator '~' is integer-only, got f64` (also through a type parameter pinned to a float).
`%` is deliberately **not** in this family —
a float remainder is a meaningful number, and VL computes it.

## Compound assignment

Every binary arithmetic, bitwise and shift operator has a compound form: `+= -= *= /= %=`,
`&= |= ^=` and `<<= >>= >>>=`. `x op= y` means `x = x op (y)` — the whole right-hand side is
the operand, so `x <<= a | b` shifts by `a | b`. It takes the same operand types, produces the
same result type and is refused for the same reasons as the spelled-out form: `f ^= 1` on an
`f64` is `operator '^' is integer-only, got f64 and i32`, and an `i32` place cannot take an
`i64` result, so `x <<= w` with `w: i64` is `cannot assign i64 to i32`. An `i64` place takes an
`i32` or an `i64` shift count.

The place is evaluated ONCE. In `xs[next()] ^= mask` or `current().bits |= flag`, the receiver
and then the index are evaluated a single time, before the right-hand side, and the read and the
write go to the same slot — a side-effecting index runs once, not twice. The same holds for
`+=` and prefix `++`, and through a user-defined `"[]"`/`"[]="` pair, whether it is the place
itself or a read inside the receiver (`g[1][0] += 5` calls `g`'s `"[]"` once).

```vl
let flags = 0
flags |= 4          // 4
flags ^= 5          // 1
let h: i64 = 1
h <<= 40            // 1099511627776 — an i32 count shifting an i64
const xs = [8, 16]
xs[flags] >>>= 1    // xs[1] is 8
```

There is no `&&=`, `||=` or `??=`.

## `as` / `as?` / `as!` / `as%` — the conversion family

A cast to a FLOAT target rounds and cannot fail. A cast to an INTEGER target is
**exact-or-fail**: it succeeds only if the value is integral *and* in range. The suffix says
what happens when it fails, and these three spellings are three different programs. The
fourth, `as%`, cannot fail at all and has its own section below:

| spelling | on success | on failure |
| --- | --- | --- |
| `x as! T` | `T` | traps, with `as! T at <line>:<col>: not exact` |
| `x as? T` | `T` | `null` — the expression's type is `T \| null` |
| `x as T` | `T` | returns `null` from the enclosing function, which must return `\| null` |

```vl
function toI32(d: f64): i32 | null { return d as? i32 }
print(toI32(3.9))                  // null — 3.9 is not an integer
print(toI32(3.0))                  // 3
print(toI32(5000000000.0))         // null — out of i32's range
```

A cast of a constant that can never succeed is refused when the program is checked:
`3.9 as? i32` is refused with "constant 3.9 is not a whole number, so `i32` cannot hold
it — `as?` on it would be null on every run".

A **fraction fails the same way an out-of-range value does** — a float-to-integer cast
never rounds, so it needs an *exact* integer value. `2.5 as! i32` traps
(`as! i32 at <line>:<col>: not exact`) and `2.5 as? i32` is `null`, while `2.0 as! i32` is
`2` because 2.0 already **is** an integer. To convert a float you mean to truncate, make it
integral first — the idiom is `trunc(x) as! i32` (`trunc(2.5) as! i32` is `2`); `floor` and
`ceil` round the other ways.

`x as u8` is the same narrowing with **0..255** as its domain, and the value it produces is
an ordinary `i32` inside that range — `u8` names a byte-sized range, not a value type (there
is no `u8` local, parameter, return or field). Every numeric source can fail it, `i32`
included, because 300 is a perfectly good `i32` and not a byte:

```vl
function demo(v: i32) {
  const bytes: u8[] = []
  bytes.push(v as! u8)               // a trap unless v is already in 0..255
  const b = v as? u8                 // `i32 | null`
}
```

Storing into a `u8[]` **without** the cast still keeps the low byte and never complains
(`bytes.push(300)` stores 44) — the cast is the check the store is not. See
[`collections-design.md`](collections-design.md) §"What you write TODAY" for the store.

A **`boolean` converts to a number only through `as`**: `b as i32` is 1 for `true` and 0 for
`false`, and so is `b as u8`, `b as i64`, `b as f32` or `b as f64`. The conversion is exact, so
it never fails — `as!` never traps and `as?` is the plain number. A `boolean` is never accepted
where a number is expected without it, at any position (a binding, an argument, a return, a
field, a list element, a push, a map value); the error names the cast to write. Counting is the
usual use:

```vl
function demo(results: boolean[]) {
  let n = 0
  for ok in results { n = n + ok as i32 }
}
```

The reverse has no cast — write the comparison you mean (`n != 0`). `as%` refuses a `boolean`,
which has no width to wrap.

A cast whose operand is a UNION picks an ARM instead, with the same three suffixes and the
same meanings; `x as u8` is not that cast, and refuses a union operand rather than silently
skipping the range test.

### `x as% T` — the fourth spelling, which WRAPS

`as%` keeps the target width's low bits instead of checking them, so it never fails: no null,
no trap, nothing to propagate. It is how a bit pattern is written down.

| spelling | result |
| --- | --- |
| `i64 as% i32` | the low 32 bits, two's complement |
| `i32 as% u8`, `i64 as% u8` | the low 8 bits — an `i32` in 0..255, `u8` naming the domain |
| `i32 as% i64` | sign-extend, the same as `as` |
| `i32 as% i32`, `i64 as% i64` | identity |

```vl
function demo(v: i32) {
  const bytes: u8[] = []
  print(0xb81a1aaa as% i32)          // -1206248790 — a hex literal is typed i64, this is its i32 bits
  print(300 as% u8)                  // 44
  print(-1 as% u8)                   // 255 — the constant -1 (prefix `-` binds tighter than `as`)
  bytes.push((v >>> 24) as% u8)      // the top byte of any word, sign bit included
}
```

Integers only: a float on either side is a compile error naming `as!` and `as?`, which are the
spellings that convert one. A non-numeric operand — a string, a struct, a union — gets the same
`` `as` supports numeric conversions only `` the exact casts give it; `as%` picks no arm, so two
casts say what one cannot (`(u as! i32) as% u8`).

A LITERAL operand is folded, so `0xb81a1aaa as% i32` is a constant and can be used as one. And
`%` here can never be read as the remainder: the suffix is read only directly after `as`, and
`as` only directly after an operand (a postfix one, or one under prefix operators), so `a % b`,
`a as% u8 % b` and a binding named `as` all keep their meanings.

## Breaking a long expression across lines

A newline ends a statement, except that a line whose first token cannot begin an expression
continues the previous one. Both spellings of a break are therefore available, and both mean
what the one-line form means:

```vl
const a = 1
const b = 2
const ok = a == 1 ||
  b == 2                   // the operator at the end of the line

const ok2 = a == 1
  || b == 2                // the operator at the start of the next line
```

Everything in the precedence ladder above continues a line — `|| && ?? == != < <= > >= + * / %`,
the bitwise and shift operators, assignment, and `-` with a space after it (below) — along with
`.`, `?.`, `is`, and the four `as` casts. Precedence is unaffected: the operator binds exactly as if the newline were a space, so
`a` ⏎ `|| b` ⏎ `&& c` is `a || (b && c)`. Blank lines and comment lines between the two halves
are free.

**A leading `-` continues a line only when a space or tab follows it.** `- x` is a subtraction
from the line above; `-x`, with the minus touching its operand, is a statement of its own,
because `-x` is a legal statement and a block's last statement is its value:

```vl
const a = 1.0
const b = 2.0
const w = a * 3.0
  - b * 3.5                // one expression: a * 3.0 - b * 3.5

function work() {}
function f(x: i32): i32 {
  work()
  return -x                       // the block's value is `-x`; NOT `work() - x`
}
```

A `-` at the very end of its line does not count as spaced: write the operand on the same
line. A line beginning with `!`, `(`, `[`, `{`, an identifier or a literal can start a
statement, so it does. Inside an open `(`, `[` or object-literal `{` there is no statement a
newline could end, so `-` continues there with or without the space.

`vl fmt` prints a chain it has to break with the operator at the START of each continuation
line, one operand per line, and always with a space after the operator:

```vl
const prefix = "n"
const value = 1
function describe(v: i32): string { return "d" }
const label = prefix
  + ": "
  + describe(value)

const end = 10
const start = 2
const padding = 1
const span = end
  - start
  + padding
```
