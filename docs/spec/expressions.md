# Expressions

An expression computes a value. In VL `if`, `match`, a labelled block and an assignment are all
expressions. Statements, variables and loops are in [statements.md](statements.md). Tests that narrow a
type (`is`, `!= null`) are in [narrowing.md](narrowing.md).

## <a id="e1"></a>E1. Precedence and grouping

### <a id="e1-1"></a>**E1.1** Which operator goes first

Operators further to the right in this list go first. Those on one level go from left to right. Casts
([E1.3](#e1-3)) and type tests ([E1.4](#e1-4)) go before all of them.

```text
??  ||   <   &&   <   ==  !=   <   <  <=  >  >=   <   |   <   ^   <   &   <   <<  >>  >>>   <   +  -   <   *  /  ~/  %
```

```vl
print(1 + 2 * 3) // prints 7
print(10 - 4 - 3) // prints 3
print(1 << 2 + 1) // prints 8
```

The bitwise operators go before the comparisons, as arithmetic does. So `6 & 3 == 2` is `(6 & 3) == 2`.

```vl
print(6 & 3 == 2) // prints true
```

> Why: Each operator then takes what the operators that go first produce: `6 & (3 == 2)` has no
> meaning.

### <a id="e1-2"></a>**E1.2** `??` beside a comparison or a logical operator

`??` and `||` are on the same level, but you cannot mix `??` with a comparison, a type test
([E1.4](#e1-4)), `&&` or `||` without parentheses. That goes for both ways round: one of these as an
operand of `??`, and `??` as an operand of one of these.

```vl
const m = Map<string, i32>()
print(m["a"] ?? 0 > 3) // refused: unparenthesized `??` mixed with `>` — add parentheses to make the grouping explicit
```

```vl
const x: i32 | null = null
const c = false
print(x ?? 3 == 3 || c) // refused: unparenthesized `??` mixed with `||` — add parentheses to make the grouping explicit
```

Arithmetic needs no parentheses:

```vl
const m = Map<string, i32>()
m["a"] = 5
print((m["a"] ?? 0) > 3) // prints true
print(m["b"] ?? 2 + 1) // prints 3
```

> Why: Languages disagree on whether `a ?? b == c` compares the value or the default, so either
> reading would surprise some readers.

### <a id="e1-3"></a>**E1.3** Casts and prefix operators

From first to last:
1. What follows a value: a field, an index, a call, `x++`, `x--` and `x!`.
2. The prefix operators `-`, `!`, `~`, `++`, `--` and `await` ([E18.1](#e18-1)).
3. The casts `as`, `as?`, `as!` and `as%`.
4. Every operator between two values.

```vl
const m: i32 = -2147483648
print(-m as i64) // prints -2147483648
print(-(m as i64)) // prints 2147483648
```

In the first line `-m` is computed as an `i32`, where it wraps, and is then widened.

> Why: The cast sees the value you wrote. `-1 as u8` is a cast of -1, which no byte holds, and
> `-2147483648 as i32` is the smallest `i32`.

### <a id="e1-4"></a>**E1.4** Type tests

`x is T` tests all the casts on its left: `x as T is U` is `(x as T) is U`. A `!` in front applies
to the whole test: `!x is T` is `!(x is T)`.

```vl
function f(x: i32 | string): boolean { return !x is i32 }
print(f(1)) // prints false
print(f("a")) // prints true
```

`x !is O` is the opposite test. `x!is O` and `x ! is O` mean the same.

```vl
type O = { a: i32 }
function f(x: O | null): boolean { return x !is O }
print(f(null)) // prints true
```

A `!` written against the value and apart from `is`, as in `x! is O` or `xs[0]! is O`, is refused.
It could be the assertion `x!` ([E8.8](#e8-8)) or the opposite test, and the error shows how to
write each:

```vl
type O = { a: i32 }
function f(x: O | null): boolean { return x! is O } // refused: `x! is O` is not `x !is O`
```

> Why: If `x! is O` meant `x !is O`, it would answer the opposite of what its writer meant. If it
> were the assertion, it would only turn a `false` for `null` into a stop.

### <a id="e1-5"></a>**E1.5** Assignment goes last

`=` goes after every other operator, and from right to left ([E7.1](#e7-1)).

## <a id="e2"></a>E2. Arithmetic

### <a id="e2-1"></a>**E2.1** Two numbers of one type

`+`, `-`, `*` and `%` take two numbers. `/` needs a float on at least one side, and `~/` needs
integers on both ([E2.3](#e2-3)). If both sides have the same type, so has the result. A number literal
takes the type of the other side ([types.md §T2](types.md#t2)). [E2.2](#e2-2) says which types can meet.

### <a id="e2-2"></a>**E2.2** Numbers of different types

Two numbers of different types are computed at the wider type, if one of them converts to the other
without loss ([types.md §T2.6](types.md#t2-6)):

| types | result |
| --- | --- |
| `i32` and `i64` | `i64` |
| `i32` and `f64` | `f64` |
| `f32` and `f64` | `f64` |
| `u32` and `i64` | `i64` |
| `u8` or `u16`, and `u32` or `u64` | the `u32` or `u64` |
| `u32` and `u64` | `u64` |
| `u32` and `f64` | `f64` |
| `i32` or `u32`, and `f32` | refused |
| `i64` or `u64`, and `f64` | refused |
| `u32` and `i32` | refused |
| `u64`, and `i32` or `i64` | refused |

```vl
const a: i32 = 3
const b: i64 = 4
const c: f64 = 0.5
print(a + b) // prints 7
print(a + c) // prints 3.5
```

The last four are refused because neither type holds every number of the other. Write the cast you mean:

```vl
const a: i64 = 3
const b: f64 = 0.5
print(a as f64 + b) // prints 3.5
print(a + b) // refused: operator '+' mixes i64 and f64
```

If a side is a union of number types, the result is computed at the type that the value has
([types.md §T3.6](types.md#t3-6)). The operator must accept every member: for `v: i32 | f64`, `v / 2` is
refused, because `v` may be an integer, and `v / 2.0` is not. `==` and `!=` do not widen. They compare
numbers of one type ([E3.1](#e3-1)).

### <a id="e2-3"></a>**E2.3** Division, and integers that do not fit

**`/` needs a float on at least one side** and keeps the fraction. **`~/` needs two integers** and drops
the fraction. Everything else is refused: `/` between two integers, and `~/` with a float.

| you have | you want | write |
| --- | --- | --- |
| two integers | a whole number | `a ~/ b` |
| two integers | the fraction too | `a as f64 / b` |
| a float on either side | the fraction too | `a / b` |
| a float on either side | a whole number | `trunc(a / b)`, with `trunc` from `std:math`; the result is still a float |

An `i32` beside an `f64` becomes an `f64` by itself. An `i64` or a `u64` beside a float does not, and neither does an `i32` or a `u32` beside an `f32` ([E2.2](#e2-2)). There, write `as f64` after the integer, on either side of `/`.

```vl
const n = 7
const x = 7.0
print(n ~/ 2) // prints 3
print(-n ~/ 2) // prints -3
print(n as f64 / 2) // prints 3.5
print(n / 2.0) // prints 3.5
print(x / 2) // prints 3.5
print(n / 2) // refused: `/` does not divide two integers: write `~/` to drop the fraction, or `n as f64 / 2` to keep it
```

- **Only the two sides count**, not the place that the result goes to. `const half: f64 = 1 / 2` is
  refused, though a float is asked for. Write `1.0 / 2`.
- **`/=` and `~/=`** put the result back into the left side. An integer `n` cannot hold a fraction, so
  `n /= 2` and `n /= 2.0` are both refused, and `n ~/= 2` works. To keep the fraction, make `n` a float,
  as in `let n = 7.0`.
- **In a function without types, or with a plain `<T>`**, each call decides ([functions.md §T9.5](functions.md#t9-5)):

```vl
function half(x) { return x / 2 }
print(half(3.0)) // prints 1.5
print(half(3)) // refused: argument 1: `/` does not divide two integers
```

- **For a type parameter with a list of types**, such as `<T: i32 | f64>`, the division must be allowed for
  each type in the list, whatever the calls pass ([functions.md §T9.13](functions.md#t9-13)). For an `x: T`,
  `x / 2` is refused and `x / 2.0` works.

**When the result of an integer operation does not fit** ([types.md §T1.2](types.md#t1-2)):

- `+`, `-` and `*` wrap around.
- `~/` stops the program if you divide the smallest value of the type by -1. That is the only division
  whose result does not fit. `%` of the same two values is 0.

**Dividing an integer by zero** with `~/` or `%` stops the program. If the divisor is a literal `0`, or a
`const` without an annotation that is 0, the program is refused ([diagnostics.md
§D6.4](diagnostics.md#d6-4)).

```vl
function rem(a: i32, b: i32): i32 { return a % b }
print(rem(-2147483648, -1)) // prints 0
function div(a: i32, b: i32): i32 { return a ~/ b }
print(div(-2147483648, -1)) // traps: integer overflow
```

> Why: One reader takes `7 / 2` for 3 and another for 3.5, and a wrong guess gives a wrong number
> without an error.

### <a id="e2-4"></a>**E2.4** Float arithmetic

Float arithmetic follows IEEE 754. Dividing by zero gives an infinity or NaN.

```vl
const z = 0.0
print(1.0 / z) // prints Infinity
print(0.0 / z) // prints NaN
```

### <a id="e2-5"></a>**E2.5** The remainder `%`

`a % b` is what is left of `a` after taking out `b` a whole number of times: `a - b * (a ~/ b)`
for integers, and `a - b * trunc(a / b)` for floats, computed exactly. It has the sign of `a`.

```vl
print(-7 % 2) // prints -1
print(7 % -2) // prints 1
print(-7.5 % 2.0) // prints -1.5
```

> Why: `~/` drops the fraction, so `a == b * (a ~/ b) + a % b` also holds for a negative `a`. If
> you want a result with the sign of `b`, write `((a % b) + b) % b`. The other way round there is no such
> formula.

### <a id="e2-6"></a>**E2.6** Joining strings and lists

`+` joins two strings, and two lists of the same type. The result is new, and neither side changes.

```vl
print("ab" + "cd") // prints abcd
const xs = [1, 2]
const ys = xs + [3]
ys.push(9)
print(xs.length) // prints 2
print(ys.length) // prints 4
```

A string and a number cannot be joined. Put the number into the string with `\{…}`
([lexical.md §L7.3](lexical.md#l7-3)).

```vl
print("a" + 1) // refused: operator '+' is not defined for string and i32
```

### <a id="e2-7"></a>**E2.7** `abs`, `min` and `max`

With integers, `abs`, `min` and `max` give an integer of the same type, or of the type that two different ones meet at
([E2.2](#e2-2)). A small integer counts as an `i32`. With a float, they give a float. `abs` of the smallest `i32` or `i64` is that number itself,
because `0 - x` wraps to it. For a `u32` or a `u64`, `abs` gives the number itself.

```vl
import { abs, max } from "std:math"

const n: i32 = -5
print(abs(n) ~/ 2) // prints 2
const a: i64 = 5
const b: i32 = 9
print(max(a, b)) // prints 9
```

## <a id="e3"></a>E3. Comparison

### <a id="e3-1"></a>**E3.1** `==` and `!=`

`==` tells whether two values are equal, and `!=` whether they are not. They compare what is inside:

- **Lists and records** are compared element by element and field by field, to any depth
  ([records.md §T4.3](records.md#t4-3)). So are unions of records.
- **Maps** are equal when they hold the same keys with equal values, in any order.
- **Sets** are equal when they have the same members, in any order. Whether two members are the same is
  decided as for keys ([records.md §T7.3](records.md#t7-3)).
- **Identity maps and sets** compare their keys and members with `===` instead
  ([records.md §T7.6](records.md#t7-6)).

```vl
print([1, 2] == [1, 2]) // prints true
const a: i64 = 3
print(a == 3) // prints true
```

To ask whether two variables hold the very same object, use `===` ([E3.4](#e3-4)).

**Numbers must have the same type.** Otherwise the comparison is refused, and the error names the
two types and the cast to write:

```vl
const a: i32 = 3
const b: i64 = 3
print(a == b) // refused: `==` compares numbers of one type, and this compares i32 with i64
print(a as i64 == b) // prints true
```

```vl
const a: i64 = 3
const b: f64 = 3.0
print(a == b) // refused: `==` compares numbers of one type, and this compares i64 with f64
```

The same goes for numbers inside lists and records, at any depth: an `i32[]` cannot be compared with an
`i64[]`. The declared types decide. For unions, see [E3.1a](#e3-1a).

**A number literal** takes the type of the other side ([types.md §T2](types.md#t2)), so `x == 0`
compares at the type of `x`. If the other side is a union of numbers, the literal takes the member
that it would be stored as ([types.md §T3.1a](types.md#t3-1a)), which is also the one that `is`
finds ([types.md §T3.3](types.md#t3-3)). In an `i32 | f64`, a `3` is the `i32`:

```vl
function f(u: i32 | f64): boolean { return u == 3 }
print(f(3)) // prints true
print(f(3.0)) // prints false
```

**Types that share no value cannot be compared** ([E3.1a](#e3-1a)):

```vl
print(1 == "1") // refused: cannot compare i32 with string
```

**`null`** can be compared with a value of any type. If the value cannot be `null` at that point,
the answer is always the same, and VL warns (`dead-null-test`, [diagnostics.md
§D3.1b](diagnostics.md#d3-1b)): such a test is unneeded code, not a mistake. Inside a generic function, there is
no warning for a value whose type comes from the caller.

```vl
function f(x: i32) {
  print(x == null) // warns: `x == null` is always false here (x is i32)
}
f(3)
```

**Values that contain themselves**, such as nodes in a ring, can be compared and can be map keys. Two are equal if
following the same fields, elements and keys through both never leads to a difference. How many objects
there are does not matter: a node whose `next` is itself equals a ring of two nodes with the same content. As
map keys they follow [T7.3](records.md#t7-3), so a NaN inside does not keep two of them apart. `==` ends for every
value, however deep it is.

```vl
type Node = { name: string, next: Node | null }
const a: Node = { name: "x", next: null }
a.next = a
const b: Node = { name: "x", next: { name: "x", next: null } }
print(a == b) // prints false
b.next = { name: "x", next: b }
print(a == b) // prints true
```

An object equals itself, unless it holds a NaN.

> Why: `==` compares values, and the order in which a map was filled is not part of its value. Among values of one
> declared type, `==` is transitive: if `a == b` and `b == c`, then `a == c`. So the keys of a map do not depend on
> the order in which they are added. Only empty lists in fields that the type does not show can break this
> ([E3.1b](#e3-1b)).

> Status: partial: an object may be unequal to itself if the two sides show it as records with other fields, or if it
> holds a function where its type does not say so, and two different objects that hold the same such function are
> unequal; one list seen with two number types may be equal to itself.

### <a id="e3-1a"></a>**E3.1a** Which types can be compared

You can compare two types if some value belongs to both. The declared types decide. If only a
narrowing makes the comparison impossible, VL warns instead (`dead-test`, [diagnostics.md
§D3.1](diagnostics.md#d3-1)).

- **Two different number types** share no value. A small integer counts as an `i32` here
  ([types.md §T1.3](types.md#t1-3)), so a `u8[]` can equal an `i32[]`.
- **Two list types** share a value if their element types do. This goes for empty lists too
  ([E3.1b](#e3-1b)). Two set types share a value if their element types do, and two map types if both their
  keys and their values do.

```vl
const a: i32[] = []
const b: string[] = []
print(a == b) // refused: cannot compare i32[] with string[]
```

- **Two record types** can be compared only if they have the same field names and the types of each
  field can be compared. Otherwise it is refused, although a value of the smaller type may have more
  fields ([records.md §T4.6](records.md#t4-6)):

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
const p: P = { x: 1 }
const q: Q = { x: 1, y: 2 }
print(p == q) // refused: cannot compare P with Q
```

- **With a union**, each member of one side is compared with each member of the other. If one pair
  shares a value, the comparison is allowed. The other pairs are then not refused, only not equal, even
  where comparing the two types directly is refused. The one exception is a pair that only the name of a
  `new` type keeps apart, described below. Two values are equal when they are one value that belongs to both
  members. For empty lists, see [E3.1b](#e3-1b).

```vl
function u(k: i32): i32[] | string[] | string {
  if k == 0 { return [1] }
  if k == 1 { return ["1"] }
  return "1"
}
print(u(0) == u(0)) // prints true
print(u(0) == u(1)) // prints false
print(u(1) == u(2)) // prints false
```

A number never equals a string, and a list never equals a string.

Numbers of two types are not equal inside a union either. Here the `i32[]` pair makes the comparison
allowed, and an `i32[]` with an `f32[]` gives `false`, even if both are empty:

```vl
function w(k: i32): i32[] | f32[] {
  if k == 0 { return [1] }
  const f: f32 = 1.0
  return [f]
}
print(w(0) == w(1)) // prints false
print(w(0) == w(0)) // prints true
```

These rules apply at every depth. Fields that a type does not show are compared as
[records.md §T4.3](records.md#t4-3) says.

**Types that only a name keeps apart.** A `new` type is stored as its base and leaves no mark on a value
([functions.md §T10.2](functions.md#t10-2)). So `==` is refused if a value of one side could be equal to a
value of the other side in everything but the name of its type. That may be a member of a union, or a part
of a list, map, set or record. What a test has ruled out no longer counts, so testing first can make a
comparison allowed. A `new (i32 | string)` that a test showed to be an `i32` can be compared both with an `i32`
and with its own `new` type. Put into a new list or record, it has its `new` type alone: write `[a as i32]` to
compare that with an `i32[]`. To compare the two sides, declare both with one type:

```vl
type UserId = new i32
type Post = { title: string, author: UserId | null }
function by(p: Post, me: i32 | null): boolean {
  return p.author == me // refused: `UserId` and `i32` are the same at run time, and only the name tells them apart
}
```

```vl
type UserId = new i32
type Post = { title: string, author: UserId | null }
function by(p: Post, me: UserId | null): boolean { return p.author == me }
print(by({ title: "a", author: 7 }, 7)) // prints true
print(by({ title: "b", author: null }, 7)) // prints false
```

A single value can also be converted with `as`. For a union, take the member first, as in
`if me == null { null } else { me as UserId }`. For a list, convert each element.

A literal has no name yet and takes that of the other side, so `p.author == 7` is allowed. So does a `const`
without a written type that holds a literal, and a literal in a list, a record, an `if` or a `match` written in
the comparison. Everything else keeps its own type there, also a variable of a literal type, such as `"a" | "b"`:

```vl
type UserId = new i32
function isOnly(ids: UserId[], n: i32): boolean {
  return ids == [n] // refused: `UserId` and `i32` are the same at run time, and only the name tells them apart
}
```

Nothing in the running program could tell two such values apart, and a silent `false` would hide the mistake.
This rule never refuses two sides of the same type, nor two types that are both members of each side.

> Why: A comparison of types that share no value is always false, so it is a mistake. A union is a set of
> values, so `==` asks whether two values are the same, not which member they came from. Records with other
> field names are refused by choice, so that `==` only compares fields that both types show.

> Status: partial: two lists or records that are both written in the comparison, or made there by `.map`, are
> compared although their number types differ, if one of these types holds the numbers of both. An `if` or a
> `match` that gives number literals is refused beside a union with two `new` number types.

### <a id="e3-1b"></a>**E3.1b** Comparing empty lists, maps and sets

An empty list keeps its element type, and `==` looks at it. Two empty lists are equal if some value could
belong to both element types:

```vl
type K = 0 | 1
const a: i32[] = []
const k: K[] = []
print(a == k) // prints true
```

Maps and sets follow the same rules as lists here.

- **In one union**, two empty lists whose element types share no value are not equal:

```vl
type U = i32[] | string[]
const n: i32[] = []
const s: string[] = []
const a: U = n
const b: U = s
print(a == a) // prints true
print(a == b) // prints false
```

- **Close types in one union** do not keep empty lists apart. An empty `(1 | 2)[]` and an empty `(3 | 4)[]`
  are equal there, although you cannot compare them directly. The same goes for lists of records with other
  field names, and for a `new` type beside a type that includes its base.
- **If nothing has decided the element type** ([records.md §T6.1a](records.md#t6-1a)), an empty list equals
  every empty list. So for any list `x`, `x == []` asks whether `x` is empty.
- **A test of the elements** does not change the type that a list was made with. So `==` gives the same answer
  before `if x is K[]` and inside it. A list with no type may take one from its tests ([records.md
  §T6.1a](records.md#t6-1a)).
- **Through a `readonly` type**, a list is compared by the element type that you read it at.
- **Other members of a union can link two empty lists.** The two are then equal, although their own types share
  no value. Below, an empty `(i32 | string)[]` equals both of the others, so these are equal as well:

```vl
type L = i32[] | string[] | (i32 | string)[]
const n: i32[] = []
const s: string[] = []
const a: L = n
const b: L = s
print(a == b) // prints true
```

A link can go through several members, each sharing a value with the next. It can also be inside the members,
such as in a field. Then all empty lists in the two linked members are equal, also those in other fields.

Between variables of different types, `==` on empty lists is not always transitive: an empty `(i32 | string)[]`
equals an empty `i32[]` and an empty `string[]`, which cannot be compared. The same goes for records that hold
such lists in a field that their common type does not show ([records.md §T4.3](records.md#t4-3)).

> Why: `==` tells an empty `i32[]` from an empty `string[]`, as `is` does
> ([narrowing.md §N2.2b](narrowing.md#n2-2b)). Close types are not told apart, so that two values compare alike
> alone and inside a list or record. A link makes two empty lists equal so that `==` stays transitive in one union.

### <a id="e3-2"></a>**E3.2** Comparing floats

Floats are compared as IEEE 754 says. NaN is not equal to itself, and `-0.0 == 0.0`.

```vl
const z = 0.0
const n = z / z
print(n == n) // prints false
print(-0.0 == 0.0) // prints true
```

### <a id="e3-3"></a>**E3.3** `<`, `<=`, `>` and `>=`

These compare two numbers or two strings. Strings are compared byte by byte, and if one starts with the
other, the shorter one comes first. For valid UTF-8 this is the order of the code points. A string may also
be a literal type or a union of them.

```vl
print("Z" < "a") // prints true
print("é" > "z") // prints true
```

**Numbers of different types** can be compared where they can be added ([E2.2](#e2-2)), so an `i32`
with an `i64` but not an `i64` with an `f64`.

```vl
const a: i32 | f64 = 3
const b: i32 | f64 = 4.5
print(a < b) // prints true
```

**With a union of numbers**, the comparison uses the types that the values have. Every pair of
members must be one that can be compared:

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

**Booleans have no order**, and comparisons cannot be chained: `1 < 2 < 3` would compare a `boolean`
with a number.

```vl
print(true < false) // refused: operator '<' is not defined for boolean and boolean
```

> Why: Widening without loss does not change which number is smaller, so an order can allow it. `==`
> cannot, because it has to agree with map keys. In a union each value keeps its exact type, so `i64 | f64`
> stays exact, and a pair that is refused by itself is refused in the union too.

### <a id="e3-4"></a>**E3.4** `===` and `!==`

`===` tells whether two values are the very same object. It takes a record, list, map, set or
function, or a union of these or with `null`.

A list, map or set used as `readonly` is not a copy ([records.md §T6.2](records.md#t6-2),
[§T7.5](records.md#t7-5)), so it is `===` to the original and to every other `readonly` use of it.
Another list with the same contents is not:

```vl
const ns: i32[] = [1, 2]
const v: readonly f64[] = ns
const w: readonly f64[] = ns
const other: i32[] = [1, 2]
print(v === ns) // prints true
print(v === w) // prints true
print(v === other) // prints false
```

- **On a number, a `boolean` or a `string`**, `===` is refused, and the error points to `==`.
- **On two functions**, `==` is refused, and the error points to `===`
  ([functions.md §T8.4](functions.md#t8-4)).

> Why: Asking for the same object is a separate operator, so that `==` can compare values. Whether two
> equal strings are one object is up to the compiler, so a program cannot rely on it. If a `readonly` list
> were not `===` to its original, the answer would depend on the types that a list has passed through.

## <a id="e4"></a>E4. Logical operators

### <a id="e4-1"></a>**E4.1** Only booleans

`&&`, `||` and `!` take only `boolean` values, and a condition must be a `boolean`. No other value
counts as true or false.

```vl
const n = 1
if n { print(1) } // refused: if-condition: expected boolean
```

> Why: `!` means "not" for values, types and type tests alike, so there is no `not` keyword.

### <a id="e4-2"></a>**E4.2** The right side may be skipped

`&&` and `||` evaluate their right side only if the left side does not decide the result.

```vl
function t(s: string): boolean { print(s); return true }
function f(s: string): boolean { print(s); return false }
print(f("a") && t("b"))
print(t("c") || t("d"))
// prints a, false, c, true (one per line)
```

## <a id="e5"></a>E5. Null operators

### <a id="e5-1"></a>**E5.1** `?.` and `??`

`a?.f` reads a field if `a` is not `null`, and `a ?? b` gives a default. [records.md
§T5.2](records.md#t5-2) defines both and says what type `a ?? b` has. [§T5.2a](records.md#t5-2a)
says how much of a chain `?.` covers. For the place of `??` among the operators, see [E1.2](#e1-2).

```vl
type P = { name: string }
const p: P | null = null
print(p?.name ?? "none") // prints none
```

**A literal as the default.** If the left side has no literal of its own, because it is only `null`
or its type is still open, a literal on the right is checked against the type asked for. The
branches of an `if` work in the same way ([E13.2](#e13-2)).

```vl
const n: null = null
const r: "m" | "n" = n ?? "m" // warns: this `??` always takes its default
print(r) // prints m
```

If no type is asked for, the result keeps the literal's type ([types.md §T2.7](types.md#t2-7)).

> Why: `??` brings two values together as an `if` does, so the type asked for decides in the same way.

## <a id="e6"></a>E6. Bitwise operators and shifts

### <a id="e6-1"></a>**E6.1** Integers only

`&`, `|`, `^`, `~`, `<<`, `>>` and `>>>` take only integers, and work at the size of the operand.
`>>` keeps the sign of a signed integer. `>>>` fills with zeros, and so does `>>` of an unsigned one. The count of a
shift can be of any integer type.

```vl
print(6 ^ 3) // prints 5
print(~5) // prints -6
print(-16 >> 2) // prints -4
print(-16 >>> 28) // prints 15
```

```vl
const u: u32 = 0xF0000000
print(u >> 28) // prints 15
```

```vl
print(1.0 & 2) // refused: operator '&' is integer-only, got f64 and i32
```

### <a id="e6-2"></a>**E6.2** How far you can shift

**A constant count** must be less than the size of the operand:

```vl
const x: i32 = 1
print(x << 32) // refused: shift count 32 is out of range for an i32 operand (0 to 31)
```

**Any other count** is taken modulo the size, so shifting an `i32` by 33 shifts it by 1:

```vl
function sh(x: i32, n: i32): i32 { return x << n }
print(sh(1, 33)) // prints 2
```

**If the operand is a literal without a type**, a constant count from 32 to 63 is allowed too. The
result is exact ([E9.1](#e9-1)), and is an `i64` if no type is asked for:

```vl
print(1 << 40) // prints 1099511627776
```

This does not apply when the operand already has a type, as a typed variable has, or a literal where
an `i32` is asked for. A count of 64 or more is always refused:

```vl
print(1 << 64) // refused: shift count 64 is out of range for an i64 operand (0 to 63)
```

> Why: The processor takes the count modulo the size, so a constant count that is too large would
> silently do another shift. A literal has no size until its use gives it one. If nothing does, a count of
> 32 to 63 can only mean a 64-bit shift.

> Status: partial: where a `u32` or a small integer is asked for, a constant count of 32 or more is refused too.

## <a id="e7"></a>E7. Assignment

### <a id="e7-1"></a>**E7.1** An assignment has a value

`x = e` stores `e`, and is itself an expression with the value `e`. It goes from right to left, so
`a = b = 5` sets both.

```vl
let a = 0
let b = 0
a = b = 5
print(a) // prints 5
print(b) // prints 5
```

> Why: A loop can then assign and test in one condition, as in `while (line = next()) != ""`. The mistake
> `if (x = 5)` is mostly caught, because a condition must be a `boolean`.

### <a id="e7-2"></a>**E7.2** `+=` and the others

`x op= e` means `x = x op (e)`. The forms are `+=`, `-=`, `*=`, `/=`, `~/=`, `%=`, `&=`, `|=`, `^=`, `<<=`,
`>>=` and `>>>=`, and each accepts what its operator accepts. An integer on the left of `/=` is
refused, because it cannot hold the result ([E2.3](#e2-3)). There is no `&&=`, `||=` or `??=`.

The left side is evaluated only once, before `e`:

```vl
let n = 0
function next(): i32 { n = n + 1; return 0 }
const xs = [10, 20]
xs[next()] += 5
print(xs[0]) // prints 15
print(n) // prints 1
```

### <a id="e7-3"></a>**E7.3** `++` and `--`

`++x` and `--x` add or subtract one and give the new value. `x++` and `x--` give the old one.

```vl
let i = 1
const j = i++
print(j) // prints 1
print(++i) // prints 3
```

## <a id="e8"></a>E8. Casts

### <a id="e8-1"></a>**E8.1** Casting a number

`x as T` converts a number to another number type.

- **To a float type**, it rounds to the nearest value and cannot fail.
- **To an integer type**, it works only if the value is a whole number that fits. Otherwise the cast
  fails, and its form says what happens then ([E8.2](#e8-2)). A cast to an integer type that holds
  every value of the old one cannot fail.

[E8.2](#e8-2) has examples. The next rule is about casts of literals.

### <a id="e8-1a"></a>**E8.1a** Casting a literal

A cast does not give its literal a type. The literal first gets the type that it has where no type is
asked for ([types.md §T2.1](types.md#t2-1), [§T2.2](types.md#t2-2)), and then the cast converts it. The table below has
the exceptions.

**A calculation with decimal literals** is exact ([E9.1](#e9-1)), and has the type that it has where
none is asked for. It is refused if it does not fit `i64`, as in `9223372036854775808 as f64`. There are two
exceptions: a cast to `u64` takes every number that a `u64` holds, and `as%` takes any ([E8.4a](#e8-4a)). Under `as`,
`as?` and `as!` it is also refused if it does not fit the target ([E8.2](#e8-2)):

```vl
print((2147483647 + 1) as f64) // prints 2147483648
print((2147483647 + 1) as? i32) // refused: constant 2147483648 does not fit
```

**Hex, binary and octal literals, `>>>` and `~`** depend on the type that `as`, `as?` or `as!` names:

| cast to | a hex, binary or octal literal is read ([types.md §T2.3](types.md#t2-3)) | `>>>` of decimals works at | `~` flips |
| --- | --- | --- | --- |
| `u32` | for a `u32` | the size of its left side | the 32 bits of a `u32` |
| `u64` | for a `u64` | 64 bits | the 64 bits of a `u64` |
| `i64` | for an `i64` | 64 bits | the bits of a signed number, so `~0` is -1 |
| `f64` | for an `i64` | the size of its left side | the same |
| any other | as if no type were asked for | the size of its left side | the same |

For a float there is one exception: such a literal alone, or after a minus sign, is the number that its digits spell,
rounded once.

```vl
print(0xFFFFFFFF as f32) // prints 4294967300
print(0xFFFFFFFF as i64) // prints 4294967295
print((0xFFFFFFFF + 1) as i64) // prints 4294967296
print((0x7FFFFFFF + 1) as f64) // prints 2147483648
print((0x7FFFFFFF + 1) as? i32) // refused: constant 2147483648 overflows i32
```

```vl
print((-1 >>> 10) as f64) // prints 4194303
print((-1 >>> 10) as i64) // prints 18014398509481983
print((-0x1 >>> 10) as f64) // prints 18014398509481984
```

```vl
print(~0 as i64) // prints -1
print(~0 as u32) // prints 4294967295
print((~0 ~/ 2) as u32) // prints 2147483647
print(-1 as u32) // refused: constant -1 does not fit `u32`
```

**A decimal literal with a fraction, cast to `f32`, is rounded twice**, first to `f64` and then to `f32`.
With an annotation it is rounded once ([E9.1](#e9-1)), and the results can differ:

```vl
import { f32bits } from "std:math"

const a = 1.00000017881393432617187 as f32
const b: f32 = 1.00000017881393432617187
print(f32bits(a)) // prints 1065353218
print(f32bits(b)) // prints 1065353217
```

For `as%`, see [E8.4a](#e8-4a).

> Why: A cast converts a value and does not annotate a literal. If it did, `300 as% u8` would be refused,
> since 300 is no `u8`, but it should give 44.

### <a id="e8-2"></a>**E8.2** What happens when a cast fails

You choose with the form of the cast:

| form | use it when | type | if it fails |
| --- | --- | --- | --- |
| `x as! T` | a failure is a bug | `T` | the program stops with a message ([E8.2a](#e8-2a)) |
| `x as? T` | you test the result here | `T \| null` | gives `null` |
| `x as T` | the caller should handle it | `T` | the function returns `null`, or `x` itself if `x` is a union ([E8.6](#e8-6)) |

```vl
function q(d: f64): i32 | null { return d as? i32 }
print(q(3.9)) // prints null
print(q(3.0)) // prints 3
print(q(5000000000.0)) // prints null
```

```vl
function half(n: i32): f64 { return (n as f64) / 2.0 }
print(half(4) as! i32) // prints 2
print(half(3) as! i32) // traps: as! i32 at main.vl:3:19: 1.5 is not a whole number
```

```vl
function half(d: f64): i32 | null {
  const n = d as i32
  return n + 1
}
print(half(4.0)) // prints 5
print(half(4.5)) // prints null
```

**A plain `as` that can fail** is allowed only in a function that can return what it hands back:
`null`, or for a union its other members.

```vl
function f(d: f64): i32 {
  return d as i32 // refused: `as i32` propagates null, which the enclosing function cannot return (it returns i32)
}
print(f(1.0))
```

**A cast of a constant that can never work** is refused, such as `3.9 as? i32`.

**To drop a fraction**, round first with `trunc`, `floor`, `ceil` or `nearest`, and then cast:

```vl
import { floor, trunc } from "std:math"

print(trunc(2.7) as! i32) // prints 2
print(floor(-2.5) as! i32) // prints -3
```

> Why: If a cast dropped the fraction, the loss would go unnoticed. You write a loss that you want where
> it happens, with a function that names it. A cast to a float rounds, because that is what the conversion
> is. There is no form that limits a value to the range: the forms say what happens on failure, and a limit
> is something that ordinary code can express.

### <a id="e8-2a"></a>**E8.2a** The message of a failed `as!`

A failed `as!` stops the program with `as! T at <file>:<line>:<col>: <why>`:

| the cast | `<why>` |
| --- | --- |
| converts a number that is NaN or has a fraction | `1.5 is not a whole number` |
| converts any other number that `T` does not hold | `300 is out of range` |
| picks a member of a union ([E8.6](#e8-6)), tests for a literal type, or has a value that is no number | `not of that type` |

```vl
function whole(u: string | i32): i32 { return u as! i32 }
print(whole(4)) // prints 4
print(whole("x")) // traps: as! i32 at main.vl:1:53: not of that type
```

- If the type of the value is a type parameter, the message follows the type it has in that call.
- A whole number below 2^64 is printed in full. Any other `f64` is rounded to about 12 significant
  digits, and an `f32` to about 7. The last digit may be off by one.
- A fraction that rounds to a whole number says so: `0.29 * 100.0` gives
  `29 (rounded) is not a whole number`.
- `<file>` is the path from the directory of the entry file, if the file is inside it. Otherwise it
  is the path that the module was loaded by.

### <a id="e8-3"></a>**E8.3** Casting to a small integer, `u32` or `u64`

A cast to `u8`, `i8`, `u16`, `i16`, `u32` or `u64` works like any other to an integer type ([E8.1](#e8-1)), each with the
range of its type ([types.md §T1.3](types.md#t1-3), [§T1.8](types.md#t1-8)), such as 0 to 255 for `u8`. The result has
that type. The cast cannot fail where the number is shown to fit, so a plain `as` works there in any function: `(x & 255) as u8`.

```vl
const v: i32 = 300
print(v as? u8) // prints null
print(200 as! u8) // prints 200
const n: i32 = -1
print(n as? u16) // prints null
print(n as? i16) // prints -1
```

```vl
const n: i32 = -1
print(n as? u32) // prints null
print(n as% u32) // prints 4294967295
```

### <a id="e8-4"></a>**E8.4** `as%` keeps the low bits

`x as% T` converts between integer types by keeping the low bits, and cannot fail. Use it for code
that works with bits, such as a hash or a packed format.

```vl
print(0xb81a1aaa as% i32) // prints -1206248790
print(300 as% u8) // prints 44
print(-1 as% u8) // prints 255
print(200 as% i8) // prints -56
```

A float is refused:

```vl
const f: f64 = 1.5
print(f as% i32) // refused: `as%` wraps between integer widths, and f64 is a float
```

> Why: It is a cast and not a function, because it takes a type. The other casts say what happens on
> failure, and this one has none. A literal is allowed, since bit patterns are often written as constants.

### <a id="e8-4a"></a>**E8.4a** `as%` of a calculation with literals

A calculation with only literals, hex ones included, is computed exactly under `as%`, and the exact
result is then wrapped:

```vl
print((0xFFFFFFFF * 2) as% i64) // prints 8589934590
print((0xFFFFFFFF ~/ 2) as% i32) // prints 2147483647
print((0xFFFFFFFF ~/ 256) as% u8) // prints 255
print((0x1FF >>> 1) as% u8) // prints 255
```

**`>>>` has no exact value**, so it works at a fixed size: 64 bits for a cast to `i64` or `u64`, and 32 bits
for the other types. The calculation then goes on exactly with its result.

**The count of a shift** is worked out by itself, as where no type is asked for ([types.md §T2.3](types.md#t2-3)).

**`~` is exact** too: it gives `-1 - x`, whatever the cast names. So `~0` is -1 within the calculation, also for a cast
to `u32` or `u64`, where `as` flips the bits of that type ([E8.1a](#e8-1a)):

```vl
print(~0 as% u32) // prints 4294967295
print((~0 ~/ 2) as% u32) // prints 0
print((~0 ~/ 2) as u32) // prints 2147483647
```

**If the literals come from branches**, each path counts by itself ([E9.1a](#e9-1a)):

```vl
const t = true
print(((if t { -1 } else { 0 }) >>> 9) as% i32) // prints 8388607
print(((if t { -1 } else { 0xFFFFFFFF }) >>> 9) as% i32) // prints 8388607
```

> Why: A calculation with literals means the same as a `const` that holds it. If a hex calculation were
> done at 32 bits first, the answer would depend on the operator. If `>>>` took its size from the widest
> literal, a literal in a branch that does not run could change the result.

### <a id="e8-5"></a>**E8.5** Casting a `boolean`

`true as i32` is 1 and `false as i32` is 0, and the same goes for every number type. This cannot
fail. Without the cast, a `boolean` is not a number.

```vl
const b = true
print(b as i32) // prints 1
print(false as f64) // prints 0
```

A number cannot be cast to a `boolean`. Write the comparison you mean ([types.md §T1.6](types.md#t1-6)).

> Why: Using a `boolean` as a count by accident is a mistake that types should catch. The other way has
> more than one answer (`!= 0`, `== 1`), so you write which.

### <a id="e8-6"></a>**E8.6** Casting a union

A cast of a union picks one of its members. `u as? i32` is the `i32`, or `null` if the value is
something else.

```vl
function f(u: string | i32): i32 { return (u as? i32) ?? -1 }
print(f(4)) // prints 4
print(f("x")) // prints -1
```

**A union of numbers is converted** if no member can fail. That is always so for a float type. For `i32`, `i64`, `u32`
and `u64` it is so if the type holds every value of every member. Otherwise `as`, `as?` and `as!` pick a member, as
above, and `T` must be one if it is one of these four types. `as%` converts every member of a union of integers:

```vl
function wide(x: u32 | i32): i64 { return x as i64 }
print(wide(4000000000 as u32)) // prints 4000000000
print(wide(-1)) // prints -1
function unsigned(x: u32 | i32): u32 | null { return x as? u32 }
print(unsigned(4000000000 as u32)) // prints 4000000000
print(unsigned(5)) // prints null
function bits(x: u32 | i32): u32 { return x as% u32 }
print(bits(-1)) // prints 4294967295
```

**A plain `as` hands the other members to the caller.** If the value is not a `T`, the function
returns the value itself. Use it for errors: from a result `T | E` you get the `T`, and an `E` goes
to the caller.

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

The function's return type must allow the other members:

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

If the type of the value is only a type parameter, a failed plain `as` returns `null` from the function
([E8.2](#e8-2)).

**A cast to a record type** follows the rule of `is` ([narrowing.md §N2.2a](narrowing.md#n2-2a)):
at least one record type that the value may have must have every field of the target. This goes for all three
forms.

```vl
type A = { v: i32 }
type C = { v: i32, s: string }
function g(a: A | null): C | null {
  return a as? C // refused: `as C` names a type that is not a member of A | null
}
```

**If only the name of a `new` type decides**, the cast is refused, as a test is
([narrowing.md §N2.2](narrowing.md#n2-2)). Take the member by its own type first, and then convert it:

```vl
type UserId = new i32
function id(me: i32 | null): UserId | null {
  return me as? UserId // refused: `as? UserId` can't be decided: `i32` and `UserId` are the same at run time
}
```

```vl
type UserId = new i32
function id(me: i32 | null): UserId | null {
  return if me == null { null } else { me as UserId }
}
print(id(7)) // prints 7
```

With `as!` or a plain `as`, cast to the member first: `(me as! i32) as UserId`.

> Why: Errors are ordinary values in VL, and there are no exceptions. A failed number cast returns `null`
> from the same place, so one form covers both.

> Status: partial: a cast to a set of integer literals is refused if no member of the union has the type of the literals (`u as? (1 | 2)` with `u: i64 | null`). A plain
> `as` of a parameter without a type is refused as not built in a lambda outside every function, if no place says the type.

### <a id="e8-6a"></a>**E8.6a** Casting to a type that is narrower inside

You can cast a list, map, set or record to a type that is narrower inside. Below, `K` is `1 | 2`,
and an `i32[]` or an `i32[] | K[]` can be cast to `K[]`. The cast checks what is inside and gives you
the same object, never a copy. You can read the result as the new type. To keep it as that type, make a
copy.

```vl
type K = 1 | 2
const own: i32[] = [1, 2]
function get(): i32[] | K[] { return own }
print((get() as! K[]).length)
const ks: K[] = [...(get() as! K[])]
own[0] = 7
print(ks[0]) // prints 2, 1
```

```vl
type A = { v: i32 }
type B = { v: 1 | 2 }
const own: A = { v: 1 }
function get(): A | B { return own }
const b: B = get() as! B // refused: 'get() as! B' gives the same record, not a copy
```

The reason is that other names may still hold the object at its old type, and could later write a 7
into it.

- **To keep** the result means to assign, pass, return or store it as the new type. You cannot do that
  without a copy, except in the two cases below. The same holds for every list, map,
  set or record that you reach through the result, such as an element or a loop variable.
- **Reading is refused** too if a write could reach the object while you read it, as in a loop or a
  callback.
- **A write through the result** must fit every type the value could have. An `i32[] | K[]` cast to
  `i32[]` may be someone's `K[]`, so you cannot push a 7.
- **A name without a type**, as in `const r = get() as! K[]`, is allowed. If you can only read the
  result, `r` has the types the value could still be: here `i32[] | K[]`, also if `get()` could give a
  `ParseError` too. With `as?` it has `| null` as well. If you can keep the result, `r` has the cast's
  type.

**You can keep the result without a copy** in two cases:

- **The value cannot have another type inside.** `K[] | ParseError` cast to `K[]` is simply the list.
- **The function built the value** and everything inside it, nothing else holds any of it, and none of
  it is used again under the old type.

**Two casts are refused:**

- **To a wider type**, for a list, map or set that is not a union. Copy it: `[...ks]`.
- **To another number type** for the elements, as in `i32[]` to `f64[]`. Convert each element:
  `xs.map((n) => n as f64)`.

The error shows a copy that is deep enough. For a list of records that is a `map` that makes new
records, because `[...rs]` would share them:

```vl
type K = 1 | 2
type A = { n: i32 }
type B = { n: K }
const own: A[] = [{ n: 1 }]
const bs: B[] = own.map((r) => ({ n: r.n as! K }))
own[0].n = 7
print(bs[0].n) // prints 1
```

> Why: The compiler can work out how to copy, but not whether you wanted later writes to reach the
> original. A number has no such question, since nobody can tell a copied number from the original. A test
> with `is` follows the same rule ([narrowing.md §N1.2](narrowing.md#n1-2)).

> Status: partial: a value that the function built itself cannot be kept without a copy, and a `push` of a
> record that fits every type is refused if the program reads such a list.

### <a id="e8-7"></a>**E8.7** Casts that are refused

**What you can cast:** a number, a `boolean` ([E8.5](#e8-5)), a union, a list, a map, a set or a record
([E8.6](#e8-6), [E8.6a](#e8-6a)), or a type parameter ([E8.2](#e8-2)). Anything else is refused.

```vl
const s = "3"
print(s as i32) // refused: `as` supports numeric conversions only
```

**A cast that does nothing is refused**, if the value is neither a number nor a union. That is when:
- it already has the target type, or
- it is a record with every field of the target type, and could be used there as it is.

```vl
type P = { x: i32, y: i32 }
const r = { x: 1, y: 2, z: 3 }
const p = r as! P // refused: `r` already fits `P` here, so the `as!` cast does nothing — deliver it where `P` is wanted and drop the cast
```

Use the value where the type is written instead: a variable, a parameter or a return
([records.md §T4.6](records.md#t4-6)).

```vl
type P = { x: i32, y: i32 }
const r = { x: 1, y: 2, z: 3 }
const p: P = r
print(p.x) // prints 1
```

A number or a union can be cast to a type that already holds it. `as%` of a record is always refused, by
[E8.4](#e8-4).

**In a generic function**, the cast of a type parameter is checked once, for the function and not
for each call. The rule that refuses a cast that does nothing is not applied in a call. If the type
in a call can never match, the cast fails each time, as [E8.2](#e8-2) says: `as?` gives `null`,
`as!` stops and `as` returns.

```vl
function size<T>(x: T): i32 { return (x as? i32) ?? 0 }
print(size<string>("ab")) // prints 0
print(size(5)) // prints 5
```

Only the rule about a member that the value is known to be ([narrowing.md
§N2.2a](narrowing.md#n2-2a)) is checked for each call.

An unneeded `!` after a value only warns ([E8.8](#e8-8)).

> Why: A cast is for a conversion or a test that can fail. Using the value at the wider type also checks
> that a shared record is stored in the right way ([records.md §T4.5](records.md#t4-5)), which a cast would
> skip. A cast that does nothing is refused and not just warned about, because a reader would believe that
> it gives the value a new type. A number cast to its own type is harmless where the type is an alias or
> depends on the platform.
>
> The author of a generic function cannot see every call, so a cast that cannot work in one of them gives
> its usual answer. The known-member rule is the exception, because such a call would ask something that its
> types cannot answer. The error then names the call.

### <a id="e8-8"></a>**E8.8** `x!` says that a value is not `null`

`x!` is `x` without `null` in its type. If `x` is `null` when the program runs, the program stops
with `! at <file>:<line>:<col>: null`. It is the same as `x as! T`, where `T` is the type of `x`
without `null` ([E8.6](#e8-6)), but you need not write the type.

```vl
function f(x: i32 | null): i32 { return x! + 1 }
print(f(1))    // prints 2
print(f(null)) // traps
```

It can stand anywhere in a chain: `a.b!.c`, `f()!`, `xs[0]!`, `xs![0]`, `m.get(k)!`. `x! as! T`
first asserts and then casts.

```vl
type Cell = { next: Cell | null, v: i32 }
function second(c: Cell): i32 { return c.next!.v }
print(second({ next: { next: null, v: 2 }, v: 1 })) // prints 2
```

**It does not narrow `x`.** The next time you read `x`, it may be `null` again. To keep the result,
give it a name: `const y = x!`.

```vl
function f(x: i32 | null): i32 {
  const y = x!
  return x + y // refused: operator '+' is not defined for i32 | null and i32
}
```

**You cannot assign to `x!`.** But `a.b!.c = v` works, and writes to the record that `a.b` holds.

```vl
function f(x: i32 | null) {
  x! = 1 // refused: the left side of `=` must be a variable, a field or an element
}
```

**After `?.`**, the `!` is about the whole chain. `a?.b!.c` stops when `a` is `null`, and when `a.b` is:

```vl
type B = { c: i32 }
type A = { b: B | null }
function f(a: A | null): i32 { return a?.b!.c }
print(f({ b: { c: 4 } })) // prints 4
print(f(null))            // traps
```

**An unneeded `!` warns** (`dead-non-null-assertion`), and gives the value itself. The message says
whether the type never held `null` or a test removed it:

```vl
function g(x: i32): i32 { return x! } // warns: `x` is i32, which has no `null` member
```

```vl
function f(x: i32 | null): i32 {
  if x != null { return x! } // warns: `x` is already narrowed to i32 here
  return 0
}
```

**A value that is only ever `null`** is refused, as a cast that can never work is ([E8.2](#e8-2)):

```vl
print(null!) // refused: this value is always `null` here
```

**In a generic function**, `!` is checked once, for the function, and stops in any call where the
value is `null` ([E8.7](#e8-7)). A value whose type is only a type parameter may be `null`, so `!`
on it never warns.

**How it is read.** A `!` after a value is this assertion, unless `is` follows ([E1.4](#e1-4)). VL
always takes the longest symbol ([lexical.md §L9.1](lexical.md#l9-1)), so `x!=y` is `x != y` and
`x!==y` is `x !== y`. To compare the asserted value, write `x! == y`. `vl fmt` puts the `!` against
the value.

> Why: A failed assertion is a bug, so the program stops, as for `as!`. There is no form without the
> check, because the error would then show up far from its cause. If `!` did not end the chain after `?.`,
> `a?.b!.c` could still be `null`, and the assertion would do nothing. Only tests narrow
> ([narrowing.md §N2](narrowing.md#n2)), and a second way to write to `x` is not needed. An unneeded `!` is
> only a warning, because VL gets better at narrowing, and a program that was right should stay right.

## <a id="e9"></a>E9. Constant expressions

### <a id="e9-1"></a>**E9.1** Calculations with literals

An expression is a constant if it is built only from number literals, `const` names that hold such
an expression without an annotation, parentheses, `-` and `~` in front, and the arithmetic, bitwise
and shift operators. VL computes it when compiling, and its type is chosen where it is used.

```vl
const K = 2147483647 + 1
const big: i64 = K
print(big) // prints 2147483648
print(7 ~/ 2) // prints 3
print(1 + 0.5) // prints 1.5
print(0.1 + 0.2) // prints 0.30000000000000004
print(1.5 % 0.1) // prints 0.09999999999999992
print(1.0 / 0.0) // prints Infinity
```

- **With integers, the result is exact** and never wraps. If it does not fit where it is used, it is
  refused:

```vl
const x: i32 = 2147483647 + 1 // refused: constant 2147483648 overflows i32
```

- **An operation with a float on either side** rounds as IEEE 754 says, just as when the program
  runs. An operation on two integers before it is still an integer one, so `7 ~/ 2 + 0.5` is 3.5. The
  result cannot be used as an integer without a cast ([types.md §T2.4](types.md#t2-4)).
- **Dividing by a constant zero** is refused for integers. For floats it gives Infinity or NaN.
- **`~`** flips the bits of the type that the number is used at, so `~0` is 4294967295 as a `u32`. Under `as%` it is
  exact ([E8.4a](#e8-4a)).
- **A shift count** still has its limit ([E6.2](#e6-2)).

**A `const` without an annotation** is such a constant, and gets a type at each place that reads it.
A `const` with an annotation is one value of that type.

**With hex, binary and octal literals**, each is first read for the type asked for ([types.md
§T2.3](types.md#t2-3)).

> Why: A calculation gives the same result written in place or held by a `const`. A result that does not
> fit is refused, so nothing wraps without you knowing. Floats are rounded at the type where they are used,
> so turning a constant into a variable never changes a result.

### <a id="e9-1a"></a>**E9.1a** Constants from branches

If every branch of an `if` or `match` gives a constant or leaves, as with a `return`, a calculation with
it is still checked and computed as one, for each branch by itself. The same goes for a loop or labelled
block where every `break` gives a constant.

```vl
function c(): boolean { return true }
const a: f64 = (if c() { -3000000000 } else { 0 }) + 11
print(a) // prints -2999999989
const b = (if c() { 2147483647 } else { 0 }) + 1
print(b) // prints 2147483648
const n = 2
print((match n { 1 => 1, _ => 9223372036854775807 }) ~/ 2) // prints 4611686018427387903
print((if c() { 7 } else { 2.0 }) / 2) // prints 3.5
```

Each path must fit where the result is used:

```vl
function c(): boolean { return true }
const x: i32 = (if c() { 2147483647 } else { 0 }) + 1 // refused: constant 2147483648 overflows i32
```

- The result of a path is the calculation with that path's value in place of the `if`. Only that result must fit, so
  in an `i32` variable `(if c() { 2147483648 } else { 5 }) - 1` is allowed.
- With a hexadecimal number anywhere in the calculation, also in another branch, [types.md §T2.3](types.md#t2-3) holds
  for every path, so `- 0x1` is refused there. A branch with only decimal numbers counts as the one number that it gives,
  but both sides of a `~/` or `%` in it, and the left side of a shift, must fit too.
- Before that, the branches get a common type ([types.md §T3.6](types.md#t3-6)): beside a float, an
  integer becomes a float.
- The condition runs once, when the program runs.

**A `const` that holds such a result** is not a constant in the sense of [E9.1](#e9-1), because its
condition runs once. It has the type that its values have where no type is asked for ([types.md
§T2.1](types.md#t2-1), [§T2.4](types.md#t2-4)):

```vl
function c(): boolean { return true }
const b = (if c() { 2147483647 } else { 0 }) + 1
const fl: f64 = b // refused: `fl`: expected f64, got i64
```

```vl
function c(): boolean { return true }
const y = (if c() { 2147483647 } else { 0 }) + (if c() { 1 } else { 0 })
print(y) // prints 2147483648
```

> Why: Written without the `if`, each path would be checked in this way, so it is checked with the `if`
> too.

> Status: partial: at an `i32`, `(if c() { 5 } else { 3000000000 - 1500000000 }) - 0x1` is refused, though the same with `0x5` for `5` is not. Where no type is asked for, `if c() { 0xFFFFFFFF } else { 2147483647 + 1 }` is refused, though `2147483648` in that branch makes it an `i64`.

## <a id="e10"></a>E10. Evaluation order

### <a id="e10-1"></a>**E10.1** Left to right

Operands, arguments, list elements, map entries and record fields are evaluated from left to right,
as they are written. The order in which the values are stored does not matter.

```vl
function t(s: string): i32 { print(s); return 1 }
type R = { z: i32, a: i32 }
const r: R = { z: t("z"), a: t("a") }
print(t("x") + t("y") * t("w") + r.a)
// prints z, a, x, y, w, 3 (one per line)
```

**What a call or an assignment acts on is evaluated first:**
- In `x.f(a)`, `x` comes before `a`. This is so for built-in methods too ([E11.4](#e11-4)).
- In `h.f(a)` or `pick()(a)`, the function is read before `a`.
- In `xs[i] = e`, `m[k] = e` or `r.f = e`, everything on the left comes before `e`, at any depth:
  `r.xs[i]` reads `r.xs` and `i`. The store, and its check that the index is in range, come after
  `e` ([E7.1](#e7-1); [E7.2](#e7-2) for `+=` and the others).

So if an argument or `e` gives the variable, field or element a new value, the call or the store
still acts on the old one:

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

> Why: `{ a: c.readU8(), b: c.readU8() }` then does what it looks like. Lists and records are shared, so
> if the left side were read late, `xs[0] = f()` could write to a list that `f` just stored. Narrowing also
> relies on this order: a call ends what is known about a variable only for reads after it
> ([narrowing.md §N5.1](narrowing.md#n5-1)).

### <a id="e10-2"></a>**E10.2** Which failure comes first

If two operands have no side effects and both would stop the program, either one may be the one that
does.

An operand has a side effect if working it out does something that the rest of the program or the host can see:
it prints, calls another function of the host, or writes to a variable, field, element or map entry. If one of the
two has one, the order of [E10.1](#e10-1) holds:

```vl
function t(n: i32): i32 { print(n); return n }
const xs: i32[] = []
print(t(1) + xs[0] + t(2)) // traps: index 0 is out of range for length 0
```

This prints 1 before it stops, and never 2.

> Why: Fixing the order of error messages would make every record and list literal slower.

## <a id="e11"></a>E11. Calls

### <a id="e11-1"></a>**E11.1** Calling a function

`f(a, b)` calls a declared function or a function value. You must pass every parameter and no more,
except that you may leave out those that are optional or have a default ([functions.md
§T8.2](functions.md#t8-2), [E11.3](#e11-3)). Below, "through a variable" means any function value:
one in a variable, a field or an element, or one that a call gives.

```vl
function f(a: i32): i32 { return a }
print(f(1, 2)) // refused: wrong number of arguments: expected 1, got 2
```

**A rest parameter** takes any number of arguments, but only if you call the declared function by
its name. Through a variable, it is one list, which you may leave out if it is empty:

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

> Why: A function type has no way to write a rest parameter, so it shows the list that the function
> receives.

### <a id="e11-2"></a>**E11.2** Named arguments

You can name arguments, as in `f(h: 2, w: 3)`, when you call a declared function. You cannot when
you call through a variable.

```vl
function box(w: i32, h: i32): i32 { return w * 10 + h }
print(box(h: 2, w: 3)) // prints 32
print(box(3, h: 2)) // prints 32
print(box(w: 3, 2)) // prints 32
```

- **An argument without a name** goes to the parameter at its own position. In `x.f(…)`, `x` has
  position 0.
- **It can follow named arguments** only if each of them is at its own position too.
- **You cannot fill a parameter twice**, by position and by name.

> Why: An argument without a name never moves to a later parameter unnoticed. A name on an argument that
> is already in its place documents it, and is checked.

### <a id="e11-3"></a>**E11.3** Default values

A default value is a literal, a `const` at the top level of a module, or `__callsite__`. It is
evaluated for each call.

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

A name in a default means what it means where the function is declared.

> Why: A library's default then uses the library's own names and not the caller's. `__callsite__` is the
> position of the call, so it must be evaluated for each one. The other two are the same for every call.

### <a id="e11-3a"></a>**E11.3a** Default values through a variable

A function that you store in a variable or pass on keeps its optional, defaulted and rest
parameters. Its type shows each as `b?: T` ([functions.md §T8.1](functions.md#t8-1)), and a call may
leave them out. The function fills in its own default.

```vl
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
function sum(...xs: i32[]): i32 { return xs.length }
const s = sum
print(s()) // prints 0
```

- A parameter with the default `__callsite__` must still be passed, and so must every parameter
  before it.
- A lambda can have optional and defaulted parameters too, like `h` above.
- A function whose parameter is missing or required does not fit a type where it is optional:

```vl
// diverges: see Status
function one(a: i32): i32 { return a }
const f: (a: i32, b?: i32) => i32 = one // refused: `f`: expected (a: i32, b?: i32) => i32, got (i32) => i32
```

```vl
// diverges: see Status
function two(a: i32, b: i32): i32 { return a + b }
const f: (a: i32, b?: i32) => i32 = two // refused: `f`: expected (a: i32, b?: i32) => i32, got (i32, i32) => i32
```

> Why: A function should do the same through a variable as by its name. The allowed defaults are the same
> for every call, so the function itself can fill them in.

> Status: partial: a function type cannot be written with `b?: T`, so the last two examples are refused with a parse error.

### <a id="e11-4"></a>**E11.4** Methods

A method is a function whose first parameter is named `self`. `x.f(a)` calls `f(x, a)`.

```vl
function double(self: i32): i32 { return self * 2 }
const n = 4
print(n.double()) // prints 8
```

**Where `f` is looked up**, in this order:

1. **The names in scope** in the module that has the call. A `const` or `let` in a block counts only
   for calls below its declaration ([statements.md §S3.1](statements.md#s3-1)), so this works:

```vl
function size(self: i32[]): i32 { return self.length }
function f(xs: i32[]): i32 {
  const size = xs.size()
  return size * 2
}
print(f([1, 2])) // prints 4
```

2. **The module that declares the type of `x`**, if that is a named type: what it exports.
3. **A std module**: what `std:array` exports for a list (a `readonly` one too), `std:str` for a
   string and `std:math` for any number or number literal. Functions that they export from another
   module count.

In step 3, a function counts only if its `self` accepts `x`. [E11.6](#e11-6) says how fields and
built-in methods fit in.

```vl
const xs = [1, 2, 3]
print(xs.includes(2)) // prints true
```

A built-in method, such as `push`, `pop` or `length`, an index, and the operations of maps and sets
come from the compiler. A function found in step 1 or 2 is used instead of the built-in one with its
name, if its `self` accepts `x`. One found in step 3 never is.

**Numbers.** The functions of `std:math` that are built into the compiler ([modules.md
§M5.3](modules.md#m5-3)) are methods of every number, although they have no `self`. `x.max(y)` is
`max(x, y)`, and has the same type. The other functions there, such as `sin` and `pow`, are not
methods:

```vl
const x = -2.5
print(x.abs()) // prints 2.5
print(x.max(1.0)) // prints 1
```

```vl
const x = 2.0
print(x.sin()) // refused: not a method: call it as `sin(…)`
```

**Booleans, maps and sets** have no std module of their own, so their std methods must be in scope.

**A name in scope for another kind of value is passed over.** After
`import { lastIndexOf } from "std:str"`, a call `xs.lastIndexOf(1)` on an `i32[]` still finds the
one in `std:array`. The kinds are those of [modules.md §M5.1a](modules.md#m5-1a), such as number,
string and list. [E11.6](#e11-6) says which functions take values of every kind.

**A call without a dot** needs the name in scope:

```vl
const xs = [1, 2, 3]
print(includes(xs, 2)) // refused: undeclared identifier 'includes'
```

```vl
import { includes } from "std:array"

const xs = [1, 2, 3]
print(xs.includes(2)) // prints true
```

> Why: There is no `this`. A method comes from the scope or from the module of the type, so you know where to
> look, and an unrelated module cannot add one unseen. The std modules are there so that a list, a string or
> a number has its operations at hand, as a named type has. Passing over a function for another kind of value
> takes nothing away, since that function could not take the call.

### <a id="e11-5"></a>**E11.5** Getters

A getter is read like a field, `v.x`, without parentheses. You declare it as `get x(self: T): R`
beside a `new` type `T` ([functions.md §T10.2](functions.md#t10-2)). It cannot be assigned.

```vl
type Color = new i32
get r(self: Color): i32 { return ((self as! i32) >> 16) & 255 }
const c = 0x123456 as! Color
print(c.r) // prints 18
```

A getter's body may not create objects, have effects or loop, except with a `for` over a constant range.

> Why: The limits keep a read fast. A getter is found through the type of the value and never by name, so
> an import cannot add one and a local name cannot hide one. It is not part of a record type, because a
> field can be written and narrowed, and a getter cannot.

### <a id="e11-6"></a>**E11.6** Which function `x.f(a)` calls

The first of these that exists is called:

1. **A field** `f` of `x`. The function it holds is called, and if it holds none, the call is refused.
2. **A function with `self`** that is in scope or in the module of `x`'s named type
   ([E11.4](#e11-4), steps 1 and 2), if its `self` accepts the kind of `x`, as described below.
3. **A built-in method** of `x`'s type ([std.md §STD1.3](std.md#std1-3)). No type with fields has any.
4. **A function from a std module** ([E11.4](#e11-4), step 3).

```vl
function tag(self: i32): string { return "fn" }
type R = { tag: () => string }
function show<T>(x: T): string { return x.tag() }
print(show(3)) // prints fn
const r: R = { tag: () => "field" }
print(show(r)) // prints field
```

**A function in reach goes before a built-in method:**

```vl
function slice<T>(self: T[], a: i32): i32 { return a + 100 }
const xs = [1, 2, 3]
print(xs.slice(1))         // prints 101
print("hello".slice(1, 3)) // prints el
```

Below, the function takes all three calls, the one in `f` too:

```vl
function slice(self: string | boolean, a: i32, b: i32): i32 { return 0 }
const s: string = "hello"
const u: string | boolean = "hello"
print(s.slice(0, 2)) // prints 0
print(u.slice(0, 2)) // prints 0
function f<T>(x: T): i32 { return x.slice(0, 2) + 1 }
print(f("hello"))    // prints 1
```

**Only the kind of `x` decides whether a function takes the call.** The kinds are number, string, list,
map, set, `boolean`, function, and each record or `new` type ([modules.md §M5.1a](modules.md#m5-1a)).

- A function takes the call if `self` and `x` share a kind. A union has the kinds of its members.
- A function takes values of every kind if its `self` has no annotation, or is a type parameter, such as `T` or
  `T | null`.
- A `self` that is a record type without a name takes only records.
- `null` is no kind. So a `self: i32[] | null` takes lists, and leaves a string to its own methods. Whether two
  functions can share a name follows a stricter rule ([M5.1a](modules.md#m5-1a)).

```vl
function slice(self: i32[] | null, a: i32): i32 { return a + 100 }
print("hello".slice(1, 3)) // prints el
print([1, 2].slice(1)) // prints 101
```

**The function must then fit.** If its exact type or its number of parameters does not, the call is
refused. VL does not go on to the built-in method:

```vl
function push(self: i32[]): i32 { return 1 }
const a: i32[] = []
a.push(1) // refused: wrong number of arguments: expected 0, got 1
```

```vl
function push(self: i32[], x: i32) { print("fn") }
const s: string[] = []
s.push("a") // refused: expected i32[], got string[]
```

**Records.** Two record types are different kinds. But a function for a record type also takes an `x` that
has every field of that type ([records.md §T4.6](records.md#t4-6)). So if `x` has no field `f` and only
one function `f` is in reach, `x.f(a)` works wherever `f(x, a)` does:

```vl
type P = { x: i32 }
type Q = { x: i32, y: i32 }
function show(self: P) { print(self.x) }
const q: Q = { x: 1, y: 2 }
show(q)
q.show()
// prints 1, 1 (one per line)
```

If several functions accept `x`, [modules.md §M5.1a](modules.md#m5-1a) chooses.

**A hidden built-in method** cannot be reached with a dot on values that the function accepts, not even inside
the function: `self.push(x)` inside `push(self: i32[], x: i32)` calls itself. Give such a wrapper another name.

**In a generic function**, a call on a value whose type contains a type parameter is decided for
each call of the function, in the same order. If a field or a built-in method takes it, that must
fit how the body uses it: the number and types of the arguments, and for a built-in method also the
type of the result.

**A bound** `<T: { f(): R }>` accepts what `x.f()` would call in this order, built-in methods included
([functions.md §T9.2](functions.md#t9-2)).

**What VL knows about a built-in method** holds only when that method is the one called: that the first `pop()` of
a list that is not empty gives an element ([narrowing.md §N3.5](narrowing.md#n3-5)), or what is still known after a
`push` or `clear` ([narrowing.md §N5.1](narrowing.md#n5-1)).

> Why: With one order, a generic function does what the same call does with the types written out. A function
> that you brought into reach hides a built-in method, as an inner name hides an outer one. A std module hides
> nothing, because no import or named type in your file asked for it. The declared `self` decides and never the
> function's body, so editing the body, or deleting `<T>`, never changes which function is called
> ([functions.md §T9.5](functions.md#t9-5)).

> Status: partial: a built-in method does not satisfy a bound. A `self` that is a union with a type
> parameter inside a member, such as `T[] | null`, takes values of every kind and not only lists.

### <a id="e11-7"></a>**E11.7** Methods that can never be called

A function with `self` is refused if every value that its `self` accepts already has a field with
its name. `x.f(…)` would then always use the field.

```vl
type P = { x: i32 }
function x(self: P): i32 { return 1 } // refused: `x` is already a field of … would never call this function — rename it
```

It is allowed if some value without the field fits: if `self` is a type parameter, may be `null`, or
is a union with a member that lacks the field.

```vl
type P = { x: i32 }
function x(self: P | null): i32 { return 1 }
const p: P | null = null
print(p.x()) // prints 1
```

A built-in method does not count, since the function goes first ([E11.6](#e11-6)):

```vl
function get(self: Map<i32, i32>, k: i32): i32 { return 0 }
const m: Map<i32, i32> = Map()
print(m.get(5)) // prints 0
```

> Why: The function looks as if it replaces a field, and VL does not do that. A warning would be missed by
> anyone who does not read warnings.

## <a id="e12"></a>E12. Indexing

### <a id="e12-1"></a>**E12.1** Reading by index or key

**`xs[i]`** reads element `i` of a list, and stops the program if `i` is out of range.

**`m[k]`** reads a map. It gives `V | null`, and is `null` if the key is missing.

```vl
const m = Map() // Map<string, i32>, from the store below
m["a"] = 1
print(m["a"] ?? 0) // prints 1
print(m["b"] ?? 0) // prints 0
```

**`xs.get(i)`** gives `T | null`, and is `null` if `i` is out of range. `xs.pop()` gives `T | null`
too, and is `null` if the list is empty.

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

> Why: An index out of range is a bug, so the program stops. A missing key is normal in a correct program,
> and so is an empty list. If an index may be out of range in a correct program, `get` says so.

## <a id="e13"></a>E13. Blocks, `if` and `match` as values

### <a id="e13-1"></a>**E13.1** What a block gives

The branches of an `if`, the arms of a `match` and a labelled block ([E13.4](#e13-4)) give their
last expression.

**The body of a function or a lambda** in `{ … }` gives a value only through `return`. If it reaches
its end, it returns nothing, or `null` if its return type allows it:

```vl
function h(c: boolean): i32 | null {
  if c { return 1 }
}
print(h(true)) // prints 1
print(h(false)) // prints null
```

If a function without a return type returns a value on some paths and reaches its end on others, it is
refused. A lambda whose place has a function type gives `null` there, if the place allows it
([statements.md §S8.1](statements.md#s8-1)):

```vl
function sign(n: i32) { // refused: this function gives a value on some paths and reaches its end on others
  if n > 0 { return 1 }
}
print(sign(2))
```

```vl
const halves = [8, 3].map((n) => {
  if n % 2 == 0 { return n ~/ 2 }
})
print(halves[1]) // prints null
```

**A lambda without braces** gives its expression. After `=>`, a `{` starts a record if valid fields
follow, and otherwise a block. After a function's signature it always starts a block.

```vl
const mk = (x: i32) => { x } // an object: { x: x }
print(mk(3).x) // prints 3
const inc = (x: i32): i32 => x + 1
print(inc(1)) // prints 2
```

**A value left at the end of a body** is refused if the function returns a value, by its return type
or by a `return` elsewhere. A call that gives a value, such as `xs.push(k)`, is refused there too. One
that gives none, such as `print(k)`, is not a value. The error offers to insert `return`:

```vl
function g(): i32 {
  1 // refused: `g` returns i32, but a block body returns a value only through `return`
}
```

```vl
function g(k: i32) {
  if k < 10 { return k }
  k * 2 // refused: `g` returns i32 … write `return` before its last expression
}
print(g(1))
```

- **An `if` without `else`** at the end is not a value itself, but the last expression of its branch
  counts as one:

```vl
const ys = [1, 2]
function cut(k: i32) {
  if k < 0 { return k }
  if k > 5 { ys.pop() } // refused: `cut` returns i32 … write `return` before its last expression
}
print(cut(7))
```

- **An assignment** at the end is fine, and `const _ = e` runs `e` and drops its value:

```vl
const xs = [1, 2]
let n = 0
function trim(k: i32): i32 | null {
  if k < 0 { return k }
  const _ = xs.pop()
}
function count(k: i32): i32 | null {
  if k < 0 { return k }
  n += 1
}
print(trim(1)) // prints null
print(count(7)) // prints null
```

**If the function returns no value**, a pure expression at the end only warns
(`discarded-tail-value`), with the same fix. If the function is declared to return nothing, as with
`: void`, the warning offers no `return`. A call there warns only if it does nothing else
(`unused-pure-expression`, [diagnostics.md §D3.1a](diagnostics.md#d3-1a)), and one that gives a task is refused
([statements.md §S1.2a](statements.md#s1-2a)).

```vl
function f(x: i32) {
  x + 1 // warns: this value is discarded; did you mean `return …`?
}
f(1)
```

> Why: A last expression that is there by accident cannot change what a function returns. It does not become the
> result, and it cannot be dropped in silence either: most often a `return` was forgotten. A call is refused like any
> other value, so that `h(k)` and `h(k) + 1` are treated alike.

> Status: partial: a value at the end of a labelled block is dropped, and so is one at the end of only some branches where
> the return type is written and allows `null`.

### <a id="e13-2"></a>**E13.2** `if` as a value

`if c { a } else { b }` is an expression. If the branches have different types, its type is the one
they have together ([types.md §T3.6](types.md#t3-6)).

**Without an `else`**, it is `null` when the condition is false, so its type is `T | null`:

```vl
function f(c: boolean): string | null { return if c { "hi" } }
print(f(true)) // prints hi
print(f(false)) // prints null
```

**If a type is asked for**, each branch is checked against it, so a literal can get a literal type:

```vl
function f(c: boolean): "a" | "b" { return if c { "a" } else { "b" } }
print(f(false)) // prints b
```

> Why: An `if` without `else` is useful as a value, also as the last expression of another branch.
> Requiring an `else` would forbid that. As a statement it has no value.

### <a id="e13-2a"></a>**E13.2a** Branches with string literals

If no type is asked for, and the branches are a value of a string union `U` and literals that are
all members of `U`, the type is `U`. A `null` branch makes it `U | null`.

```vl
type Look = "knife" | "none"
function pick(ok: boolean, l: Look): Look {
  const look = if ok { l } else { "none" }
  return look
}
print(pick(false, "knife")) // prints none
```

A literal that is not in `U` is added to it as a member ([types.md §T2.7](types.md#t2-7)):

```vl
type Look = "knife" | "none"
function pick(ok: boolean, l: Look): string {
  let s = if ok { l } else { "none" }
  s = "other"
  return s
}
print(pick(false, "knife")) // prints other
```

To store other strings in the variable, annotate it: `let s: string = …`.

This goes for `match`, `else if` and `??` ([E5.1](#e5-1)) too, but not for the elements of a list
([E15.2](#e15-2)).

> Why: The same `if` has the type `U` where `U` is asked for, so it has it without the annotation too.

> Status: partial: a `let` whose first value has a literal outside `U` is a `string`.

### <a id="e13-3"></a>**E13.3** `match` as a value

`match` is an expression. [statements.md](statements.md) describes its arms and when they cover
every case.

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

### <a id="e13-4"></a>**E13.4** Labelled blocks

`@B { … }` is a labelled block. It gives its last expression, or the value of a `break @B v` that
leaves it.

```vl
const d = true
const v = @B {
  if d { break @B 1 }
  2
}
print(v) // prints 1
```

> Why: A label is written `@name` both where it is declared and where you jump to it, so `{ name: … }` is
> always a record. A labelled block runs once, so its last expression is its value. A loop runs many times
> or never, so it has no such value.

## <a id="e14"></a>E14. Function expressions

### <a id="e14-1"></a>**E14.1** Lambdas

`(a: A, b: B): R => body` is a function value. You can leave out the return type and the type of any
parameter.

```vl
function apply(f: (x: i32) => i32, v: i32): i32 { return f(v) }
print(apply((x) => x * 2, 5)) // prints 10
const g = (x) => x + 1
print(g(2)) // prints 3
print(g(2.5)) // prints 3.5
```

A parameter without a type gets it from the function type that the lambda is used as. If there is
none, each call decides ([functions.md §T9.5](functions.md#t9-5)):

```vl
const g = (x) => x + "!"
print(g(1)) // refused: argument 1: operator '+' is not defined for i32 and string
```

### <a id="e14-2"></a>**E14.2** Lambdas share the variables around them

A lambda uses the variables around it and does not copy them. It sees later changes, and its own
changes are seen outside.

```vl
let k = 1
const g = () => k
k = 5
print(g()) // prints 5
```

A `let` inside a loop's body is a new variable each time round.

> Why: What a lambda sees would otherwise depend on unrelated code, such as whether another lambda writes
> the variable.

## <a id="e15"></a>E15. List spread

### <a id="e15-1"></a>**E15.1** `...xs` in a list

`...xs` puts every element of `xs` into a new list, in order. Changing the new list does not change
`xs`. Records in it are shared, not copied.

```vl
const xs = [1, 2]
const ys = [...xs, 3, ...xs]
ys[0] = 9
print(ys.length) // prints 5
print(xs[0]) // prints 1
```

### <a id="e15-2"></a>**E15.2** The type of such a list

The element type is the one that the elements, and the elements of the lists that are spread, have
together. A small integer beside anything else is an `i32` ([types.md §T1.3b](types.md#t1-3b)).

```vl
const xs = [1]
const ys = ["a"]
const c = [...xs, ...ys]
print(c[1]) // prints a
```

### <a id="e15-3"></a>**E15.3** What can be spread

`...` takes only a list. A string is refused.

In a call, it can fill only a rest parameter ([functions.md §T8.2](functions.md#t8-2)). `push` has
one, so `xs.push(...ys)` adds every element of `ys`:

```vl
const xs = [1]
xs.push(...[2, 3], 4)
print(xs.length) // prints 4
```

```vl
function f(a: i32, b: i32): i32 { return a + b }
print(f(...[1, 2])) // refused: `...` unpacks a list into a rest parameter, and `f` has none
```

> Why: A list's length is not part of its type, so nothing could check that it fills the parameters of a
> function. A rest parameter takes any number.

## <a id="e16"></a>E16. What is not an operator

### <a id="e16-1"></a>**E16.1** `in`

`in` is only for `for` loops. To ask whether a map or set contains something, use `has`.

```vl
const xs = [1, 2]
print(1 in xs) // refused: operator 'in' is not defined for i32 and i32[] — `in` belongs to a `for` loop
```

> Why: On a list, `in` could mean a value or an index. Refusing it keeps the word free if VL ever gives it a
> meaning.

### <a id="e16-2"></a>**E16.2** `c ? a : b`

There is no `? :`. Write `if c { a } else { b }`.

> Why: `if` is already an expression, so this would be a second way to write it. It also keeps `?` free for
> `null` operators such as `?.`.

## <a id="e17"></a>E17. Operator declarations

### <a id="e17-1"></a>**E17.1** Declaring an operator

You can give your own type operators, such as `+` for a vector. Declare a function with the operator
in quotes as its name:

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

- **You can declare** `+`, `-`, `*`, `/`, `~/`, `%`, `^`, `<`, `<=`, `>`, `>=`, `[]` (read by index) and
  `[]=` (store by index).
- **`self` must have a type.** There is one more parameter, or for `[]=` two: the index and the value.

```vl
type V = new { x: i32 }
function "&"(self: V, o: V): V { return o } // refused: a quoted function name must be an operator
```

- **Numbers, strings and lists** have their own operators, so you cannot declare one for them:

```vl
function "+"(self: i32, o: i32): i32 { return 0 } // refused: operator "+" for i32 can never dispatch
print(1 + 2)
```

- **An operator can be declared for several types**, one declaration for each. In one module they
  follow the rule for functions with the same name ([modules.md §M5.1a](modules.md#m5-1a)). `P` and
  `Q` below are one type, so the second is refused:

```vl
type P = { x: i32 }
type Q = { x: i32 }
function "+"(self: P, o: P): i32 { return 1 }
function "+"(self: Q, o: Q): i32 { return 2 } // refused: redeclared
```

**How VL finds the operator.** As it finds a method ([modules.md §M5.4](modules.md#m5-4)): among the
declarations in scope, or among those exported by the module that declares the named type on the
left ([functions.md §T10.1](functions.md#t10-1)).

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

A value whose type has no name finds only the operators in scope:

```vl
type P = { x: i32 }
function "+"(self: P, o: P): i32 { return self.x + o.x }
const r = { x: 5 }
print(r + r) // prints 10
```

In a generic function, an operator on a type parameter is checked for the type of each call
([functions.md §T9.1](functions.md#t9-1)).

**A record field named `"+"` or `"[]"`** is an ordinary field. `r + 1` or `r[1]` does not call it
([OPEN-QUESTIONS.md Q28](OPEN-QUESTIONS.md#q28)). For now, a declaration is the only way to give a
type an operator.

> Why: An operator is a method written as a symbol, so it is found in the same way, and a type does not have
> to be a `new` type to have one. The named type on the left decides which module to search, so operators of
> two modules never compete by the order of imports. The call goes straight to the function, and not through
> a value stored in each record.

> Status: partial: the refusals speak of dispatch ("can never dispatch", "is not defined for") and not of the rule.

> Open question: whether a `new` type over a number keeps the arithmetic of its base
> ([OPEN-QUESTIONS.md Q17](OPEN-QUESTIONS.md#q17)). Today it does, among values of the new type, and an
> operator declared for it is refused.

### <a id="e17-2"></a>**E17.2** Operators for a type from another module

If you declare an operator for a type that another module declares, it works only in your own
module. An operator cannot be imported ([modules.md §M3](modules.md#m3)), so it is never in scope
anywhere else ([modules.md §M5.4](modules.md#m5-4)).

> Why: An operator reaches exactly as far as a method of the same type. You find it beside the type, or in
> the module that uses it.

### <a id="e17-3"></a>**E17.3** `==` cannot be declared

`==` and `!=` work in the same way for every type ([E3.1](#e3-1)), and you cannot declare them.

```vl
type V = new { x: i32 }
function "=="(self: V, o: V): boolean { return true } // refused: `==` is not overloadable
```

> Why: `==` is also used inside lists, records, map keys and std's searches. If your own `==` worked only on
> the outside, one comparison would have two answers.

> Status: partial: the refusal says the declaration "would be ignored", though it is refused.

## <a id="e18"></a>E18. Waiting

A call that reads from the program's own system, such as a read of `stdin` for the next line, returns when its result is
there, and no other code runs in the meantime. Work that gives its answer later is a `Task`
([statements.md §S1.2a](statements.md#s1-2a)), and `await` waits for it while other code goes on.

### <a id="e18-1"></a>**E18.1** `await`

`await t` gives the answer of the task `t`: a `T` for a `Task<T>`, and for a `Task<Task<T>>` the inner task. It is a prefix
operator ([E1.3](#e1-3)). So `await load(a).b` waits for `load(a).b`, and `await t is string` tests the answer.

```vl
import { Task } from "std:task"

function sum(a: Task<i32>, b: Task<i32>) { return await a + await b }

export function show(load: (string) => Task<i32>) {
  const a = load("/a") // both run at the same time
  const b = load("/b")
  sum(a, b).onDone((n) => { print(n) })
}
```

A value that is no task is refused, and so is one that may be something else, such as `null`:

```vl
function one() { return 1 }

export function f() { return await one() } // refused: there is nothing to wait for
```

`await` stands only in the body of a function. At the top level, write a function and call it, as in `main().detach()`.

### <a id="e18-2"></a>**E18.2** A function that waits gives a task

A function with an `await` in its own body returns a `Task<T>`, where `T` is the type of what its `return`s give, or `null`
if they give nothing. An `await` in a function inside it counts for that one alone. If the result type is written, it is the
`Task`:

```vl
import { Task } from "std:task"

function twice(t: Task<i32>): Task<i32> { return 2 * await t }
function wrong(t: Task<i32>): i32 { return 2 * await t } // refused: a function with an `await` gives a task at once
```

An exported function that waits has to write its result type, and so has a lambda that is the value of an exported variable.

> Why: The body shows that a function waits, so no word such as `async` says it again. VL could work out the type of an
> exported one too. But adding the first `await` turns an `i32` into a `Task<i32>` for every importer, and the
> written type makes that a change of the first line, which its author sees.

### <a id="e18-3"></a>**E18.3** In which order code runs

- A call of a function that waits runs at once, up to its first `await`. Then the caller goes on.
- `await` always pauses, also if the answer is there already.
- A function goes on once its answer is there and the code that runs then has ended. Those that can go on do so one at a time, in
  the order in which their answers came.

```vl
import { Task } from "std:task"

function step(t: Task<i32>): Task<null> {
  print("begins")
  print(await t)
}

export function f(t: Task<i32>) {
  step(t).detach() // begins
  print("goes on") // then this, and the answer comes later
}
```

So no other code runs between two `await`s. An `await` ends what a test showed of anything that others can change, as a call of an
unknown function does ([narrowing.md §N5.1a](narrowing.md#n5-1a)).

### <a id="e18-4"></a>**E18.4** Nothing out of date

A statement cannot read something that other code may change, then wait, and then use what it read. Other code runs during the
`await`, so the value may be an old one:

```vl
import { Task } from "std:task"

let total = 0

export function add(price: Task<i32>): Task<null> {
  total += await price // refused: other code runs during this `await`, and may change `total`
}
```

Wait on a line before:

```vl
import { Task } from "std:task"

let total = 0

export function add(price: Task<i32>): Task<null> {
  const p = await price
  total += p
}
```

**What others can change:**
- a `let` of the module
- what is in a list, a map or a record that others may have
- a `let` or a parameter of the function itself that a function inside it writes, and one of a function around it that anything
  writes after the function inside is made
- what a call gives, if the function that it runs reads one of these, or if it is not known which function runs.

**What counts as a read:** also the left side of `+=`, and all that leads to the place where something is stored or called
([E10.1](#e10-1)):

```vl
import { Task } from "std:task"

type Team = { names: string[] }

export function add(team: Team, name: Task<string>): Task<null> {
  team.names.push(await name) // refused: other code runs during this `await`, and may change `team.names`
}
```

**What is fine:** a `const`, a parameter and any other `let` of the function itself, as in `names.push(await name)` for a parameter
`names`; a list, a map or a record of the module that nothing writes; the answer of an earlier `await`; and a value that is not used
after the `await`, as in `cache[key] ?? await load(key)`. The elements of `[...xs, await t]` are read when the list is made, after
the `await`.

The rule looks at one statement. Of an `if`, a loop or a `match`, its condition is one, and each statement inside is its own. An
old value that is kept on a line before, as in `const before = total`, is not refused.

> Status: partial: a read of a list that the function made itself or that a call has just made, or of a record of the module that nothing writes, is refused in some
> places where it is fine.

> Why: `total += await price` in two functions at the same time loses one of the two prices. That shows only now and then,
> so no test finds it.

### <a id="e18-5"></a>**E18.5** How waiting ends

`t.cancel()` on the task of a function that waits ends it at its `await`: nothing else in it runs. If it is running, it goes on to
its next `await` or its end. Functions given to `onEnd` run in each case. A function that waits for a task that is cancelled ends
in the same way, since no answer will come. If the answer had come before the cancel, it goes on with that.

**The tasks a function keeps to itself** are cancelled when the function ends, by a `return`, by its last line or by a cancel.
The end of a block or a loop inside it cancels nothing.

```vl
import { Task } from "std:task"

export function either(load: (string) => Task<i32>): Task<i32> {
  const a = load("/a")
  const b = load("/b")
  const x = await a
  if x > 0 { return x } // `b` is cancelled here
  return await b
}
```

A function keeps a task to itself if it got it from a call and then does no more than this:
- hold it in its own variables that no function inside uses
- wait for it, also right where it is made, as in `await load("/a")`
- call `onEnd`, `answer` or `cancel` on it.

**Others may have a task** after anything else, and then it runs on:
- It is in a variable of the module, a field, a list or a map.
- It is returned by a function that waits, or passed to a function. After `log(t)`, others may have `t`.
- A function inside uses it, also one given to its own `onEnd`.
- `onDone` or `detach` was called on it.

With `onDone`, a task goes on behind the end of the function:

```vl
import { Task } from "std:task"

export function f(load: (string) => Task<i32>, first: Task<null>): Task<null> {
  load("/a").onDone((n) => { print(n) }) // runs on
  const b = load("/b") // ends with the function
  b.onEnd(() => { print("b has ended") })
  await first
}
```

So `await shared()` never ends a task that `shared` keeps somewhere.

> Why: A function that returns early would leave work behind that nobody hears of. A task that others wait for is not its
> to end.

### <a id="e18-6"></a>**E18.6** Where `await` is refused

- at the top level of a module ([E18.1](#e18-1))
- in a job of `parallel` and in all that it calls, as a job runs to its end at once
- in a function that calls `bufferRelease`, which would take away what other code made during the `await`.

A function that waits gives a task, so it doesn't fit where a plain result is wanted:

```vl
import { Task } from "std:task"

export function big(xs: i32[], load: (i32) => Task<i32>) {
  return xs.filter((x) => await load(x) > 1) // refused: this function has an `await`
}
```

> Status: partial: a function that waits is accepted if a helper, or a function inside, calls `bufferRelease`.
