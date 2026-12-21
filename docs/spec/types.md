# Types

VL is statically and structurally typed. Every value has one type that `vl check`
knows, and there is no `dynamic` type. Annotations are never required where inference
can decide.

> Why: Inference hides types without leaving any open: an unannotated place's type is a hole that
> resolves to a concrete type, and there is no untyped escape hatch.

This chapter covers primitive types, literals and unions. Records, nullable types, lists and maps
are in [records.md](records.md); function types, generics, aliases, nominal types and `typeof` are
in [functions.md](functions.md).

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

> Status: **[planned]** VL gets the unsigned value types `u32` and `u64`. They are not built:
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
the out-of-range trap of [T6.1](records.md#t6-1), at whatever type the read is delivered to.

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
bytes. `s.cpLen()` is its length in code points; `std:str`'s `codePoints` lists them. Its bytes
are UTF-8 when it comes from a literal or `std:utf8`'s `decodeUtf8`, and stay UTF-8 through `+`
and a hole whose parts are; a `slice` that splits a code point, `std:bytes`'s
`decodeUtf8Unchecked` and a `std:io` read can hold bytes that are not, which
`decodeUtf8(s.bytes())` checks.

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
> constant ([T11.2](functions.md#t11-2)). A string literal is the other way round ([T2.7](#t2-7)).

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
value its digits spell. A union with an `i32` member and no `i64` member is an `i32` context,
even beside a literal member wider than `i32`; one with no `i32` or `i64` member and a float
member is a float context, even beside an integer literal member wider than `i32`; one with no
`i32` member and an `i64` member, or with no integer or float member and an integer literal member
wider than `i32`, is an `i64` context; one with both an `i32` and an `i64` member reads a radix
literal of 32 bits or fewer as the value its digits spell, which lands at `i64` where `i32` cannot
hold it ([T3.1](#t3-1)), and a wider one standing alone as the `i64` with those bits, even beside a
float member; a constant tree's leaves there are values (below). A negated radix literal is that
value negated; a negated wider leaf at a union with both an `i32` and an `i64` member negates its
`i64` at 64 bits, as at `i64`, so `-0x8000000000000000` there is the `i64` minimum. The door is one-way: reading `0xFFFFFFFF` at the literal member
would change what `print(a)` prints below, reading a float-context union's radix literal as a
pattern would change what `print(d)` prints, and reading a wider leaf at a union with both integer
members as its value would change what `print(z)` prints. At a float destination or beside a float the float
must hold that value exactly, as it must a decimal integer literal, and a value it does not hold
is refused (`not exact at f64`, or `at f32`); only `as f32` / `as f64` rounds it. A radix
constant tree in a context that reads a radix literal as the value its digits spell (a float
context, or a union with both an `i32` and an `i64` member, whatever its leaves' widths) computes exactly, as a decimal
constant tree does ([E9.1](expressions.md#e9-1)), with integer division and with `>>>`, which
has no exact value, at its left operand's width ([E6.1](expressions.md#e6-1)), 64 bits for a
left operand that holds a radix leaf outside a shift's count (a radix literal read as a value has no width of its own, and 64 bits holds every radix
literal; a decimal left takes its type with no context, [T2.1](#t2-1); a join takes its widest arm's
width, as any join does, since there is no target width to take as `as%` has), and then
lands as its value does, so a value no member holds is refused;
elsewhere, except under `as%` ([E8.4](expressions.md#e8-4)) and as a cast's operand, which takes
the cast's width ([E8.1](expressions.md#e8-1)), it computes at its context's width
and wraps. At whichever width it computes, a radix tree is computed whole: no decimal part of it
folds, or is refused, on its own, so `(1 << 31) - 0x1` at `i32` is 2147483647, not a refused
2147483648 less one. A radix literal that is only a shift's count makes no tree a radix tree, since
a count chooses no width ([E6.1](expressions.md#e6-1)), so `1 << 0x1F` at `i32` is refused as
`1 << 31` is; and a decimal leaf `i32` does not hold makes the tree `i64`, as a wider pattern is,
so an `i32` context refuses it whatever its value: `2147483648 - 0x1` at `i32` is refused. That door is one-way too:
computing at 32 bits would change what `print(e)` and `print(p)` print, and computing at 64 bits
what `print(s)` and `print(v)` print; giving a decimal left operand of `>>>` 64 bits, or a radix
one 32, would change what `print(q)` and `print(n)` print; and folding a decimal part on its own
would refuse `i` and `j`.

```vl
const a: 4294967295 | i32 = 0xFFFFFFFF
print(a) // prints -1
const b: 4294967295 | f64 = 0xFFFFFFFF
print(b) // prints 4294967295
const c: i64 | i32 = 0xFFFFFFFF
print(c) // prints 4294967295
const d: 1 | f64 = -0xFFFFFFFF
print(d) // prints -4294967295
const e: i64 | i32 = 0xFFFFFFFF + 1
print(e) // prints 4294967296
const p: i64 | i32 = 0x7FFFFFFF * 0x7FFFFFFF
print(p) // prints 4611686014132420609
const h: 4294967295 | f64 = 0x8000000000000000
print(h) // prints 9223372036854776000
const s: f64 = 0x7FFFFFFFFFFFFFFF + 1
print(s) // prints 9223372036854776000
const v: f32 = 0x7FFFFFFFFFFFFFFF + 1
print(v) // prints 9223372000000000000
const n: i64 | i32 = -0x1 >>> 1
print(n) // prints 9223372036854775807
const q: f64 = -1 >>> 0x1
print(q) // prints 2147483647
const u: i64 | i32 = (-1 >> 0x1) >>> 1
print(u) // prints 2147483647
const z: i64 | i32 | f64 = 0x8000000000000000
print(z) // prints -9223372036854775808
const w: i64 | i32 | f64 = 0x7FFFFFFFFFFFFFFF + 1
print(w) // prints 9223372036854776000
```

```vl
const t: i64 | i32 = 0x7FFFFFFFFFFFFFFF + 1 // refused: constant 9223372036854775808 fits no member of i64 | i32
```

```vl
const g: 1 | f64 = 0xFFFFFFFFFFFFFFFF // refused: `g`: expected 1 | f64, got 0xFFFFFFFFFFFFFFFF — constant 18446744073709551615 is not exact at f64
```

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
const q: f32 = 0xFFFFFFFF + 1
print(q) // prints 4294967300
```

```vl
const i: i32 = (1 << 31) - 0x1
print(i) // prints 2147483647
const j: i32 = 2147483647 + 1 + 0x0
print(j) // prints -2147483648
print((2147483647 + 1 + 0x0) as i32) // prints -2147483648
```

```vl
const u: i32 = 1 << 0x1F // refused: constant 2147483648 overflows i32 — write 0x80000000 for its bit pattern
const o: i32 = 2147483648 - 0x1 // refused: constant 2147483648 overflows i32 — write 0x80000000 for its bit pattern
```

```vl
const b: f32 = 0xFFFFFFFF // refused: `b`: expected f32, got 0xFFFFFFFF — constant 4294967295 is not exact at f32
```

```vl
const r: f64 = 0x7FFFFFFF * 0x7FFFFFFF // refused: constant 4611686014132420609 is not exact at f64
```

```vl
const k: i32 = 3000000000 // refused: constant 3000000000 overflows i32 — write 0xb2d05e00 for its bit pattern
```

> Why: A radix literal is where a programmer writes bits, so it is read as a pattern at its
> destination's width, as in Java, and `const k: i32 = 0xb81a1aaa` needs no cast; a decimal
> literal states a value and must fit the range. A union holding both a 32-bit integer and a
> wider literal reads the pattern at `i32`, as the integer member the programmer named, since a
> literal member is a value the programmer may also have meant as the bits; no reference
> language has such a union. Beside both integer widths only a pattern of 32 bits or fewer is
> ambiguous between the members, so a wider literal standing alone is a pattern there, as
> everywhere; a tree over it computes exactly, so its leaves are values, and the two differ only
> for literals from 2^63. Hex is used for integer bits, not float
> arithmetic, so a float context reads the value its digits spell, as C, Go and JavaScript do. A
> union's typed members decide its context; a literal member decides only when the union has no
> `i32`, `i64` or float member. A radix tree computes at a fixed width (32 or 64 bits) in a
> pattern context, whole, as Java computes an `int` expression: the programmer who writes
> `(1 << 31) - 0x1` has written bits that wrap, and checking its decimal part alone would refuse
> them. A count's spelling chooses no width, so a radix count makes no pattern. A decimal leaf
> states a value, and one `i32` cannot hold chooses the wider type, so it never wraps silently.
> In a value context a radix tree is a value, exact with integer division, as Go's untyped
> constants and Zig's `comptime_int` are, and refused where its use cannot hold it exactly, as
> VL's decimal trees and single radix leaves are ([T2.2](#t2-2)); C# refuses an overflowing
> constant rather than wrapping it. Wrapping at 2^64 would give a float context a pattern meaning
> it does not have. Java wraps here but wraps a decimal tree alike; Swift and JavaScript
> compute in the float; Rust refuses an integer literal at a float.

> Status: a negated radix literal wider than 32 bits at a union with both an `i32` and an `i64`
> member is read as its value and refused (`-0xFFFFFFFFFFFFFFFF` there, D19942).

> Status: a pattern-context radix tree over a decimal `const` checks the `const` against the
> use's width first, so `const K = 2147483647 + 1; const x: i32 = K | 0x0` is refused where the
> tree written in place wraps (D19986); and a radix count still changes what a float context
> admits, `-3000000000 >>> 0xB` at `f64` folding where `-3000000000 >>> 11` is refused (D19989).

> Status: a radix constant tree beside a float operand is
> rounded where the float does not hold its value, rather than refused (D19907); and one holding
> `>>>` in a float context is not folded, so it is rounded at `f64` and refused as `i64` at `f32`
> (D19928). The acceptance grid is `scripts/oracle/radix-float-grid.ts`.

<a id="t2-4"></a>**T2.4** An unannotated `const` whose initialiser is a literal, or arithmetic over
literals and such `const`s, is an exact constant with no single type. Every read of it is
that value written in place, and takes the type its context asks for, or otherwise the
default of [T2.1](#t2-1) or [T2.2](#t2-2). A use whose type cannot hold the exact value is refused. A constant
keeps the kind of its spelling: one spelled as a float, or built by arithmetic with one, never
reaches an integer type implicitly, even when its value is whole. Write the integer, or convert
with `as`. The operators that build a constant are in [expressions.md](expressions.md) [§E9](expressions.md#e9).
For `typeof` of an exact constant, see [T11.2](functions.md#t11-2).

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
refused ([T6.2](records.md#t6-2), [T4.5](records.md#t4-5)) unless the return says `: string[]` or the record's type. Writing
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
its own type, else its nearest lossless widening ([T2.6](#t2-6)), `i64` before `f64`. An integer
literal (a negated one included) whose literal type is a member of the union, its value read in
the union's context ([T2.3](#t2-3)), lands in that member, before any widening. An integer
constant, its value read in the union's context, that no integer member holds lands in a float member that holds it exactly
([T2.2](#t2-2)), and in `f64` where both an `f32` and an `f64` member do. A list
lands where its element would, and a function that fits several function members only through
its `?` tail lands in the member of its full arity ([T8.3](functions.md#t8-3)). A value whose type selects
none is refused: an empty list literal
delivered to a union with more than one list member, at any delivery (a binding, a return, an
argument, a store, a field, an element), and a function with an un-annotated parameter that fits
more than one function member ([T8.3](functions.md#t8-3)). A union with one list member takes an empty list,
and so does a join whose other arm fixes the element. The door is one-way: another choice would
change what `v is i64`, `x is 1` and `w is f64` print below.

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
const w: f32 | f64 = 2147483648
print(w is f64) // prints true
```

```vl
const u: f32 | f64 = 9007199254740993 // refused: `u`: expected f32 | f64, got 9007199254740993 — constant 9007199254740993 is not exact at f64
```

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
const v: i32[] | string[] = [] // refused: an empty list delivered to `i32[] | string[]` has no type, since the union has more than one list member
```

> Why: A union is a set, so its declaration order may not pick a member; the value's own type
> does, by the widening it would take anyway, and a value whose type names no member is refused.
> A list and its elements always agree on the member.
> An integer literal states a value, so where its own literal type is a member it is that member's
> value, as it is at a destination that names only the literal ([expressions.md §E13.2](expressions.md#e13-2));
> landing it at a wider member would make `x = 1; x is 1` false in `1 | 2 | f64` though it is true
> in `1 | 2`. A typed `i32` holding 1 still widens to the `f64` member, because its type, not its
> value, chose it ([T3.6](#t3-6)). TypeScript narrows an assigned `1` to `1` in `1 | 2 | bigint`;
> it reduces `1 | 2 | number` to `number`, as VL absorbs `1 | 2 | i32` into `i32`.
> An integer constant that both floats hold lands in `f64`, the default float, which loses nothing,
> is where a float constant delivered alone lands, and is where [T2.6](#t2-6) widens an `i32`;
> `f32` is a storage choice the program names.

> Status: an integer constant past `i32` that both floats hold, in a list delivered to
> `f32[] | f64[]`, is refused (D19923).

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

`x is 2` is a type test first. When `x`'s type has a member of the literal's type, the test holds
only for a value of that member equal to 2, which narrows to the literal. Otherwise, when it has
an integer member, the test holds for a value of an integer member equal to 2, the literal
converted to it, and that member keeps its type. When `x`'s type has no integer member, the test
holds for a value of the float member a delivery lands the literal in (`f64` over `f32`,
[T3.1](#t3-1)) equal to it, the literal converted to that member, and narrows to that member.
The same holds for a set of integer literals of one type.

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

The members are those of `x`'s type where it is tested (a type parameter read as its argument, as
at each instance, [expressions.md §E8.7](expressions.md#e8-7)), not of the type a value had before
it was converted to it: an `f64` passed as `i32 | f64` is the `f64` member.

```vl
type L = 1 | 2
function h(x: i32 | f64) {
  if x is L { print("hit") } else { print("miss") }
}
const d: f64 = 2.0
h(d) // prints miss
h(2) // prints hit
```

> Open question: a set mixing integer types (`1 | 3000000000`) has no one literal type. Today a
> test of it over an integer is a loud emit refusal (D19079).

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
> with distinct integer and float members. A number of another type than the literal holds its
> value but is not of the literal's type, so it keeps its own. The door is one-way: answering
> `false` for an `i64` holding `2` would change what `f(2)` prints.

<a id="t3-4"></a>**T3.4** `x is T` is true when the value of `x` fits `T`. It tests the value, not the
declaration the value was built from. When `T` is a literal type, `is` is a value test, and
over a type with integer and float members a numeric literal selects the member of its own kind
first ([T3.3](#t3-3)). Over a type with an integer member, `==` reads a number literal at that
member too, and compares numbers of one type ([expressions.md §E3.1](expressions.md#e3-1)), so the
two agree: a float holding `2.0` is neither `== 2` nor `is 2`. Over a union of floats, both read
the literal at the member a delivery lands it in, `f64` over `f32` ([T3.1](#t3-1)), and compare by
value there, so an `f32` holding `2.0` in an `f32 | f64` is neither `== 2` nor `is 2`, and an
`f64` holding `2.0` is both, and narrows to `f64` under `is`. A literal map key is delivered at
the same member ([records.md §T7.3](records.md#t7-3)). `==` narrows nothing.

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

> Why: `==`, `is` and a map key read a number literal at one member, so the three agree wherever
> the values are comparable. `==` does not compare across number types, because a strict map key
> could not agree with it: `i32` 2 and `f64` 2.0 are two keys. The door is one-way: by-value `is`
> would change `g() is 2` to true, and the narrowing to `f64` would be lost.

```vl
const y: i32 | f64 = 2.0
print(y == 2) // prints false
print(y is 2) // prints false
print(y == 2.0) // prints true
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

A record `T` with a field the record a value is held at does not declare is within no arm of it,
so `a1 is B` with `a1: A` above is refused ([narrowing.md §N2.2](narrowing.md#n2-2)).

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
([statements.md §S6.4](statements.md#s6-4)), the returns of a function with no written return type,
the results of the functions a call through a function value may run, as
[functions.md §T9.14](functions.md#t9-14) combines them)
have the union of their types; two records join by [records.md §T4.10](records.md#t4-10). Each function's result at that call is a typed value, so a literal one
function returns does not adopt another's type there: `[one, two]` with `one(a)` returning `a + 1`
and `two(a)` returning `2.5` is called at `i32 | f64`, as `if k { one(a) } else { two(a) }` is. A numeric literal joined with a typed numeric value adopts that
value's type when it fits: an integer literal when the type holds it exactly, a float literal at
`f64`, and at `f32` when `f32` holds its nearest value ([T2.2](#t2-2)), rounding as
`let x: f32 = 0.1` does. A literal that does not fit keeps its default type ([T2.1](#t2-1),
[T2.2](#t2-2)), and the join widens to that type where [T2.6](#t2-6) converts the typed value's type
to it: `i32` beside `2.5` is `f64`, and beside `3000000000` is `i64`. Where no such conversion
exists, the two types are members of the join: `i64` beside `2.5` is `i64 | f64`. At a destination
each arm is delivered to it ([expressions.md §E13.2](expressions.md#e13-2)), so these join types
apply where there is none. The door is one-way: a member join would change what `k` below prints.
At a destination, one numeric type included, a numeric literal arm is delivered alone only onto a
member that is its literal type (a literal member, [T3.1](#t3-1); a float literal never is one,
[T3.3](#t3-3)); beside a typed arm it otherwise takes the join's number, as the same join bound to a
`const` first does: `if c { 0.1 } else { x32() }` and `[0.1, x32()]` into `1 | f64 | f32` land
`0.1` at `f32`, and into `f64` are `0.1` rounded to `f32`. The door is one-way: landing `0.1` at
`f64` would change what `a is f32` prints below. A typed arm, and an arm of a join whose arms are
all literals, is delivered at the member its own type selects ([T3.1](#t3-1)): `if c { 3 } else
{ 2.5 }` into `i32 | f64` lands `3` at `i32`, and landing it at the join's `f64` would change what
`w is i32` prints below. A numeric `else if` link, and a numeric value `if` or `match` that is an arm's
value, is a join of its own: it has the type it would have bound to a `const` first, and that
value is delivered as one. This door is one-way: landing a literal arm at its own number would
change what `y is f64` prints below.
The rule is the same in every join form. A numeric union is delivered to one numeric type only when
the conversion is exact for every member. Arithmetic on a numeric union is specified in
[expressions.md](expressions.md).

> Status: an `f32` beside a float literal `f32` cannot hold keeps `f32` as a member:
> `if c { x } else { 1e40 }` with `x: f32` is `f32 | f64`, not `f64` (D18742).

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

```vl
function inc(a) { return a + 1 }
function half(a) { return a / 2.0 }
function g() {
  const xs = [inc, half] // a call through xs is i32 | f64
  print(xs[0](4) / 2) // prints 2
  print(xs[1](4) / 2) // prints 1
}
g()
```

```vl
function one(a) { return a + 1 }
function two(_a) { return 2.5 }
function g(a: i32) {
  const xs = [one, two] // two's 2.5 is a typed f64 at the call, so one's result stays i32
  const v = xs[0](a)
  print(v is f64) // prints false
  print(v / 2) // prints 2
}
g(4)
```

```vl
function inc(a) { return a + 1 }
function half(a) { return a / 2.0 }
function g() {
  const xs = [inc, half]
  const r: i32 = xs[0](4) // refused: `r`: expected i32, got i32 | f64
}
```

The door is one-way for a call through several functions too: widening the call would change what
the first `g` above prints.

> Status: a set of un-annotated functions one of which returns a nullable is refused at build
> (D19064). A call followed by a write into its set of a function with a wider
> result is refused ("write the lambda before this call"), though
> [functions.md §T9.14](functions.md#t9-14) counts it (D18931).

> Why: No annotation should be required, and two typed values keep apart because each carries a type
> an annotation chose; a literal that does not fit chose only its kind, so the join meets it where
> [expressions.md §E2.2](expressions.md#e2-2) meets two operands, and `x ?? 0.5` divides as
> `x + 0.5` does. Operators compute at each member's own type, as Julia dispatches, so `i64 | f64`
> stays exact and `is` still answers after arithmetic. With no typed arm a literal adopts nothing,
> so each arm of an all-literal join keeps its own type and lands at its member; only a literal
> that adopted a typed arm's number is its hoisted twin. Swift instead infers `Double` for `3`
> beside `0.14159`. Every join form follows one rule, so
> rewriting `??` or a list literal as the `if` it spells never changes what a program prints.
> Beside a typed `f32`, a float literal rounds to `f32` even at an `f64` destination, because its
> hoisted twin does; write `0.1 as f64`, or make the typed arm `f64`, to keep the literal exact.
> Prior art: a literal adopting the other value's type is Go's untyped constants (with the same
> representability test, though Go refuses a misfit), Swift's literal typing and Rust's, where an
> unsuffixed integer or float literal takes the type its context uniquely determines (the Rust
> reference, "Literal expressions"). Widening two typed numbers at a join is Java's and C#'s numeric
> promotion without its lossy pairs (`long` with `double`); Go, Swift, Rust and Kotlin refuse the mix.
> A union where no exact conversion exists has no direct precedent; Julia comes nearest, since its
> branches keep their own types and arithmetic dispatches on the member.
> A call through several functions has the union of their results, as TypeScript types a call
> through a union of function types and Crystal a call on a union receiver; Rust, OCaml, Go and
> Zig refuse a list of functions whose results differ.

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
