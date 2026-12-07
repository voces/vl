# Types

VL is statically and structurally typed. Every value has one type that `vl check`
knows, and there is no `dynamic` type. Annotations are never required where inference
can decide.

> Why: Inference hides types without leaving any open: an unannotated place's type is a hole that
> resolves to a concrete type, and there is no untyped escape hatch.

## <a id="t1"></a>T1. Primitive types

<a id="t1-1"></a>**T1.1** The primitive types are:

| type | values |
| --- | --- |
| `i32` | 32-bit two's-complement integers |
| `i64` | 64-bit two's-complement integers |
| `f32` | IEEE 754 single precision |
| `f64` | IEEE 754 double precision |
| `boolean` | `true`, `false` |
| `string` | immutable text; a string is a value, not a shared reference |
| `void` | the unit type of a function that returns nothing ([T1.4](#t1-4)) |
| `null` | the one absence value (T5) |
| `never` | no values ([T1.5](#t1-5)) |
| `u8`, `i8`, `u16`, `i16` | an 8- or 16-bit integer, unsigned or signed; storage types only ([T1.3](#t1-3)) |
| `v128` | a 128-bit SIMD vector, built through `std:simd` |

> Status: the owner ruled that VL gets the unsigned value types `u32` and `u64` (2026-10-03,
> U1 = A). They are not built:
> `const a: u32 = 3` is refused with "unknown type 'u32'".

> Why: Consumers built unsigned arithmetic by hand, and a type that picks the unsigned operation
> removes that class of bug. Only lossless conversions are implicit and mixed signed and unsigned
> operands are refused, as in Rust, Go and Zig, since `i32` and `u32` have no lossless edge.

<a id="t1-2"></a>**T1.2** Integer arithmetic wraps on overflow. `MIN / -1` and division by zero trap. The
operators are specified in [expressions.md](expressions.md).

> Why: Wrapping matches the wasm instructions VL emits, which have no trapping form, and
> systems-language convention. `MIN / -1` traps because its quotient does not fit the width and
> wasm's signed division has no wrapping form; detecting or clamping overflow is a library helper,
> not a change to the default.

<a id="t1-3"></a>**T1.3** `u8`, `i8`, `u16` and `i16` are storage types. Each may be a list element (`u8[]`)
or a field of a `flat` record. None may be the type of a local, parameter, return, ordinary field,
map value or generic argument; those are values, and an element read as a value is `i32`. A
literal stored to one must be in its range (`0..255`, `-128..127`, `0..65535`, `-32768..32767`). A
computed value stores its low 8 or 16 bits, read back zero-extended for `u8` and `u16` and
sign-extended for `i8` and `i16`. It exists so a list or flat record of small integers takes one
or two bytes per element.

```vl
const bs: u8[] = [255]
print(bs[0] + 1) // prints 256
```

```vl
let b: u8 = 1 // refused: `u8` is a storage type, not a value type
```

```vl
function put(bs: u8[], v: i32) { bs[0] = v }
const bs: u8[] = [0]
put(bs, 300)
print(bs[0]) // prints 44
```

```vl
function put(a: i8[], b: u16[], v: i32) {
  a[0] = v
  b[0] = v
}
const a: i8[] = [0]
const b: u16[] = [0]
put(a, b, 70200)
print(a[0]) // prints 56
print(b[0]) // prints 4664
```

> Why: A literal the compiler can see is out of a storage type's range is a mistake it can name,
> so it is refused; a computed value keeps its low bits at the store, since a run-time range check
> on every store is not payable. A sub-word width means the same wherever it appears, so a `flat`
> field and a list element of one width store and read back the same value.

<a id="t1-4"></a>**T1.4** `void` is a unit type, not `null`. A void call is a statement. Its result cannot
be bound. A function value returning any type is assignable where a function returning
`void` is expected. A type parameter may be instantiated at `void`. `void` is not storable:
there is no `void[]`, no `void | T`, no `void` field and no `void` map value.

```vl
function call<T>(f: () => T): T { return f() }
call(() => print(5)) // prints 5
```

```vl
function f() {}
const v = f() // refused: `f(…)` returns no value (`void`), so it cannot initialize `v`
```

> Why: `void` is a unit type rather than a missing type, so a type parameter can be `void` and
> moving an inline lambda into a named function never breaks a call. It is not `null`,
> because `T | null` is the absence idiom, and it has no storage, so it is never a field, element or union
> member.

<a id="t1-5"></a>**T1.5** `never` has no values. It may be written only as a result: a function's or an
`extern function`'s declared return type, or the result of a function type
(`(string) => never`). A `never` function must end every path in another never-returning call,
such as `panic(msg)` ([statements.md §S8.2](statements.md#s8-2)), or in a `while true` that no `break` leaves. A call to one ends the path it is on, so a branch that calls it does not
contribute to the type of an `if` or `match`.

```vl
import { panic } from "std:panic"

function fail(msg: string): never { panic(msg) }
function f(c: boolean): i32 { return if c { 1 } else { fail("no") } }
print(f(true)) // prints 1
```

```vl
function f(x: never) {} // refused: `never` has no values, so it is legal only as a function's declared return type
```

> Why: `never` is written only as a declared result and never inferred, so a function's return
> type, which is API surface, does not change because its body happens to trap today. A
> never-returning call ends its path for narrowing, definite assignment, reachability and lowering
> alike, because all of them read one path-ending rule.

A list whose element type is `never` holds no value, so it is empty. A read of its element is
the out-of-range trap of [T6.1](#t6-1), at whatever type the read is delivered to.

```vl
function first<T>(xs: T[]): T { return xs[0] }
const e = []
const v: i32 = first(e) // traps
print(v)
```

> Why: `T = never` is a correct binding for a list nothing writes, so the read checks and must
> build. The trap is the one any read past a list's end already gives, so it needs no new contract.

<a id="t1-6"></a>**T1.6** `boolean` is not a number. No operator converts it implicitly. `b as i32` gives
`0` or `1`.

```vl
const b = true
print((b as i32) + 1) // prints 2
```

```vl
const b = true
print(b + 1) // refused: operator '+' is not defined for boolean and i32
```

> Why: A boolean that silently becomes a count is the confusion a type exists to catch, so no
> position converts one implicitly. `as` gives 1 or 0 at every numeric target, and a number has no
> `as` to `boolean`, because which numbers are true has more than one answer.

<a id="t1-7"></a>**T1.7** A `string` is UTF-8 text whose bytes a program cannot change: an index assignment is
refused. `s.length` is its length in bytes, `s[i]` is the byte at index `i` as an `i32` (out of
range, it traps),
`s.slice(a, b)` is the substring of bytes `a` up to `b`, and `s.bytes()` is a fresh `u8[]` of its
bytes. `s.cpLen()` is its length in code points; `std:str`'s `codePoints` lists them.

```vl
const s = "héllo"
print(s.length) // prints 6
print(s[1]) // prints 195
print(s.slice(0, 1)) // prints h
print(s.cpLen()) // prints 5
```

```vl
let s = "abc"
s[0] = 65 // refused: index assignment on a string: strings are immutable
```

```vl
const s = "abc"
print(s[5]) // traps
```

Cost: `s.slice(a, b)` shares the string's bytes and copies none; `s.bytes()` copies them.

> Why: Strings are byte-indexed because programs read strings sequentially or relative to their
> length, almost never by character position; code-point indexing would cost an ASCII fast path
> and make an indexed loop over non-ASCII text quadratic.

## <a id="t2"></a>T2. Literals and inference

<a id="t2-1"></a>**T2.1** An integer literal with no context is `i32`. A decimal literal outside the `i32`
range and inside `i64` is `i64`. A literal outside `i64` is refused.

```vl
let a = 0
let big = 3000000000
print(big) // prints 3000000000
```

```vl
print(9223372036854775808) // refused: integer literal … overflows i64
```

> Why: An unannotated numeric literal has its base type, not its literal type, so a numeric
> literal type comes only from an annotation such as `let x: 0 | 1`, or from `typeof` of an exact
> constant ([T11.2](#t11-2)). A string literal is the other way round ([T2.7](#t2-7)).

<a id="t2-2"></a>**T2.2** A literal with a fraction or an exponent is `f64` with no context. It is admitted
in an `f32` context when `f32` holds the nearest representable value. An integer literal is
admitted in a float context only when the float holds it exactly.

```vl
const x: f32 = 0.1
print(x) // prints 0.1
```

```vl
const x: f32 = 16777217 // refused: `x`: expected f32, got 16777217 — constant 16777217 is not exact at f32 — write it as a float literal to round it
```

A float literal at `f32`, written or adopted (`[0.1, x]` with `x: f32`), rounds once to the
nearest `f32` to its decimal value, never through `f64`.

```vl
const x: f32 = 1.000000178813934326171874999
print(x as f64) // prints 1.0000001192092896
```

> Why: A float literal at `f32` is the nearest `f32` to its decimal value, since requiring
> exactness would refuse `0.1`. An integer literal states an exact value, so one `f32` cannot hold
> is refused rather than silently rounded. Either way the escape is one token: a `.0` or `as f32`.

<a id="t2-3"></a>**T2.3** A hex, binary or octal literal is a bit pattern. In an `i32` context, a pattern
of 32 bits or fewer is the `i32` with those bits. In an `i64` context it is the
zero-extended value. A wider pattern is `i64`. A radix literal in a float context is the
value its digits spell. At a float destination or beside a float the float must hold that
value exactly, as it must a decimal integer literal; only `as f32` / `as f64` rounds it. A
radix constant tree read at an `f64` computes at 64 bits, with integer division, and then
converts.

```vl
print(0xFFFFFFFF) // prints -1
const m: i64 = 0xFFFFFFFF
print(m) // prints 4294967295
print(0x1_0000_0000) // prints 4294967296
print(0xFF as f32) // prints 255
print(1.5 + 0xFFFFFFFF) // prints 4294967296.5
print(0xFFFFFFFF as f32) // prints 4294967300
const y: f64 = 0xFFFFFFFF / 2
print(y) // prints 2147483647
```

```vl
const b: f32 = 0xFFFFFFFF // refused: constant 4294967295 is not exact at f32
```

```vl
const k: i32 = 3000000000 // refused: constant 3000000000 overflows i32 — write 0xb2d05e00 for its bit pattern
```

> Why: A radix literal is where a programmer writes bits, so it is read as a pattern at its
> destination's width, as in Java, and `const k: i32 = 0xb81a1aaa` needs no cast; a decimal
> literal states a value and must fit the range. Hex is used for integer bits, not float
> arithmetic, so a float context reads the value its digits spell, as C, Go and JavaScript do.

> Status: where the float does not hold the digits' value exactly, the compiler reads the
> pattern at `as f32` and `as f64` (`0xFFFFFFFF as f32` prints -1). The acceptance grid is
> `scripts/oracle/radix-float-grid.ts`.

<a id="t2-4"></a>**T2.4** An unannotated `const` whose initialiser is a literal, or arithmetic over
literals and such `const`s, is an exact constant with no single type. Every read of it is
that value written in place, and takes the type its context asks for, or otherwise the
default of [T2.1](#t2-1) or [T2.2](#t2-2). A use whose type cannot hold the exact value is refused. A constant
keeps the kind of its spelling: one spelled as a float, or built by arithmetic with one, never
reaches an integer type implicitly, even when its value is whole. Write the integer, or convert
with `as`. The operators that build a constant are in [expressions.md](expressions.md) [§E9](expressions.md#e9).
For `typeof` of an exact constant, see [T11.2](#t11-2).

```vl
const n = 1000
const k: i32 = n
print(k) // prints 1000
```

```vl
const c = 1e3
const k: i32 = c // refused: constant 1000.0 is a float, so i32 cannot hold it
```

```vl
const d: i32 = 1e3 * 1 // refused: is a float, so i32 cannot hold it
```

```vl
const c = 2.5
const k: i32 = c // refused: constant 2.5 is a float, so i32 cannot hold it
```

> Why: A constant is its literal written in place at every read, so it takes whatever type the use
> asks for. Its kind still comes from its spelling, as a binding's does ([T2.5](#t2-5)), so one
> rule covers both with no exception that depends on the value, as in Rust.

<a id="t2-5"></a>**T2.5** A `let` bound to a literal takes the type of its deliveries and stores: a typed
parameter, binding, field, element or return it is passed to, and every `x = e` or
`x += e`. Operands do not retype it. The literal's spelling fixes its kind (integer or
float) and its uses choose only its width: a use or a store widens it within its kind
(`i32` to `i64`, `f32` to `f64`), and a binding never changes kind. A cross-kind use converts
at that use and leaves the binding's type alone. A store of the other kind is refused.

```vl
let n = 1
function g(x: f64): f64 { return x / 2 }
print(g(n)) // prints 0.5
```

```vl
let n = 1
n = 2.5 // refused: `n`: expected i32, got 2.5 — … — `n` is an integer (from `1`); write `let n = 1.0` to make it a float
```

In a generic body too, a call's pin may widen such a binding within its kind but not change it.

```vl
function sum(xs) {
  let t = 0
  for x in xs { t = t + x }
  return t
}
print(sum([1, 2])) // prints 3
print(sum([1.5, 2.5])) // refused: an integer-spelled binding cannot take f64 — `t` is an integer (from `0`)
```

> Why: Only deliveries and stores choose a literal binding's type, never operands, because an
> operand retyping its binding gives surprises such as `b / 3` turning into float division. Kind
> comes from the spelling and width from the uses, one rule everywhere, so a binding's kind never
> depends on a later store or on a generic caller's pin.

<a id="t2-6"></a>**T2.6** No implicit conversion loses information. Three numeric conversions happen
implicitly, at every delivery and in mixed arithmetic: `i32` to `i64`, `i32` to `f64`, and
`f32` to `f64`. Every other numeric conversion is written with `as` ([expressions.md §E8](expressions.md#e8)).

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

```vl
const a: i64 = 5
const b: f64 = a // refused: `b`: expected f64, got i64 — the conversion is lossy
```

<a id="t2-7"></a>**T2.7** **[planned]** Inference never widens a string literal to `string`. A string
literal keeps its literal type at every inferred position: an unannotated binding, an
unannotated return, the arms of a join ([T3.6](#t3-6), [expressions.md §E13.2](expressions.md#e13-2)), and the
elements of a list or record literal. A destination or a delivery decides: an annotation, a
typed parameter, field or element, or a store into a typed place. An unannotated binding
initialised by a string literal is typed as [statements.md §S2.2](statements.md#s2-2)'s given-type bindings are: the
narrowest type every write fits and every delivery accepts, so `let s = "a"; s = "b"` is
`"a" | "b"`. A literal type, though not a container of one, is delivered to `string` wherever
one is asked for ([T3.2](#t3-2)); a list or record literal returned unannotated keeps its literal
element and field types, so delivering it to `string[]` or to a written `{ kind: string }` is
refused ([T6.2](#t6-2), [T4.5](#t4-5)) unless the return says `: string[]` or the record's type. Writing
`: string` keeps a binding or a signature at `string`. So [T3.7](#t3-7)'s refusal of a compare with
a literal the type cannot hold reaches every inferred string literal, not only a `const`. A
string literal type has `string`'s representation: inferring one creates no instance or layout of
its own. The door is one-way: widening again would refuse `const r: "m" | "n" = k()` below.

```vl
// diverges: D18711
function k() { return "m" }
const r: "m" | "n" = k()
print(r) // prints m
```

```vl
// diverges: D18711
function mode() { return "debug" }
if mode() == "relaese" { print(1) } // refused: cannot compare "debug" with "relaese"
```

```vl
function mode(): string { return "debug" }
if mode() == "release" { print(1) } else { print(2) } // prints 2
```

> Why: A literal widened to `string` accepts any string, so a typo that the literal type would
> refuse goes through; a program's hard-coded strings lose little by keeping their literal types,
> since a literal (not inside a container) is delivered to `string` wherever one is asked for, and a signature that must
> stay `string` says so with `: string`. TypeScript and Flow widen at a `let`, a single-literal
> return and inside containers; VL keeps the literal and lets the destination decide.

> Status: a `const` bound to a string literal keeps it, and a `let` adopts its first delivery and
> widens on a store. A binding of a join (`??`, `if`), an unannotated return, and a join with a
> literal outside its union widen to `string` (D18711). Building this refuses programs accepted
> today: a returned literal compared with one it cannot equal, and an unannotated returned list
> or record of literals delivered to `string[]` or a `string` field; each takes a `string`
> annotation (`: string`, `: string[]` or the record's type). An explicit literal type argument
> mints its own instance today (`id<"a">`), and whether a type argument inferred from a literal
> keeps it is not yet ruled. The change depends on place-solve ([statements.md §S2.2](statements.md#s2-2)).

<a id="t2-8"></a>**T2.8** **[planned]** An inferred union of string literal types has at most a fixed
number of members. One that would have more is refused, and the refusal offers two fixes, spell
the union as a `type` or annotate `string`, and a third if a marker passes the cap. No
reference language caps an inferred literal union; OCaml's open tag unions have none. Raising
the cap later is a relaxation, and lowering it is not.

Open question: the cap, and whether a marker passes it and its spelling
([OPEN-QUESTIONS.md Q24](OPEN-QUESTIONS.md#q24)).

> Why: An inferred union grows with every literal a program writes to a place, and past a point
> it is neither readable in a message nor what the author meant; the cap turns that point into
> a decision.

> Status: no cap exists; an inferred position widens to `string` first (D18711).

## <a id="t3"></a>T3. Unions and literal types

<a id="t3-1"></a>**T3.1** `A | B` is the type of a value that is an `A` or a `B`. A union is a set. Member
order does not matter, a repeated member counts once, and a member contained in another
member is absorbed by it.

```vl
type R = { a: i32 }
const x: R | i32 = 3
const y: i32 | R = x
print(y is i32) // prints true
```

> Why: A union is a set of values, so an arm that adds no value adds no arm. Keeping a subsumed
> literal arm distinguishable would give a value an identity by the arm it flowed through and make
> `is` disagree with `==`; refusing the spelling would fail at instantiations such as `T | "err"`
> at `T = string` that the author never wrote.

A value that fits more than one member of a union lands in the member its own type selects:
its own type, else its nearest lossless widening ([T2.6](#t2-6)), `i64` before `f64`. A list
lands where its element would, and a function that fits several function members only through
its `?` tail lands in the member of its full arity ([T8.3](#t8-3)). A value whose type selects
none is refused: an empty list literal
delivered to a union with more than one list member, at any delivery (a binding, a return, an
argument, a store, a field, an element), and a function with an un-annotated parameter that fits
more than one function member ([T8.3](#t8-3)). A union with one list member takes an empty list,
and so does a join whose other arm fixes the element. The door is one-way: another choice would
change what `v is i64` prints below.

```vl
const x: i32 = 3
const v: i64 | f64 = x
print(v is i64) // prints true
```

```vl
const v: i32[] | string = []
print(v is i32[]) // prints true
```

```vl
const v: i32[] | string[] = [] // refused: an empty list delivered to `i32[] | string[]` has no type, since the union has more than one list member
```

> Why: A union is a set, so its declaration order may not pick a member; the value's own type
> does, by the widening it would take anyway, and a value whose type names no member is refused.
> A list and its elements always agree on the member.

<a id="t3-2"></a>**T3.2** A string literal, an integer literal (a negated one included), `true` and `false`
are also types, each with the one value it spells. A union of literal types is VL's enumeration. There is no separate `enum`.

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

A `true`/`false` field discriminates a union of records, as a literal field does
([narrowing.md §N2.4](narrowing.md#n2-4)), and `match` takes `true` and `false` as patterns, exhaustive over
`boolean` ([statements.md §S7.2](statements.md#s7-2)). Outside a literal-type context `true` and `false` keep type
`boolean`, so no program that compiles today changes meaning; once used, the rule is one-way.

> Status: not built. `true`, `false` and a negated integer literal are parse errors as types
> (D18502), queued behind the generalisation work.

```vl
// diverges: D18502
type Sign = -1 | 0 | 1
type Ok = { ok: true, v: i32 }
type Err = { ok: false, e: string }
function f(r: Ok | Err): i32 { return if r.ok { r.v } else { -1 } }
const s: Sign = -1
print(s) // prints -1
print(f({ ok: true, v: 3 })) // prints 3
```

> Why: `{ ok: true, … } | { ok: false, … }` is the common shape of a result record and needs a
> boolean literal discriminant, and a negative literal is already one constant everywhere else.

<a id="t3-3"></a>**T3.3** A float literal is not a type. An integer literal type does not admit a float.

```vl
type X = 1.5 // refused: a float literal cannot be a type
```

> Why: A literal type is a set whose membership is decided by equality, and float equality is not
> an equivalence on spellings: `-0.0 == 0.0`, NaN equals nothing, and `1e0` and `1.0` are one
> value. No `is` or `==` could test such a set honestly, which is also why Python's `Literal`
> excludes floats.

`x is 2` is a type test first. When `x`'s type has an integer member (an integer type or an
integer literal), it holds only for a value of an integer member equal to 2. When `x`'s type has
no integer member, it compares by value, the literal converted to `x`'s float type as `==` does,
and `x` keeps its type.

```vl
const x: f64 = 2.0
print(x is 2) // prints true
const y: i32 | f64 = 2.0
print(y is 2) // prints false
const z: f64 = -0.0
print(z is 0) // prints true
```

> Why: A pattern that matched a float and narrowed it to an integer member would be unsound. The
> pattern selects the member of its own kind when one exists, which is the one reading consistent
> with distinct integer and float members.

<a id="t3-4"></a>**T3.4** `x is T` is true when the value of `x` fits `T`. It tests the value, not the
declaration the value was built from. When `T` is a literal type, `is` is a value test, and
over a type with integer and float members a numeric literal selects the member of its own kind
first ([T3.3](#t3-3)). `==` compares by value per member pair instead
([expressions.md §E3.1](expressions.md#e3-1)) and narrows nothing over such a union, so the two
can differ: a float holding `2.0` is `== 2` but not `is 2`.

```vl
const y: i32 | f64 = 2.0
print(y == 2) // prints true
print(y is 2) // prints false
```
After a true test, `x` has the narrowed type ([narrowing.md](narrowing.md)). `x !is T` is the negation.

```vl
function f(x: i32 | string): i32 {
  if x is i32 { return x + 1 }
  return x.length
}
print(f(1)) // prints 2
print(f("ab")) // prints 2
```

> Why: Records are structural, so `is` tests whether the value fits `T`, field by field, and never
> asks which declaration the value was built under; that would be nominal typing by the back door.
> For the same reason record arms that share a field name still form a legal union, and a tag test
> may serve only as a fast path where it gives the structural answer.

`x is A` holds of any record value assignable to `A`, extra fields included. Narrowing
removes every arm assignable to `A`, so a union of `{ x }` and `{ x, y }` is told apart by testing
the record with more fields first. An arm an earlier test already covers is never reached, and draws
the `dead-test` warning ([diagnostics.md §D3.1](diagnostics.md#d3-1)). It exists so that every value
entering a union answers at least one test. The door is one-way: reversing it would change what
`g(a1)` returns.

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

> Why: with exact field sets, a `{ x, z }` delivered to `A` would fit no arm of `A | B`, and the
> fall-through would read a field the value lacks.

> Status: `is` reads the arm a value is stored at, so a record that fits `B` but is held at a
> narrower record `A` answers `false`: `const a1: A = b; print(a1 is B)` prints `false` (D18663).

<a id="t3-5"></a>**T3.5** `A & B` is the type of a value that is both. `!T` is a negation type and may be
written only as the right-hand side of `!is`, or inside an intersection that narrows a
literal union. A negation type in any other annotation is refused.

```vl
type Small = (0 | 1 | 2) & !2
const s: Small = 1
print(s) // prints 1
```

```vl
type N = !string // refused: `!string` is a NEGATION, which says what a value is not
```

> Why: VL negates with one token everywhere: values (`!b`), types (`!A`) and type tests
> (`x !is T`, after Kotlin). A negation constrains a type and has no run-time shape, so it is legal only
> where it is subtracted from a known set; a slot holding many values would need a box with every
> other representation as an arm.

<a id="t3-6"></a>**T3.6** Two numeric values of different types that meet at a join (`if` arms,
`match` arms, `??`, list literal elements, `break` values
([statements.md §S6.4](statements.md#s6-4)), the returns of a function with no written return type)
have the union of their types. A numeric literal joined with a typed numeric value adopts that
value's type when it fits: an integer literal when the type holds it exactly, a float literal at
`f64`, and at `f32` when `f32` holds its nearest value ([T2.2](#t2-2)), rounding as
`let x: f32 = 0.1` does. A literal that does not fit keeps its default type ([T2.1](#t2-1),
[T2.2](#t2-2)), and the join widens to that type where [T2.6](#t2-6) converts the typed value's type
to it: `i32` beside `2.5` is `f64`, and beside `3000000000` is `i64`. Where no such conversion
exists, the two types are members of the join: `i64` beside `2.5` is `i64 | f64`. At a destination
each arm is delivered to it ([expressions.md §E13.2](expressions.md#e13-2)), so these join types
apply where there is none. The door is one-way: a member join would change what `k` below prints.
The rule is the same in every join form. A numeric union is delivered to one numeric type only when
the conversion is exact for every member. Arithmetic on a numeric union is specified in
[expressions.md](expressions.md).

> Status: an `f32` beside a float literal `f32` cannot hold keeps `f32` as a member:
> `if c { x } else { 1e40 }` with `x: f32` is `f32 | f64`, not `f64` (D18742).

```vl
function f(c: boolean, x: f32): f32 {
  const v = if c { 5 } else { x } // f32: 5 fits f32 exactly
  return v
}
print(f(true, 1.5)) // prints 5
```

```vl
function g(x: f32): f32 {
  const v = [0.1, x] // f32[]: 0.1 adopts f32, rounding once to the nearest f32
  return v[1]
}
print(g(2.5)) // prints 2.5
```

```vl
function h(c: boolean, x: f32) {
  const v = if c { 9000000000 } else { x } // i64 | f32: f32 does not hold 9000000000 exactly
  print(v)
}
h(true, 1.5) // prints 9000000000
```

```vl
function k(c: boolean, x: i32) {
  const v = if c { x } else { 2.5 } // f64: 2.5 does not fit i32, and i32 converts to f64
  print(v is f64)
}
k(true, 3) // prints true
```

```vl
function f(c: boolean, a: i32, b: f64): f64 {
  const v = if c { a } else { b }
  return v + 1
}
print(f(true, 1, 2.5)) // prints 2
print(f(false, 1, 2.5)) // prints 3.5
```

```vl
function f(c: boolean, a: i64, b: f64): f64 {
  const v = if c { a } else { b }
  return v // refused: return: expected f64, got i64 | f64 — a member does not convert to f64 exactly; write `x as f64`
}
```

> Why: No annotation should be required, and two typed values keep apart because each carries a type
> an annotation chose; a literal that does not fit chose only its kind, so the join meets it where
> [expressions.md §E2.2](expressions.md#e2-2) meets two operands, and `x ?? 0.5` divides as
> `x + 0.5` does. Operators compute at each member's own type, as Julia dispatches, so `i64 | f64`
> stays exact and `is` still answers after arithmetic. Every join form follows one rule, so
> rewriting `??` or a list literal as the `if` it spells never changes what a program prints.
> Prior art: a literal adopting the other value's type is Go's untyped constants (with the same
> representability test, though Go refuses a misfit) and Swift's literal typing; Rust adopts a float
> literal but not an integer one. Widening two typed numbers at a join is Java's and C#'s numeric
> promotion without its lossy pairs (`long` with `double`); Go, Swift, Rust and Kotlin refuse the mix.
> A union where no exact conversion exists has no direct precedent; Julia comes nearest, since its
> branches keep their own types and arithmetic dispatches on the member.

> The acceptance grid is `scripts/oracle/join-grid.ts` (4 literals × 4 types × 4 join forms).

<a id="t3-7"></a>**T3.7** A literal type, and a literal union of one base, admits exactly its base's
operators, and the result has the base type. The exception is `==` and `!=` against a literal
the type cannot hold, which is refused, since the answer is known: the two types do not overlap
([expressions.md §E3.1](expressions.md#e3-1)).

```vl
type K = "a" | "b"
const k: K = "a"
print(k + "x") // prints ax
type N = 1 | 2
const n: N = 2
print(n * 3) // prints 6
```

```vl
type K = "a" | "b"
const k: K = "a"
print(k == "z") // refused: cannot compare K with "z" — not a member of the union
```

> Why: A literal type's values are known, so a compare against a literal it cannot hold has a
> known answer and is almost always a typo or a stale branch; TypeScript refuses it for the same
> reason.

## <a id="t4"></a>T4. Records

<a id="t4-1"></a>**T4.1** `{ f: T, g: U }` is a record type. Records are structural: two record types with
the same field names and field types are the same type, whatever they are called and in
whatever order the fields are written. `A | B` of two same-shape records is `A`. A flat record
type is the exception: it is identified by its declaration ([T4.8](#t4-8)), so this rule and the
`A | B` collapse do not join it with another type.

```vl
type A = { x: i32, y: i32 }
type B = { y: i32, x: i32 }
const a: A = { x: 1, y: 2 }
const b: B = a
print(b.x) // prints 1
```

> Why: A union member is a type, not a name, so two records of one shape are one type, and a
> shared literal field already tells apart the members a program needs to distinguish. A flat
> type's layout is part of its meaning, so it alone is identified by its declaration.

A union written with two members of one type warns, and so does an `is` or `match` arm naming a
member the test cannot tell from another.

```vl
type NotFound = { msg: string }
type Denied = { msg: string }
type E = NotFound | Denied // warns: `Denied` is the same type as `NotFound` ({msg: string}); this union has one member
```

```vl
type NotFound = { msg: string }
type Denied = { msg: string }
function f(e: NotFound | Denied): i32 {
  if e is NotFound {
    return 1 // warns: `is NotFound` also matches `Denied`
  }
  return 0
}
print(f({ msg: "x" })) // prints 1
```

> Why: The warning takes the place of nominal union members: it names the case where a reader
> expects two members and the type has one, and a discriminant field is the fix.

<a id="t4-2"></a>**T4.2** A record is a shared reference. Binding or passing it does not copy it, and a
write through one name is seen through every other.

```vl
type P = { x: i32 }
const a: P = { x: 1 }
const b = a
b.x = 5
print(a.x) // prints 5
```

<a id="t4-3"></a>**T4.3** `==` on records compares field values, recursively. Reference identity is a
separate operator ([expressions.md](expressions.md)). A record read at a narrower record type
([T4.6](#t4-6)) is compared as the record underneath: two records are equal only when they have
the same field names and every field is equal, whatever type either is read at. A field the read
type hides compares as [E3.1](expressions.md#e3-1) says; a hidden pair that
[E3.1](expressions.md#e3-1) would refuse, or whose types share no value, makes the two records
unequal.

```vl
type P = { x: i32 }
const a: P = { x: 1 }
const b: P = { x: 1 }
print(a == b) // prints true
```

```vl
type P = { x: i32 }
type W = { x: i32, z: i32 }
const w: W = { x: 7, z: 9 }
const p: P = w
const q: P = { x: 7 }
print(p == q) // prints false
```

Two flat twins ([T4.8](#t4-8)) read at one narrower type, and two records whose hidden fields
differ only in a number's width, are equal, as they are at their own types:

```vl
flat type F = { x: i32, y: i32 }
flat type G = { x: i32, y: i32 }
type P = { x: i32 }
const f: F = { x: 1, y: 2 }
const g: G = { x: 1, y: 2 }
const p: P = f
const q: P = g
print(p == q) // prints true
```

```vl
type P = { x: i32 }
type A = { x: i32, z: i32 }
type B = { x: i32, z: i64 }
const a: A = { x: 7, z: 9 }
const b: B = { x: 7, z: 9 }
const p: P = a
const q: P = b
print(p == q) // prints true
```

A hidden pair that [E3.1](expressions.md#e3-1) would refuse makes the records unequal:

```vl
type B = { x: i32, z: f32 }
type A = { x: i32, z: i32 }
type P = { x: i32 }
const a: A = { x: 7, z: 9 }
const b: B = { x: 7, z: 9.0 }
const p: P = a
const q: P = b
print(p == q) // prints false
```

> Why: `==` compares values, as it does for numbers and strings; reference identity is a different
> question with its own operator. Comparing only the narrower type's fields would make `==` depend
> on the type a value is read at, which a delivery that drops fields hides. Go and Kotlin compare an
> interface value or a data class by its runtime type and then its fields; VL, being structural
> ([T4.1](#t4-1)), compares the field names and then the field values, so two records that are
> equal at their own types are equal at a narrower one. Comparing the record underneath fixes a
> meaning: it is one-way; reversing it would make `p == q` above print `true`. The declared type
> of the record underneath does not enter: an `i32` 5 equals an `f64` 5, so records holding those
> values are equal too, and the flat twins and the width pair above are equal at a narrower type
> as they are at their own.

Cost: `==` at a narrower record type compares every field of the record underneath, so its cost
is that record's, not the read type's. No scaling-shape case holds it yet.

<a id="t4-4"></a>**T4.4** An object literal must give every field whose type does not admit `null`. A field
whose type admits `null` may be left out and reads `null`. A key may appear only once.

```vl
type O = { a: i32 | null, b: string | null }
const o: O = {}
print(o.a == null) // prints true
```

```vl
type O = { a: i32, b: string | null }
const o: O = {} // refused: `{}` leaves out `a`, a required field of O
```

```vl
const o = { a: 1, a: 2 } // refused: key `a` is given twice in this object literal
```

> Why: `{}` is the limit case of the omission rule: refusing it would single out the one literal
> that leaves out every field while one leaving out all but one is legal. A key given twice would
> let one value silently discard the other.

<a id="t4-5"></a>**T4.5** A FRESH record, meaning an object literal at the delivery or a binding that holds
only one, may be delivered to a record type whose fields are wider (an `i32` field into an
`f64` field, a `T` field into `T | null`). It adopts the destination type. An existing
record is not widened this way, because the destination could then write a value the
source's type forbids.

```vl
type W = { x: f64 }
const lit = { x: 1 }
const w: W = lit
w.x = 0.5
print(w.x) // prints 0.5
```

```vl
type N = { x: i32 }
type W = { x: f64 }
const n: N = { x: 1 }
const w: W = n // refused: N is not W: they store field `x` differently (`i32` into `f64`), and a record is shared, not copied, so only a fresh record widens
```

Where the two records store every field alike (a literal type into its base, a list into its
`readonly` view), an existing record may be delivered, and is shared, provided nothing it reaches
writes a field whose type the destination widens. Such a write is refused at the delivery, naming
the write.

```vl
type L = { k: 1 | 2 }
type B = { k: i32 }
function show(b: B): i32 { return b.k }
const l: L = { k: 2 }
print(show(l)) // prints 2
```

```vl
type L = { k: 1 | 2 }
type B = { k: i32 }
function bump(b: B) { b.k = 7 }
const l: L = { k: 2 }
bump(l) // refused: a L cannot be delivered as B here: the assignment on line 3 writes a widened field
```

A read-only field ([T4.9](#t4-9)) states this promise in the type. The tier permits, so it is one-way:
reversing it would break every shared same-storage delivery, such as `show(l)` above.

> Why: Records alias as lists do: the callee receives the caller's record, so a store of a wider
> value through the wider type would break the source's own type. A record has no converting copy
> to fall back on, so a delivery is legal only where nothing it reaches writes a widened field,
> and a handle the check cannot follow is refused.

> Status: an existing record with more fields than the destination is accepted, and takes its own
> type, so `w.x` below is the `i32` `1` (D18498).

```vl
// diverges: D18498
type B = { x: i32, y: i32 }
type W = { x: f64 }
const b: B = { x: 1, y: 2 }
const w: W = b // refused: B is not W
```

> Why: Copying the record at the delivery would silently change aliasing, so only a record nothing
> else holds may widen, and a binding that holds one takes the destination type at every read, as
> its annotated twin does. The test is whether the two records store a field differently, not
> whether their types differ, so same-storage deliveries stay shared.

<a id="t4-6"></a>**T4.6** A record with more fields may be delivered where a record with a subset of its
fields is expected (width subtyping). The value keeps its extra fields. They are not readable
through the narrower type, though `==` compares them ([T4.3](#t4-3)).

```vl
type Animal = { name: string }
type Cat = { name: string, z: i32 }
const c: Cat = { name: "tom", z: 1 }
const a: Animal = c
print(a.name) // prints tom
```

The narrower binding is the record itself, at the record's own type: no copy is made, and a
declared record parameter is instantiated per concrete record. A slot given records of two
layouts holds both: it becomes a view, with no spelling, and `is` may narrow it back to its
concrete record.

Cost: one instance of a function per concrete record type delivered to its record parameter.

> Status: only option A is built: a slot given records of two layouts is refused with "an
> existing record keeps its own record layout where it is delivered (no copy is made), and `j` is
> given records of two layouts" (D18544).

```vl
// diverges: D18544
type K = { b: i32 }
type W = { a: i32, b: i32 }
const w: W = { a: 1, b: 2 }
let j: K = { b: 0 }
j = w
print(j.b) // prints 2
```

> Why: Specialising per concrete record keeps every write through the narrower name on the one
> record, which a copy would split, at any depth. Only a storage that actually receives two
> layouts becomes a view, so programs that never mix layouts pay nothing.

> Status: a top-level binding that narrows a record inside a nullable passes `vl check` and
> fails to build (D18497).

```vl
// diverges: D18497
type A = { x: i32 }
type B = { x: i32, y: i32 }
const b: B = { x: 1, y: 2 }
const n: B | null = b
const m: A | null = n
print(m?.x ?? 0) // prints 1
```

<a id="t4-7"></a>**T4.7** A record type may be recursive through a nullable field, a list or a union.

```vl
type Tree = { v: i32, left: Tree | null, right: Tree | null }
const t: Tree = { v: 1, left: { v: 2, left: null, right: null }, right: null }
print(t.left?.v ?? 0) // prints 2
```

<a id="t4-8"></a>**T4.8** `flat type P = { … }` declares a flat record: a record with a declared byte layout.
It is for data whose bytes must match a format outside the program (a file or wire format, a
buffer shared with the host, another runtime's structs), or to keep many records in one byte
buffer ([std.md §STD3.3](std.md#std3-3)), addressed by `P.size` and `P.f` offsets, with no
per-record allocation.

Each field's offset is the sum of the declared widths before it, in declaration order. No byte is
inserted, so there is no padding or alignment. The size is the total, and a nested flat field is
inlined at its own size; as a value, that field holds a shared record ([T4.2](#t4-2)). `P.size` is the
size in bytes and `P.f` is field `f`'s offset, both `i32`.

```vl
flat type TValue = { value: i64, tt: i32, pad: i32 }
flat type Odd = { a: i32, b: i64, c: u8 }
print(TValue.size) // prints 16
print(TValue.tt) // prints 8
print(Odd.b) // prints 4
print(Odd.size) // prints 13
```

A buffer row is read and written field by field at those offsets. No operation moves a whole flat
record into or out of a buffer.

```vl
import { Buffer, loadI32, storeI32 } from "std:buffer"

flat type TValue = { value: i64, tt: i32, pad: i32 }
const rows = Buffer(100 * TValue.size)
storeI32(rows, 3 * TValue.size + TValue.tt, 7)
print(loadI32(rows, 56)) // prints 7
```

A field is `i32`, `i64`, `f32`, `f64`, a storage width (`u8`, `i8`, `u16`, `i16`, [T1.3](#t1-3)), a
newtype over `i32`, `i64`, `f32` or `f64`, or another flat type. A `boolean`, a reference, a type parameter and a
field named `size` are refused. A flat type may be declared wherever a `type` may.

```vl
flat type B = { ok: boolean } // refused: field 'ok' cannot be in a `flat` type: `boolean` has no declared byte width
```

A flat type is its own type, identified by its declaration, so a value's layout is always the one
its declaration names, never one the compiler picks between equal types. A record of any other
type, flat or not, is not delivered to it, even one with the same fields in the same order; an
object literal, or a binding that holds only one ([T4.5](#t4-5)), builds one. A flat record may itself be
delivered to a plain record type as any record is ([T4.6](#t4-6)). An alias of a flat type ([T10.1](#t10-1))
is the same type and has its layout constants. Its values are records, shared as any record is.

```vl
flat type P = { x: i32, y: i32 }
const p: P = { x: 1, y: 2 }
function first(v: P): i32 { return v.x }
print(first(p)) // prints 1
print(P.y) // prints 4
```

> Status: two flat types that differ only in field order are merged into one type, so a twin is
> delivered and a generic `T.x` through a join reads one layout for both; an alias of a flat type
> has no layout constants (D18510).

```vl
// diverges: D18510
flat type P = { x: i32, y: i32 }
flat type Q = { y: i32, x: i32 }
const q: Q = { y: 1, x: 2 }
const p: P = q // refused: Q is not P
```

```vl
// diverges: D18510
flat type Q = { y: i32, x: i32 }
type R = Q
print(R.x) // prints 4
```

> Why: No byte is inserted, so a flat record's bytes are exactly its declared fields, the layout
> an outside format or buffer expects.

<a id="t4-9"></a>**T4.9** A record field may be marked read-only: `{ readonly foo: T }`. A read-only field is never
written through that type. It is not a freeze: another type that holds the same record may still
write the field. As a bound, `{ readonly foo: T }` is satisfied by a field `foo` or by a getter
`foo`. It exists so a function can accept records whose fields store differently, as [T4.5](#t4-5)
refuses for a writable field, and promise not to write them.

`readonly R` is `R` with every field marked read-only. It is shallow: it covers `R`'s own fields,
not the fields of a record inside `R`. One rule covers every container: `readonly` marks the
container's own slots, which are a record's fields, a list's elements and length ([T6.2](#t6-2)), a
map's entries and a set's members.

A record whose field `foo` holds an `S` may be delivered where `{ readonly foo: T }` is expected
when an `S` converts to a `T`, and never the reverse. An existing record is not delivered to a
writable field that stores differently ([T4.5](#t4-5)); within one storage, [T4.5](#t4-5)'s reads-only tier
applies.
A read across different storage is specialised per type: no adaptor and no run-time view is
built, and a position that cannot be specialised (a mixed list, a function-typed parameter, a
record field) is refused. A write through a read-only field is refused at the write. This gives
[T4.5](#t4-5)'s same-storage reads-only tier a spelling; that rule stays.

Once built, the permitted deliveries, the shallowness and "not a freeze" fix meanings, so the rule
is one-way: a deep or freezing read-only would be a new spelling, not a change to this one.

Cost: each read is specialised to the delivered type, with no per-read dispatch and no copy; the
code holds one specialised body per delivered storage, as [T4.6](#t4-6) holds one per concrete record.

> Status: not scheduled: built when a consumer asks (owner, 2026-12-05). Lists only today; a
> read-only field and `readonly R` are parse errors (D2101).

```vl
// diverges: D2101
type R = { readonly foo: i32 | string }
type S = { foo: string }
function show(r: R) { print(r.foo) }
const s: S = { foo: "ok" }
show(s) // prints ok
```

```vl
// diverges: D2101
type R = { readonly foo: i32 }
function f(r: R) { r.foo = 2 } // refused: `foo` is read-only in R, so this function may not write it
```

```vl
// diverges: D2101
type R = { foo: i32 }
function f(r: readonly R) { print(r.foo) }
f({ foo: 1 }) // prints 1
```

```vl
// diverges: D2101
type W = { foo: i32 }
function g(r: { readonly foo: i32 }) { const w: W = r } // refused: a read-only `foo` cannot be delivered where `foo` is writable
```

> The last example's refusal reads today "it reaches the call to `ks[…]`, a function value this
> check cannot see the body of" (D2101); after the build it names the contract.

```vl
// diverges: D2101
const q = { x: 1 }
const ks = [
  (p: { x: i32 | string }) => {
    if p.x is i32 { print(p.x) }
  },
]
ks[0](q) // refused: a function value held in a list cannot be specialised for a record stored differently
print(q.x + 1)
```

> Why: Specialising each read per delivered type keeps it as fast as a read at the record's own
> type, with no adaptor and no run-time view. `readonly R` is sugar for marking every field, and
> one shallow rule for every container keeps `readonly` meaning the same thing wherever it stands.

## <a id="t5"></a>T5. Nullability

<a id="t5-1"></a>**T5.1** `T | null` is the type of an optional `T`. Every operator, member access and call on
a value whose type admits `null` is refused until a test removes `null` ([narrowing.md](narrowing.md)), except
`==`, `!=`, `===`, `!==`, `??`, `?.`, `is`, a cast ([expressions.md §E8.6](expressions.md#e8-6)) and the
non-null assertion `x!` ([expressions.md §E8.8](expressions.md#e8-8)).

```vl
function len(s: string | null): i32 {
  if s == null { return 0 }
  return s.length
}
print(len("abc")) // prints 3
```

```vl
type P = { x: i32 }
function f(p: P | null): i32 { return p?.x ?? 0 }
print(f(null)) // prints 0
print(f({ x: 3 })) // prints 3
```

```vl
function len(s: string | null): i32 { return s.length } // refused: member access '.length' on non-object string | null
```

> Status: the refusal names neither `null` nor the fix (narrow with `!= null`, or use `?.` or
> `??`) (D18545).

<a id="t5-2"></a>**T5.2** `a?.f` is `null` when `a` is `null` and `a.f` otherwise. `a ?? b` is `a` when `a`
is not `null` and `b` otherwise. `?.` guards `null` only, not other union members. The type of
`a ?? b` is `a`'s type without `null`, joined with `b`'s type as the arms of a valued `if` are
([T3.6](#t3-6), [expressions.md §E13.2](expressions.md#e13-2)). So for `x: null`, `x ?? "m"` is `"m"`; at a
binding it is widened today ([T2.7](#t2-7)).

```vl
type P = { name: string }
function n(p: P | null): string { return p?.name ?? "none" }
print(n(null)) // prints none
```

```vl
function f(x: i32 | null): i32 | string { return x ?? "none" }
print(f(null)) // prints none
print(f(4)) // prints 4
```

```vl
function g(x: i32 | null): i32 { return x ?? "none" } // refused: return: expected i32, got i32 | string
```

```vl
type P = { name: string }
function n(p: P | i32): string { return p?.name ?? "none" } // refused: member access '?.name' on non-object P | i32
```

> Why: A `null` from `?.` always means the receiver was `null`, never that it was another union
> member; a non-null member is told apart with `is`.

`x?.f` is `null` whenever `x` is `null`, also when `x`'s type is only `null`: a binding of
`null`, or a hole or type parameter handed `null`. Outside a generic instance this is the
`dead-optional-chain` warning ([diagnostics.md §D3.1](diagnostics.md#d3-1)): the expression is
always `null`. The door is one-way: refusing it would refuse `n(null)` below.

```vl
type P = { n: i32 }
function first(xs: P[]): P | null {
  return if xs.length > 0 { xs[0] } else { null }
}
function n<T>(v: T) { return v?.n ?? 0 }
print(n(first([{ n: 4 }]))) // prints 4
print(n(first([]))) // prints 0
print(n(null)) // prints 0
```

```vl
const x = null
const v = x?.n ?? 3 // warns: `?.n` here is always null
print(v) // prints 3
```

> Why: `?.` exists to absorb `null`, and generic code written for `R | null` must compose when
> handed `null`; a refusal at the `null` instance would fail a body that checked.

<a id="t5-2a"></a>**T5.2a** A `?.` guards the rest of its postfix chain. When its receiver is `null`, every
later step of the same chain is skipped and the whole chain is `null`: a member read (`.f`,
`.length`, a getter), a method call, an index `[i]`, a call `(args)` and a later `?.` alike. A
skipped step's arguments and subscripts are not evaluated. Otherwise each step reads the value the
chain has reached as the same step written without the guard would. The chain's type is its last
step's type joined with `null` ([T3.6](#t3-6)), so `?.` itself reads any member a `.` reads.
When the receiver of the first `?.` is only ever `null` ([T5.2](#t5-2)), the whole chain is `null`
however many steps follow. A `?.` whose receiver cannot be `null` reads as `.` does, as in
TypeScript.

```vl
type P = { xs: i32[], name: string }
function g(p: P | null): i32 | null { return p?.xs.length }
print(g({ xs: [1, 2], name: "a" })) // prints 2
print(g(null)) // prints null
```

```vl
type P = { xs: i32[], name: string }
function first(p: P | null): i32 | null { return p?.xs[0] }
function head(p: P | null): string | null { return p?.name.slice(0, 2) }
print(first({ xs: [7], name: "abc" })) // prints 7
print(first(null)) // prints null
print(head({ xs: [], name: "abc" })) // prints ab
print(head(null)) // prints null
```

```vl
type H = { fs: ((x: i32) => i32)[] }
let calls = 0
function arg(): i32 {
  calls = calls + 1
  return 1
}
function run(h: H | null): i32 | null { return h?.fs[0](arg()) }
print(run(null)) // prints null
print(calls) // prints 0
print(run({ fs: [(x: i32) => x + 1] })) // prints 2
```

The guard covers only the `null` its `?.` met. A later step whose own receiver may be `null` in its
own right, a nullable field or an element of a `(T | null)[]`, is refused, and takes a `?.` of its
own, as at the first link.

```vl
type Q = { n: i32 }
type R = { qs: (Q | null)[] }
function a(r: R | null): i32 | null { return r?.qs[0].n } // refused: member access '.n' on non-object Q | null
```

```vl
type Q = { n: i32 }
type R = { qs: (Q | null)[] }
function a(r: R | null): i32 | null { return r?.qs[0]?.n }
print(a({ qs: [null] })) // prints null
print(a({ qs: [{ n: 3 }] })) // prints 3
```

The chain ends at a closing parenthesis, at a binary operator, and at a postfix `!`
([expressions.md §E8.8](expressions.md#e8-8)), which asserts the chain's value. A step after any of
them reads that value, `null` included, so `(p?.xs).length` is refused as `.length` on
`i32[] | null` is, and `p?.xs.length ?? 0` applies `??` to the whole chain. A guarded chain is not
a place: a write through one is refused.

```vl
type P = { xs: i32[] }
function g(p: P | null): i32 | null { return (p?.xs).length } // refused: member access '.length' on non-object i32[] | null
```

```vl
type P = { xs: i32[] }
function f(p: P | null) { p?.xs[0] = 1 } // refused: a `?.` chain is not a place
```

```vl
type P = { xs: i32[] }
function g(p: P | null): i32 { return p?.xs.length ?? 0 }
print(g(null)) // prints 0
print(g({ xs: [4, 5, 6] })) // prints 3
```

> Status: a chain whose first receiver is only ever `null` at a generic instance is refused at its
> second step (D18799), and a method step in an un-annotated or generic body is refused at a
> nullable instance (D18802).

The door is one-way: guarding only the next step would refuse `p?.xs.length` above, and would
evaluate `arg()` in `run(null)`.

> Why: one `?.` answers one question, whether its receiver is there, so the steps written after it
> belong to the same answer; a guard that stopped after one step would make `p?.xs.length` read
> `.length` off `null`. TypeScript, JavaScript, C# and Swift short-circuit the whole chain the same
> way, and Kotlin's per-step `?.` would add a `?.` to every later step. A step's own `null` is not
> absorbed, so a nullable field read without `?.` stays an error, as in TypeScript, rather than
> silently turning into the chain's `null`. A write through a chain is refused, as in JavaScript
> and TypeScript: Swift and C# allow it and skip the right side when the chain meets `null`, which
> would make one `=` a conditional write whose right side may not run.

<a id="t5-3"></a>**T5.3** `let x = null` declares a binding whose type is `T | null`, where `T` comes from
its later stores. `let x: T` with no initialiser is not nullable. It must be assigned on
every path before it is read.

```vl
let x = null
x = 3
print(x ?? 0) // prints 3
```

```vl
let x: i32
print(x) // refused: `x` is used before it is assigned
```

> Why: `null` alone leaves the binding's other type open, so later writes choose it and
> `let x = null; if c { x = f() }` needs no annotation. A `let` declared without a value is not implicitly
> `null`: that would add `| null` to every declare-then-assign binding, while a required
> initialiser would let a dummy value hide a missed assignment.

## <a id="t6"></a>T6. Lists

<a id="t6-1"></a>**T6.1** `T[]` is a growable list of `T`. `xs[i]` with `i` out of range traps. A list
literal takes its element type from its elements or its context. An empty literal with
neither takes its element type from what is written to it. While nothing written to it fixes
one, its element type is open (shown `never[]`), and it fits every `is T[]`. Accepting the
unwritten empty literal is one-way: refusing it later would break `const xs = []`.

```vl
const xs = [1, 2]
xs.push(3)
print(xs.length) // prints 3
```

```vl
const xs = []
print(xs.length) // prints 0
```

```vl
const xs = []
xs.push(1)
xs.push("a") // refused: push: expected i32, got "a"; the list's element type was inferred as i32 from its first use
```

> Why: No storage type is guessed for an empty container, so nothing later contradicts a guess:
> its element is whatever its uses make it. It shows as `never[]` because it holds no value and
> `never` fits every element type, so its `is T[]` answer can never be observed wrong.

> `[null]` with no destination that names its element type is a check error: "a list of only
> `null` has no element type; annotate it" (D1832).

> Status: an unwritten empty list passed to a generic `K[] | null` parameter passes `vl check` and
> is refused at build, since its instance has no element type to key on (D18604).

A read of an element nothing has written puts no constraint on a join that types a list:
`xs[0] = if c { ys[0] } else { x }`, with `ys` an unwritten list, types `xs` as `xs[0] = x` does.

```vl
const ys = []
const c = false
const xs = [0]
xs[0] = if c { ys[0] } else { 5 }
print(xs[0]) // prints 5
```

`.map`, `.filter` and `std:array`'s `reduce`, `mapIndexed`, `some` and `every` read the list's
length once, before the first call of the callback. An element the callback pushes is not
visited. An index the callback removes (by `pop` or `clear`) is skipped by `filter`, `reduce`,
`some` and `every`, and ends `map` and `mapIndexed` with the out-of-range trap.

```vl
const xs = [1, 2]
const ys = xs.map((x) => {
  xs.push(9)
  return x
})
print(ys.length) // prints 2
print(xs.length) // prints 4
```

> Why: An arm that contributes nothing must not change what a program's `is` answers. A callback
> that pushes on every call must still end, and fixing the length at entry is JavaScript's rule;
> `map` traps where JavaScript would leave a hole, since a list has no hole.

<a id="t6-2"></a>**T6.2** A list is a shared reference. A mutable `S[]` is not a `T[]` for any `S` other than `T`,
whether or not the element's storage changes, because a write through the `T[]` could store a `T`
that is not an `S`. The one exception is a list of records delivered as a list of a narrower
record ([T4.6](#t4-6)): it is shared, and a write that would store another layout is refused (below).
`readonly T[]` is a read-only view of a list. It exists so a function that only reads a list can
accept lists of every element type that converts to its own, and its caller knows the list is not
written. A `readonly` list is covariant: an `S[]` may
be delivered where `readonly T[]` is expected when an `S` converts to a `T`. Converting
the list itself needs a copy, such as `.map`.

```vl
function sum(xs: readonly f64[]): f64 { return xs[0] + xs[1] }
const ns: i32[] = [1, 2]
print(sum(ns)) // prints 3
```

```vl
const ns: i32[] = [1, 2]
const fs: f64[] = ns // refused: … a container never widens implicitly, and only a readonly list is covariant
```

```vl
function f(xs: readonly i32[]) { return xs.push(1) } // refused: `.push()` writes the list, and readonly i32[] is a read-only view
```

`readonly` marks the one list it stands before (for records, see [T4.9](#t4-9)), and is shallow: the lists inside it are not
read-only. `readonly T[][]` is a read-only list of mutable lists, and `(readonly T[])[]` is a
mutable list of read-only lists. `readonly` on a type with no slots (a primitive, a function) is
refused; on a record it marks the fields ([T4.9](#t4-9)). An alias of a list type takes `readonly` as the list does.

```vl
const xs: readonly i32[][] = [[1]]
xs[0].push(2)
print(xs[0].length) // prints 2
```

```vl
const xs: readonly i32[][] = [[1]]
xs.push([2]) // refused: `.push()` writes the list, and readonly i32[][] is a read-only view
```

```vl
const xs: (readonly i32[])[] = [[1]]
xs.push([2])
print(xs.length) // prints 2
```

```vl
const xs: (readonly i32[])[] = [[1]]
xs[0].push(2) // refused: `.push()` writes the list, and readonly i32[] is a read-only view
```

```vl
const xs: (readonly i32)[] = [1] // refused: `readonly` describes a list — write `readonly T[]`
```

> Status: `readonly` before an alias of a list type is refused (D18512).

```vl
// diverges: D18512
type L = i32[]
function f(xs: readonly L): i32 { return xs[0] }
print(f([1])) // prints 1
```

> Why: Lists alias, so an implicit converting copy would silently cut a callee's writes off from
> the caller's list, and an implicit view would let a write store a wider element into the
> narrower list. A `readonly` list needs neither a copy nor a write check, which is why it alone
> is covariant, and it converts one way only, or one binding could launder every write the marker
> forbids.

A mutable list of records delivered as a list of a narrower record is shared, not copied, so a
write through it that would store a record of another layout is refused.

```vl
type Animal = { a: string }
type Cat = { a: string, z: i32 }
const cats: Cat[] = [{ a: "c", z: 9 }]
const animals: Animal[] = cats
animals.push({ a: "dog" }) // refused: an existing list keeps its elements' own record layout where it is delivered (no copy is made)
```

A list binding that holds only literals, which nothing else holds, is fresh, as a fresh record
is ([T4.5](#t4-5)): delivered to a wider list type of its own kind (`i32[]` to `i64[]`, `f32[]`
to `f64[]`), it adopts that type at every read, before the delivery and after it. A delivery of
the other kind is refused, since a binding never changes kind ([T2.5](#t2-5)), and so is an
existing list. This is Rust's camp: a literal's width comes from its uses, its kind from its
spelling.

> Status: a literal-holding list binding takes its literal's type, so a delivery to a wider list
> type is refused as an existing list's (D18612).

```vl
const xs = [1, 2]
const ys: i64[] = xs
ys.push(5000000000)
print(ys.length) // prints 3
// diverges: D18612
```

When a list fits more than one list member of a destination union, it lands in the member its
element would land in ([T3.1](#t3-1)).

```vl
const xs: i32[] = [1, 2]
const v: readonly f64[] | readonly i64[] = xs
print(v is readonly i64[]) // prints true
```

> Why: A literal-holding binding is a literal written once and read where it is delivered, as a
> fresh record is. A list landing in another member than its elements would let a list and its
> elements disagree about which member they are.

<a id="t6-3"></a>**T6.3** There are no tuples and no destructuring. `(1, 2)` is a parse error. A function
returns several values as a record.

> Why: A small record returned from a call and not kept by the caller is the compiler's to lower
> without an allocation, so returning a record costs what a tuple would, and a second spelling for
> several results would add syntax without saving anything.

<a id="t6-4"></a>**T6.4** There is no fixed-length array type. `i32[3]` is a parse error.

> Status: a fixed-length array type `T[N]`, an immutable value, is the chosen direction. It is not
> built, and is held until a consumer needs it (D3804).

## <a id="t7"></a>T7. Maps and sets

<a id="t7-1"></a>**T7.1** `{[K]: V}` is the built-in map, and `Map<K, V>` is a longer spelling of the same
type. `m[k]` is `V | null`; a missing key reads `null`. `m[k] = v` inserts or replaces.
`for k, v in m` walks the map in insertion order.

```vl
const m = Map<string, i32>()
m["a"] = 1
m["b"] = 2
print(m["a"] ?? -1) // prints 1
print(m["z"] ?? -1) // prints -1
for k, v in m {
  print(k + "=" + "\{v}") // prints a=1, then b=2
}
```

> Why: A record is a fixed set of named fields, and a program pays for hashing only where it uses
> a map. A map walks in insertion order so a program's output is deterministic. `Set<T>` is its
> own type rather than `{[T]: boolean}` because a set spelled as a boolean map invites the bugs a
> distinct type rules out.

<a id="t7-2"></a>**T7.2** `Set<T>` is a distinct type with `add`, `has` and `delete`. It is not a map to
`boolean`, and it has no index. `==` on two sets compares their members, whatever the order
they were added in ([expressions.md E3.1](expressions.md#e3-1)).

```vl
const s = Set<i32>()
s.add(1)
print(s.has(1)) // prints true
```

```vl
const s = Set<i32>()
print(s[0]) // refused: a Set has no index — test membership with `.has(x)`
```

<a id="t7-3"></a>**T7.3** A map key or set element may be any type `==` accepts: a primitive other than `u8` (a
storage type, [§T1.3](#t1-3)), `boolean`, `string`, a record, a list, a map or a set, and `T | null`, when
each part is itself a key type. A record with a function field is not a key, since `==` refuses
it ([§T8.4](#t8-4)); nor are `void`, `never` and `v128`. Keys compare by the key relation: a float key
(`f32` or `f64`) compares by SameValueZero, so every NaN is one key and `-0.0` finds `0.0`'s entry.
Every other key compares as `==` does, and a composite key (a record, a list, a map, a set or
`T | null`) compares component by component by the key relation. A key mutated after insertion is
lost.

```vl
const m = Map<f64, i32>()
m.set(0.0, 1)
m.set(-0.0, 2)
print(m.length) // prints 1
```

```vl
const s = Set<f64>()
s.add(0.0 / 0.0)
s.add(0.0 / 0.0)
print(s.length) // prints 1
```

```vl
const m = Map<u8, i32>() // refused: `u8` is a storage type, not a value type
```

> Status: `string`, `i32`, `i64` and `f64` keys are built. Any other key type is refused with
> "A boolean-keyed Map isn't supported yet" or the same sentence for its type (ROADMAP A15,
> item 2).

> Why: A key is anything `==` compares, and keys compare by that relation, so a map has no second
> notion of equality; a key mutated after insertion is lost rather than re-hashed, as in Java.
> Float keys compare by SameValueZero, as a JS `Map` does: JSON numbers are `f64`, so a document's
> id can key a map, while `===` would make a NaN key unreachable and `Object.is` would split `0`
> from `-0`.

<a id="t7-4"></a>**T7.4** `.length` is an `i32`: a list's element count, a map's entry count, and a set's
member count. Writing an existing key or adding an existing member does not change it.

```vl
const m = Map<string, i32>()
m["a"] = 1
m["b"] = 2
m["a"] = 3
print(m.length) // prints 2
const s = Set<i32>()
s.add(4)
s.add(4)
print(s.length) // prints 1
```

> Why: One name for a count across lists, maps and sets is one spelling for a reader to learn.
> `length` takes no parentheses because it is O(1) and read-only.

## <a id="t8"></a>T8. Functions

<a id="t8-1"></a>**T8.1** `(a: A, b: B) => R` is the type of a function that takes an `A` and a `B` and returns an `R`.

```vl
function twice(f: (n: i32) => i32, x: i32): i32 { return f(f(x)) }
print(twice((k: i32) => k + 1, 1)) // prints 3
```

Parameter names in a function type are documentation only: two function types that
differ only in their names are the same type. So named arguments work only in a call to a
declared function.

```vl
const f = (n: i32) => n
f(n: 2) // refused: named arguments work only on declared functions, not on a function value
```

A function type may name some of its parameters and not others. A keyword cannot be a name, and
one list cannot name the same parameter twice; `_` may repeat. A half-named type such as
`(node: i32, i32) => boolean` compiles, and once programs use one this cannot be taken back.

```vl
type Visit = (node: i32, i32) => boolean
const v: Visit = (a: i32, b: i32) => a < b
print(v(1, 2)) // prints true
```

```vl
type D = (a: i32, a: i64) => i32 // refused: the parameter name `a` appears twice in this function type
```

> Why: If names were part of the type, every lambda would need them, and two closures that differ
> only in a parameter's spelling could not be assigned to each other. Since a name is
> documentation only, naming just the parameters worth naming loses nothing.

A parameter marked `b?: T` in a function type may be left out by a call through a value of that
type; passed, it is a `T`. The marked parameters come last. A declared function's or a lambda's
optional `b?: T`, default `b: T = e` and rest `...xs: T[]` appear in its type as `b?: T | null`,
`b?: T` and `xs?: T[]` ([expressions.md §E11.3](expressions.md#e11-3)).

An unnamed marked parameter is written `_?: T`. Two function types that differ only in whether a
parameter is marked are different types.

> Status: not built (D18761). A function type cannot mark a parameter `b?: T` today.

> Why: In a type, `?` says only that the argument may be left out; passed, it is a `T`, and the
> function the value holds fills its own default, as OCaml's `?x:T` does. A declaration's `?` also
> supplies that default, `null`, which is why it adds `| null`. TypeScript differs: its `?` also
> admits an explicit `undefined`, lets optional and required parameters stand in for each other,
> and lets a function that takes fewer parameters stand for a type with more; VL refuses both, so a
> call never leaves out a parameter the function cannot fill or drops an argument it passes.

<a id="t8-2"></a>**T8.2** A parameter of a declared function or a lambda can be optional, have a default, or
collect the rest of the arguments. A call may leave out an optional or defaulted parameter,
directly or through a function value ([expressions.md §E11.1](expressions.md#e11-1)).

```vl
function add(a: i32, b: i32 = 10): i32 { return a + b }
print(add(1)) // prints 11
print(add(1, b: 2)) // prints 3
function sum(...xs: i32[]): i32 { return xs.length }
print(sum(1, 2, 3)) // prints 3
print(sum(...[4, 5])) // prints 2
```

An optional `b?: T` is `b: T | null = null`. A default `b: T = e` is evaluated at each call
that leaves `b` out, with its names meaning what they mean where the function is declared. Only
the last parameter can be a rest parameter `...xs: T[]`. `f(...list)` spreads a list into a rest
parameter, and only into one.

> Why: A rest parameter fixes the argument count at every direct call, which a list parameter
> does not, so a call can be compiled for its count (as C++'s variadic templates and Julia's
> specialization do) and the function always receives a list it alone holds. A list spreads only
> into a rest parameter because VL has no tuple type, and a list's length is not known when the
> program is checked.

<a id="t8-3"></a>**T8.3** A function can be used as another function type when each argument of that type
converts to the function's parameter, and the function's result converts to that type's result,
exactly as a hand-written wrapper would. Each parameter of the type must be one the function takes
at that position, a parameter the type marks `?` one the function marks `?`, and each parameter the
function takes beyond the type's one it marks `?`; a call that leaves a parameter out reaches the
function with it left out, and the function fills its own default
([expressions.md §E11.3](expressions.md#e11-3)). When a function fits several members of a union
of function types only through its `?` tail, it takes the member of its full arity, and is refused
if there is none ([T3.1](#t3-1)). A closure sees later changes to the variables it captures.

```vl
function f(x: i32 | null): i32 { return 1 }
const g: (x: i32) => i32 | null = f // as if `(x: i32) => f(x)`
print(g(3)) // prints 1
let n = 1
const get = () => n
n = 2
print(get()) // prints 2
```

A function with an un-annotated parameter, used as a union of function types, takes the
one member it fits. If it fits several it is refused ([T3.1](#t3-1)); if it fits none, as any
mismatch is.

```vl
function str(_a) { return "s" }
type F = ((a: i32) => string) | ((a: i32) => boolean)
const k: F = str
print(if k is (a: i32) => string { k(1) } else { "b" }) // prints s
```

```vl
function ff(x) { return x + 1 }
const u: ((x: i32) => i32) | ((x: f64) => f64) = ff // refused: this function fits more than one member of the union
```

A lambda written where such a union is expected follows the same rule. Its un-annotated body is
typed by whichever member it is built at, so only its number of parameters and its annotations
pick a member. With an un-annotated parameter it is refused when more than one member matches its
parameter count, its annotated parameters and its annotated result, whatever the member order.

```vl
const u: ((x: i32) => i32) | ((x: f64) => f64) = (x) => x + 1 // refused: this function fits more than one member of the union
```

```vl
const u: ((x: f64) => f64) | ((x: i32) => i32) = (x) => x + 1 // refused: this function fits more than one member of the union
```

```vl
type F = ((a: i32) => string) | ((a: i32) => boolean)
const k: F = (_a) => "s" // refused: this function fits more than one member of the union
```

```vl
type F = ((a: i32) => string) | ((a: i32) => boolean)
const k: F = (_a): string => "s"
print(if k is (a: i32) => string { k(1) } else { "b" }) // prints s
```

```vl
const u: ((x: i32) => i32) | ((x: f64) => f64) = (x: i32) => x + 1
print(u is (x: i32) => i32) // prints true
```

When an `if`, a `match`, a block or a function's returns can produce different functions and no
type is written, functions with the same parameter types combine into one function type whose
result is the union of theirs; an `is` test for one branch's own signature can then never be
true, and warns. Functions with different parameter types combine into a union of function
types, which cannot be called until an `is` test picks a member. This is provisional: a function
carries no runtime tag today, and if it gains one the `is` answer changes.

```vl
function inc(x: i32): i32 { return x + 1 }
function name(x: i32): string { return "n" }
function pick(c: boolean) { return if c { inc } else { name } }
print(pick(true)(1)) // prints 2
```

> Why: A union value holds one function, so picking among several members it fits would be
> arbitrary. Refusing every such spelling alike is the safe choice and can be relaxed later on
> request. A lambda's body cannot pick the member, because checking it at each member would make
> the choice depend on which members its body happens to type-check at.

> Status: a lambda in a record field or a list element takes the first member it fits (D18657),
> and an annotated lambda is checked against the first member with its parameter count, so
> `(x: i32) => x + 1` is refused when the members are swapped (D18658).

<a id="t8-4"></a>**T8.4** Functions cannot be compared with `==`; `===` tests whether two values are the
same function.

```vl
const f = (x: i32): i32 => x + 1
const a: ((x: i32) => i32) | null = f
print(a == null) // prints false
print(f === f) // prints true
```

```vl
const f = (x: i32): i32 => x + 1
print(f == f) // refused: `==` compares values, and a function has none
```

`==` is refused whenever both sides can hold a function in the same place: the values
themselves, a union member, the inside of a nullable, a record field, a list element or a map
value. The error points at `===`. `u == 5` and `cb == null` stay legal.

```vl
const xs = [(x: i32): i32 => x + 1]
print(xs == xs) // refused: `==` compares values, and a list of functions has none
```

> Why: Whether two functions behave the same cannot be decided, and comparing what they capture
> would be a third kind of equality.

## <a id="t9"></a>T9. Generics

<a id="t9-1"></a>**T9.1** A function may take type parameters, `function id<T>(x: T): T`. Type arguments
are inferred from the call or written `id<f64>(3)`. Each call is checked at its own type
arguments, and a body that is invalid at those arguments is refused at that call.

```vl
function id<T>(x: T): T { return x }
print(id(3)) // prints 3
print(id("s")) // prints s
print(id<f64>(3)) // prints 3
```

```vl
function f<T>(x: T | null): i32 {
  if x == null { return 0 }
  return x + 1
}
print(f("s")) // refused: operator '+' is not defined for string and i32 (the body of `f`, used at 3:10)
```

> Why: An explicit `<T>` with no bound is an open hole, exactly as an unannotated parameter is, so
> two spellings of one generic get one verdict; a union containing `T` is checked the same way, at
> each call's own type. The refusal is the one the argument earns at the call, stating expected
> and got, so it reports the disagreement found rather than teaching the feature.

<a id="t9-2"></a>**T9.2** A bound `<T: { n: i32 }>` admits only a type with a stored field `n: i32`.

```vl
function get<T: { n: i32 }>(x: T): i32 { return x.n }
print(get({ n: 4, m: 1 })) // prints 4
```

```vl
function sum<T: { n: i32 }>(xs: T[]): i32 { return xs.length }
print(sum([1, 2])) // refused: i32 does not satisfy `{n:i32}`: no field `n: i32`
```

> Why: A bound member is satisfied exactly when the matching field read checks on that type, so
> satisfaction is not a second rule that could disagree with field access.

A bound may also name a method, `<T: { show(): string }>`. It is satisfied when `x.show()`
checks on the type with that result: a field holding such a function, or a `self`-function in
scope at the call. A field bound is satisfied only by a stored field. A bound's member types are
read where the bound is used, so `<T: { eq(T): boolean }>` takes another `T`; a bound alias's
body is read in its own scope and cannot name the parameter.

```vl
type P = { n: i32 }
function show(self: P): string { return "P" }
function describe<T: { show(): string }>(x: T): string { return x.show() }
const p: P = { n: 1 }
print(describe(p)) // prints P
type Q = { show: () => string }
const q: Q = { show: () => "Q" }
print(describe(q)) // prints Q
```

```vl
type P = { m: i32 }
function n(self: P): i32 { return 3 }
function get<T: { n: i32 }>(x: T): i32 { return x.n }
const p: P = { m: 1 }
print(get(p)) // refused: P does not satisfy `{n:i32}`: no field `n: i32`
```

A bound with a method member is not a type: it constrains a type parameter and has no values.
A type parameter handed to another generic's bounded parameter takes that bound as a
requirement ([T9.7](#t9-7)).

```vl
type Showable = { show(): string }
const s: Showable = { show: () => "x" } // refused: `Showable` is a BOUND, not a type
```

> Why: A method bound means `x.m(a)` type-checks, so satisfaction is the existing call resolution
> and cannot disagree with it. A value of a bound type would need dynamic dispatch, which a
> language that compiles one instance per type does not build.

<a id="t9-3"></a>**T9.3** A `let` initialised with a generic function keeps the generic type. Another
generic function of a compatible type may be stored in it. A concrete function may not.

```vl
function id<T>(x: T): T { return x }
let g = id
g = (x: i32) => x + 1 // refused: cannot assign (i32) => i32 to `g`: it keeps the generic type of its initializer
```

> Why: A concrete function written into a binding that holds a generic one would let later calls
> through it check at any type while the binding holds a function of one, so the write is refused,
> as TypeScript does. Writing another generic of compatible type keeps every call through the
> binding sound.

A generic function value a call hands back, directly or captured in a closure, keeps its generic
type and may be called at several types. A callee that calls the value itself fixes its type
inside that callee.

```vl
function a<T>(x: T): T { return x }
function pass<F>(f: F): F { return f }
const p = pass(a)
print(p(3)) // prints 3
print(p("s")) // prints s
```

> Status: a generic value handed back inside a closure and called at two types checks clean and
> fails to build, "a generic function taken as a value reaches no call that fixes its type"
> (D16934).

```vl
function a<T>(x: T): T { return x }
function wrap<F>(f: F) { return () => f }
const w = wrap(a)
print(w()(3)) // prints 3
print(w()("s")) // prints s
// diverges: D16934
```

<a id="t9-4"></a>**T9.4** A type alias may take type parameters.

```vl
type Pair<A, B> = { a: A, b: B }
const p: Pair<i32, string> = { a: 1, b: "s" }
print(p.b) // prints s
```

> Why: A generic alias is substitution: `Pair<i32, string>` is its body with each parameter
> replaced, the same type as that expansion and not a new nominal type.

<a id="t9-5"></a>**T9.5** A parameter with no annotation is an open hole, as an unbounded `<T>` is. Each call
instances the function at its own argument types, including a call through a record field or
other value the function flows into. A function no call instances still builds: its hole
parameters take the default the hole would take at check (`i32` when unconstrained). A shape
function is the exception ([T9.11](#t9-11)).

```vl
function inc(a) { return a + 1 }
print(inc(2)) // prints 3
print(inc(2.5)) // prints 3.5
const r = { f: inc }
print(r.f(4)) // prints 5
```

```vl
function tag(a) { return a + "!" }
const fs = { t: tag } // stored, never called: tag gets no instance; its body does not check at the i32 default (D16927), and the program still builds
print("built") // prints built
```

```vl
function tag(a) { return a + "!" }
print(tag(1)) // refused: operator '+' is not defined for i32 and string
```

> Why: An unannotated parameter and an unbounded `<T>` are one hole, so deleting `<T>` never
> changes what a program means. A function no call instances still builds because an unconstrained
> hole has one default, and it applies here as it does everywhere else.

> Status: check leaves the uninstanced function's type open and the default is applied in
> emit (D16898). A body that does not check at the default is built with no body (D16927).

A hole parameter written into a place of type `T | null` stays open, and each instance writes
it at its own type; the place's type does not infer the parameter's.

```vl
let s: string | null = null
function g(x) {
  s = x
  return 0
}
g("abc")
if s != null {
  print(s.length) // prints 3
}
```

> Why: Inference runs from a value to the places it reaches, not back from a place to the
> parameter written into it.

<a id="t9-6"></a>**T9.6** A call binds its callee's type parameters from its arguments. Where the
arguments' uses of one parameter differ only by a lossless numeric widening (`i32` to `i64` or
`f64`, `f32` to `f64`), the parameter binds at the wider type, whatever the argument order. An
argument that only a union of type parameters admits binds every one of them to its type.

```vl
function f<T>(x: T, g: (i32) => T) { return g(2) }
const two: i32 = 2
print(f(two, (i) => i * 1.5)) // prints 3
function G<A, B>(v: A | B): A | B { return v }
print(G(5)) // prints 5
```

```vl
function f<T>(x: T, y: T) { return y }
const a: i64 = 2
print(f(a, 1.5)) // refused: argument 2: expected i64, got 1.5
```

A parameter no argument binds is bound by the call's destination. Failing that, a parameter
only the result names is bound by the uses of the result, each call separately; with no use, it
stays open, as a parameter a call leaves open does (below). Two uses asking two types are
refused.

```vl
function gid<T>(x: T): T { return x }
function sel<A>(f: (x: A) => A): (x: A) => A { return f }
const k: (x: f64) => f64 = sel(gid)
print(k(1.5)) // prints 1.5
function mkId<A>(): (x: A) => A { return (x: A) => x }
print(mkId()(1.5)) // prints 1.5
function mk<T>(): T[] { return [] }
const p = mk()
p.push(0.5)
print(p.length) // prints 1
```

```vl
function mkId<A>(): (x: A) => A { return (x: A) => x }
const f = mkId()
print(f("s"))
print(f(1)) // refused: argument 1: expected string, got 1
```

> Status: the conflict's refusal is the plain argument mismatch; it does not name the use that
> bound the parameter (D18619).

A parameter a call leaves open, one a union member admits whole (`v: A | i32` called with
`5`) or one an empty `[]` meets, is `never` at that call: in the result's type, where a member
that becomes `never` drops, and in the check of the body's return.

```vl
function G<A>(v: A | i32): A { return v }
const y: boolean = G(5) // refused: return: expected never, got i32
```

An un-annotated function returning a fresh list is the same case: each call's list takes its
element type from that call's uses.

> Status: the un-annotated maker's list has one element type for every call, so the second
> call's `push("s")` is refused (D18098).

```vl
function mk() { return [] }
const p = mk()
p.push(0.5)
const q = mk()
q.push("s")
print(p.length + q.length) // prints 2
// diverges: D18098
```

> Why: Binding at the first use would make two declarations that differ only in parameter order
> accept different programs, and the widening edges are ones every numeric context already takes.
> A type parameter's binding comes from the facts at the call, never from a guess, and the minimal
> binding for an open parameter is `never`, which no value needs.

<a id="t9-7"></a>**T9.7** A type parameter carries the requirements its body places on it: the operators,
fields and joins the body uses, and the bound of any generic parameter the body hands it to. A
call is checked against them, and a call inside a generic body is typed by them. A shape
function's type parameters are not ([T9.11](#t9-11)).

```vl
function add<U>(a: U, b: f64) { return a + b }
print(add(1, 2.5)) // prints 3.5
function getValue<U>(v: U) { return v.value }
print(getValue({ value: 7 })) // prints 7
```

```vl
type Showable = { show(): string }
function describe<T: Showable>(x: T): string { return x.show() }
function twice<U>(x: U): string { return describe(x) }
type P = { n: i32 }
function show(self: P): string { return "P" }
const p: P = { n: 1 }
print(twice(p)) // prints P
```

> Why: A parameter forced to one concrete type would refuse callers the body serves; its
> requirements are exactly what a call must meet.
> Unlike Rust and TypeScript, which check a body against its declared bounds, the requirements
> are inferred from the body, as Zig's `anytype` is.

<a id="t9-8"></a>**T9.8** A generic function that calls itself at a type built from its own type parameter,
and a generic alias that names itself at a larger argument, are refused. A shape function calls a
shape function only at a part of its instance's types ([T9.11](#t9-11)).

```vl
function f<T>(u: T | null, n: i32) { // refused: binds `T` to a type built from itself
  if n > 0 { f<T[]>(null, n - 1) }
}
f<i32>(null, 2)
```

```vl
type L<T> = { v: T, next: L<L<T>> | null } // refused: the generic type `L` uses itself at a larger type argument
const x: L<i32> = { v: 1, next: null }
```

> Why: Each instance is compiled separately, and these need infinitely many. Capping the depth
> would make whether a program runs depend on its input. A uniform representation for exactly
> these generics would lift the refusal later.

<a id="t9-9"></a>**T9.9** A generic call whose argument is a union of list or map types, each member of
which binds the type parameter, dispatches at run time on the value's member: each member's value
goes to the instance it binds, and the result is the union of those instances' results. At most
two such arguments are dispatched per call; past two, the call is refused.

```vl
function h(c: boolean, t: string) {
  if c { return [t] }
  return [1]
}
function glen<T>(xs: T[]): i32 { return xs.length }
const q = h(true, "s")
print(glen(q)) // prints 1
```

> Status: past two such arguments, the refusal says each member "would bind `A` differently",
> naming no cap (D18619).

> Why: Each member binds the parameter cleanly, so the call means what it means at that member.
> The dispatch over two arguments is the product of their members, which is why it is capped.

<a id="t9-10"></a>**T9.10** A binding annotated with a type parameter, `let b: F = a1`, has the type `F`
is bound to at that call: one type per instance, polymorphic when `F` is bound to a generic
signature. It holds what is written to it, never another value of that type.

```vl
function mid<F>(a1: F, call: (f: F) => i32): i32 {
  const b: F = a1
  return call(b)
}
print(mid((x: i32) => x + 1, (f) => f(2))) // prints 3
```

When `F` is bound to a concrete function type, a call through the binding at another type is
refused.

```vl
function mid<F>(a1: F, call: (f: F) => i32): i32 {
  const b: F = a1
  return call(b)
}
function cI32(x: i32): i32 { return x }
print(mid(cI32, (f) => f("s"))) // refused: argument 1: expected i32, got "s"
```

> Status: the refusal does not name `F`, as "`cI32` is passed as `F`, but `mid` calls `F` with
> `string`" would (D18619).

> Why: A type parameter means one thing on a parameter and on a binding, and [T9.1](#t9-1) checks
> each call at its own type arguments.

<a id="t9-11"></a>**T9.11** **[planned]** A type match, `match T { X => …, … }`, has as its scrutinee a
type parameter or an `infer` name of the enclosing function, and types as its patterns
([statements.md §S7.4](statements.md#s7-4)). At an instance it takes the first arm whose type `T`
fits. `T` fits `X` when `x is X` ([narrowing.md §N2](narrowing.md#n2)) holds for every value `x` of
`T`, except where that would promise what the type lacks:
- at a `new` type ([T10.2](#t10-2)), only an arm naming that type fits;
- `record` fits one record type, and a list or map pattern fits one list or map type, but none of
  them fits a union of those types;
- at `never`, no arm fits.

`_` fits any type. `refuse "message"` as an arm's body refuses an instance that takes that arm and
shows the message. A type match over a parameter with a union bound ([T9.13](#t9-13)) is exhaustive
over the bound's members and needs no `_`. Any other type match ends with a `_` arm, or it is
refused. A type match is the only form of type test: `T is X` is refused.

A shape function is a generic function whose body has a type match or a field walk
([T9.12](#t9-12)) on one of its own type parameters, which the declaration alone shows. Its result
is annotated.

- **`infer` patterns.** There are three, and `infer` binds nowhere else: not in a signature and not
  in a type alias.
  - `(infer E)[]`: `E` is the element type.
  - `{[string]: infer V}`: `V` is the value type.
  - `(infer U) | null`: fits when `T` admits `null` and something else, and `U` is `T` without
    `null`.
- **Bounded.** When the scrutinee is a type parameter with a union bound ([T9.13](#t9-13)), the
  match is checked once, at the declaration.
  - Its arms must cover every member of the bound.
  - Inside an arm the parameter is that member, so the arm is checked as code with no type
    parameter.
  - The function keeps [T9.7](#t9-7), and a caller's own type parameter that carries the bound may
    be passed to it.
- **Unbounded.** Otherwise each arm's body is checked once, at the declaration. A relation in an
  arm that involves the scrutinee, or a name the arm binds, is checked at each call whose types
  take that arm. Two consequences:
  - The call's type arguments are closed: written, or solved to types that name no type parameter
    of an enclosing generic function and are not `never`. A call that passes on a caller's own
    type parameter or hole is refused, so an ordinary generic function never depends on an
    unbounded shape function's arms.
  - Inside it, a call to a shape function at a type built from its own type parameters, walk names
    or `infer` names is at a part of the call's types, or it is refused ([T9.8](#t9-8)). The parts
    of a type are the type itself, a record's field types, a list's element type, a map's value
    type, a nullable's type without `null`, and the parts of each of these.
- **Refusals.** A refusal at a call names the call chain that reached it and the step that produced
  it: the arm taken and the field walked. A shape function is not a value, and [T9.9](#t9-9)
  dispatches to none.
- **Uncalled.** A shape function no call reaches is checked at its declaration only, against its
  bound if it has one. This is an exception to [T9.5](#t9-5)'s build at the default: there is no
  instance to build, and the default would take an arm no program asked for.

It exists so that a function directed by its argument's type, such as a codec, a printer or a fast
path for one type, can be written in VL.

```vl
// diverges: D18835
function kind<T>(x: T): string {
  return match T {
    string => "text " + x
    i32 | f64 => "number"
    _ => "other"
  }
}
print(kind("a")) // prints text a
print(kind(2)) // prints number
print(kind(true)) // prints other
```

```vl
// diverges: D18835
function tag<T>(x: T): string {
  return match T {
    string => "s"
    _ => refuse "tag takes a string"
  }
}
print(tag(1)) // refused: tag takes a string
```

```vl
// diverges: D18835
function first<T>(x: T) { // refused: `first` matches on its type parameter, so its result is annotated
  return match T {
    (infer U) | null => "nullable"
    _ => "plain"
  }
}
```

```vl
// diverges: D18835
function tag<T>(x: T): string {
  return match T {
    string => "s"
    _ => "?"
  }
}
function wrap<U>(x: U): string { return tag(x) } // refused: `tag` is a shape function, so its type argument is closed at the call
print(wrap("a"))
```

> Status: not built (D18835); a type parameter as a `match` scrutinee is refused today as an
> undeclared identifier.

> Why: Each instance is compiled separately ([T9.1](#t9-1)), so the arm an instance takes is a
> constant there. Checking an arm against an instance that never takes it would refuse correct
> code. A value `match` tests one value and narrows it. A type match needs no value (as in
> `zero<T>()` below), asks about every value of `T`, and binds `infer` names. Unlike TypeScript's
> conditional types, a union asks about all its members at once rather than distributing over
> them.
>
> The exceptions keep an arm honest. A `new` type is reached only through its own `as`, so no arm
> mints a brand. `record` and a list or map pattern promise a walk or an element type, which a
> union of them does not have. `record` is a word, not `{}`, because `{}` is already the empty
> record type, and because TypeScript's `{}`, which admits nearly anything, is a known trap.
>
> One spelling (a match, never an `if` chain) keeps exhaustiveness in one place. An unbounded
> match ends with `_` because the set of primitive types and kinds can grow: `u32` and `u64` are
> ruled and not built ([T1.1](#t1-1)), and a match that lists today's primitive types would
> silently stop covering them. Rust's `#[non_exhaustive]` makes the same demand of a match over
> another crate's enum. A bounded match lists a closed set, so it is exhaustive without `_`.
> `refuse` gives the library author's message, as `static_assert`, `@compileError` and Nim's
> `{.error.}` do in the other languages that check per instance.
>
> An `infer` name is a part of `T` at one instance and is never written in a signature, so no type
> is computed from a type parameter ([OPEN-QUESTIONS.md Q25](OPEN-QUESTIONS.md#q25) stays at (a)).
> Parts are finite and linear in a type's size, so the instances a program reaches are too.
>
> A union bound gives back checking once: the declaration shows every arm the calls can take, as a
> C++ concept or a D constraint does. The result is annotated because a call that reaches the
> function while its own arms are being checked, as a walk over a recursive type does, needs the
> result first.
>
> Rust and Swift derive a codec per declared type and check it against a trait. VL's types are
> structural and mostly inferred, so a derive has no declaration to mark, and VL has no trait to
> check it against. A shape function is written once for every shape.

Dropping unchosen arms is a one-way door: undoing it would refuse every shape function whose
unchosen arm is wrong at some instance. A call at an open type argument and a shape function as a
value are refused so that their meaning can be chosen later.

<a id="t9-12"></a>**T9.12** **[planned]** `for field f: F in T { … }` repeats its block once per field of
`T`, where `T` is a type parameter or an `infer` name that is a record at the instance. Fields
come in ascending byte order of their names (so `B` before `a`), or, for a flat record
([T4.8](#t4-8)), in declaration order.

In each copy:
- `F` names the field's type;
- `f.name` is its name as a string literal;
- `f.index` is its position in that order, as an `i32` literal;
- `x.[f]` reads field `f` of a value `x` of type `T`.

`f` is not a value and is used only in those three forms. `x.[e]` with any other `e` is refused,
since it is not computed field access, and `x.[f]` is never written.

A record literal `{ for field f: F in T: e }` builds a value of type `T`, with each `e` delivered
to its field's type `F`.

The walk is refused at an instance where `T` is not one record type, at a `new` type, and over a
walk name.

```vl
// diverges: D18835
function names<T>(x: T): string {
  let out = ""
  for field f: F in T { out = out + f.name }
  return out
}
const p: { b: i32, a: f64 } = { b: 1, a: 2.5 }
print(names(p)) // prints ab
```

```vl
// diverges: D18835
function zero<T>(): T {
  return match T {
    i32 => 0
    string => ""
    record => { for field f: F in T: zero<F>() }
    _ => refuse "zero knows i32, string and records"
  }
}
const z: { n: i32, s: string } = zero()
print(z.n) // prints 0
```

```vl
// diverges: D18835
function count<T>(x: T): i32 {
  let n = 0
  for field f: F in T { n = n + 1 }
  return n
}
print(count(3)) // refused: `for field` walks a record, and `i32` is not one
```

> Status: not built (D18835); `for field` is a parse error today.

> Cost: a walk costs nothing at run time: each copy reads its field at a static position. The
> code grows with the fields walked, at each instance. A walk over a walk name is refused, so
> nesting goes through a call, which the instances share. No scaling-shape case holds it yet.

> Why: Two spellings of a record with the fields in another order are one type
> ([T4.1](#t4-1)), so the walk takes the one order that does not depend on the spelling. A flat
> record is identified by its declaration, so its order is the declared one. `x.[f]` is a spelling
> of its own because `x.f` reads a field literally named `f`. It only reads: a value of `T` is built
> whole by a record walk, so a `readonly` field ([T4.9](#t4-9)) is never written and no type other
> than `T` is computed. The order fixes what a walk's output is, so it is a one-way door.

<a id="t9-13"></a>**T9.13** **[planned]** A union bound, `<T: A | B | …>`, admits a type argument that is
one of its members. A literal argument adopts the member its type fits ([T2](#t2)). A union of
members is refused, and so is a `new` type over a member. A call is checked against the bound,
and a type parameter carrying the bound may be passed where the bound is required. A type match
over the parameter is checked once ([T9.11](#t9-11)).

It exists for one generic body with a path chosen per type, such as a fast path at one width,
checked once.

```vl
// diverges: D18835
function sum<T: i32 | f64>(xs: T[]): T {
  return match T {
    i32 => {
      let s = 0
      for x in xs { s = s + x }
      s
    }
    f64 => {
      let s = 0.0
      for x in xs { s = s + x }
      s
    }
  }
}
print(sum([1, 2, 3])) // prints 6
print(sum([0.5, 0.25])) // prints 0.75
```

```vl
// diverges: D18835
function half<T: i32 | f64>(x: T): T {
  return match T {
    i32 => x / 2
  }
} // refused: `half`'s match has no arm for `f64`, a member of its bound
```

```vl
// diverges: D18835
function sum<T: i32 | f64>(x: T): T { return x }
const v: i32 | f64 = 1
print(sum(v)) // refused: `i32 | f64` is a union of the bound's members; the bound admits one member
```

> Status: not built (D18835); a union bound is refused today ("`i32|f64` is not a bound").

> Why: A bound is a set of types the body is written for. A member taken whole keeps every arm
> exact, because inside the arm the parameter is that member. A union of members would need the
> body to distribute, which no arm states. A `new` type over a member is refused for the reason
> [T10.2](#t10-2) gives.

## <a id="t10"></a>T10. Aliases and nominal types

<a id="t10-1"></a>**T10.1** `type N = T` makes `N` another name for `T`. They are the same type everywhere,
with one exception: a method call on a value typed through `N` also searches the module declaring
`N` ([modules.md §M5.4](modules.md#m5-4)).
A bodyless `type N` is refused. A `type` declared in a function body is scoped to that
body.

```vl
type Id = i32
const a: Id = 3
const b: i32 = a
print(b) // prints 3
```

```vl
type Point // refused: A type alias requires a body
```

> Why: An alias is another name for its type, so the two are interchangeable everywhere, and a
> message still names the spelling written at that position. A nested named `function` is legal in
> a body, so a `type` is too, scoped as a binding is; a bodyless `type` is refused rather than
> read as an alias of itself.

<a id="t10-2"></a>**T10.2** `type N = new B` makes a nominal type with `B`'s representation. A value crosses
between `N` and `B`, or between two nominal types, only through `as`. An operator does not
mix two different nominal types. It exists to keep apart values that share a representation but
not a meaning, such as an id and a count, at no run-time cost. A literal is admitted directly.

```vl
type Meters = new f64
const m: Meters = 1.0
const n: Meters = 2.0
print(m + n) // prints 3
print((m as f64) / 2) // prints 0.5
```

```vl
type Meters = new f64
type Feet = new f64
const m: Meters = 1.0
const f: Feet = 2.0
print(m + f) // refused: operator '+' mixes Meters and Feet
```

> Why: A nominal type is a check-time brand with no run-time trace: it shares its base's
> representation, so declaring one costs no wasm type. A literal needs no `as` because it has no
> earlier identity to confuse.

> Status: a variable delivered across a brand without `as` is refused, as the rule
> requires, but the message calls the conversion lossy (D4053).

A generic nominal type is branded per instance: `Handle<Texture>` and `Handle<Mesh>` are
distinct types. Brands are erased at run time, so a union of a nominal type and its base, which
`is` could not tell apart, is refused.

```vl
type Handle<T> = new i32
const h: Handle<string> = 4
print(h as i32) // prints 4
```

```vl
type Texture = { t: i32 }
type Mesh = { m: i32 }
type Handle<T> = new i32
const h: Handle<Texture> = 1
const m: Handle<Mesh> = h // refused: `m`: expected Handle<Mesh>, got Handle<Texture>
```

```vl
type Handle<T> = new i32
function f(h: Handle<string> | i32): boolean { return h is i32 } // refused: union members 'Handle<string>' and 'i32' have the same runtime representation
```

> Why: A handle to one kind of resource passed where another kind is expected is the mistake a
> nominal type exists to catch, and a brand that cost a run-time tag would not be free.

## <a id="t11"></a>T11. `typeof` in a type

<a id="t11-1"></a>**T11.1** `typeof x`, written where a type is expected, is the type of the value
binding `x`. It exists so a second place can share a type that inference left unwritten. Its
operand is a name, optionally followed by field steps (`typeof cfg.theme`); a call, an index, a
`?.` step or any other expression is a parse error, naming what an operand may be. The name resolves as a read of it at that
position would ([S1](statements.md)): a block binding is visible from its declaration on, a module
binding and a function everywhere in its module, an imported binding in the importing module, and
in a function signature each parameter is visible to the annotations after it and to the return
type. A name that resolves to a type, or to nothing, is refused.

```vl
const defaults = { size: 3, scale: 1.5 }
function area(c: typeof defaults): f64 { return c.scale * 2.0 }
let draft: typeof defaults = { size: 4, scale: 2.5 }
print(area(draft)) // prints 5
print(draft.size) // prints 4
```

```vl
type Point = { x: i32 }
let p: typeof Point = { x: 1 } // refused: `typeof Point`: `Point` names a type, not a value
```

```vl
let a: typeof missing = 1 // refused: `typeof missing`: cannot find name `missing`
```

`typeof` is a word only in this position: before a name where a type is expected
([lexical.md §L3.3](lexical.md#l3-3)). There is no `typeof` value operator: an `is` test asks what
a value holds ([T3](#t3)), so a second spelling of that question would not earn its place.

> Why: Inference leaves types unwritten ([T2](#t2)), including record shapes nobody wants to spell
> out; `typeof` names one by the binding it came from, so a second place shares it without copying
> the spelling. The operand is a name or a field path, as in TypeScript's and Flow's type-position
> `typeof`. An arbitrary expression, as C++'s `decltype` and Zig's `@TypeOf` take, would make a
> type depend on inference over code that never runs. Indexing is a later, additive widening, and
> it will index the type (`(typeof xs)[i]`, as TypeScript's indexed access does), never take the
> type of the expression `xs[i]`. A value `typeof`, as JavaScript has, would be a second spelling
> of `is`.

<a id="t11-2"></a>**T11.2** `typeof x` is `x`'s binding type: its annotation when it has one, and
otherwise the type it is inferred to hold at every read ([statements.md §S2.2](statements.md#s2-2)),
including a width or a record storage its uses choose ([T2.5](#t2-5), [T4](#t4)). It is never a
narrowing: a test or write that narrows `x` ([narrowing.md](narrowing.md)) does not change
`typeof x`, wherever the `typeof` stands. A field step `.f` is the type of field `f` of the record
type before it, as that record's type holds it, inferred fields included ([T4](#t4)); a step
through a nullable, a union, a list, a map, a set or a method is refused, naming the step. An
unannotated `const` of an exact constant ([T2.4](#t2-4)) is its value's literal type where
[T3.2](#t3-2) has one (a string, an integer, `true` or `false`), and otherwise its default type
([T2.2](#t2-2)).
`typeof x` does not read `x`'s value, so `x` need not be assigned where it stands
([statements.md §S2.3](statements.md#s2-3)).

```vl
const mode = "dark"
let m: typeof mode = "dark"
print(m) // prints dark
```

```vl
const mode = "dark"
let m: typeof mode = "light" // refused: `m`: expected "dark", got "light"
```

```vl
let v: i32 | null = 3
if v != null {
  let w: typeof v = null
  print(w == null) // prints true
}
```

```vl
const cfg = { theme: "dark", size: 3 }
function paint(t: typeof cfg.size): i32 { return t * 2 }
print(paint(cfg.size)) // prints 6
```

```vl
const c: { inner: { n: i32 } | null } = { inner: null }
let n: typeof c.inner.n = 1 // refused: `typeof c.inner.n`: `c.inner` is {n: i32} | null, which has no field `n`
```

> Status: `typeof` of a negated integer or boolean constant is refused until [T3.2](#t3-2) builds those
> literal types (D18502).

> Status: `typeof` of a binding whose type comes from what is later written to it (an empty list,
> `Map()`, `Set()`, `null` or no initialiser, [S2.2](statements.md#s2-2)) is refused, naming the
> binding, until [S2.2](statements.md#s2-2)'s solve is built (D18685).

> Why: A type does not depend on where in the flow it is written, so `typeof` reads the binding's
> type, never the narrowed type of one read, as C++'s `decltype` of a name gives the entity's
> declared type. A constant is its value written in place ([T2.4](#t2-4)), so the type naming it is
> that value's literal type, as TypeScript gives a `const` of a literal; Flow gives a `let` of a
> literal its base type. Both doors are one-way. Reading the narrowed type would refuse
> `if v != null { let w: typeof v = null }` above, and giving a constant its base type would refuse
> `const mode = "dark"; let m: typeof mode = mode; function f(s: "dark" | "x"): string { return s }; print(f(m))`.

<a id="t11-3"></a>**T11.3** A `typeof` whose type holds a type variable not bound where it stands
is refused, whatever the operand: a generic function ([T9.1](#t9-1)), a binding that keeps one's
generic type ([T9.3](#t9-3)), a function or lambda with an unannotated parameter
([T9.5](#t9-5)), or a record field holding one. A named function otherwise gives its function type
([T8.1](#t8-1)), its return included when inferred. Inside a function, `typeof p` of a parameter is
its type there: its annotation, a type parameter included, or for an unannotated parameter its
hole, so `function f(a) { let b: typeof a = a }` types `b` at each instance as `a` is.

```vl
function add(a: i32, b: i32) { return a + b }
const op: typeof add = (a: i32, b: i32) => a * b
print(op(3, 4)) // prints 12
```

```vl
function id<T>(x: T): T { return x }
let g = id
const h: typeof g = id // refused: `typeof g`: `g` holds a generic function, so it names no one type here
```

```vl
function id<T>(x: T): T { return x }
const r = { f: id }
let h: typeof r.f = id // refused: `typeof r.f`: `r.f` holds a generic function
```

```vl
function first(a) {
  let b: typeof a = a
  return b
}
print(first(3)) // prints 3
print(first("s")) // prints s
```

> Status: in a signature, `typeof` of an unannotated parameter (`function g(a, b: typeof a)`) is
> refused; write a type parameter (D18684). A nested function's or lambda's signature naming,
> through `typeof`, a binding whose type is a type variable of the function around it
> (`function f(a) { const g = (x: typeof a) => x }`) is refused too (D18686); writing the type
> parameter itself runs. Where the refusal is met while a return type is inferred, it surfaces as
> "cannot infer a return type".

> Why: A type annotation names one type, and a generic function stands for one type per
> instantiation; a generic type in an annotation exists in VL only as an inferred binding type
> ([T9.3](#t9-3)). The refusal reads the resolved type, so naming the same function through a
> binding or a field cannot get past it. An instantiation form (`typeof id<i32>`) is the additive
> widening. A parameter's hole is bound wherever the parameter is visible, so naming it is
> deleting `<T>` from `function f<T>(a: T) { let b: T = a }`, which [T9.5](#t9-5) says changes nothing.

<a id="t11-4"></a>**T11.4** A place typed with `typeof x` is not one of `x`'s uses: a delivery or a
write to it does not choose `x`'s type ([statements.md §S2.2](statements.md#s2-2),
[T2.5](#t2-5)). A `typeof` whose resolution needs itself is refused, naming the cycle: a binding
typed by `typeof` of itself, or bindings whose annotations, initialisers or inferred returns
reach each other through `typeof`, at any depth inside a type. Where annotations form the cycle, the refusal names
its path; through an initialiser, it names the binding. `typeof f` inside the body of `f` is resolved as a recursive call to `f` is.

```vl
let n = 1
let m: typeof n = n
function g(x: i64): i64 { return x }
print(g(n)) // prints 1
const k: i64 = m
print(k) // prints 1
```

```vl
const a: typeof b = 1
const b: typeof a = 2 // refused: `typeof a`: the type of `a` depends on itself (a → b → a)
```

> Status: a named nested function's signature naming, through `typeof`, a local its block
> declares (`const c = 4; function inner(x: typeof c)`) is refused, since the function binds before
> the local does (D18687). A cycle through a lambda initialiser (`const h = () => k;
> const k: typeof h = h`) is refused as "cannot infer a return type", not naming the binding.

> Why: The place takes `x`'s type, so a delivery to it would only restate that type; counting it as
> a use would make `x`'s type an equation over itself. A cycle has every type as a solution, and
> the program states none; TypeScript refuses the same cycle.

<a id="t11-5"></a>**T11.5** `typeof x` is a type atom, so it composes with every type operator
under the usual precedence. Its operand ends at its name path, so a following `[]` applies to the
whole `typeof xs`: `typeof xs[]` is `(typeof xs)[]`. `readonly typeof xs` marks the type `xs` has
([T4.9](#t4-9), [T6.2](#t6-2)); `&` and `|` bind looser (`typeof x | null`). It takes no type
arguments. Across modules, `typeof` of an imported binding is the type its module gives it
([modules.md §M7.1](modules.md#m7-1)). A `typeof` is written in a type alias's body as anywhere
else.

```vl
const xs = [1, 2]
let grid: typeof xs[] = [xs, [3]]
let maybe: typeof xs | null = null
print(grid.length) // prints 2
print(maybe == null) // prints true
```

```vl
const ys: i32[] = [1, 2]
function total(v: readonly typeof ys): i32 { return v.length }
print(total(ys)) // prints 2
```

```vl
const origin = { x: 0, y: 0 }
type Point = typeof origin
const p: Point = { x: 3, y: 4 }
print(p.y) // prints 4
```

```vl
const r = { a: 1 }
let v: readonly typeof r = r // refused: `readonly typeof r`: `readonly` describes a list
```

> Status: `readonly` over anything but a list is not built ([T4.9](#t4-9)), so `readonly typeof r`
> of a record is refused.

> Why: One atom under the existing precedence adds no grammar rule a reader must learn, and the
> suffix binding is TypeScript's. It is one-way: once `typeof xs[]` means `(typeof xs)[]`, reading
> it as the type of `xs[]` would change every such annotation. An export's type is already in its
> module's interface, so `typeof` of an import reads it there and needs no annotation on the export.
