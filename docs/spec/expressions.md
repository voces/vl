# Expressions

An expression computes a value. In VL `if`, `match`, a labelled block and an assignment
are all expressions. Statements, bindings and loops are in [statements.md](statements.md).
Tests that narrow a type (`is`, `!= null`) are in [narrowing.md](narrowing.md).

## <a id="e1"></a>E1. Precedence and grouping

<a id="e1-1"></a>**E1.1** Binary operators bind as follows, loosest first. Every level is left-associative.

```
??  ||   <   &&   <   |   <   ^   <   &   <   ==  !=   <   <  <=  >  >=   <   <<  >>  >>>   <   +  -   <   *  /  %
```

```vl
print(1 + 2 * 3)  // prints 7
print(10 - 4 - 3) // prints 3
print(1 << 2 + 1) // prints 8
```

`&`, `|` and `^` bind looser than `==`, as in C. So `6 & 3 == 2` is `6 & (3 == 2)`, and that
is refused.

```vl
print(6 & 3 == 2)   // refused: operator '&' is not defined for i32 and boolean
```

<a id="e1-2"></a>**E1.2** `??` and `||` share a level, and mixing them without parentheses is refused.

```vl
const x: i32 | null = null
const c = false
print(x ?? 3 == 3 || c)   // refused: unparenthesized `??` mixed with `||` — add parentheses to make the grouping explicit
```

<a id="e1-3"></a>**E1.3** The cast operators `as`, `as?`, `as!` and `as%` bind tighter than every binary
operator. Every prefix operator (`-`, `!`, `~`, `++`, `--`) binds tighter than a cast.
Postfix forms bind tightest: member access, indexing, calls and `x++`.

```vl
const m: i32 = -2147483648
print(-m as i64)   // prints -2147483648
print(-(m as i64)) // prints 2147483648
```

In the first line `-m` is negated at `i32` and wraps, and then it is widened.

> Ruling: owner 2026-10-04 (A), [DECISIONS.md §"Prefix operators bind tighter than `as`"](../../DECISIONS.md#prefix-operators-bind-tighter-than-as-owner-ruling-a-2026-10-04--d3629)
> (D3629).

<a id="e1-4"></a>**E1.4** A type test `x is T` takes a whole cast chain on its left. A prefix `!` applies to
the whole test: `!x is T` is `!(x is T)`, and `x as T is U` is `(x as T) is U`.

```vl
function f(x: i32 | string): boolean { return !(x is i32) }
print(f(1))   // prints false
print(f("a")) // prints true
```

<a id="e1-5"></a>**E1.5** Assignment binds loosest of all and is right-associative (E7).

## <a id="e2"></a>E2. Arithmetic

<a id="e2-1"></a>**E2.1** `+`, `-`, `*`, `/` and `%` take two numbers. When both operands have the same type,
the result has that type. A literal operand adapts to the other operand ([types.md §T2](types.md#t2)).

<a id="e2-2"></a>**E2.2** Two runtime operands of different numeric types meet at the wider type, by the
implicit widenings of [types.md §T2.6](types.md#t2-6):

- `i32` with `i64` gives `i64`.
- `i32` with `f64` gives `f64`.
- `f32` with `f64` gives `f64`.
- `i32` with `f32`, and `i64` with `f64`, are refused, because the conversion could lose
  information. Write the cast you mean.

An operand that is a union of numeric types computes at each member's own type ([types.md
§T3.6](types.md#t3-6)).

```vl
const a: i32 = 3
const b: i64 = 4
const c: f64 = 0.5
print(a + b) // prints 7
print(a + c) // prints 3.5
```

```vl
const a: i64 = 3
const b: f64 = 0.5
print(a + b)   // refused: operator '+' mixes i64 and f64
```

<a id="e2-3"></a>**E2.3** Integer `+`, `-` and `*` wrap on overflow. Integer `/` truncates toward zero.
Integer `/` and `%` trap on a zero divisor and on `MIN / -1` ([types.md §T1.2](types.md#t1-2)).

```vl
function div(a: i32, b: i32): i32 { return a / b }
print(div(-7, 2)) // prints -3
```

> Ruling: owner 2026-09-07, [DECISIONS.md §"Integer overflow wraps by default; `MIN / -1`
> still traps"](../../DECISIONS.md#integer-overflow-wraps-by-default-min---1-still-traps-owner-2026-09-07).

<a id="e2-4"></a>**E2.4** Float arithmetic is IEEE 754. A float division by zero gives an infinity or NaN.

```vl
const z = 0.0
print(1.0 / z) // prints Infinity
print(0.0 / z) // prints NaN
```

<a id="e2-5"></a>**E2.5** `a % b` is the truncated remainder, `a - b * trunc(a / b)`. Its sign is the sign of
the dividend. On floats it is C's `fmod`.

```vl
print(-7 % 2)     // prints -1
print(7 % -2)     // prints 1
print(-7.5 % 2.0) // prints -1.5
```

> Ruling: owner 2026-09-04, [DECISIONS.md §"`%` over floats is the truncated remainder"](../../DECISIONS.md#-over-floats-is-the-truncated-remainder-rust--javascript--c-fmod-owner-2026-09-04).

<a id="e2-6"></a>**E2.6** `+` also joins two strings, and joins two lists of the same type into a new list.
Neither operand is changed. `+` between a string and a number is refused. String
interpolation formats a value ([lexical.md §L7.3](lexical.md#l7-3)).

```vl
print("ab" + "cd") // prints abcd
const xs = [1, 2]
const ys = xs + [3]
ys.push(9)
print(xs.length)   // prints 2
print(ys.length)   // prints 4
```

```vl
print("a" + 1)   // refused: operator '+' is not defined for string and i32
```

<a id="e2-7"></a>**E2.7** The intrinsics `abs`, `min` and `max` keep an integer operand's width. A float
operand makes the result a float. `abs` of the minimum integer wraps to itself, as `0 - x`
does.

```vl
const n: i32 = -5
print(abs(n) / 2) // prints 2
const a: i64 = 5
const b: i32 = 9
print(max(a, b))  // prints 9
```

## <a id="e3"></a>E3. Comparison

<a id="e3-1"></a>**E3.1** `==` and `!=` compare two values of compatible types and give `boolean`. Lists and
records compare by value, recursively ([types.md §T4.3](types.md#t4-3)), and so do unions of records. Maps
compare as sets of key-value pairs, whatever their insertion order, and sets as sets of
members, membership by the key relation ([types.md §T7.3](types.md#t7-3)). `===` is reference identity ([E3.4](#e3-4)). Values of unrelated types cannot
be compared. Two numbers of different types compare only where [E2.2](#e2-2) lets them meet: `i32`
with `i64`, `i32` with `f64`, and `f32` with `f64` compare by value at the wider type.
`i32` with `f32` and `i64` with `f64` are refused, for `==` and `!=` as for `<` and the
other orderings. Over a numeric union, `==` compares per member pair at that pair's types, and a
pair that cannot meet refuses the operator, naming it ([§E3.3](#e3-3)).

```vl
print([1, 2] == [1, 2]) // prints true
const a: i32 = 3
const b: i64 = 3
print(a == b)           // prints true
```

```vl
print(1 == "1")   // refused: cannot compare i32 with string
```

```vl
const a: i64 = 3
const b: f64 = 3.0
print(a == b)   // refused: cannot compare i64 with f64
```

Comparing maps and sets regardless of order fixes a meaning: it is one-way.

> Ruling: owner 2026-12-04, [DECISIONS.md §"A union is equatable when every member is; maps compare
> as key sets"](../../DECISIONS.md#a-union-is-equatable-when-every-member-is-maps-compare-as-key-sets-owner-rulings-2026-12-04--issues-8). Sets: coordinator 2026-12-05, the same reasoning.

> Status: `==` on two maps or two sets is refused today (D18495); for a set the message calls it
> a map.

<a id="e3-2"></a>**E3.2** A float compare follows IEEE 754. NaN is not equal to itself, and `-0.0 == 0.0`.

```vl
const z = 0.0
const n = z / z
print(n == n)      // prints false
print(-0.0 == 0.0) // prints true
```

<a id="e3-3"></a>**E3.3** `<`, `<=`, `>` and `>=` compare two numbers, or two strings, literal strings and unions
of them included. Two numbers compare where [E2.2](#e2-2) lets them meet. Over a numeric union, the
operator runs per member pair at that pair's types, and a pair that cannot meet (`i64` with `f64`)
refuses the operator, naming the pair. Strings compare by
code point. A `boolean` is not ordered. Comparisons do not chain, so `1 < 2 < 3` compares a
`boolean` with a number and is refused.

```vl
print("Z" < "a") // prints true
print("é" > "z") // prints true
```

```vl
print(true < false)   // refused: operator '<' left operand: expected a number, got true
```

```vl
const a: i32 | f64 = 3
const b: i32 | f64 = 4.5
print(a < b) // prints true
```

```vl
function f(c: boolean): i64 | f64 {
  const a: i64 = 3
  const b: f64 = 4.5
  return if c { a } else { b }
}
print(f(true) < 4)  // prints true
print(f(false) < 4) // prints false
print(f(true) == 3) // prints true
```

```vl
function f(c: boolean): i64 | f64 {
  const a: i64 = 3
  const b: f64 = 4.5
  return if c { a } else { b }
}
print(f(true) < f(false))   // refused: operator '<' over i64 | f64 and i64 | f64 mixes the members i64 and f64
```

> Ruling: owner 2026-09-30, [DECISIONS.md §"Runtime numbers of different types join as a union,
> and operators dispatch per member"](../../DECISIONS.md#runtime-numbers-of-different-types-join-as-a-union-and-operators-dispatch-per-member-owner-ruling-2026-09-30--d3345-d3363-d3449-d3450); coordinator 2026-12-05 (string and literal-union ordering).

<a id="e3-4"></a>**E3.4** `===` and `!==` compare reference identity (one `ref.eq`). They take a record, a list, a
map, a function value, or a nullable of one; on a scalar or a `string` they are a check error
pointing at `==` (DECISIONS.md, "Referential identity is `===`/`!==`"). `==` on two function
values is refused, pointing at `===` ([types.md §T8.4](types.md#t8-4)).

## <a id="e4"></a>E4. Logical operators

<a id="e4-1"></a>**E4.1** `&&`, `||` and `!` take `boolean` operands only. There is no truthiness. A
condition must be a `boolean`.

```vl
const n = 1
if n { print(1) }   // refused: if-condition: expected boolean, got 1
```

<a id="e4-2"></a>**E4.2** `&&` and `||` evaluate their right operand only when the left one does not decide
the result.

```vl
function t(s: string): boolean { print(s); return true }
function f(s: string): boolean { print(s); return false }
print(f("a") && t("b"))
print(t("c") || t("d"))
// prints a, false, c, true (one per line)
```

## <a id="e5"></a>E5. Null operators

<a id="e5-1"></a>**E5.1** `a?.f` and `a ?? b` are defined in [types.md §T5.2](types.md#t5-2). When `a ?? b` has two runtime
numbers of different types, they join as a union, the same as an `if` would ([types.md §T3.6](types.md#t3-6)).
`??` binds at the loosest binary level ([E1.2](#e1-2)).

```vl
type P = { name: string }
const p: P | null = null
print(p?.name ?? "none") // prints none
```

## <a id="e6"></a>E6. Bitwise operators and shifts

<a id="e6-1"></a>**E6.1** `&`, `|`, `^`, `~`, `<<`, `>>` and `>>>` take integers only. `>>` is the arithmetic
shift, which copies the sign bit. `>>>` is the logical shift, which shifts in zeros. Both
work at the operand's own width.

```vl
print(6 ^ 3)      // prints 5
print(~5)         // prints -6
print(-16 >> 2)   // prints -4
print(-16 >>> 28) // prints 15
```

```vl
print(1.0 & 2)   // refused: operator '&' is integer-only, got f64 and i32
```

<a id="e6-2"></a>**E6.2** A shift count that is a constant must be less than the operand's width. A count
known only at run time is taken modulo the width.

```vl
function sh(x: i32, n: i32): i32 { return x << n }
print(sh(1, 33)) // prints 2
```

```vl
const x: i32 = 1
print(x << 32)   // refused: shift count 32 is out of range for an i32 operand (0 to 31)
```

> Ruling: [DECISIONS.md §"A tree of integer literals takes a 64-bit destination's width, and
> a literal shift count must be below the operand's"](../../DECISIONS.md#a-tree-of-integer-literals-takes-a-64-bit-destinations-width-and-a-literal-shift-count-must-be-below-the-operands-2026-09-26--d2709-d2710) (D2709, D2710).

## <a id="e7"></a>E7. Assignment

<a id="e7-1"></a>**E7.1** `x = e` stores `e` and is itself an expression whose value is `e`. It is
right-associative, so `a = b = 5` sets both.

```vl
let a = 0
let b = 0
a = b = 5
print(a) // prints 5
print(b) // prints 5
```

> Ruling: [DECISIONS.md §"Assignment is an expression yielding its right-hand side"](../../DECISIONS.md#assignment-is-an-expression-yielding-its-right-hand-side)
> (2026-06).

<a id="e7-2"></a>**E7.2** Every arithmetic, bitwise and shift operator has a compound form: `+= -= *= /= %=`,
`&= |= ^=`, `<<= >>= >>>=`. `x op= e` means `x = x op (e)`, with the same operand rules.
The place is evaluated once, before `e`. There is no `&&=`, `||=` or `??=`.

```vl
let n = 0
function next(): i32 { n = n + 1; return 0 }
const xs = [10, 20]
xs[next()] += 5
print(xs[0]) // prints 15
print(n)     // prints 1
```

<a id="e7-3"></a>**E7.3** `++x` and `--x` add or subtract one and give the new value. `x++` and `x--` give
the old value.

```vl
let i = 1
const j = i++
print(j)   // prints 1
print(++i) // prints 3
```

## <a id="e8"></a>E8. Casts

<a id="e8-1"></a>**E8.1** `x as T` converts a number to another numeric type. A cast to a float type rounds
to the nearest value and cannot fail. A cast to an integer type is exact or fails. It
succeeds only when the value is a whole number in the target's range. A cast to a wider
integer type cannot fail.

<a id="e8-2"></a>**E8.2** The suffix chooses what a failed cast does: `as!` where a failure is a bug, `as?`
where the code at the cast tests the result, and a bare `as` to hand the failure to the enclosing
function's caller.

| spelling | type | on failure |
| --- | --- | --- |
| `x as! T` | `T` | traps, with `as! T at <line>:<col>: not exact` |
| `x as? T` | `T \| null` | gives `null` |
| `x as T` | `T` | returns `null` from the enclosing function; over a union, returns the operand ([E8.6](#e8-6)) |

A bare `as` that can fail is legal only in a function whose return type admits what it returns:
`null`, or, over a union, the operand's other members.

```vl
function q(d: f64): i32 | null { return d as? i32 }
print(q(3.9))          // prints null
print(q(3.0))          // prints 3
print(q(5000000000.0)) // prints null
```

```vl
function half(d: f64): i32 | null {
  const n = d as i32
  return n + 1
}
print(half(4.0)) // prints 5
print(half(4.5)) // prints null
```

```vl
function f(d: f64): i32 {
  return d as i32   // refused: `as i32` propagates null, which the enclosing function cannot return (it returns i32)
}
print(f(1.0))
```

A cast of a constant that can never succeed is refused, for example `3.9 as? i32`. To drop
a fraction, round first: `trunc(x)`, `floor(x)`, `ceil(x)` or `nearest(x)`, then cast.

```vl
print(trunc(2.7) as! i32)  // prints 2
print(floor(-2.5) as! i32) // prints -3
```

> Ruling: owner 2026-09-02, [DECISIONS.md §"Numeric `as` to an INTEGER target is
> exact-or-fail under the trio; a float target rounds"](../../DECISIONS.md#numeric-as-to-an-integer-target-is-exact-or-fail-under-the-trio-a-float-target-rounds-nothing-ships-in-std-owner-2026-09-02); owner 2026-09-07, §"Float→int
> out-of-range casts keep the trio".

<a id="e8-3"></a>**E8.3** `x as u8` is the same cast with the range 0 to 255. Its result is an `i32` in that
range ([types.md §T1.3](types.md#t1-3)).

```vl
const v: i32 = 300
print(v as? u8)   // prints null
print(200 as! u8) // prints 200
```

> Ruling: owner 2026-09-04, [DECISIONS.md §"`x as u8` is the i64 → i32 narrowing with a
> byte-sized domain"](../../DECISIONS.md#x-as-u8-is-the-i64--i32-narrowing-with-a-byte-sized-domain-owner-2026-09-04).

<a id="e8-4"></a>**E8.4** `x as% T` converts between integer widths by keeping the target's low bits. It
cannot fail. It exists for bit-level code, such as hashing or packing a format, where the low
bits are the intended result. A float operand is refused.

```vl
print(0xb81a1aaa as% i32) // prints -1206248790
print(300 as% u8)         // prints 44
print(-1 as% u8)          // prints 255
```

```vl
const f: f64 = 1.5
print(f as% i32)   // refused: `as%` wraps between integer widths, and f64 is a float
```

> Ruling: owner 2026-09-04, [DECISIONS.md §"`as%` is the wrap cast"](../../DECISIONS.md#as-is-the-wrap-cast-the-fourth-member-of-the-as-family-owner-2026-09-04).

<a id="e8-5"></a>**E8.5** A `boolean` converts to a number only through `as`: `true` is 1 and `false` is 0.
This cannot fail. A number does not convert to a `boolean`, so write the comparison you
mean ([types.md §T1.6](types.md#t1-6)).

```vl
const b = true
print(b as i32)     // prints 1
print(false as f64) // prints 0
```

> Ruling: owner 2026-09-29 (C), [DECISIONS.md §"A `boolean` is never a number; `as` converts
> it"](../../DECISIONS.md#a-boolean-is-never-a-number-as-converts-it-owner-ruling-c-2026-09-29--d3218) (D3218).

<a id="e8-6"></a>**E8.6** A cast whose operand is a union selects a member, with the same three suffixes.
`u as? i32` is the `i32` member, or `null` when the value is not an `i32`. A cast over a
union of numbers to a type that every member converts to without failing (a float type, or
`i64` over integer members) converts the value.

```vl
function f(u: string | i32): i32 { return (u as? i32) ?? -1 }
print(f(4))   // prints 4
print(f("x")) // prints -1
```

A bare `u as T` over a union propagates the remainder. When the value is not a `T`, the enclosing
function returns the operand itself, so its return type must admit the operand's other members.
It is for errors as values: a result `T | E` unwraps to its `T` and hands an `E` to the caller,
as Zig's `try` does. Over a bare type parameter, a miss propagates `null` as [E8.2](#e8-2) says.

```vl
type ParseError = { msg: string }
function digit(c: i32): i32 | ParseError {
  if c >= 48 && c <= 57 { return c - 48 }
  return { msg: "not a digit" }
}
function twoDigits(a: i32, b: i32): i32 | ParseError {
  const x = digit(a) as i32 // a ParseError returns from twoDigits as it is
  const y = digit(b) as i32
  return x * 10 + y
}
const ok = twoDigits(52, 50)
if ok is i32 {
  print(ok) // prints 42
}
const bad = twoDigits(52, 120)
if bad is ParseError {
  print(bad.msg) // prints not a digit
}
```

```vl
type ParseError = { msg: string }
function digit(c: i32): i32 | ParseError {
  if c >= 48 && c <= 57 { return c - 48 }
  return { msg: "not a digit" }
}
function g(a: i32): i32 {
  const x = digit(a) as i32   // refused: `as i32` propagates ParseError, which the enclosing function cannot return
  return x
}
```

> Ruling: owner 2026-07-26, `docs/error-handling-design.md` §"The `as` trio" (errors as values;
> Zig's `try`, generalised); owner 2026-09-02, [DECISIONS.md §"Numeric `as` to an INTEGER target is exact-or-fail
> under the trio; a float target rounds; nothing ships in std"](../../DECISIONS.md#numeric-as-to-an-integer-target-is-exact-or-fail-under-the-trio-a-float-target-rounds-nothing-ships-in-std-owner-2026-09-02) ("the same place a union `as`
> puts its remainder").

<a id="e8-7"></a>**E8.7** `as` takes a number, a `boolean` ([E8.5](#e8-5)), a union ([E8.6](#e8-6)) or a type parameter
([E8.2](#e8-2)); any other operand is refused.

```vl
const s = "3"
print(s as i32)   // refused: `as` supports numeric conversions only
```

## <a id="e9"></a>E9. Constant expressions

<a id="e9-1"></a>**E9.1** An expression built only from numeric literals, literal `const`s, parentheses,
unary `-` and `~`, and the arithmetic, bitwise and shift operators is a constant. Its type
is chosen where it is used, and an annotated `const` uses its annotation as that
destination. Integer arithmetic is exact, without wrapping, and a use that cannot hold the
exact value is refused. Once a float operand enters, the operation is IEEE-754 and rounds
as it would at run time; a float result never reaches an integer destination implicitly
([types.md §T2.4](types.md#t2-4); today a whole one is accepted, D18499).

```vl
const K = 2147483647 + 1
const big: i64 = K
print(big)       // prints 2147483648
print(7 / 2)     // prints 3
print(1 + 0.5)   // prints 1.5
print(0.1 + 0.2) // prints 0.30000000000000004
print(1.5 % 0.1) // prints 0.09999999999999992
print(1.0 / 0.0) // prints Infinity
```

```vl
const x: i32 = 2147483647 + 1   // refused: constant 2147483648 overflows i32
```

Integer division by a constant zero is refused. A float division by zero gives IEEE's
Infinity or NaN.
A radix literal (`0x…`, `0b…`, `0o…`) is a bit pattern at its use's width under every
operator ([types.md §T2.3](types.md#t2-3)).

> Ruling: owner 2026-09-30 (A), [DECISIONS.md §"Exact constant arithmetic"](../../DECISIONS.md#exact-constant-arithmetic-owner-ruling-a-2026-09-30--d2712-d2724-d2725-d3053-d3054); owner 2026-11-15
> (lane O's spec question 9): float constants fold in IEEE, which reverses that ruling's
> float half.

A `const` with no annotation is a constant, so each read computes at its own use type; an
annotated `const` is one value of its annotation.

## <a id="e10"></a>E10. Evaluation order

<a id="e10-1"></a>**E10.1** Operands, arguments, list elements, map entries and object-literal fields are
evaluated left to right, in the order they are written. This holds whatever order the
values are stored in. A target is an operand too, evaluated before what follows it:

- a method call's receiver: in `x.f(a)`, `x` before `a`, for the storage operations the compiler
  provides ([E11.4](#e11-4)) as for a declared method;
- a call's callee expression: in `h.f(a)` or `pick()(a)`, the function value is read before `a`;
- an assignment's place: in `xs[i] = e`, `m[k] = e` or `r.f = e`, every operand of the place, at
  any depth (`r.xs[i]` reads `r.xs` and `i`), is evaluated before `e`; the store itself, and its
  range check, happen after `e` ([E7.1](#e7-1); [E7.2](#e7-2) for the compound forms).

So an operand that writes a target's variable or place (`x = …`, `r.xs = …`, `rows[i] = …`) does
not change which value the call or the store acts on.

```vl
function t(s: string): i32 { print(s); return 1 }
type R = { z: i32, a: i32 }
const r: R = { z: t("z"), a: t("a") }
print(t("x") + t("y") * t("w") + r.a)
// prints z, a, x, y, w, 3 (one per line)
```

```vl
type P = { v: i32 }
function show(self: P, n: i32): i32 { return self.v * 10 + n }
let xs: i32[] = [1]
const old = xs
let p: P = { v: 1 }
function f(): i32 {
  xs = [7]
  return 2
}
function g(): i32 {
  p = { v: 5 }
  return 3
}
xs.push(f())
print(old.length)  // prints 2
print(xs.length)   // prints 1
print(p.show(g())) // prints 13
```

```vl
type H = { f: (n: i32) => i32 }
let h: H = { f: (n: i32): i32 => 100 + n }
function g(): i32 {
  h = { f: (n: i32): i32 => 200 + n }
  return 5
}
print(h.f(g())) // prints 105
let ys: i32[] = [4]
const old = ys
function k(): i32 {
  ys = [9]
  return 5
}
ys[0] = k()
print(old[0]) // prints 5
print(ys[0])  // prints 9
```

> Status: a list push whose argument holds a `.pop` reads its receiver after the argument, so an
> argument that writes the receiver's variable or field changes the list it pushes to, and a
> narrowed receiver the argument sets to `null` traps (D18560).

```vl
let xs: i32[] = [1]
const old = xs
let ys: i32[] = [4, 5]
function h(n: i32): i32 {
  xs = [7]
  return n
}
xs.push(h(ys.pop() ?? 0))
print(old.length) // prints 2
print(xs.length)  // prints 1
// diverges: D18560
```

> Ruling: [DECISIONS.md §"Evaluation order is SOURCE order, for every expression list in
> the language"](../../DECISIONS.md#evaluation-order-is-source-order-for-every-expression-list-in-the-language-2026-09-03--d1510-built) (2026-09-03, D1510).
> Targets as operands (the receiver, the callee expression, the assignment place): coordinator
> ruling, 2026-12-05, asked by the STACK lane. Why: D1510 named argument lists and map stores, not
> the receiver, the callee, or a list or record place; [E7.2](#e7-2) already reads the place
> first, and D3756, D18088 and D18090 took receiver-first as their target, so one rule states the
> order for every target. Narrowing relies on it: [N5.1](narrowing.md#n5-1) ends a fact only for reads after a call, so
> a narrowed `x.push(f())` or `x[0] = f()` acts on the receiver as it stood before `f` ran. Rust,
> Kotlin, JavaScript and Python read the receiver and callee first; Go leaves a variable read
> unordered against calls and OCaml leaves application order unspecified; Swift's mutating method
> takes `self` after the arguments. For the place,
> JavaScript and Kotlin evaluate it first (Go orders the place's calls before the value's), while
> Rust and Python evaluate the assigned value first. VL reads every target first, as JavaScript and
> Kotlin do, because its lists and records are references: a call or
> store acts on the value the target denoted when it was read, and a place read late would let
> `xs[0] = f()` write a list `f` stored. The door is one-way: reading a target after the operands
> that follow it would change what `xs.push(f())` or `xs[0] = f()` acts on when `f` writes `xs`.

<a id="e10-2"></a>**E10.2** A trap is not an observable effect for this rule. When two operands without side
effects can both trap, either one may be the one that traps.

## <a id="e11"></a>E11. Calls

<a id="e11-1"></a>**E11.1** `f(a, b)` calls a declared function or a function value. The number of arguments
must match, except for parameters that are optional or have defaults ([types.md §T8.2](types.md#t8-2)).

```vl
function f(a: i32): i32 { return a }
print(f(1, 2))   // refused: wrong number of arguments: expected 1, got 2
```

<a id="e11-2"></a>**E11.2** Arguments may be named, `f(h: 2, w: 3)`. They work only on a call to a declared
function, not on a function value. A positional argument binds the parameter at its written
index. It may follow named arguments only when each of them names its own position, and a
named argument may not name a parameter a positional one already filled. In `x.f(…)` the
receiver is position 0.

```vl
function box(w: i32, h: i32): i32 { return w * 10 + h }
print(box(h: 2, w: 3)) // prints 32
print(box(3, h: 2))    // prints 32
print(box(w: 3, 2))    // prints 32
```

> Ruling: Q8, coordinator ruling, 2026-10-11, [DECISIONS.md §"A positional
> argument lands at its written index"](../../DECISIONS.md#a-positional-argument-lands-at-its-written-index-q8-coordinator-ruling-2026-10-11).

<a id="e11-3"></a>**E11.3** A default value is a literal, a module-level `const`, or `__callsite__`. Its names
resolve where the function is declared, and it is evaluated at each call.

```vl
const SEP = "-"
function join2(a: string, b: string, sep: string = SEP): string {
  return a + sep + b
}
print(join2("a", "b"))      // prints a-b
print(join2("a", "b", "+")) // prints a+b
```

```vl
function j(a: string, b: string = a): string { return a + b }   // refused: a default value must be a literal, a module-level `const`, or `__callsite__`
print(j("x"))
```

> Ruling: owner 2026-09-01, [DECISIONS.md §"Default arguments v1"](../../DECISIONS.md#default-arguments-v1-the-expression-is-the-declarations-the-evaluation-position-is-the-calls-owner-2026-09-01).

<a id="e11-4"></a>**E11.4** `x.f(a)` calls a function `f` whose first parameter is named `self`, with `x` as
that argument. `f` is looked up in this order:

1. The names in scope in the calling module.
2. If `x`'s type is a named type, the exports of the module that declares that type.
3. **[planned]** If `x` is a list (`T[]` or `readonly T[]`), the exports of `std:array`; if it is
   a string, the exports of `std:str`. Re-exports count, and a function is a method of `x` when
   its `self` parameter accepts `x`. A name in scope whose `self` is declared with a first-parameter
   class disjoint from `x`'s (O1: a number, a string, a list, …) does not stop the search: after
   `import { lastIndexOf } from "std:str"`, `xs.lastIndexOf(1)` on an `i32[]` reaches
   `std:array`'s. An un-annotated or generic `self` keeps the call, as under D1984.

A function whose first parameter has another name is not a method. Numbers, booleans, maps and
sets have no home module, so their std methods are found only through names in scope. A free call
`f(x)` always needs `f` in scope. The compiler itself provides the storage operations (`push`,
`pop`, `length`, indexing, and the map and set operations).

It exists so that a list's or a string's operations are at hand on the value, as a named type's
are, while a free name stays imported. The door is one-way: dropping step 3 once built would
refuse `xs.includes(2)` written with no import.

```vl
function double(self: i32): i32 { return self * 2 }
const n = 4
print(n.double()) // prints 8
```

```vl
const xs = [1, 2, 3]
print(includes(xs, 2))   // refused: undeclared identifier 'includes'
```

```vl
import { includes } from "std:array"

const xs = [1, 2, 3]
print(xs.includes(2)) // prints true
```

> Ruling: owner 2026-09-02, [DECISIONS.md §"UFCS is never implicit"](../../DECISIONS.md#ufcs-is-never-implicit-the-compiler-resolves-xf-only-against-names-in-scope-the-lsp-surfaces-the-import-owner-2026-09-02); partly superseded
> 2026-09-07 by type-bound UFCS (same section); refined 2026-09-22 (D1984). Owner
> 2026-10-07 (O1): functions of one name may coexist when their first parameters are disjoint,
> and are told apart only at `x.f(…)`. Owner 2026-12-05, [DECISIONS.md §"A list's and a string's
> methods come from their std home module"](../../DECISIONS.md#a-lists-and-a-strings-methods-come-from-their-std-home-module-owner-rulings-2026-12-05) (step 3; supersedes A′ of 2026-10-03, "built-in
> methods are storage operations only", for method calls); coordinator 2026-12-05, same
> section (a name in scope whose `self` is declared with a first-parameter class disjoint from
> `x`'s does not stop the search).

> Status: step 3 is not built (D18522). `xs.includes(2)` with no import is refused today
> ("'includes' is not imported"); a list's and a string's std methods need their import until it
> lands.

```vl
const xs = [1, 2, 3]
print(xs.includes(2)) // prints true
// diverges: D18522
```

<a id="e11-5"></a>**E11.5** A getter is read as `v.x` with no parentheses. It is declared
`get x(self: T): R` beside a nominal type `T` ([types.md §T10.2](types.md#t10-2)), and it is read-only.

```vl
type Color = new i32
get r(self: Color): i32 { return ((self as! i32) >> 16) & 255 }
const c = 0x123456 as! Color
print(c.r) // prints 18
```

> Ruling: owner 2026-09-22, [DECISIONS.md §"Getters: declared, nominal-only, read-only, with
> a checked body"](../../DECISIONS.md#getters-declared-nominal-only-read-only-with-a-checked-body-owner-2026-09-22--built).

## <a id="e12"></a>E12. Indexing

<a id="e12-1"></a>**E12.1** `xs[i]` reads element `i` of a list and traps when `i` is out of range. `m[k]`
reads a map and has type `V | null`, which is `null` when the key is absent.

```vl
const m = Map()    // {[string]: i32}, from the store below
m["a"] = 1
print(m["a"] ?? 0) // prints 1
print(m["b"] ?? 0) // prints 0
```

## <a id="e13"></a>E13. Blocks, `if` and `match` as values

<a id="e13-1"></a>**E13.1** An `if` arm, a `match` arm and a labelled block ([E13.4](#e13-4)) take their last
expression as their value. A function's or a lambda's block body returns a value only through
`return`; falling off its end returns nothing, or `null` where the return type admits it. An
unannotated function that returns a value on some paths and falls off the end on others returns
`T | null`. An expression body (`(x) => x + 1`) is its value. After a lambda's `=>`, `{` begins
an object literal when a valid field list follows, and a block otherwise; after a function
signature, `{` always begins a block. A pure expression left at a body's tail, its value
discarded, warns (`discarded-tail-value`), with a fix that inserts `return`.

It exists so that an accidental tail value cannot silently change a function's inferred type.
`(x) => { x }` builds a record, where TypeScript reads the same spelling as a block. The door is
one-way: reading it as a block later would change what running programs return.

```vl
const mk = (x: i32) => { x } // an object: { x: x }
print(mk(3).x)               // prints 3
const inc = (x: i32): i32 => x + 1
print(inc(1))                // prints 2
```

```vl
function h(c: boolean): i32 | null {
  if c { return 1 }
}
print(h(true))  // prints 1
print(h(false)) // prints null
```

```vl
function f(x: i32) {
  x + 1 // warns: this value is discarded; did you mean `return …`?
}
f(1)
```

```vl
function g(): i32 {
  1   // refused: `g` returns i32, but a block body returns a value only through `return`
}
```

> Ruling: owner 2026-11-14, [DECISIONS.md §"A function's block body returns a value only through
> `return`"](../../DECISIONS.md#a-functions-block-body-returns-a-value-only-through-return-2026-11-14--return-rule); owner 2026-11-15, [DECISIONS.md §"The hybrid return rule's details"](../../DECISIONS.md#the-hybrid-return-rules-details-2026-11-15--return-rule-a1-a2-a3) (A1 braces, A2 the
> discarded tail, A3 no callback exception).

> Source: observed behaviour for an unannotated function's `T | null`; the 2026-11-14 ruling
> speaks of a declared type.

<a id="e13-2"></a>**E13.2** `if c { a } else { b }` is an expression. When the arms have different types, its
type is their join. An `if` without `else`, used as a value, has type `T | null`, where `T` is
its arm's type.

```vl
function f(c: boolean): string | null { return if c { "hi" } }
print(f(true))  // prints hi
print(f(false)) // prints null
```

> Ruling: owner 2026-09-02, [DECISIONS.md §"An else-less `if` used as a VALUE is `T | null`
> in every position"](../../DECISIONS.md#an-else-less-if-used-as-a-value-is-t--null-in-every-position-owner-2026-09-02--d1086-built) (D1086).

<a id="e13-3"></a>**E13.3** `match` is an expression. Its arms and exhaustiveness are in
[statements.md](statements.md).

```vl
function name(n: i32): string {
  return match n {
    0 => "zero"
    1 => "one"
    _ => "many"
  }
}
print(name(7)) // prints many
```

<a id="e13-4"></a>**E13.4** `@B { … }` is a labelled block. Its value is its last expression, or the value
given to a `break @B v` that leaves it.

```vl
const d = true
const v = @B {
  if d { break @B 1 }
  2
}
print(v) // prints 1
```

> Ruling: owner 2026-09-29 and 2026-09-30, [DECISIONS.md §"Labels are marked at the exit,
> and any loop carries a value"](../../DECISIONS.md#labels-are-marked-at-the-exit-and-any-loop-carries-a-value-owner-ruling-2026-09-29--plumb-pl-073) and §"A label is `@name`, and `{ name: … }` is always an
> object" (D3374); coordinator 2026-12-05, [DECISIONS.md §"A labelled block keeps its tail value; a
> loop stays break-only"](../../DECISIONS.md#a-labelled-block-keeps-its-tail-value-a-loop-stays-break-only-coordinator-ruling-2026-12-05) (the owner: "Up to you; decide based off first principles").

## <a id="e14"></a>E14. Function expressions

<a id="e14-1"></a>**E14.1** `(a: A, b: B): R => body` is a function value. The return type may be left out, and so
may any parameter's type. An unannotated parameter takes its type from the function type the
lambda is delivered to; otherwise it is an open hole ([types.md §T9.5](types.md#t9-5)).

It exists so that a short lambda needs no annotation. The door is one-way: making an undelivered
parameter an error later would refuse `const g = (x) => x + 1` called at two types.

```vl
function apply(f: (x: i32) => i32, v: i32): i32 { return f(v) }
print(apply((x) => x * 2, 5)) // prints 10
const g = (x) => x + 1
print(g(2)) // prints 3
print(g(2.5)) // prints 3.5
```

```vl
const g = (x) => x + "!"
print(g(1)) // refused: argument 1: operator '+' is not defined for i32 and string
```

> Ruling: owner 2026-09-03, [DECISIONS.md §"An unbounded `<T>` is an ENTIRELY OPEN HOLE"](../../DECISIONS.md#an-unbounded-t-is-an-entirely-open-hole-and-its-refusal-is-the-holes-sentence-owner-2026-09-03--d1431-built).

<a id="e14-2"></a>**E14.2** A closure captures the variables it names by reference. It sees later writes,
and its own writes are seen outside it. A `let` declared inside a loop body is a new
variable on each iteration.

```vl
let k = 1
const g = () => k
k = 5
print(g()) // prints 5
```

> Ruling: owner 2026-09-24 (a), [DECISIONS.md §"Closures capture variables by reference"](../../DECISIONS.md#closures-capture-variables-by-reference-owner-ruling-2026-09-24--d2339)
> (D2339).

## <a id="e15"></a>E15. List spread

<a id="e15-1"></a>**E15.1** `...xs` in a list literal inserts every element of the list `xs`, in order. The
literal builds a new list, so a later write to it is not seen through `xs`. The copy is
shallow: a record element is shared.

```vl
const xs = [1, 2]
const ys = [...xs, 3, ...xs]
ys[0] = 9
print(ys.length) // prints 5
print(xs[0])     // prints 1
```

<a id="e15-2"></a>**E15.2** The element type of a list literal is the join of its elements' types and its
spreads' element types.

```vl
const xs = [1]
const ys = ["a"]
const c = [...xs, ...ys]
print(c[1]) // prints a
```

<a id="e15-3"></a>**E15.3** `...` spreads only a list. A string is refused. In a call, a spread fills only a
rest parameter ([types.md §T8.2](types.md#t8-2)). `push` takes any number of arguments, so `xs.push(...ys)`
appends each element of `ys`.

```vl
const xs = [1]
xs.push(...[2, 3], 4)
print(xs.length) // prints 4
```

```vl
function f(a: i32, b: i32): i32 { return a + b }
print(f(...[1, 2]))   // refused: `...` unpacks a list into a rest parameter, and `f` has none
```

> Ruling: owner 2026-09-06 (A), ROADMAP.md §"Variadics, then spread";
> `docs/guide/collections-design.md` §"Spread and rest parameters".

## <a id="e16"></a>E16. What is not an operator

<a id="e16-1"></a>**E16.1** `in` is part of the `for` head only. It is not a membership operator.

```vl
const xs = [1, 2]
print(1 in xs)   // refused: `in` is not an operator in VL outside a `for` loop's head
```

> Ruling: owner 2026-09-25 (Q10), [DECISIONS.md §"`in` is a for-loop keyword, not an
> operator"](../../DECISIONS.md#in-is-a-for-loop-keyword-not-an-operator-owner-ruling-q10-2026-09-25).

<a id="e16-2"></a>**E16.2** There is no conditional operator `c ? a : b`. Write `if c { a } else { b }`.

<a id="e16-3"></a>**E16.3** `await` is a reserved keyword. It cannot name a binding, and it has no meaning in
an expression.

```vl
const await = 1   // refused: `await` is a keyword and can't name a constant — rename it
```

> Ruling: owner 2026-08-22, ROADMAP.md B12 and `docs/internals/concurrency-design.md`:
> `async`/`await` is not VL's concurrency model. `await` stays reserved and `async` stays an
> ordinary identifier.

> Status: `await f()` is refused as a plain parse error, "expected an expression but found
> AWAIT", which does not say that `await` is reserved.
