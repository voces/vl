# Expressions

An expression computes a value. In VL `if`, `match`, a labelled block and an assignment
are all expressions. Statements, bindings and loops are in [statements.md](statements.md).
Tests that narrow a type (`is`, `!= null`) are in [narrowing.md](narrowing.md).

## <a id="e1"></a>E1. Precedence and grouping

<a id="e1-1"></a>**E1.1** Binary operators bind as follows, loosest first. Every level is left-associative.

```text
??  ||   <   &&   <   |   <   ^   <   &   <   ==  !=   <   <  <=  >  >=   <   <<  >>  >>>   <   +  -   <   *  /  %
```

```vl
print(1 + 2 * 3) // prints 7
print(10 - 4 - 3) // prints 3
print(1 << 2 + 1) // prints 8
```

`&`, `|` and `^` bind looser than `==`, as in C. So `6 & 3 == 2` is `6 & (3 == 2)`, and that
is refused.

```vl
print(6 & 3 == 2) // refused: operator '&' is not defined for i32 and boolean
```

<a id="e1-2"></a>**E1.2** `??` and `||` share a level, and mixing them without parentheses is refused.

```vl
const x: i32 | null = null
const c = false
print(x ?? 3 == 3 || c) // refused: unparenthesized `??` mixed with `||` — add parentheses to make the grouping explicit
```

<a id="e1-3"></a>**E1.3** The cast operators `as`, `as?`, `as!` and `as%` bind tighter than every binary
operator. Every prefix operator (`-`, `!`, `~`, `++`, `--`) binds tighter than a cast.
Postfix forms bind tightest: member access, indexing, calls, `x++` and the assertion `x!`.

```vl
const m: i32 = -2147483648
print(-m as i64) // prints -2147483648
print(-(m as i64)) // prints 2147483648
```

In the first line `-m` is negated at `i32` and wraps, and then it is widened.

> Why: Binding the prefix operator first lets the cast see the value the source spells: `-1 as u8`
> is the constant -1, which no byte holds, and `-2147483648 as i32` is `i32`'s minimum. It is Rust's
> order, the reading a Rust or C programmer expects.

<a id="e1-4"></a>**E1.4** A type test `x is T` takes a whole cast chain on its left. A prefix `!` applies to
the whole test: `!x is T` is `!(x is T)`, and `x as T is U` is `(x as T) is U`.

```vl
function f(x: i32 | string): boolean { return !x is i32 }
print(f(1)) // prints false
print(f("a")) // prints true
```

A postfix `!` ([E8.8](#e8-8)) written against its operand and apart from a following `is`
(`x! is O`, `xs[0]! is O`) is refused, with a message naming both spellings the writer may have
meant. `x !is O`, `x!is O` and `x ! is O` are the negated test.

```vl
type O = { a: i32 }
function f(x: O | null): boolean { return x !is O }
print(f(null)) // prints true
```

```vl
type O = { a: i32 }
function f(x: O | null): boolean { return x! is O } // refused: `x! is O` is not `x !is O`
```

> Why: Read as `x !is O`, `x! is O` would answer the opposite of what its writer meant, and its
> assertion only turns the test's `false` on `null` into a trap.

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
print(a + b) // refused: operator '+' mixes i64 and f64
```

<a id="e2-3"></a>**E2.3** Integer `+`, `-` and `*` wrap on overflow. Integer `/` truncates toward zero.
Integer `/` and `%` trap on a zero divisor and on `MIN / -1` ([types.md §T1.2](types.md#t1-2)).

```vl
function div(a: i32, b: i32): i32 { return a / b }
print(div(-7, 2)) // prints -3
```

> Why: Wrapping is what the Wasm add, subtract and multiply instructions do, and it is the
> systems-language convention. Division has no wrapping form, and `MIN / -1` is the one quotient
> that does not fit back in its width, so it traps as a zero divisor does.

<a id="e2-4"></a>**E2.4** Float arithmetic is IEEE 754. A float division by zero gives an infinity or NaN.

```vl
const z = 0.0
print(1.0 / z) // prints Infinity
print(0.0 / z) // prints NaN
```

<a id="e2-5"></a>**E2.5** `a % b` is the truncated remainder, `a - b * trunc(a / b)`. Its sign is the sign of
the dividend. On floats it is C's `fmod`.

```vl
print(-7 % 2) // prints -1
print(7 % -2) // prints 1
print(-7.5 % 2.0) // prints -1.5
```

> Why: Integer `/` truncates toward zero, and a truncated `%` keeps `a == b * (a / b) + a % b` true
> for a negative dividend, which a floored `%` would break. The floored result is recoverable as
> `((a % b) + b) % b`, while the truncated one has no such rewrite, so truncation is the primitive,
> as in Rust, JavaScript and C's `fmod`.

<a id="e2-6"></a>**E2.6** `+` also joins two strings, and joins two lists of the same type into a new list.
Neither operand is changed. `+` between a string and a number is refused. String
interpolation formats a value ([lexical.md §L7.3](lexical.md#l7-3)).

```vl
print("ab" + "cd") // prints abcd
const xs = [1, 2]
const ys = xs + [3]
ys.push(9)
print(xs.length) // prints 2
print(ys.length) // prints 4
```

```vl
print("a" + 1) // refused: operator '+' is not defined for string and i32
```

<a id="e2-7"></a>**E2.7** The intrinsics `abs`, `min` and `max` keep an integer operand's width. A float
operand makes the result a float. `abs` of the minimum integer wraps to itself, as `0 - x`
does.

```vl
import { abs, max } from "std:math"

const n: i32 = -5
print(abs(n) / 2) // prints 2
const a: i64 = 5
const b: i32 = 9
print(max(a, b)) // prints 9
```

## <a id="e3"></a>E3. Comparison

<a id="e3-1"></a>**E3.1** `==` and `!=` compare two values of overlapping types and give `boolean`. Lists and
records compare by value, recursively ([records.md §T4.3](records.md#t4-3)), and so do unions of records. Maps
compare as sets of key-value pairs, whatever their insertion order, and sets as sets of
members, membership by the key relation ([records.md §T7.3](records.md#t7-3)). `===` is reference identity ([E3.4](#e3-4)). `==` refuses two types that do not
overlap, judged at their declared types: two types overlap when some value belongs to both, judged
per member pair and recursively through list elements and record fields, as for a union's members
below. A number pair overlaps where [E2.2](#e2-2) lets it meet, and two record types overlap only
when they have the same field names and each field pair overlaps; that is a chosen refusal, since
a narrower record type may hold a wider record ([records.md §T4.6](records.md#t4-6)), and it keeps a
compare to the fields both types show. A compare that only narrowing
makes impossible is the `dead-test` warning ([diagnostics.md §D3.1](diagnostics.md#d3-1)).
`null` compares with any type: against a type that cannot hold `null`, read at its flow-narrowed
type, the compare is the `dead-null-test` warning ([diagnostics.md §D3.1](diagnostics.md#d3-1))
and answers its constant, and in a generic instance it
is silent. Admitting types that overlap only at the empty list fixes a meaning: it is one-way. Two numbers of different types compare only where [E2.2](#e2-2) lets them meet: `i32`
with `i64`, `i32` with `f64`, and `f32` with `f64` compare by value at the wider type.
`i32` with `f32` and `i64` with `f64` are refused, for `==` and `!=` as for `<` and the
other orderings. Over a numeric union, `==` compares per member pair at that pair's types, and a
pair that cannot meet refuses the operator, naming it ([§E3.3](#e3-3)). Over any union, `==`
compares per member pair: two values are equal when they are one value that fits both the left's
member and the right's member. A number pair meets as [E2.2](#e2-2) says, and a number pair that
cannot meet refuses the operator. List and record members are judged by their element and field
pairs, recursively. In any compare, a number pair the declared types show that cannot meet, at
any depth, refuses the operator; a pair a narrower record type hides is judged as
[records.md §T4.3](records.md#t4-3) says. Where a
pair can share no value, only values without that component remain: the empty list, and no
record. So two lists whose elements can share no value are equal only when both are empty.
Comparing a union's values by value rather than by member fixes a meaning: it is one-way.

```vl
print([1, 2] == [1, 2]) // prints true
const a: i32 = 3
const b: i64 = 3
print(a == b) // prints true
```

```vl
print(1 == "1") // refused: cannot compare i32 with string
```

A null test of a type that cannot hold `null` warns:

```vl
function f(x: i32) {
  print(x == null) // warns: `x == null` is always false here (x is i32)
}
f(3)
```

An `i32[]` and a `string[]` overlap at the empty list, so they compare:

```vl
// diverges: D18650
const a: i32[] = []
const b: string[] = []
print(a == b) // prints true
```

```vl
const a: i64 = 3
const b: f64 = 3.0
print(a == b) // refused: cannot compare i64 with f64
```

Two record types with different field names are refused, though a narrower one may hold a wider
record:

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
const p: P = { x: 1 }
const q: Q = { x: 1, y: 2 }
print(p == q) // refused: `P` and `Q` have different fields (`y`); compare the fields you mean
```

```vl
function u(k: i32): i32[] | string[] | string {
  if k == 0 { const e: i32[] = []; return e }
  if k == 1 { const e: string[] = []; return e }
  return "s"
}
print(u(0) == u(1)) // prints true
const x: i32[] | string[] | string = [1]
const y: i32[] | string[] | string = ["1"]
print(x == y)       // prints false
print(u(0) == u(2)) // prints false
```

Both lists in the first compare are empty, an `i32` never equals a string, and a list never
equals a string.

```vl
// diverges: D18645
function w(k: i32): i32[] | f32[] {
  if k == 0 { return [1] }
  const f: f32 = 1.0
  return [f]
}
print(w(0) == w(1)) // refused: operator '==' over i32[] | f32[]
```

Comparing maps and sets regardless of order fixes a meaning: it is one-way.

> Why: `==` compares by value, and a map is a set of key-value pairs and a set a set of members, so
> insertion order does not matter. Wrapping a number in a union never changes whether or how it
> compares: only a pair that meets without loss compares, by value at the wider type. A union is a
> set of values ([T3.1](types.md#t3-1)), so `==` asks whether two values are one value, not which
> member carried them; the empty list is a value of every list type, as `is` treats it. Rust, OCaml
> and Swift compare a variant's tag first; VL follows the set-theoretic reading Elixir takes. A
> compare of types that share no value is always false, so it is refused, as TypeScript's TS2367
> is; VL judges overlap by value, so `i32[]` and `string[]` compare, equal only when both are
> empty, where TypeScript refuses them, and the plain and union spellings agree. A null test whose
> answer is already known is dead code, warned and never refused, as a dead `??` default is.

> Status: `==` on two maps or two sets is refused today (D18495); for a set the message calls it
> a map.
>
> Status: a union compare whose list members' elements pair `i32` with `f32` or `i64` with `f64`
> passes `vl check` (D18645); record member pairs compare by member, not by value (D18647); list
> members that share a box tag with a `null[]` member compare by member (D18707); list members
> whose elements meet only at `null`, or pair an atom with a string, compare unequal (D18708). The
> checker refuses compares of types that overlap only at some
> members or values: `i32 | string` with `string | boolean`, `i32[]` with `string[]`, records
> whose fields overlap only at the empty list, `i32 | null` with `string | null` (D18650).

<a id="e3-2"></a>**E3.2** A float compare follows IEEE 754. NaN is not equal to itself, and `-0.0 == 0.0`.

```vl
const z = 0.0
const n = z / z
print(n == n) // prints false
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
print(true < false) // refused: operator '<' left operand: expected a number, got true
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
print(f(true) < 4) // prints true
print(f(false) < 4) // prints false
print(f(true) == 3) // prints true
```

```vl
function f(c: boolean): i64 | f64 {
  const a: i64 = 3
  const b: f64 = 4.5
  return if c { a } else { b }
}
print(f(true) < f(false)) // refused: operator '<' over i64 | f64 and i64 | f64 mixes the members i64 and f64
```

> Why: Two runtime numbers of different types join as their union rather than widening, so the value
> keeps the one fact an annotation would have kept: which type it is. An operator over the union
> computes at each member's own type, so `i64 | f64` stays exact, and a pair the scalar rule refuses
> refuses the whole operator.

<a id="e3-4"></a>**E3.4** `===` and `!==` compare reference identity. They take a record, a list, a
map, a function value, or a nullable of one; on a scalar or a `string` they are a check error
pointing at `==`. `==` on two function values is refused, pointing at `===`
([functions.md §T8.4](functions.md#t8-4)). A list delivered as a `readonly` list is a view of it,
not a copy ([records.md §T6.2](records.md#t6-2)), so the view is `===` to that list and to every
other view of it; a different list with equal elements is not.

```vl
const ns: i32[] = [1, 2]
const v: readonly f64[] = ns
const w: readonly f64[] = ns
ns[0] = 3
const other: i32[] = [1, 2]
print(v === ns) // prints true
print(v === w) // prints true
print(v === other) // prints false
```

> Why: Identity is its own operator so `==` can stay value equality. A `string` has no identity a
> program can rely on, because sharing literals and concatenation results is the compiler's choice,
> so `===` on it is refused and points at `==`. A view that compared unequal to its list would make
> identity depend on the types a reference crossed, which [T8.4](functions.md#t8-4) rules out for functions. This fixes a
> meaning a program can observe, so it cannot be reversed later without changing what such a
> program prints.

> Status: a list nothing writes, delivered at a wider scalar or record-union element, is copied
> rather than viewed, so `===` finds it unequal to its source (D20044).

## <a id="e4"></a>E4. Logical operators

<a id="e4-1"></a>**E4.1** `&&`, `||` and `!` take `boolean` operands only. There is no truthiness. A
condition must be a `boolean`.

```vl
const n = 1
if n { print(1) } // refused: if-condition: expected boolean, got 1
```

> Why: Logical operators are symbols, and `!` is the one negation token for values, types and type
> tests, so there is no `not` keyword.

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

<a id="e5-1"></a>**E5.1** `a?.f` and `a ?? b`, and the type of `a ?? b`, are defined in [records.md §T5.2](records.md#t5-2), and
how far `?.` guards its chain in [§T5.2a](records.md#t5-2a).
`??` binds at the loosest binary level ([E1.2](#e1-2)).

```vl
type P = { name: string }
const p: P | null = null
print(p?.name ?? "none") // prints none
```

When the left side of `??` contributes no literal of its own (it is `null`, or an open hole), a
literal default is checked against the destination, as a valued `if`'s literal arms are
([E13.2](#e13-2)). The door is one-way: refusing it again would refuse `n ?? "m"` below.

```vl
const n: null = null
const r: "m" | "n" = n ?? "m" // warns: this `??` always takes its default
print(r) // prints m
```

With no destination, the literal type of a `??` result is kept ([types.md §T2.7](types.md#t2-7)).

> Why: A `??` is a join of its two sides, and the destination already decides a valued `if`'s
> literal arms.

## <a id="e6"></a>E6. Bitwise operators and shifts

<a id="e6-1"></a>**E6.1** `&`, `|`, `^`, `~`, `<<`, `>>` and `>>>` take integers only. `>>` is the arithmetic
shift, which copies the sign bit. `>>>` is the logical shift, which shifts in zeros. Both
work at the operand's own width.

```vl
print(6 ^ 3) // prints 5
print(~5) // prints -6
print(-16 >> 2) // prints -4
print(-16 >>> 28) // prints 15
```

```vl
print(1.0 & 2) // refused: operator '&' is integer-only, got f64 and i32
```

<a id="e6-2"></a>**E6.2** A shift count that is a constant must be less than the operand's width. A count
known only at run time is taken modulo the width.

```vl
function sh(x: i32, n: i32): i32 { return x << n }
print(sh(1, 33)) // prints 2
```

```vl
const x: i32 = 1
print(x << 32) // refused: shift count 32 is out of range for an i32 operand (0 to 31)
```

A constant count from 32 to 63 is accepted on an untyped literal operand: the tree is exact
([E9.1](#e9-1)), and with no destination `1 << 40` is the `i64` 1099511627776. A count of 64
or more is refused for every operand. An operand whose type is already fixed, a typed binding
or a literal at an `i32` destination, keeps the refusal above. The door is one-way: refusing
again would refuse `print(1 << 40)`.

```vl
print(1 << 40) // prints 1099511627776
```

```vl
print(1 << 64) // refused: shift count 64 is out of range for an i64 operand (0 to 63)
```

> Why: Wasm takes a shift count modulo the operand's width, so a constant count at or above it
> would silently mean a different shift, and Rust refuses it too. An untyped literal has no width
> until its use gives one, so the check runs after the tree takes its destination's width, and
> with no destination a count of 32 to 63 can mean only a 64-bit shift: Go's exact constants,
> bounded at 64 bits.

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

> Why: Assignment yields its value so a loop can assign and test in one condition, as in `while (line = next()) != ""`.
> The C mistake `if (x = 5)` is mostly prevented because a condition must be a `boolean`.

<a id="e7-2"></a>**E7.2** Every arithmetic, bitwise and shift operator has a compound form: `+= -= *= /= %=`,
`&= |= ^=`, `<<= >>= >>>=`. `x op= e` means `x = x op (e)`, with the same operand rules.
The place is evaluated once, before `e`. There is no `&&=`, `||=` or `??=`.

```vl
let n = 0
function next(): i32 { n = n + 1; return 0 }
const xs = [10, 20]
xs[next()] += 5
print(xs[0]) // prints 15
print(n) // prints 1
```

<a id="e7-3"></a>**E7.3** `++x` and `--x` add or subtract one and give the new value. `x++` and `x--` give
the old value.

```vl
let i = 1
const j = i++
print(j) // prints 1
print(++i) // prints 3
```

## <a id="e8"></a>E8. Casts

<a id="e8-1"></a>**E8.1** `x as T` converts a number to another numeric type. A cast to a float type rounds
to the nearest value and cannot fail. A cast to an integer type is exact or fails. It
succeeds only when the value is a whole number in the target's range. A cast to a wider
integer type cannot fail.

`as` gives its operand no context. A literal operand takes its type with no context
([types.md §T2.1](types.md#t2-1), [§T2.2](types.md#t2-2)), and the cast converts that value. So
`1.00000017881393432617187 as f32` rounds twice, to `f64` and then to `f32`, where the same
literal at an `f32` destination rounds once from its exact value ([E9.1](#e9-1)). The one
exception is width. Under `as`, `as?` and `as!`, a radix constant tree ([types.md §T2.3](types.md#t2-3): a literal
tree with a radix leaf that is not only a shift's count) computes at its target's width, 64 bits
under `i64` or `f64` or where [T2.3](types.md#t2-3) makes the tree `i64`-wide, and 32 bits under any other target, so `(0xFFFFFFFF + 1) as i64` is 4294967296 and `(0x7FFFFFFF + 0x1) as? i32` is
-2147483648. A decimal tree stays exact ([E9.1](#e9-1)) and takes its type with no context, so one
past `i64` is refused, as `9223372036854775808 as f64` is; its `>>>` acts at its left operand's
width ([E6.1](#e6-1)), except under `as i64`, where every literal tree computes at 64 bits and
`(-1 >>> 10) as i64` is 18014398509481983. A lone radix literal under a float cast is the value its digits spell, rounded
once ([T2.3](types.md#t2-3)). Under `as%` a tree is exact and only its `>>>` takes the target's
width ([E8.4](#e8-4)). The door is one-way: rounding once would change `f32bits(a)` below, and
computing a radix tree at 32 bits would change `print(w)`.

```vl
import { f32bits } from "std:math"

const a = 1.00000017881393432617187 as f32
const b: f32 = 1.00000017881393432617187
print(f32bits(a)) // prints 1065353218
print(f32bits(b)) // prints 1065353217
const w = (0x7FFFFFFF + 1) as f64
print(w) // prints 2147483648
print((-0x1 >>> 10) as f64) // prints 18014398509481984
print((-1 >>> 10) as f64) // prints 4194303
print(0xFFFFFFFF as f32) // prints 4294967300
```

```vl
print((2147483647 + 1) as? i32) // refused: constant 2147483648 does not fit
```

> Why: `as` converts a value; it does not annotate a literal. If the target were the operand's
> context, `300 as% u8` would make `300` an out-of-range `u8` literal, a check error, where it is a
> conversion to 44, and one rule must hold for every cast. A radix tree is bits, so it wraps at the
> one width the cast names, where Go and Zig compute every literal tree exactly and Rust computes it
> at `i32` whatever the cast; a decimal tree states a value, so it stays exact as Go's does.

> Status: under `as f32` a radix tree is not always read at 32 bits: `(0x7FFFFFFF + 1) as f32`
> prints 2147483600 and `(0x7FFFFFFF * 2) as f32` 4294967300, where `(0xFFFFFFFF + 1) as f32`
> prints 0. Whether a radix tree under a float cast should read its exact value, as the leaf does, is
> an open question (D19908).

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
print(q(3.9)) // prints null
print(q(3.0)) // prints 3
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
  return d as i32 // refused: `as i32` propagates null, which the enclosing function cannot return (it returns i32)
}
print(f(1.0))
```

A cast of a constant that can never succeed is refused, for example `3.9 as? i32`. To drop
a fraction, round first: `trunc(x)`, `floor(x)`, `ceil(x)` or `nearest(x)`, then cast.

```vl
import { floor, trunc } from "std:math"

print(trunc(2.7) as! i32) // prints 2
print(floor(-2.5) as! i32) // prints -3
```

> Why: A truncating default loses the value silently, so an inexact integer cast fails like any
> other cast, and a deliberate loss is spelled where it happens with `trunc`, `floor`, `ceil` or
> `nearest`. A float target rounds because rounding to the nearest float is the conversion itself.
> Saturation gets no suffix of its own: each suffix spells a failure mode, and clamping is a policy
> that ordinary code expresses.

<a id="e8-3"></a>**E8.3** `x as u8` is the same cast with the range 0 to 255. Its result is an `i32` in that
range ([types.md §T1.3](types.md#t1-3)).

```vl
const v: i32 = 300
print(v as? u8) // prints null
print(200 as! u8) // prints 200
```

> Why: An author writing `as u8` is asking for the range check that a store into a `u8` does not
> make. Low-byte truncation is already spelled by the store itself, by `& 0xff` and by `as%`, so a
> truncating `as` would add nothing.

<a id="e8-4"></a>**E8.4** `x as% T` converts between integer widths by keeping the target's low bits. It
cannot fail. It exists for bit-level code, such as hashing or packing a format, where the low
bits are the intended result. A float operand is refused.

```vl
print(0xb81a1aaa as% i32) // prints -1206248790
print(300 as% u8) // prints 44
print(-1 as% u8) // prints 255
```

```vl
const f: f64 = 1.5
print(f as% i32) // refused: `as%` wraps between integer widths, and f64 is a float
```

> Why: The wrap is a cast suffix rather than an intrinsic because it takes a target type, and the
> `as` family already spells a cast's failure mode in its suffix; a wrap has none. A literal operand
> folds to a constant, since a bit pattern is used as a mask, a seed or a polynomial.

A literal tree under `as% T` (literals, radix literals included, joined by operators, and joins
of such trees, one value per path as [E9.1](#e9-1) reads them) is computed exactly, as a value-context constant is ([E9.1](#e9-1)), and `as% T` wraps that
exact value. `>>>` is the exception: it acts at the carrier width of `T`
(`i32` for `i32`, `u8`, `i8`, `u16` and `i16`; `i64` for `i64`) on the operand's two's-complement
pattern at that width, and its result continues exactly. The door is one-way: computing at 32 bits again would change
`(0xFFFFFFFF / 2) as% i32` below.

```vl
print((0xFFFFFFFF * 2) as% i64) // prints 8589934590
print((0xFFFFFFFF / 2) as% i32) // prints 2147483647
print((0xFFFFFFFF / 256) as% u8) // prints 255
print((0x1FF >>> 1) as% u8) // prints 255
```

```vl
const t = true
print(((if t { -1 } else { 0 }) >>> 9) as% i32) // prints 8388607
print(((if t { -1 } else { 0xFFFFFFFF }) >>> 9) as% i32) // prints 8388607
```

> Why: A literal tree means what a `const` holding it means, so computing a hex tree at 32 bits
> first would make the answer depend on the operator. `>>>` has no exact value, so it takes the
> one width the target names; reading it at the widest literal of the tree would let a literal in
> an untaken branch change the value of the taken one.

> Status: a radix tree under `as%` computes at 64 bits before it wraps, so
> `((0x7FFFFFFFFFFFFFFF + 1) / 2) as% i64` prints -4611686018427387904 (D19932).

<a id="e8-5"></a>**E8.5** A `boolean` converts to a number only through `as`: `true` is 1 and `false` is 0.
This cannot fail. A number does not convert to a `boolean`, so write the comparison you
mean ([types.md §T1.6](types.md#t1-6)).

```vl
const b = true
print(b as i32) // prints 1
print(false as f64) // prints 0
```

> Why: A `boolean` that silently becomes a count is the confusion a type exists to catch, so the
> crossing is written as a cast. The reverse has no cast because which numbers are `true` has more
> than one answer (`!= 0`, `== 1`), so the comparison is written out.

<a id="e8-6"></a>**E8.6** A cast whose operand is a union selects a member, with the same three suffixes.
`u as? i32` is the `i32` member, or `null` when the value is not an `i32`. A cast over a
union of numbers to a type that every member converts to without failing (a float type, or
`i64` over integer members) converts the value.

```vl
function f(u: string | i32): i32 { return (u as? i32) ?? -1 }
print(f(4)) // prints 4
print(f("x")) // prints -1
```

> Status: a cast to a set of integer literals over an operand none of whose members has the
> literals' type (`u as? (1 | 2)` with `u: i64 | null`) is refused today, though `u is (1 | 2)`
> holds for a `2`: the cast hands its hit back as the set, which an `i64` is not without a
> conversion (D19081).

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
  const x = digit(a) as i32 // refused: `as i32` propagates ParseError, which the enclosing function cannot return
  return x
}
```

> Why: Errors are values: a result `T | E` unwraps to its `T` and hands an `E` to the caller, as
> Zig's `try` does, with no separate exception mechanism. A numeric miss propagates `null` from the
> same place, so one spelling covers both.

A cast's record target must be within an arm its operand is known to be in, as a record `is`
target must ([narrowing.md §N2.2](narrowing.md#n2-2)), in all three forms. A cast to a target
narrower than the arm the value is held at gives that arm, `A | null` for `as? B` over `A | C`
where `B` is narrower than `A`: the value is not delivered as `B`, as a narrowed record is not
([narrowing.md §N1.2](narrowing.md#n1-2)).

```vl
type A = { v: i32 }
type C = { v: i32, s: string }
function g(a: A | null): C | null {
  return a as? C // refused: `as? C` over A | null: C is within no arm of A | null
}
```

<a id="e8-7"></a>**E8.7** `as` takes a number, a `boolean` ([E8.5](#e8-5)), a union or a record ([E8.6](#e8-6)) or a type
parameter ([E8.2](#e8-2)); any other operand is refused.

```vl
const s = "3"
print(s as i32) // refused: `as` supports numeric conversions only
```

A cast does nothing, and is refused, where its operand is neither a number nor a union and already
has the target's type, or is a record contained in a record target (it holds every field of the target,
and delivers to it as written): every form but `as%`, which [E8.4](#e8-4) refuses for a record.
An upcast is written by delivery, to an annotated binding, a parameter or a return
([records.md §T4.6](records.md#t4-6)). A number or a union cast to a type that already holds it stays legal:
a same-type numeric cast is harmless where an alias or a platform width is in play, and a covered
union's cast is wrong only in its result type, not in being written. An operand typed by a type parameter is not refused this way at
an instance, where a cast is checked against the function as below; a postfix `!` with nothing to
assert warns instead ([E8.8](#e8-8)).

```vl
type P = { x: i32, y: i32 }
const r = { x: 1, y: 2, z: 3 }
const p = r as! P // refused: `r` already fits `P` here, so the `as!` cast does nothing — deliver it where `P` is wanted and drop the cast
```

```vl
type P = { x: i32, y: i32 }
const r = { x: 1, y: 2, z: 3 }
const p: P = r
print(p.x) // prints 1
```

> Status: a union operand whose every member fits the target is accepted and typed as the operand
> (D19663), and an `as!` of a union to a target that covers it is refused at emit (D19664). A
> contained record that does not deliver as written is accepted and typed as the operand (D19666),
> and at a generic instance it is refused at emit (D19665).

> Why: A cast is for a conversion or a test that can miss. An upcast is spelled by delivery, which
> checks a shared record whose field storage differs ([records.md §T4.5](records.md#t4-5)); a cast
> typed as its wider target would skip that check. TypeScript's, Swift's and Flow's `as` upcast is
> written here as an annotated binding. A cast that does nothing is refused rather than warned,
> unlike a dead `!`, because its target names a type the reader would assume the value now has.

A cast whose operand is a type parameter is checked once, against the function, except for the
known-arm rule of [narrowing.md §N2.2](narrowing.md#n2-2), which applies at each instance. At an instance
whose type holds no value the target could take, the cast misses on every run, and is not
refused: `as?` gives `null`, `as!` traps and a bare `as` propagates, as [E8.2](#e8-2) says. The door
is one-way: refusing such an instance would refuse `size<string>` below.

```vl
function size<T>(x: T): i32 { return (x as? i32) ?? 0 }
print(size<string>("ab")) // prints 0
print(size(5)) // prints 5
```

> Why: The body is checked once against `T`, where the cast can succeed; at an instance where it
> cannot, the cast gives the answer it gives any value that does not fit, rather than a refusal the
> body's author could not see. The known-arm refusal is the exception: at such an instance the cast
> would answer a question the instance's own types cannot ask, and the refusal names the call, so
> the caller sees it.

<a id="e8-8"></a>**E8.8** A postfix `x!` asserts that `x` is not `null`: it is `x as! T` where `T` is `x`'s
type without `null` ([E8.6](#e8-6)), with its own trap message. It exists for the assertion whose
type is only the operand's own type less `null`, which a cast would make the writer spell out.
When `x` is `null` at run time it traps with `! at <line>:<col>: null`, naming the `!`. It is a
postfix form ([E1.3](#e1-3)), so it chains: `a.b!.c`, `f()!`, `xs[0]!`, `xs![0]`, `m.get(k)!`, and
`x! as! T` asserts and then casts.

```vl
type Cell = { next: Cell | null, v: i32 }
function second(c: Cell): i32 { return c.next!.v }
print(second({ next: { next: null, v: 2 }, v: 1 })) // prints 2
```

```vl
function f(x: i32 | null): i32 { return x! + 1 }
print(f(1))    // prints 2
print(f(null)) // traps
```

A `!` after an operand is this assertion unless `is` follows it ([E1.4](#e1-4)), and `vl fmt` writes
it against the operand. By the longest token ([lexical.md §L9.1](lexical.md#l9-1)), `x!=y` is
`x != y` and `x!==y` is `x !== y`; write `x! == y` to compare the asserted value. After `?.`, the
`!` asserts the whole guarded read: `a?.b!.c` traps when `a` is `null`, as when `a.b` is.

```vl
type B = { c: i32 }
type A = { b: B | null }
function f(a: A | null): i32 { return a?.b!.c }
print(f({ b: { c: 4 } })) // prints 4
print(f(null))            // traps
```

`x!` is a value, not a place. It does not narrow `x`, so a later read of `x` has `x`'s type again,
and it cannot be assigned: `x! = v` is refused. Bind the result to keep it, `const y = x!`. A write
through it, `a.b!.c = v`, writes the record `a.b` holds.

```vl
function f(x: i32 | null): i32 {
  const y = x!
  return x + y // refused: operator '+' is not defined for i32 | null and i32
}
```

```vl
function f(x: i32 | null) {
  x! = 1 // refused: the left side of `=` must be a variable, a field or an element
}
```

A `!` whose operand's type has no `null` member asserts nothing: it is the warning
`dead-non-null-assertion`, which says whether the type never held `null` or a test narrowed it
away, and the `!` is the operand itself. An operand whose type is only `null` is refused, as a cast
that can never succeed is ([E8.2](#e8-2)). Inside a generic body the assertion is checked once
against the type parameter, and at each instance it traps whenever the value is `null`
([E8.7](#e8-7)). A bare type parameter may hold `null`, so a `!` on it is never dead.

> Status: an operand typed only `null` checks clean and traps (D18724).

```vl
function f(x: i32 | null): i32 {
  if x != null { return x! } // warns: `x` is already narrowed to i32 here
  return 0
}
```

```vl
function g(x: i32): i32 { return x! } // warns: `x` is i32, which has no `null` member
```

```vl
print(null!) // refused: this value is always `null` here
```

The door is one-way: making `!` unchecked, or a dead `!` an error, would change or refuse the
programs above.

> Why: A failed assertion is a bug the program owns, so it traps as `as!` does ([E8.2](#e8-2)),
> and the check is one compare against `null`. There is no unchecked form, as TypeScript's `x!` and
> Zig's `.?` in a release build are: a wrong unchecked assertion surfaces far from where it was
> made. After `?.`, `!` ends the guarded chain and asserts its result, as Kotlin's `!!` does;
> TypeScript instead lets `!` vanish inside the chain, which would leave `a?.b!.c` nullable and
> the assertion empty. `x!` does not narrow `x`, which leaves Kotlin's camp (`!!` smart-casts the variable):
> narrowing comes only from tests ([narrowing.md §N2](narrowing.md#n2)), an assertion is a value
> as `as!`'s is, and a later read that needs non-null says so again. Unlike Swift's, VL's `x!` is
> not a place, since writing through an assertion would make it a second way to write `x`. A dead
> `!` is a warning, not an error, because narrowing grows as inference improves, and an error
> would refuse a program that was legal when it was written.

## <a id="e9"></a>E9. Constant expressions

<a id="e9-1"></a>**E9.1** An expression built only from numeric literals, literal `const`s, parentheses,
unary `-` and `~`, and the arithmetic, bitwise and shift operators is a constant. Its type
is chosen where it is used, and an annotated `const` uses its annotation as that
destination. Integer arithmetic is exact, without wrapping, and a use that cannot hold the
exact value is refused. Once a float operand enters, the operation is IEEE-754 and rounds
as it would at run time; a float result never reaches an integer destination implicitly
([types.md §T2.4](types.md#t2-4)).

```vl
const K = 2147483647 + 1
const big: i64 = K
print(big) // prints 2147483648
print(7 / 2) // prints 3
print(1 + 0.5) // prints 1.5
print(0.1 + 0.2) // prints 0.30000000000000004
print(1.5 % 0.1) // prints 0.09999999999999992
print(1.0 / 0.0) // prints Infinity
```

```vl
const x: i32 = 2147483647 + 1 // refused: constant 2147483648 overflows i32
```

A join ([types.md §T3.6](types.md#t3-6)) whose every value is such an expression is one too, with
one value per path: an `if` or `match`, or a loop or labelled block whose every `break` value is
one. Its conditions run once, as at run time. A path's value is the expression with the join
replaced by that path's arm, after the arms meet as [T3.6](types.md#t3-6) joins them (an integer arm beside a float
arm is a float), computed at the width and radix reading [types.md §T2.3](types.md#t2-3) gives
the whole tree. A use admits each path's value as it admits a constant of that value, within the
bound on a tree's paths below. A `const`
bound to the join, or to a tree over one, holds the value its path chose, at the type its paths'
values take with no context ([T2.1](types.md#t2-1)): it is not a literal `const`
([T2.4](types.md#t2-4)), since its condition runs once.

```vl
function c(): boolean { return true }
const a: f64 = (if c() { -3000000000 } else { 0 }) + 11
print(a) // prints -2999999989
const b = (if c() { 2147483647 } else { 0 }) + 1
print(b) // prints 2147483648
const n = 2
print((match n { 1 => 1, _ => 9223372036854775807 }) / 2) // prints 4611686018427387903
print((if c() { 7 } else { 2.0 }) / 2) // prints 3.5
```

```vl
function c(): boolean { return true }
const x: i32 = (if c() { 2147483647 } else { 0 }) + 1 // refused: constant 2147483648 overflows i32
```

```vl
function c(): boolean { return true }
const b = (if c() { 2147483647 } else { 0 }) + 1
const fl: f64 = b // refused: `fl`: expected f64, got i64
```

```vl
function c(): boolean { return true }
const y = (if c() { 2147483647 } else { 0 }) + (if c() { 1 } else { 0 })
print(y) // prints 2147483648
const a: f64 = (if c() { 3000000000 } else { 0 }) / 2
print(a) // prints 1500000000
```

An arm that exits (`return`, `panic`, a `break` or `continue` out of the join) has no value and
adds no path. A tree over several joins has one path per combination of their arms. A use
admits the tree when its type holds every path's value, and then computes it once: `+`, `-`, `*`,
`<<` and the unary operators wrap modulo the width, so a root that `i64` and the type hold is
exact through them, and `/`, `%`, `>>` and `>>>` compute at a width that holds their operands on
every path (`i32`, else `i64`).

```vl
import { panic } from "std:panic"

function c(): boolean { return true }
const y: f32 = if c() { 1.5 } else { panic("x") }
print(y) // prints 1.5
const x: i32 = (if c() { 2147483647 } else { 0 }) + 1 - 1
print(x) // prints 2147483647
```

```vl
// diverges: D20040
function c(): boolean { return true }
const z: i64 = (if c() { 9223372036854775807 } else { 0 }) * 2 / 4
print(z) // prints 4611686018427387903
```

A node keeps every distinct path value up to K = 8 of them, and its least and greatest always.
Past K, `+`, `-`, `*`, `<<`, `>>`, `/` by a divisor of one sign and the unary operators are
judged by their operands' extremes, and `%`, `&`, `|` and `^`, and `>>>` when its left operand is
never negative, by a bound that holds every path. Any other operator past K, and a `/` or `%` whose divisor's bounds include
zero, is refused: annotate the operand's width.

```vl
function c(): boolean { return true }
print(
  ((if c() { 1 } else { 2 })
    + (if c() { 4 } else { 8 })
    + (if c() { 16 } else { 32 })
    + (if c() { 64 } else { 128 }))
    % 5,
) // prints 0
```

```vl
function c(): boolean { return true }
print(
  100
    / ((if c() { -1 } else { 2 })
    + (if c() { -4 } else { 8 })
    + (if c() { -16 } else { 32 })
    + (if c() { -64 } else { 128 })),
) // refused: this constant over joins has more than 8 path values, and `/` over them is admitted only where the divisor's bounds exclude 0 (E9.1): annotate the operand's width
```

`>>>` over a join shifts each path's left value at the width its straight-line spelling shifts
at: its own width ([types.md §T2.1](types.md#t2-1)), 32 bits where `i32` holds it and 64 where
only `i64` does, chosen by the value at run time where the paths differ, unless the tree has one.
Where the tree's type is its own (an unannotated binding, an unannotated function's return, an
element or field of a list or record whose type is inferred, or a type parameter inferred from
it), its paths keep these widths. An `i64` destination (a union is one where `-1` lands in its `i64`
member, [types.md §T3.1](types.md#t3-1): `i64 | null`, `i64 | string` and `i64 | 7` are, `i64 | i32`
is not), operand peer or peer arm of an `if` or `match`, `as i64`
([E8.1](#e8-1)), a target's width under `as%` ([E8.4](#e8-4)), a radix tree a leaf wider than 32
bits makes `i64`, and a radix left in a float context or at a union with both `i32` and `i64`
members ([types.md §T2.3](types.md#t2-3)) shift every path at 64 bits, as does a count that
reaches 32 on some path ([E6.2](#e6-2)).

```vl
function c(): boolean { return true }
print((if c() { -1 } else { -4294967296 }) >>> 1) // prints 2147483647
print(((if c() { -1 } else { 0 }) >>> 10) as i64) // prints 18014398509481983
const m: i64 | i32 = (if c() { -1 } else { 0 }) >>> 1
print(m) // prints 2147483647
const j: i64 | null = (if c() { -1 } else { 0 }) >>> 1
print(j ?? 0) // prints 9223372036854775807
print((if c() { -1 } else { -2 }) >>> 64) // refused: shift count 64 is out of range for an i64 operand (0 to 63)
```

A radix left at the same union takes one width whole:

```vl
function c(): boolean { return true }
const n: i64 | i32 = (if c() { -0x1 } else { 0 }) >>> 1
print(n) // prints 9223372036854775807
```

Reading a join per path fixes a meaning: it is one-way, since computing the join at its type first
would change what `print(b)` prints above, shifting at the widest arm's width what the first `>>>`
example's first line prints, and shifting a union destination's paths at their own width what
`print(j ?? 0)` prints.

Integer division by a constant zero is refused. A float division by zero gives IEEE's
Infinity or NaN.
A radix literal (`0x…`, `0b…`, `0o…`) is read as [types.md §T2.3](types.md#t2-3) says, as a
pattern at its use's width or as the value its digits spell, under every operator. In a pattern
context a radix tree computes at a fixed width and wraps
([types.md §T2.3](types.md#t2-3)); under `as%` ([E8.4](#e8-4)) and in a value context it
is exact, as above.
A constant shift count is still bounded ([E6.2](#e6-2)).

> Why: A read of a literal `const` is the literal written there, so a tree of literals folds the
> same whether written in place or held by a `const`. Integer constants are exact, like Go's untyped
> constants, so a value its use cannot hold is refused instead of silently wrapping, except a radix tree
> that [types.md §T2.3](types.md#t2-3) computes at a fixed width. A branch over constants is
> checked as its straight-line spelling is, after its arms meet ([T3.6](types.md#t3-6)). No reference language has a constant
> chosen by a run-time condition: Go and Kotlin admit only constant operands, Rust only a constant
> condition, and Zig's untyped integer exists only at compile time; VL judges each path because the
> straight-line spelling of each path is already judged. Float constants
> fold in IEEE at their use type, so turning a constant into a variable never changes a result.
> A tree over N joins has up to 2^N paths, so a node keeps at most K values and past K reasons over
> bounds, which stay exact for the monotone operators; K = 8 is the largest power of two at which
> the worst case, every path's value distinct, adds under 5% to a large program's check. Past K a
> refusal names the operand to annotate, since an annotation ends the constant tree there; the bound
> is fixed, not a quota the program raises as Zig's `@setEvalBranchQuota` is, so a program's
> admission does not depend on a setting. A decimal
> `>>>` keeps each value's own width; a radix tree takes one width whole ([T2.3](types.md#t2-3)).
> A shift node takes one width for all its counts, so a count of 32 or more on any path (which a
> 32-bit shift refuses, [E6.2](#e6-2)) shifts every path at 64 bits.

> Status: a tree over a loop's or labelled block's `break` join, or over a `??`, is not read per
> path: it is computed at its type and wraps (D20013). A tree delivered into a number union whose
> computing width is no member of it is refused (D20059), as is one listed beside a literal
> (D20060); a tree whose value passes `i64` on some path is refused (D20040), and admitted and
> wrapped in an `if` or `match` arm (D20071); a tree beside a typed operand, under a compound
> assignment, as an index, a range bound or an optional's value, or read through an unannotated binding, is refused where an `i32` reads it (D20058); a
> straight-line `>>>` inside a tree over joins is admitted at its left value's width and computed at
> the tree's (D20070).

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
print(old.length) // prints 2
print(xs.length) // prints 1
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
print(ys[0]) // prints 9
```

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
print(xs.length) // prints 1
```

> Why: Order is guaranteed rather than unspecified, as in JavaScript, Python, Rust and Kotlin, so
> `{ a: c.readU8(), b: c.readU8() }` reads as written. It is stated for every expression list,
> because any lowering that sorts or fuses operands could break it; such a lowering evaluates into
> scratch locals first. A trap is not an effect here, since an order for trap messages would force
> every literal through scratch locals.

> Why: [E7.2](#e7-2) already reads the place first, and D3756, D18088 and D18090 took receiver-first as
> their target, so one rule states the order for every target. Narrowing relies on it:
> [N5.1](narrowing.md#n5-1) ends a fact only for reads after a call, so a narrowed `x.push(f())` or
> `x[0] = f()` acts on the receiver as it stood before `f` ran. Rust, Kotlin, JavaScript and Python
> read the receiver and callee first; Go leaves a variable read unordered against calls and OCaml
> leaves application order unspecified; Swift's mutating method takes `self` after the arguments.
> For the place, JavaScript and Kotlin evaluate it first (Go orders the place's calls before the
> value's), while Rust and Python evaluate the assigned value first. VL reads every target first,
> as JavaScript and Kotlin do, because its lists and records are references: a call or store acts
> on the value the target denoted when it was read, and a place read late would let `xs[0] = f()`
> write a list `f` stored. The door is one-way: reading a target after the operands that follow it
> would change what `xs.push(f())` or `xs[0] = f()` acts on when `f` writes `xs`.

<a id="e10-2"></a>**E10.2** A trap is not an observable effect for this rule. When two operands without side
effects can both trap, either one may be the one that traps.

## <a id="e11"></a>E11. Calls

<a id="e11-1"></a>**E11.1** `f(a, b)` calls a declared function or a function value. The number of arguments
must match, except that a call may leave out parameters that are optional or have defaults
([functions.md §T8.2](functions.md#t8-2), [E11.3](#e11-3)), and a call to a declared function may pass any
number of arguments to a rest parameter. Through a function value, a rest parameter is one list
argument, which may be left out, and is then the empty list.

> Status: not built. A call through a function value passes every argument today: it cannot leave
> out an optional, defaulted or rest parameter (D18761).

```vl
function sum(...xs: i32[]): i32 { return xs.length }
const s = sum
print(sum(1, 2, 3)) // prints 3
print(s([1, 2, 3])) // prints 3
```

```vl
function sum(...xs: i32[]): i32 { return xs.length }
const s = sum
print(s(1, 2, 3)) // refused: wrong number of arguments: expected 1, got 3
```

> Why: A function type has no rest form, so a value's type names the list it receives, as it names
> every defaulted parameter. This is Kotlin's choice, not Swift's, whose function types keep
> `Int...`. It is one-way: a later rest form in function types must leave `const s = sum` typed as
> taking a list, or `s([1, 2, 3])` above stops compiling.

```vl
function f(a: i32): i32 { return a }
print(f(1, 2)) // refused: wrong number of arguments: expected 1, got 2
```

<a id="e11-2"></a>**E11.2** Arguments may be named, `f(h: 2, w: 3)`. They work only on a call to a declared
function, not on a function value. A positional argument binds the parameter at its written
index. It may follow named arguments only when each of them names its own position, and a
named argument may not name a parameter a positional one already filled. In `x.f(…)` the
receiver is position 0.

```vl
function box(w: i32, h: i32): i32 { return w * 10 + h }
print(box(h: 2, w: 3)) // prints 32
print(box(3, h: 2)) // prints 32
print(box(w: 3, 2)) // prints 32
```

> Why: A positional argument always lands at its written index, so it never silently moves to a
> later parameter. Python's rule (positional arguments first) is not taken: a label on an argument
> already in its own position documents it, and this rule, Kotlin's, keeps such calls and checks the
> label.

<a id="e11-3"></a>**E11.3** A default value is a literal, a module-level `const`, or `__callsite__`. Its names
resolve where the function is declared, and it is evaluated at each call.

```vl
const SEP = "-"
function join2(a: string, b: string, sep: string = SEP): string {
  return a + sep + b
}
print(join2("a", "b")) // prints a-b
print(join2("a", "b", "+")) // prints a+b
```

```vl
function j(a: string, b: string = a): string { return a + b } // refused: a default value must be a literal, a module-level `const`, or `__callsite__`
print(j("x"))
```

A function used as a value keeps its optional, defaulted and rest parameters: its type marks each
one `b?: T` ([functions.md §T8.1](functions.md#t8-1)), and a call through the value may leave it out. The
value's own function fills an omitted parameter with its default, so a default means the same
through a value as in a direct call. A parameter whose default is `__callsite__` stays required in
the value's type, and so does every parameter before it; that can be relaxed later, since a value
call that may leave it out accepts more programs. A lambda may declare optional and defaulted
parameters, as a declared function does. The door is one-way: reverting would refuse `f(1)` and
`const g: (a: i32) => i32 = add` below.

> Status: not built (D18761). A call through a function value passes every argument today, a
> function type cannot mark a parameter `b?: T`, and a lambda's default is never used.

```vl
// diverges: D18761
function add(a: i32, b: i32 = 10): i32 { return a + b }
const f = add
print(f(1)) // prints 11
print(f(1, 2)) // prints 3
const g: (a: i32) => i32 = add
print(g(1)) // prints 11
const h = (a: i32, b: i32 = 5): i32 => a + b
print(h(1)) // prints 6
```

```vl
// diverges: D18761
function sum(...xs: i32[]): i32 { return xs.length }
const s = sum
print(s()) // prints 0
```

```vl
// diverges: D18761
function one(a: i32): i32 { return a }
const f: (a: i32, b?: i32) => i32 = one // refused: `f`: expected (a: i32, b?: i32) => i32, got (i32) => i32
```

```vl
// diverges: D18761
function two(a: i32, b: i32): i32 { return a + b }
const f: (a: i32, b?: i32) => i32 = two // refused: `f`: expected (a: i32, b?: i32) => i32, got (i32, i32) => i32
```

> Why: Names resolve at the declaration so a library's default means the library's binding, not
> whatever the caller happens to name. It is evaluated at each call so `__callsite__` can be the
> call's position, and only literals, module-level `const`s and `__callsite__` are admitted
> because they read the same at every call, which is also why a default filled in the callee
> through a value equals the one a direct call fills. A function passed as a value keeps the
> contract it has when called by name, as OCaml's optional arguments and Kotlin's adapted function
> references do; Swift's function types carry no defaults.

<a id="e11-4"></a>**E11.4** `x.f(a)` calls a function `f` whose first parameter is named `self`, or a numeric
intrinsic that step 3 finds, with `x` as that argument, in the order [E11.6](#e11-6) gives: a field comes first, and a function found by
steps 1 and 2 comes before a built-in method. `f` is looked up in this order:

1. The names in scope in the calling module.
2. If `x`'s type is a named type, the exports of the module that declares that type.
3. If `x` is a list (`T[]` or `readonly T[]`), the exports of `std:array`; if it is
   a string, the exports of `std:str`; if it is a number (any number type or number literal), the
   exports of `std:math`. Re-exports count, and a function is a method of `x` when
   its `self` parameter accepts `x`; a numeric intrinsic `std:math` exports
   ([modules.md §M5.3](modules.md#m5-3)) is a method of every number, `x` its first operand:
   `x.max(y)` is `max(x, y)`, typed as that call is. `std:math`'s other functions (`sin`, `pow`,
   …) take no `self` and are not methods. A name in scope whose `self` is declared with a first-parameter
   class disjoint from `x`'s (O1: a number, a string, a list, …) does not stop the search: after
   `import { lastIndexOf } from "std:str"`, `xs.lastIndexOf(1)` on an `i32[]` reaches
   `std:array`'s. An un-annotated `self`, or one typed by a bare type parameter, keeps the call, as under D1984.

A function whose first parameter has another name is not a method, step 3's numeric
intrinsics aside. Booleans, maps and
sets have no home module, so their std methods are found only through names in scope. A free call
`f(x)` always needs `f` in scope. The compiler itself provides the storage operations (`push`,
`pop`, `length`, indexing, and the map and set operations). A function found by step 1 or 2
shadows the storage operation of its name on every receiver its `self` admits; one found by step
3 never does.

It exists so that a list's, a string's or a number's operations are at hand on the value, as a named type's
are, while a free name stays imported. The door is one-way: dropping step 3 once built would
refuse `xs.includes(2)` written with no import.

```vl
function double(self: i32): i32 { return self * 2 }
const n = 4
print(n.double()) // prints 8
```

```vl
const xs = [1, 2, 3]
print(includes(xs, 2)) // refused: undeclared identifier 'includes'
```

```vl
const x = -2.5
print(x.abs()) // prints 2.5
print(x.max(1.0)) // prints 1
```

```vl
const x = 2.0
print(x.sin()) // refused: member access '.sin' on non-object f64 — `sin` is a free function of "std:math", not a method: call it as `sin(…)` with `import { sin } from "std:math"`
```

```vl
import { includes } from "std:array"

const xs = [1, 2, 3]
print(xs.includes(2)) // prints true
```

> Why: There is no `this`: a method is a function whose first parameter is `self`, so `x.f(a)` is
> `f(x, a)`. A method name comes only from scope or from a home module, so there is one place to
> look and a function from an unrelated module never becomes callable unseen. A name in scope whose
> `self` class is disjoint from the receiver's is not a candidate, so stepping past it hijacks
> nothing.

```vl
const xs = [1, 2, 3]
print(xs.includes(2)) // prints true
```

<a id="e11-5"></a>**E11.5** A getter is read as `v.x` with no parentheses. It is declared
`get x(self: T): R` beside a nominal type `T` ([functions.md §T10.2](functions.md#t10-2)), and it is read-only.

```vl
type Color = new i32
get r(self: Color): i32 { return ((self as! i32) >> 16) & 255 }
const c = 0x123456 as! Color
print(c.r) // prints 18
```

> Why: A getter is a declaration found through its receiver's type, never by name, so an import
> cannot bring one in and a local cannot shadow it. It never joins a structural type, because a
> record type is a layout, a write permission and a narrowing place, and a getter is none of them.
> Its body is checked to be loop-free, allocation-free and effect-free so a read stays as cheap as a
> field read.

<a id="e11-6"></a>**E11.6** `x.f(a)` resolves in one order:

1. a field `f` of `x`'s type, whose function value is called;
2. a `self`-function `f` found by [E11.4](#e11-4)'s steps 1 and 2 (names in scope, then the named
   type's home module) whose declared `self` admits `x`'s type;
3. a built-in method of `x`'s type (a storage operation, [std.md §STD1.3](std.md#std1-3));
4. a `self`-function found by [E11.4](#e11-4)'s step 3.

No type has both a field and a built-in method, so rungs 1 and 3 never compete. A rung-2
function takes the call unless its `self` is declared with a first-parameter class disjoint from
`x`'s (O1: a number, a string, a list, a map, a set, a named record; [E11.4](#e11-4) step 3's test);
an un-annotated `self` or one typed by a bare type parameter always takes it. The receiver alone
decides, as an overload is chosen by its first parameter ([modules.md §M5.1](modules.md#m5-1)): a
function that takes the call and whose `self` type or arity does not fit is refused, never passed
over to the built-in. Inside a generic function, a call whose receiver's type mentions a type
parameter is resolved per instance, in the same order, on the instance's receiver type; at an
instance where a built-in method or a field takes the call, it must fit how the body used it (its
arity, its argument types and, for a built-in, its result type). Every fact the language states
about a built-in method (the element type of a first `pop()` where its list is known non-empty,
[narrowing.md §N3.5](narrowing.md#n3-5); what a `push` or `clear` leaves of a narrowing,
[narrowing.md §N5.1](narrowing.md#n5-1)) holds only where rung 3 took the call. A method bound
`<T: { f(): R }>` is satisfied by exactly what `x.f()` calls under this order, a built-in method
included ([functions.md §T9.2](functions.md#t9-2)).

> Status: a built-in method does not yet satisfy a method bound: `<T: { slice(i32, i32): string }>`
> refuses a `string` (D18692).

> Status: an un-annotated lambda parameter's member call is not yet resolved per instance as a
> declared function's is: `const g = (x) => x.show()` refuses `g(q)` where `q`'s field takes the
> call (D18693).

```vl
function tag(self: i32): string { return "fn" }
type R = { tag: () => string }
function show<T>(x: T): string { return x.tag() }
print(show(3)) // prints fn
const r: R = { tag: () => "field" }
print(show(r)) // prints field
```

```vl
function slice(self: string | boolean, a: i32, b: i32): i32 { return 0 }
const s: string = "hello"
const u: string | boolean = "hello"
print(s.slice(0, 2)) // prints 0
print(u.slice(0, 2)) // prints 0
function f<T>(x: T): i32 { return x.slice(0, 2) + 1 }
print(f("hello"))    // prints 1
```

```vl
function slice<T>(self: T[], a: i32): i32 { return a + 100 }
const xs = [1, 2, 3]
print(xs.slice(1))         // prints 101
print("hello".slice(1, 3)) // prints el
```

```vl
function push(self: i32[]): i32 { return 1 }
const a: i32[] = []
a.push(1) // refused: `push` expects 0 arguments after `self`, got 1
```

```vl
function push(self: i32[], x: i32) { print("fn") }
const s: string[] = []
s.push("a") // refused: no method 'push' for string[] — the free function `push` takes `self: i32[]`, declared at 1:1; it shadows the built-in `push` of string[] here, so rename it to reach the built-in
```

In a module where a function shadows a built-in method, that built-in is not reachable by the
member spelling on the receivers the function admits, its own body included: `self.push(x)` inside
`push(self: i32[], x: i32)` calls itself. A wrapper over a built-in is declared under another name.
The door is one-way: another order would change which `tag` `show(r)` calls, and which `slice`
`s.slice(0, 2)` calls.

> Why: One order everywhere means a member call has one answer a reader can find, and a generic
> body means at each instance what the same call means written at that instance's types. A
> function in reach of the calling module, by its scope or by a named type's home module, shadows
> a built-in method as an inner binding shadows an outer one (the ambient names are the outermost
> scope, [modules.md §M5.3](modules.md#m5-3)), so a value whose static type the function admits
> gets the function under every narrower static type too: with the built-in first, `s.slice` and
> `u.slice` above called different functions on the same string. One reached only through a std
> home module never shadows one, so no function a file did not bring into reach, by an import or
> a named type, changes a built-in. Admission is by declared class, never by assignability or the
> body's demands, so an edit to a function's body never moves a call and deleting `<T>` never
> changes one ([functions.md §T9.5](functions.md#t9-5)). Rust, Kotlin and Swift put a type's own methods
> ahead of extensions; VL's built-in methods are ambient, not members a type declares, so a
> function in reach shadows them, as Kotlin's local and imported extensions outrank its implicitly
> imported ones. Fields are not shadowed: a field is part of the receiver's own type, and
> [E11.7](#e11-7) refuses a function no call could reach past one.

<a id="e11-7"></a>**E11.7** A `self`-function that `x.f(…)` can never reach is refused at its declaration:
one whose declared `self` type admits only receivers that already have a field `f`. A `self` that
some receiver without the field admits stays legal: a type parameter, a nullable type, or a union
with a member that lacks it. A built-in method never makes a function unreachable, since the
function comes first ([E11.6](#e11-6)).

```vl
type P = { x: i32 }
function x(self: P): i32 { return 1 } // refused: `x` is already a field of `P`, so `p.x(…)` would never call this function — rename it
```

```vl
type P = { x: i32 }
function x(self: P | null): i32 { return 1 }
const p: P | null = null
print(p.x()) // prints 1
```

```vl
function get(self: {[i32]: i32}, k: i32): i32 { return 0 }
const m: {[i32]: i32} = Map()
print(m.get(5)) // prints 0
```

> Why: Such a function is not merely unused; the spelling its `self` parameter exists for can
> never call it, and the intent it shows, to override a field, is what the language will not do.
> A warning would leave the silent half for anyone who does not read warnings.

## <a id="e12"></a>E12. Indexing

<a id="e12-1"></a>**E12.1** `xs[i]` reads element `i` of a list and traps when `i` is out of range. `m[k]`
reads a map and has type `V | null`, which is `null` when the key is absent.

```vl
const m = Map() // {[string]: i32}, from the store below
m["a"] = 1
print(m["a"] ?? 0) // prints 1
print(m["b"] ?? 0) // prints 0
```

The checked read of a list is `xs.get(i)`, of type `T | null`, which is `null` when `i` is out
of range. `xs.pop()` has type `T | null` too, and is `null` on an empty list.

```vl
const xs = [1, 2]
print(xs.get(5) ?? -1) // prints -1
const e: i32[] = []
print(e.pop()) // prints null
```

```vl
const xs = [1, 2]
const n: i32 = xs.get(0) // refused: `n`: expected i32, got i32 | null
```

The door is one-way: a trapping `get` would turn `?? -1` above into a trap.

> Why: An index out of range is a bug, so it traps; a map lookup can miss in a correct program, so
> its absence is the value `null`. A read that may be out of range in a correct program says so with
> `get`, and an empty list is an ordinary state for `pop` to meet.

## <a id="e13"></a>E13. Blocks, `if` and `match` as values

<a id="e13-1"></a>**E13.1** An `if` arm, a `match` arm and a labelled block ([E13.4](#e13-4)) take their last
expression as their value. A function's or a lambda's block body returns a value only through
`return`; falling off its end returns nothing, or `null` where the return type admits it. An
unannotated function that returns a value on some paths and falls off the end on others returns
`T | null`. An expression body (`(x) => x + 1`) is its value. After a lambda's `=>`, `{` begins
an object literal when a valid field list follows, and a block otherwise; after a function
signature, `{` always begins a block. A value left at a body's tail, a call included, is an
error where the function returns a value: by its return type, or through a value `return`
elsewhere in its body. An assignment is a statement there, not a value; an `if` with no `else`
is a statement whose arm's last expression is the body's tail in turn; `const _ = e` keeps only
`e`'s effect. Anywhere else, a pure expression at the tail warns
(`discarded-tail-value`) and a call does not. Both carry a fix that inserts `return`.

It exists so that an accidental tail value cannot silently change a function's inferred type: it
cannot become the result, and it cannot be dropped from a function whose `return`s give one, which
would widen that result to `T | null` and run accepted code wrongly. In such bodies VL sides with
Zig, which refuses a discarded non-void value and spells the discard `_ = e`, not with Rust,
whose block's tail is its result, which VL's block bodies never are. The refusal in a body that
returns a value is a coordinator ruling (2026-12-18) amending the owner's hybrid return rule for
such bodies only; a purity test would split `h(k)` from `h(k) + 1` by spelling.
`(x) => { x }` builds a record, where TypeScript reads the same spelling as a block. The door is
one-way: reading it as a block later would change what running programs return.

```vl
const mk = (x: i32) => { x } // an object: { x: x }
print(mk(3).x) // prints 3
const inc = (x: i32): i32 => x + 1
print(inc(1)) // prints 2
```

```vl
function h(c: boolean): i32 | null {
  if c { return 1 }
}
print(h(true)) // prints 1
print(h(false)) // prints null
```

```vl
function f(x: i32) {
  x + 1 // warns: this value is discarded; did you mean `return …`?
}
f(1)
```

```vl
function g(k: i32) {
  if k < 10 { return k }
  k * 2 // refused: `g` returns i32 through `return`, so this value would be discarded
}
print(g(1))
```

```vl
const ys = [1, 2]
function cut(k: i32) {
  if k < 0 { return k }
  if k > 5 { ys.pop() } // refused: `cut` returns i32 through `return`, so this value would be discarded
}
print(cut(7))
```

```vl
const xs = [1, 2]
let n = 0
function trim(k: i32) {
  if k < 0 { return k }
  const _ = xs.pop()
}
function count(k: i32) {
  if k < 0 { return k }
  n += 1
}
print(trim(1)) // prints null
print(count(7)) // prints null
```

```vl
function g(): i32 {
  1 // refused: `g` returns i32, but a block body returns a value only through `return`
}
```

<a id="e13-2"></a>**E13.2** `if c { a } else { b }` is an expression. When the arms have different types, its
type is their join. An `if` without `else`, used as a value, has type `T | null`, where `T` is
its arm's type.

```vl
function f(c: boolean): string | null { return if c { "hi" } }
print(f(true)) // prints hi
print(f(false)) // prints null
```

> Why: An `if` with no `else` is `null` when its condition fails, so used as a value it is `T | null`
> wherever the value is consumed, including as the tail of an outer `if` or `match` arm. Requiring
> an `else`, as Kotlin does, would refuse a useful spelling; in statement position the `if` is
> `void`.

At a destination, each arm is checked against it, so a literal arm may take a literal type the
destination holds.

```vl
function f(c: boolean): "a" | "b" { return if c { "a" } else { "b" } }
print(f(false)) // prints b
```

With no destination, a join whose arms are a value of a string-literal union `U` and string
literals that are all members of `U` has type `U`; a `null` arm makes it `U | null`.
**[planned]** A literal outside `U` joins as a member ([types.md §T2.7](types.md#t2-7)); today it makes the join
`string` (D18711). The same holds for `match` arms, `else if` chains and `??`
([E5.1](#e5-1)); a list literal's elements are not arms ([E15.2](#e15-2)). The door is one-way:
widening to `string` again would refuse `pick`'s `return look` below.

```vl
type Look = "knife" | "none"
function pick(ok: boolean, l: Look): Look {
  const look = if ok { l } else { "none" }
  return look
}
print(pick(false, "knife")) // prints none
```

```vl
// diverges: D18711
type Look = "knife" | "none"
function pick(ok: boolean, l: Look): string {
  let s = if ok { l } else { "none" }
  s = "other"
  return s
}
print(pick(false, "knife")) // prints other
```

A binding that must hold a wider string is annotated: `let s: string = …`.

> Why: The same join already has type `U` at a destination of `U`, so the un-annotated spelling
> agrees with its annotated twin, and a literal is typed by its uses ([types.md §T2.5](types.md#t2-5)).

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

> Why: A label is the one token `@name` at its declaration and at every jump, so `{ name: … }` is
> always an object. A labelled block in value position runs once, like an `if` arm, so its tail is
> its value, while a loop body runs zero or more times and has no single tail.

## <a id="e14"></a>E14. Function expressions

<a id="e14-1"></a>**E14.1** `(a: A, b: B): R => body` is a function value. The return type may be left out, and so
may any parameter's type. An unannotated parameter takes its type from the function type the
lambda is delivered to; otherwise it is an open hole ([functions.md §T9.5](functions.md#t9-5)).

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

<a id="e14-2"></a>**E14.2** A closure captures the variables it names by reference. It sees later writes,
and its own writes are seen outside it. A `let` declared inside a loop body is a new
variable on each iteration.

```vl
let k = 1
const g = () => k
k = 5
print(g()) // prints 5
```

> Why: Capture by reference is what JavaScript, Swift, Kotlin, C#, Go and Python do, and it is the
> only rule under which a closure's view of a variable does not depend on unrelated code, such as
> whether some other closure writes it. A binding nothing reassigns after capture is copied, which
> no program can tell apart, so only real sharing costs a cell.

## <a id="e15"></a>E15. List spread

<a id="e15-1"></a>**E15.1** `...xs` in a list literal inserts every element of the list `xs`, in order. The
literal builds a new list, so a later write to it is not seen through `xs`. The copy is
shallow: a record element is shared.

```vl
const xs = [1, 2]
const ys = [...xs, 3, ...xs]
ys[0] = 9
print(ys.length) // prints 5
print(xs[0]) // prints 1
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
rest parameter ([functions.md §T8.2](functions.md#t8-2)). `push` takes any number of arguments, so `xs.push(...ys)`
appends each element of `ys`.

```vl
const xs = [1]
xs.push(...[2, 3], 4)
print(xs.length) // prints 4
```

```vl
function f(a: i32, b: i32): i32 { return a + b }
print(f(...[1, 2])) // refused: `...` unpacks a list into a rest parameter, and `f` has none
```

> Why: VL has no tuple type, so a list's length is never known at a call and nothing could check a
> spread against fixed parameters; a rest parameter takes any number of elements.

## <a id="e16"></a>E16. What is not an operator

<a id="e16-1"></a>**E16.1** `in` is part of the `for` head only. It is not a membership operator.

```vl
const xs = [1, 2]
print(1 in xs) // refused: `in` is not an operator in VL outside a `for` loop's head
```

> Why: `has` already answers membership for a map and a set, and on a list `in` would have to pick
> between a value and an index reading. Refusing it with the right method named keeps the keyword
> free if a working `in` is ever wanted.

<a id="e16-2"></a>**E16.2** There is no conditional operator `c ? a : b`. Write `if c { a } else { b }`.

> Why: `if` is already an expression, so a conditional operator would be a second spelling of the
> same choice. Leaving `?` without a ternary reading keeps it for the null operators (`?.`, and a
> null-safe index if one is ever added), which then parse with no ambiguity against `c ? a : b`.

<a id="e16-3"></a>**E16.3** `await` is a reserved keyword. It cannot name a binding, and it has no meaning in
an expression.

```vl
const await = 1 // refused: `await` is a keyword and can't name a constant — rename it
```

> Why: VL's concurrency suspends through the host's stack switching, so a function has no async
> colour and no call needs a marker. `await` stays reserved so a program written with it out of
> habit is refused instead of read as a name.

> Status: `await f()` is refused as a plain parse error, "expected an expression but found
> AWAIT", which does not say that `await` is reserved.

## <a id="e17"></a>E17. Operator declarations

<a id="e17-1"></a>**E17.1** A function named by a quoted operator declares that operator for its
receiver type: `function "+"(self: T, other: U): R`. The operators that can be declared are
`[]` and `[]=` (index read and store) and `+`, `-`, `*`, `/`, `%`, `^`, `<`, `<=`, `>` and `>=`.
Each takes an annotated `self` and one more parameter; `[]=` takes `self`, the index and the
value. A number's, a string's and a list's operators are the language's own, so a declaration
for one is refused. Several declarations may share an operator, one per receiver type, and
declarations of one operator in one module follow receiver overloading
([modules.md §M5.1](modules.md#m5-1)).

A use `a + b`, `a[i]` or `a[i] = v` finds its declaration the way the method call `a.f(…)`
finds `f` ([modules.md §M5.4](modules.md#m5-4)): among the declarations in scope, or those
exported by the module that declares the named type `a`'s type was written through
([functions.md §T10.1](functions.md#t10-1)). A value typed only structurally finds only the declarations
in scope. Inside a
generic body, an operator on a type parameter is checked at each call's own type
([functions.md §T9.1](functions.md#t9-1)). The door is one-way: withdrawing a declared operator would
refuse every use of it.

It exists so that a type can carry its own arithmetic, comparison or indexing, such as a vector's
`+` or a view's `[]`.

```vl
type V = new { x: i32 }
function "-"(self: V, o: V): V { return { x: self.x - o.x } }
function "<="(self: V, o: V): boolean { return self.x <= o.x }
function "[]"(self: V, i: i32): i32 { return self.x + i }
const a: V = { x: 5 }
print((a - { x: 2 }).x) // prints 3
print(a <= { x: 9 }) // prints true
print(a[10]) // prints 15
```

```vl
type P = { x: i32 }
function "+"(self: P, o: P): i32 { return self.x + o.x }
const r = { x: 5 }
print(r + r) // prints 10
```

```vl
// file: money.vl
export type Money = new { cents: i32 }
export function mkMoney(c: i32): Money {
  const m: Money = { cents: c }; return m
}
export function "+"(self: Money, other: Money): Money {
  return mkMoney(self.cents + other.cents)
}
// file: main.vl
import { mkMoney } from "./money"

print((mkMoney(10) + mkMoney(20)).cents) // prints 30
```

```vl
import { splatF32 } from "std:simd"

const a = splatF32(1.5)
print((a + a).x) // prints 3
```

```vl
// file: a.vl
export type P = { x: i32 }
export function "+"(self: P, o: P): i32 { return 1 }
export function pa(): P { return { x: 1 } }
// file: b.vl
export type Q = { x: i32 }
export function "+"(self: Q, o: Q): i32 { return 2 }
export function qb(): Q { return { x: 1 } }
// file: main.vl
import { pa } from "./a"
import { qb } from "./b"

print(pa() + pa()) // prints 1
print(qb() + qb()) // prints 2
```

```vl
type P = { x: i32 }
type Q = { x: i32 }
function "+"(self: P, o: P): i32 { return 1 }
function "+"(self: Q, o: Q): i32 { return 2 } // refused: redeclared
```

```vl
type V = new { x: i32 }
function "&"(self: V, o: V): V { return o } // refused: a quoted function name must be an operator
```

```vl
function "+"(self: i32, o: i32): i32 { return 0 } // refused: operator `+` can never dispatch
print(1 + 2)
```

> Why: An operator is a method spelled as a symbol, so it is found by the one lookup methods use,
> and a type needs no nominal identity to carry one. The named type a value was written through
> picks the module to search, so two modules' operators for one shape never compete by import
> order. A declared operator is a direct call, not an indirect call through a function stored in
> each value.

> Status: an un-annotated `self` is accepted and its receiver inferred from the calls (D18611).
> In a lambda inside a generic body, or a generic that only calls the function holding the
> operator, two `new` types of one layout run the first call's operator (D18659).
> The refusals name dispatch ("can never dispatch", "is not defined for") rather than the
> contract.

Open question: whether a `new` type over a number keeps its base's arithmetic
([OPEN-QUESTIONS.md Q17](OPEN-QUESTIONS.md#q17)). Today it does, within the brand, and an operator
declared for it is refused.

<a id="e17-2"></a>**E17.2** An operator declared in a module other than the one declaring its receiver's
type is reached only in the module that declares it: a quoted name cannot be imported
([modules.md §M3](modules.md#m3)), so it is never in another module's scope
([modules.md §M5.4](modules.md#m5-4)).

> Why: It is [M5.4](modules.md#m5-4)'s rule, so an operator has exactly the reach a method of the same receiver
> has, and a reader finds a type's operators beside the type, or in the module that uses it.

<a id="e17-3"></a>**E17.3** `==` and `!=` cannot be declared. Every type compares by
[E3.1](#e3-1).

```vl
type V = new { x: i32 }
function "=="(self: V, o: V): boolean { return true } // refused: `==` is not overloadable
```

> Why: `==` reaches into lists, records, map keys and std's searches, so a user `==` honoured at
> the top level and ignored one container deep would give two answers to one comparison. Structural
> equality everywhere gives one.

> Status: the refusal says the declaration "would be ignored", though it is refused.
