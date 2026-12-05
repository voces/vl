# Types

VL is statically and structurally typed. Every value has one type that `vl check`
knows, and there is no `dynamic` type. Annotations are never required where inference
can decide.

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "Fully typed, no `dynamic`".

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
> U1 = A, [DECISIONS.md §"`u32` and `u64` are value types"](../../DECISIONS.md#u32-and-u64-are-value-types-owner-rulings-u1u4-2026-10-03-and-2026-10-04)). They are not built:
> `const a: u32 = 3` is refused with "unknown type 'u32'".

<a id="t1-2"></a>**T1.2** Integer arithmetic wraps on overflow. `MIN / -1` and division by zero trap. The
operators are specified in [expressions.md](expressions.md).

> Ruling: owner 2026-09-07, [DECISIONS.md §"Integer overflow wraps by default; `MIN / -1`
> still traps"](../../DECISIONS.md#integer-overflow-wraps-by-default-min---1-still-traps-owner-2026-09-07).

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
let b: u8 = 1   // refused: `u8` is a storage type, not a value type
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

> Ruling: owner 2026-09-04, [DECISIONS.md §"`x as u8` is the i64 → i32 narrowing with a
> byte-sized domain"](../../DECISIONS.md#x-as-u8-is-the-i64--i32-narrowing-with-a-byte-sized-domain-owner-2026-09-04); owner 2026-11-12 (a),
> [DECISIONS.md §"A sub-word field of a `flat` record has storage semantics"](../../DECISIONS.md#a-sub-word-field-of-a-flat-record-has-storage-semantics-owner-ruling-a-2026-11-12--d15978) (D15978), for `i8`,
> `u16` and `i16`.

<a id="t1-4"></a>**T1.4** `void` is a unit type, not `null`. A void call is a statement. Its result cannot
be bound. A function value returning any type is assignable where a function returning
`void` is expected. A type parameter may be instantiated at `void`. `void` is not storable:
there is no `void[]`, no `void | T`, no `void` field and no `void` map value.

```vl
function call<T>(f: () => T): T { return f() }
call(() => print(5)) // prints 5
```

```vl
function f() { }
const v = f()   // refused: cannot bind the void result of 'v'
```

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "`void` is a real type in the lattice".

> Status: `vl check` refuses a `void` field but accepts `void[]`, `Map<K, void>` and
> `void | T` written in an annotation. The first two then fail at build time, and the
> union is refused only when it is read (D4052; the inferred face, D1993, is refused at the binding).

<a id="t1-5"></a>**T1.5** `never` has no values. It may be written only as a result: a function's or an
`extern function`'s declared return type, or the result of a function type
(`(string) => never`). A `never` function must end every path in another never-returning call,
such as `__trap__(msg)`, or in a `while true` that no `break` leaves. A call to one ends the path it is on, so a branch that calls it does not
contribute to the type of an `if` or `match`.

```vl
function fail(msg: string): never { __trap__(msg) }
function f(c: boolean): i32 { return if c { 1 } else { fail("no") } }
print(f(true)) // prints 1
```

```vl
function f(x: never) { }   // refused: `never` has no values, so it is legal only as a function's declared return type
```

> Ruling: owner 2026-09-22, [DECISIONS.md §"A call that never returns ends a path, through a
> `never` type — and only a declared one"](../../DECISIONS.md#a-call-that-never-returns-ends-a-path-through-a-never-type--and-only-a-declared-one-owner-2026-09-22--d1972-plumb-pl-007-follow-up) (D1972).

<a id="t1-6"></a>**T1.6** `boolean` is not a number. No operator converts it implicitly. `b as i32` gives
`0` or `1`.

```vl
const b = true
print((b as i32) + 1) // prints 2
```

```vl
const b = true
print(b + 1)   // refused: operator '+' is not defined for boolean and i32
```

> Ruling: owner 2026-09-29 (C), [DECISIONS.md §"A `boolean` is never a number; `as`
> converts it"](../../DECISIONS.md#a-boolean-is-never-a-number-as-converts-it-owner-ruling-c-2026-09-29--d3218) (D3218).

<a id="t1-7"></a>**T1.7** A `string` is UTF-8 text whose bytes a program cannot change: an index assignment is
refused. `s.length` is its length in bytes, `s[i]` is the byte at index `i` as an `i32` (out of
range, it traps),
`s.slice(a, b)` is the substring of bytes `a` up to `b`, and `s.bytes()` is a fresh `u8[]` of its
bytes. `s.cpLen()` is its length in code points; `std:str`'s `codePoints` lists them.

```vl
const s = "héllo"
print(s.length)      // prints 6
print(s[1])          // prints 195
print(s.slice(0, 1)) // prints h
print(s.cpLen())     // prints 5
```

```vl
let s = "abc"
s[0] = 65   // refused: index assignment on a string: strings are immutable
```

```vl
const s = "abc"
print(s[5]) // traps
```

Cost: `s.slice(a, b)` shares the string's bytes and copies none; `s.bytes()` copies them.

> Ruling: [DECISIONS.md §"Memory, runtime & object model"](../../DECISIONS.md#memory-runtime--object-model), "A `string` is UTF-8 BYTES behind a
> slice header, and the surface is BYTE-INDEXED"; coordinator 2026-12-05 (stated in the spec).

## <a id="t2"></a>T2. Literals and inference

<a id="t2-1"></a>**T2.1** An integer literal with no context is `i32`. A decimal literal outside the `i32`
range and inside `i64` is `i64`. A literal outside `i64` is refused.

```vl
let a = 0
let big = 3000000000
print(big) // prints 3000000000
```

```vl
print(9223372036854775808)   // refused: integer literal … overflows i64
```

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "Bare literals default to their base type".

<a id="t2-2"></a>**T2.2** A literal with a fraction or an exponent is `f64` with no context. It is admitted
in an `f32` context when `f32` holds the nearest representable value. An integer literal is
admitted in a float context only when the float holds it exactly.

```vl
const x: f32 = 0.1
// diverges: D18496
print(x) // prints 0.1
```

```vl
const x: f32 = 16777217   // refused: constant 16777217 is not exact at f32 — write it as a float literal to round it
```

A float literal at `f32`, written or adopted (`[0.1, x]` with `x: f32`), rounds once to the
nearest `f32` to its decimal value, never through `f64`.

```vl
const x: f32 = 1.000000178813934326171874999
print(x as f64) // prints 1.0000001192092896
```

> Status: an `f32` renders through its `f64` widening, so the first example prints
> `0.10000000149011612` (D18496).

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "A literal in an f32 context is admitted when
> f32 holds the best…", reconfirmed by the owner 2026-12-05 ("we should hold the intention
> regardless").

<a id="t2-3"></a>**T2.3** A hex, binary or octal literal is a bit pattern. In an `i32` context, a pattern
of 32 bits or fewer is the `i32` with those bits. In an `i64` context it is the
zero-extended value. A wider pattern is `i64`. A radix literal in a float context is the
value its digits spell. At a float destination or beside a float the float must hold that
value exactly, as it must a decimal integer literal; only `as f32` / `as f64` rounds it. A
radix constant tree read at an `f64` computes at 64 bits, with integer division, and then
converts.

```vl
print(0xFFFFFFFF)        // prints -1
const m: i64 = 0xFFFFFFFF
print(m)                 // prints 4294967295
print(0x1_0000_0000)     // prints 4294967296
print(0xFF as f32)       // prints 255
print(1.5 + 0xFFFFFFFF)  // prints 4294967296.5
print(0xFFFFFFFF as f32) // prints 4294967296
const y: f64 = 0xFFFFFFFF / 2
print(y)                 // prints 2147483647
```

```vl
const b: f32 = 0xFFFFFFFF   // refused: constant 4294967295 is not exact at f32
```

```vl
const k: i32 = 3000000000   // refused: constant 3000000000 overflows i32 — write 0xb2d05e00 for its bit pattern
```

> Ruling: owner 2026-09-04, [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics) (first bullet, the hex
> bit-pattern rule). Owner 2026-11-15 (lane O's spec questions 1 and 2): a float context reads
> the digits' value, exactly except under `as`; a tree at `f64` computes at 64 bits, which
> reverses D14990's `f64` clause.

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

```vl
const n = 1000
const k: i32 = n
print(k) // prints 1000
```

> Status: a whole-number float constant read through a `const`, or built by arithmetic, is
> accepted at an integer type (D18499). `const k: i32 = 1e3` written in place is refused.

```vl
// diverges: D18499
const c = 1e3
const k: i32 = c   // refused: `c` is a float
```

```vl
// diverges: D18499
const d: i32 = 1e3 * 1   // refused: f64
```

```vl
// diverges: D18499
const c = 2.5
const k: i32 = c   // refused: `c` is a float
```

> Ruling: owner 2026-09-29 (C), [DECISIONS.md §"A literal binding takes its type from its
> uses"](../../DECISIONS.md#a-literal-binding-takes-its-type-from-its-uses-owner-rulings-b-then-b--c-for-now-2026-09-29-a-binding-keeps-its-kind-owner-ruling-2026-12-05--d3246-plumb-pl-054pl-056) (D3246); owner 2026-09-30 (A), §"Exact constant arithmetic";
> coordinator 2026-12-05, [DECISIONS.md §"OPEN-QUESTIONS batch 1: five spec questions"](../../DECISIONS.md#open-questions-batch-1-five-spec-questions-coordinator-rulings-2026-12-05), Q7 (b),
> extending the owner's 2026-12-05 kind rule from bindings to constants; this reverses ruling
> A's whole-number clause, and the owner may overrule. It follows Rust; Go and Zig accept a whole
> float constant at an integer type.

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
// diverges: D18493
n = 2.5   // refused: `n` is an integer (from `1`); write `let n = 1.0` to make it a float
```

In a generic body too, a call's pin may widen such a binding within its kind but not change it.

```vl
function sum(xs) {
  let t = 0
  for x in xs { t = t + x }
  return t
}
print(sum([1, 2]))   // prints 3
// diverges: D18493
print(sum([1.5, 2.5]))   // refused: `t` is an integer (from `0`); write `let t = 0.0`, or declare `sum<T>(xs: T[])` and write `let t: T = 0` to follow the element type
```

> Status: the compiler joins a float store into the binding: `let n = 1; n = 2.5` prints `2.5`,
> and `sum([1.5, 2.5])` prints `4` (D18493).

> Ruling: owner 2026-12-05, refining B′: a binding keeps its kind ([DECISIONS.md §"A literal
> binding takes its type from its uses"](../../DECISIONS.md#a-literal-binding-takes-its-type-from-its-uses-owner-rulings-b-then-b--c-for-now-2026-09-29-a-binding-keeps-its-kind-owner-ruling-2026-12-05--d3246-plumb-pl-054pl-056), "A binding keeps its kind": "Kind comes from spelling,
> width from uses. A binding never changes kind"); applied to generic pins by the coordinator,
> 2026-12-05 (D16293's cross-kind case), which the owner may overrule. Owner 2026-09-29 (B′ +
> C), same section as [T2.4](#t2-4). The owner had called the 2026-09-29 ruling
> provisional ("for now"); the 2026-12-05 ruling settles it for `let`.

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
const b: f64 = a   // refused: i64 doesn't fit in f64 — the conversion is lossy
```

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

> Ruling: owner 2026-09-06, open-rulings.md §D1712 (a union is a set); owner 2026-09-02,
> [DECISIONS.md §"A subsumed literal arm COLLAPSES"](../../DECISIONS.md#a-subsumed-literal-arm-collapses-string--err-is-string-through-aliases-and-through-a-unions-arms-x-is-literal-is-a-value-test-everywhere-owner-2026-09-02).

<a id="t3-2"></a>**T3.2** A string literal, an integer literal (a negated one included), `true` and `false`
are also types, each with the one value it spells. A union of literal types is VL's enumeration. There is no separate `enum`.

```vl
type Dir = "n" | "s"
function go(d: Dir): i32 { return if d == "n" { 1 } else { 2 } }
print(go("s")) // prints 2
```

```vl
type Dir = "n" | "s"
function go(d: Dir) { }
go("e")   // refused: argument 1: expected Dir, got string
```

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "Literal unions are the enum idiom".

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
print(s)                       // prints -1
print(f({ ok: true, v: 3 }))   // prints 3
```

> Ruling: coordinator 2026-12-05 ([DECISIONS.md §"OPEN-QUESTIONS batch 1: five spec questions"](../../DECISIONS.md#open-questions-batch-1-five-spec-questions-coordinator-rulings-2026-12-05), Q5 (b)), as the design.

<a id="t3-3"></a>**T3.3** A float literal is not a type. An integer literal type does not admit a float.

```vl
type X = 1.5   // refused: a float literal cannot be a type
```

> Ruling: owner 2026-09-23, [DECISIONS.md §"A float literal is not a type; an integer
> literal type stays distinct from a float"](../../DECISIONS.md#a-float-literal-is-not-a-type-an-integer-literal-type-stays-distinct-from-a-float-owner-2026-09-23--d2221) (D2221).

<a id="t3-4"></a>**T3.4** `x is T` is true when the value of `x` fits `T`. It tests the value, not the
declaration the value was built from. When `T` is a literal type, `is` is a value test.
After a true test, `x` has the narrowed type ([narrowing.md](narrowing.md)). `x !is T` is the negation.

```vl
function f(x: i32 | string): i32 {
  if x is i32 { return x + 1 }
  return x.length
}
print(f(1))    // prints 2
print(f("ab")) // prints 2
```

> Ruling: owner 2026-10-10 (A), D3885 (`is` is structural).

> Ruling: owner 2026-10-12 (Q4 (c)), [DECISIONS.md §"Record arms that share a field name form
> a legal union"](../../DECISIONS.md#record-arms-that-share-a-field-name-form-a-legal-union-q4-c-owner-ruling-2026-10-12--d4056). `u is A` tests whether the value fits `A`, field by field.

> Status: built (D4056). Open gaps, each refused loudly: a true `is` over overlapping arms
> (`{ v: i32 | string } | { v: string }`) does not narrow `x` (D4262); arms whose shared field
> is a `Set` in one and a map in the other (D4263); a field that is a box with a member only some
> of whose values fit (D4265); and a nested-record field only some of whose values fit
> (D4267). One gap is not loud: a read of a field that every arm stores as a nullable integer
> (`{ v: i32 | null } | { v: 1 | null }`) builds an invalid module (D4268). Which arm an inline
> literal fitting several arms builds is an open question (D4056).

**[planned]** `x is A` holds of any record value assignable to `A`, extra fields included. Narrowing
removes every arm assignable to `A`, so a union of `{ x }` and `{ x, y }` is told apart by testing
the record with more fields first. An arm an earlier test already covers is never reached; the
ruling has the `contained-arm-is-test` hint report it, which today reports only a test of a type
contained in another arm, a report that stays. It exists so that every value entering a union
answers at least one test. The door is one-way: reversing it would change what `g(a1)` returns.

```vl
// diverges: D18523
type A = { x: i32 }
type B = { x: i32, y: i32 }
function g(v: A | B): i32 {
  if v is A { return 1 }
  return v.y
}
const b: B = { x: 1, y: 2 }
const a1: A = b
print(g(a1)) // prints 1
```

> Ruling: owner 2026-12-05, OPEN-QUESTIONS Q2 (a), [DECISIONS.md §"`is A` holds of a record with
> more fields than `A`"](../../DECISIONS.md#is-a-holds-of-a-record-with-more-fields-than-a-owner-ruling-2026-12-05--open-questions-q2-a-d18523).

> Status: not built (D18523). `is` answers by the arm a value entered at, so `g(a1)` prints `2`
> today: `a1` is `b`, which entered at the `B` arm.

<a id="t3-5"></a>**T3.5** `A & B` is the type of a value that is both. `!T` is a negation type and may be
written only as the right-hand side of `!is`, or inside an intersection that narrows a
literal union. A negation type in any other annotation is refused.

```vl
type Small = (0 | 1 | 2) & !2
const s: Small = 1
print(s) // prints 1
```

```vl
type N = !string   // refused: `!string` is a NEGATION, which says what a value is not
```

> Ruling: owner 2026-09-06, open-rulings.md §D1773; [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics),
> "Type negation is `!A`, not `not A`".

<a id="t3-6"></a>**T3.6** Two numeric values of different types that meet at a join (`if` arms, `match`
arms, `??`, list literal elements) have the union of their types. A numeric literal joined
with a typed numeric value adopts that value's type when it fits: an integer literal when
the type holds it exactly, a float literal at `f32` or `f64` (at `f32` it rounds, as
`let x: f32 = 0.1` does). A literal that does not fit keeps its default type ([T2.1](#t2-1), [T2.2](#t2-2))
and joins as a member. The rule is the same in every join form. A numeric union is
delivered to one numeric type only when the conversion is exact for every member.
Arithmetic on a numeric union is specified in [expressions.md](expressions.md).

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
function f(c: boolean, a: i32, b: f64): f64 {
  const v = if c { a } else { b }
  return v + 1
}
print(f(true, 1, 2.5))  // prints 2
print(f(false, 1, 2.5)) // prints 3.5
```

```vl
function f(c: boolean, a: i64, b: f64): f64 {
  const v = if c { a } else { b }
  // diverges: D18489
  return v   // refused: expected f64, got i64 | f64 — a member does not convert to f64 exactly; write `x as f64`
}
```

> Ruling: owner 2026-09-30, [DECISIONS.md §"Runtime numbers of different types join as a
> union, and operators dispatch per member"](../../DECISIONS.md#runtime-numbers-of-different-types-join-as-a-union-and-operators-dispatch-per-member-owner-ruling-2026-09-30--d3345-d3363-d3449-d3450) (D3345, D3363). Owner 2026-11-15 (lane O's spec
> question 3): one literal-adoption rule for every join form.

> Status: the refusal of a member that does not convert exactly reads "return type mismatch:
> expected f64, got i64 | f64", with no contract or fix (D18489). The acceptance grid is
> `scripts/oracle/join-grid.ts` (4 literals × 4 types × 4 join forms).

<a id="t3-7"></a>**T3.7** A literal type, and a literal union of one base, admits exactly its base's
operators, and the result has the base type. The exception is `==` and `!=` against a literal
the type cannot hold, which is refused, since the answer is known.

```vl
type K = "a" | "b"
const k: K = "a"
print(k + "x") // prints ax
type N = 1 | 2
const n: N = 2
print(n * 3)   // prints 6
```

```vl
type K = "a" | "b"
const k: K = "a"
print(k == "z")   // refused: cannot compare K with "z" — not a member of the union
```

> Ruling: coordinator 2026-12-05; the exception for string literals is the owner's, DECISIONS.md
> §"A `const` literal is never compared with a literal it cannot equal" (D2198), extended to
> numeric literal types by the coordinator, 2026-12-05.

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

> Ruling: owner 2026-10-08 (C), D3870; [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "Structural
> identity ignores FIELD ORDER — except for flat types" (owner 2026-08-19; a flat type is its
> own type, [T4.8](#t4-8)).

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
separate operator ([expressions.md](expressions.md)).

```vl
type P = { x: i32 }
const a: P = { x: 1 }
const b: P = { x: 1 }
print(a == b) // prints true
```

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "`==`/`!=` are structural (by value), and
> DATA-ONLY".

<a id="t4-4"></a>**T4.4** An object literal must give every field whose type does not admit `null`. A field
whose type admits `null` may be left out and reads `null`. A key may appear only once.

```vl
type O = { a: i32 | null, b: string | null }
const o: O = {}
print(o.a == null) // prints true
```

```vl
type O = { a: i32, b: string | null }
const o: O = {}   // refused: `{}` leaves out `a`, a required field of O
```

```vl
const o = { a: 1, a: 2 }   // refused: key `a` is given twice in this object literal
```

> Ruling: owner 2026-09-23, [DECISIONS.md §"`{}` completes an all-nullable record"](../../DECISIONS.md#-completes-an-all-nullable-record-a--statement-is-an-empty-block-and-refused-owner-2026-09-23);
> owner 2026-10-03 (A), duplicate keys.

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
const w: W = n   // refused: N is not W: they store field `x` differently (`i32` into `f64`), and a record is shared, not copied, so only a fresh record widens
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
bump(l)   // refused: a L cannot be delivered as B here: the assignment on line 3 writes a widened field
```

A read-only field ([T4.9](#t4-9)) states this promise in the type. The tier permits, so it is one-way:
reversing it would break every shared same-storage delivery, such as `show(l)` above.

> Ruling: owner A9 (reads-only), [DECISIONS.md §"Record depth covariance: the reads-only rule,
> field by field"](../../DECISIONS.md#record-depth-covariance-the-reads-only-rule-field-by-field-d2060-2026-09-22) (D2060), as limited since 2026-09-29 to deliveries that share a storage.

> Status: an existing record with more fields than the destination is accepted, and takes its own
> type, so `w.x` below is the `i32` `1` (D18498).

```vl
// diverges: D18498
type B = { x: i32, y: i32 }
type W = { x: f64 }
const b: B = { x: 1, y: 2 }
const w: W = b   // refused: B is not W
```

> Ruling: owner 2026-09-29 ("A, with C eventually"), [DECISIONS.md §"Record covariance:
> only a fresh value widens"](../../DECISIONS.md#record-covariance-only-a-fresh-value-widens-owner-ruling-a-with-c-eventually-2026-09-29--d2996) (D2996); owner 2026-09-30 (A), D3339.

<a id="t4-6"></a>**T4.6** A record with more fields may be delivered where a record with a subset of its
fields is expected (width subtyping). The value keeps its extra fields. They are not
visible through the narrower type.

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
> given records of two layouts" (D18507).

```vl
// diverges: D18507
type K = { b: i32 }
type W = { a: i32, b: i32 }
const w: W = { a: 1, b: 2 }
let j: K = { b: 0 }
j = w
print(j.b) // prints 2
```

> Ruling: owner 2026-11-12 (A), [DECISIONS.md §"Width subtyping of an existing record: specialize
> per concrete record"](../../DECISIONS.md#width-subtyping-of-an-existing-record-specialize-per-concrete-record-owner-ruling-a-b-later-2026-11-12--d4054) (D4054), and option B, "implicit" (owner 2026-11-12, open-rulings.md
> §width-view-implicit-or-spelled); owner 2026-11-16 (b), §"Width subtyping reaches nested fields"
> (D3431).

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
print(TValue.tt)   // prints 8
print(Odd.b)       // prints 4
print(Odd.size)    // prints 13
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
flat type B = { ok: boolean }   // refused: field 'ok' cannot be in a `flat` type: `boolean` has no declared byte width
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
print(P.y)      // prints 4
```

> Status: two flat types that differ only in field order are merged into one type, so a twin is
> delivered and a generic `T.x` through a join reads one layout for both; an alias of a flat type
> has no layout constants (D18510).

```vl
// diverges: D18510
flat type P = { x: i32, y: i32 }
flat type Q = { y: i32, x: i32 }
const q: Q = { y: 1, x: 2 }
const p: P = q   // refused: Q is not P
```

```vl
// diverges: D18510
flat type Q = { y: i32, x: i32 }
type R = Q
print(R.x) // prints 4
```

> Source: `docs/internals/flat-records-design.md` §2 (no implicit padding) and §5 (`P.size`,
> `P.f`).

> Ruling: owner 2026-08-19, [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "Structural identity ignores
> FIELD ORDER — except for flat types": a permuted flat twin "must not dedup"; coordinator
> 2026-12-05: a flat type is identified by its declaration, so neither a flat twin (in any field
> order) nor a plain record is delivered to it, and an alias carries the layout.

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
show(s)   // prints ok
```

```vl
// diverges: D2101
type R = { readonly foo: i32 }
function f(r: R) { r.foo = 2 }   // refused: `foo` is read-only in R, so this function may not write it
```

```vl
// diverges: D2101
type R = { foo: i32 }
function f(r: readonly R) { print(r.foo) }
f({ foo: 1 })   // prints 1
```

```vl
// diverges: D2101
type W = { foo: i32 }
function g(r: { readonly foo: i32 }) { const w: W = r }   // refused: a read-only `foo` cannot be delivered where `foo` is writable
```

> The last example's refusal reads today "it reaches the call to `ks[…]`, a function value this
> check cannot see the body of" (D2101); after the build it names the contract.

```vl
// diverges: D2101
const q = { x: 1 }
const ks = [(p: { x: i32 | string }) => { if p.x is i32 { print(p.x) } }]
ks[0](q)   // refused: a function value held in a list cannot be specialised for a record stored differently
print(q.x + 1)
```

> Ruling: owner 2026-09-22, `docs/internals/property-access-design.md` F5 (review D-Q4 (c)):
> `{ readonly x: T }` as a bound, satisfied by fields and getters, specialised per type with no
> adaptors; owner 2026-12-05 ("readonly on the record would be sugar for applying to every
> field"); coordinator 2026-12-05 (the per-field primitive, shallowness, one rule for every
> container, the variance);
> [DECISIONS.md §"Read-only record fields"](../../DECISIONS.md#read-only-record-fields-readonly-r-is-sugar-for-every-field-owner-ruling-and-coordinator-rulings-2026-12-05--d2101).

## <a id="t5"></a>T5. Nullability

<a id="t5-1"></a>**T5.1** `T | null` is the type of an optional `T`. Every operator, member access and call on
a value whose type admits `null` is refused until a test removes `null` ([narrowing.md](narrowing.md)), except
`==`, `!=`, `===`, `!==`, `??`, `?.`, `is`, and a cast ([expressions.md §E8.6](expressions.md#e8-6)).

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
print(f(null))     // prints 0
print(f({ x: 3 })) // prints 3
```

```vl
function len(s: string | null): i32 { return s.length }   // refused: member access '.length' on non-object string | null
```

> Status: the refusal names neither `null` nor the fix (narrow with `!= null`, or use `?.` or
> `??`) (D18508).

<a id="t5-2"></a>**T5.2** `a?.f` is `null` when `a` is `null` and `a.f` otherwise. `a ?? b` is `a` when `a`
is not `null` and `b` otherwise. `?.` guards `null` only, not other union members.

```vl
type P = { name: string }
function n(p: P | null): string { return p?.name ?? "none" }
print(n(null)) // prints none
```

```vl
type P = { name: string }
function n(p: P | i32): string { return p?.name ?? "none" }   // refused: member access '?.name' on non-object P | i32
```

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "`?.` is null-only".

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
print(x)   // refused: `x` is used before it is assigned
```

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "`let x = null` is a nullable hole, not the
> `null` type" and "Uninitialized `let x` / `let x: T` is non-null +
> definite-assignment-checked".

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
xs.push("a")   // refused: push: cannot add string to i32[]
```

> Ruling: owner 2026-11-18, [DECISIONS.md §"No default type: an empty container's element is
> inferred from its uses"](../../DECISIONS.md#no-default-type-an-empty-containers-element-is-inferred-from-its-uses-2026-11-18--d4961-d4964-d4551) (D4961); [DECISIONS.md §"A collection whose element nothing writes fits every `is T[]`"](../../DECISIONS.md#a-collection-whose-element-nothing-writes-fits-every-is-t-a-write-through-a-narrowing-pins-it-2026-11-14--d16047)
> (D16047) and §"An empty list nothing writes answers `is` by an open mark" (coordinator,
> 2026-12-04, D18397).

> `[null]` with no destination that names its element type is a check error: "a list of only
> `null` has no element type; annotate it" (D1832, ruled 2026-10-12, open-rulings.md §D1832).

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
const fs: f64[] = ns   // refused: … a container never widens implicitly, and only a readonly list is covariant
```

```vl
function f(xs: readonly i32[]) { return xs.push(1) }   // refused: `.push()` writes the list, and readonly i32[] is a read-only view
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
xs.push([2])   // refused: `.push()` writes the list, and readonly i32[][] is a read-only view
```

```vl
const xs: (readonly i32[])[] = [[1]]
xs.push([2])
print(xs.length) // prints 2
```

```vl
const xs: (readonly i32[])[] = [[1]]
xs[0].push(2)   // refused: `.push()` writes the list, and readonly i32[] is a read-only view
```

```vl
const xs: (readonly i32)[] = [1]   // refused: `readonly` describes a list — write `readonly T[]`
```

> Status: `readonly` before an alias of a list type is refused (D18512).

```vl
// diverges: D18512
type L = i32[]
function f(xs: readonly L): i32 { return xs[0] }
print(f([1]))   // prints 1
```

> Ruling: owner 2026-09-23, [DECISIONS.md §"No implicit container widening"](../../DECISIONS.md#no-implicit-container-widening-owner-ruling-2026-09-23);
> open-rulings.md §D1686/D1687 (the readonly view).

A mutable list of records delivered as a list of a narrower record is shared, not copied, so a
write through it that would store a record of another layout is refused.

```vl
type Animal = { a: string }
type Cat = { a: string, z: i32 }
const cats: Cat[] = [{ a: "c", z: 9 }]
const animals: Animal[] = cats
animals.push({ a: "dog" })   // refused: an existing list keeps its elements' own record layout where it is delivered (no copy is made)
```

<a id="t6-3"></a>**T6.3** There are no tuples and no destructuring. `(1, 2)` is a parse error. A function
returns several values as a record.

> Ruling: owner 2026-09-29 (B), [DECISIONS.md §"`-O` inlines a small record's producer"](../../DECISIONS.md#-o-inlines-a-small-records-producer-2026-09-29--plumb-pl-057058-owner-ruling-b):
> "No tuple syntax".

<a id="t6-4"></a>**T6.4** There is no fixed-length array type. `i32[3]` is a parse error.

> Status: the owner chose a fixed-length array type `T[N]` as a direction on 2026-10-04 and
> ruled that it is an immutable value (owner ruling 2026-10-04, Q1 option a). It is not
> built, and is held until a consumer needs it.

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

> Ruling: owner 2026-09-25 (Q1), [DECISIONS.md §"`{[K]: V}` and `T[]` are concrete types;
> `Set<T>` is a distinct type"](../../DECISIONS.md#k-v-and-t-are-concrete-types-sett-is-a-distinct-type-owner-rulings-q1-and-q2-2026-09-25); owner 2026-09-24, [DECISIONS.md §"Deleting from a map while
> walking it is defined, and behaves like JS `Map`"](../../DECISIONS.md#deleting-from-a-map-while-walking-it-is-defined-and-behaves-like-js-map-owner-ruling-2026-09-24--d2315).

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
print(s[0])   // refused: a Set has no index — test membership with `.has(x)`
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
const m = Map<u8, i32>()   // refused: `u8` is a storage type, not a value type
```

> Status: `string`, `i32`, `i64` and `f64` keys are built. Any other key type is refused with
> "A boolean-keyed Map isn't supported yet" or the same sentence for its type (ROADMAP A15,
> item 2).

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "Keys: `Map`/`Set` keys are STRUCTURAL, and
> key-eligible = `==`-comparable", with its `-0.0` and mutated-key consequences; coordinator
> 2026-12-02, [DECISIONS.md §"`Map`/`Set` keys of type `f64` compare by SameValueZero"](../../DECISIONS.md#mapset-keys-of-type-f64-compare-by-samevaluezero-coordinator-ruling-2026-12-02--11302) (#11302);
> coordinator 2026-12-05 (`T | null`, `boolean`, record and set keys; `u8` is not a key; the key
> relation covers `f32` and is compositional for every composite key).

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

> Ruling: owner 2026-11-15 (lane O's spec question 6): a map's `.length` is its entry count,
> and the one name covers lists, maps and sets.

## <a id="t8"></a>T8. Functions

<a id="t8-1"></a>**T8.1** `(a: A, b: B) => R` is a function type. Parameter names in a function type are
documentation only. Two function types that differ only in their parameter names are the
same type. Named arguments work only in a call to a declared function, not through a
function value.

```vl
function twice(f: (n: i32) => i32, x: i32): i32 { return f(f(x)) }
print(twice((k: i32) => k + 1, 1)) // prints 3
```

```vl
const f = (n: i32) => n
f(n: 2)   // refused: named arguments work only on declared functions, not on a function value
```

> Ruling: owner 2026-09-29 (A1), [DECISIONS.md §"Parameter names in a function type are
> documentation"](../../DECISIONS.md#parameter-names-in-a-function-type-are-documentation-owner-ruling-a1-2026-09-29--plumb-pl-060) (plumb PL-060).

<a id="t8-2"></a>**T8.2** A parameter may be optional (`b?: T`, type `T | null`) or have a default
(`b: T = e`). A default is the declaration's expression, evaluated at each call that leaves
the argument out. A last parameter `...xs: T[]` collects the remaining arguments, and
`f(...list)` spreads a list into them.

```vl
function add(a: i32, b: i32 = 10): i32 { return a + b }
print(add(1))         // prints 11
print(add(1, b: 2))   // prints 3
function sum(...xs: i32[]): i32 { return xs.length }
print(sum(1, 2, 3))   // prints 3
print(sum(...[4, 5])) // prints 2
```

> Ruling: owner 2026-09-01, [DECISIONS.md §"Default arguments v1"](../../DECISIONS.md#default-arguments-v1-the-expression-is-the-declarations-the-evaluation-position-is-the-calls-owner-2026-09-01); open-rulings.md
> §variadics-then-spread.

<a id="t8-3"></a>**T8.3** A function value is delivered to another function type when its parameters and
result convert. A closure captures its enclosing bindings by reference.

> Ruling: [DECISIONS.md §"A function value at another function type is adapted where it is
> delivered"](../../DECISIONS.md#a-function-value-at-another-function-type-is-adapted-where-it-is-delivered-2026-09-30--d3073-d3112) (D3073, D3112).

<a id="t8-4"></a>**T8.4** `==` is not defined on functions. It is refused exactly when both operands can hold a
function in the same position: the values themselves, a union arm, a nullable's inner type, a
record field, a list element or a map's value. The message points at `===`. `u == 5` and `cb == null` stay legal.

```vl
const f = (x: i32): i32 => x + 1
const g = (x: i32): i32 => x + 2
print(f == g)   // refused: `==` compares values, and a function has none
```

```vl
const f = (x: i32): i32 => x + 1
const g = (x: i32): i32 => x + 2
const xs = [f]
const ys = [g]
print(xs == ys)   // refused: `==` compares values, and a list of functions has none
```

```vl
const f = (x: i32): i32 => x + 1
const a: ((x: i32) => i32) | null = f
print(a == null) // prints false
print(f === f)   // prints true
```

> Ruling: owner 2026-09-01, extended 2026-11-14 to every position (D15975), DECISIONS.md
> §"Types & semantics", "Referential identity is `===`/`!==`"; a map's value, coordinator
> 2026-12-05, since maps now have `==` ([expressions.md §E3.1](expressions.md#e3-1)).

## <a id="t9"></a>T9. Generics

<a id="t9-1"></a>**T9.1** A function may take type parameters, `function id<T>(x: T): T`. Type arguments
are inferred from the call or written `id<f64>(3)`. Each call is checked at its own type
arguments, and a body that is invalid at those arguments is refused at that call.

```vl
function id<T>(x: T): T { return x }
print(id(3))      // prints 3
print(id("s"))    // prints s
print(id<f64>(3)) // prints 3
```

```vl
function f<T>(x: T | null): i32 { if x == null { return 0 } return x + 1 }
print(f("s"))   // refused: operator '+' is not defined for string and i32 (the body of `f`, used at 1:68)
```

> Ruling: owner 2026-09-03, [DECISIONS.md §"An unbounded `<T>` is an ENTIRELY OPEN HOLE"](../../DECISIONS.md#an-unbounded-t-is-an-entirely-open-hole-and-its-refusal-is-the-holes-sentence-owner-2026-09-03--d1431-built);
> owner 2026-09-29 (A), the gradual-union ruling (D2906): `T | X` is checked like `T`.

<a id="t9-2"></a>**T9.2** A bound `<T: { n: i32 }>` admits only a type with a stored field `n: i32`.

```vl
function get<T: { n: i32 }>(x: T): i32 { return x.n }
print(get({ n: 4, m: 1 })) // prints 4
```

```vl
function sum<T: { n: i32 }>(xs: T[]): i32 { return xs.length }
print(sum([1, 2]))   // refused: i32 does not satisfy `{n:i32}`: no field `n: i32`
```

<a id="t9-3"></a>**T9.3** A `let` initialised with a generic function keeps the generic type. Another
generic function of a compatible type may be stored in it. A concrete function may not.

```vl
function id<T>(x: T): T { return x }
let g = id
g = (x: i32) => x + 1   // refused: cannot assign (i32) => i32 to `g`: it keeps the generic type of its initializer
```

> Ruling: owner 2026-10-10 (C), D3960.

<a id="t9-4"></a>**T9.4** A type alias may take type parameters.

```vl
type Pair<A, B> = { a: A, b: B }
const p: Pair<i32, string> = { a: 1, b: "s" }
print(p.b) // prints s
```

<a id="t9-5"></a>**T9.5** A parameter with no annotation is an open hole, as an unbounded `<T>` is. Each call
instances the function at its own argument types, including a call through a record field or
other value the function flows into. A function no call instances still builds: its hole
parameters take the default the hole would take at check (`i32` when unconstrained).

```vl
function inc(a) { return a + 1 }
print(inc(2))   // prints 3
print(inc(2.5)) // prints 3.5
const r = { f: inc }
print(r.f(4))   // prints 5
```

```vl
function tag(a) { return a + "!" }
const fs = { t: tag } // stored, never called: tag gets no instance; its body does not check at the i32 default (D16927), and the program still builds
print("built")        // prints built
```

```vl
function tag(a) { return a + "!" }
print(tag(1))   // refused: operator '+' is not defined for i32 and string
```

> Ruling: owner 2026-09-03, [DECISIONS.md §"An unbounded `<T>` is an ENTIRELY OPEN HOLE"](../../DECISIONS.md#an-unbounded-t-is-an-entirely-open-hole-and-its-refusal-is-the-holes-sentence-owner-2026-09-03--d1431-built);
> coordinator 2026-11-17, [DECISIONS.md §"An un-instantiated
> function's hole parameters close at check to the hole default"](../../DECISIONS.md#an-un-instantiated-functions-hole-parameters-close-at-check-to-the-hole-default-2026-11-17-coordinator-ruling--d16898) (D16898).

> Status: check leaves the uninstanced function's type open and the default is applied in
> emit (D16898). A body that does not check at the default is built with no body (D16927).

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
type Point   // refused: A type alias requires a body
```

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "A declared alias and its inline spelling
> are the SAME TYPE"; owner 2026-09-02, [DECISIONS.md §"A `type` declared in a function
> body is legal and lexically scoped"](../../DECISIONS.md#a-type-declared-in-a-function-body-is-legal-and-lexically-scoped-may-name-the-enclosing-functions-type-parameters-and-is-refused-loudly-until-built-owner-2026-09-02).

<a id="t10-2"></a>**T10.2** `type N = new B` makes a nominal type with `B`'s representation. A value crosses
between `N` and `B`, or between two nominal types, only through `as`. An operator does not
mix two different nominal types. It exists to keep apart values that share a representation but
not a meaning, such as an id and a count, at no run-time cost. A literal is admitted directly.

```vl
type Meters = new f64
const m: Meters = 1.0
const n: Meters = 2.0
print(m + n)          // prints 3
print((m as f64) / 2) // prints 0.5
```

```vl
type Meters = new f64
type Feet = new f64
const m: Meters = 1.0
const f: Feet = 2.0
print(m + f)   // refused: operator '+' mixes Meters and Feet
```

> Ruling: [DECISIONS.md §"Types & semantics"](../../DECISIONS.md#types--semantics), "A nominal type is `type N = new B`, and it is
> ERASED".

> Status: a variable delivered across a brand without `as` is refused, as the rule
> requires, but the message calls the conversion lossy (D4053).
