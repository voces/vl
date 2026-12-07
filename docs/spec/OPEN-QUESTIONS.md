# Open questions

These are surface questions that the spec found unsettled. For each one, either no ruling
covers it, or two sources disagree. Each question names the chapter rule that raises it,
gives what the compiler does today, and lists options with a code sample apiece. It ends
with a recommendation. The spec states only today's behaviour until the question is ruled.
The coordinator rules (CLAUDE.md §Rulings); the owner may overrule. Once a question is ruled, the
chapter's `Open question:` line becomes the rule, with a `Why:` line where its reason is not
evident (the PR body records who ruled), and the question's section here is deleted. This file holds only open questions, and the owner notes below.
An owner note that is not put for a ruling may also be recorded here, under Notes, with no
options or recommendation.

## The questions in the order to rule them

The order puts first a question whose ruling an open inventory row is waiting on, since
the row cannot be closed correctly until then. Next come questions where two rulings, or a
ruling and the compiler, disagree today. Then come std names, which are close to permanent
once programs use them ([std.md §STD2.3](std.md#std2-3)), so they are cheapest to settle now. New surface
comes after that, and lexical spelling last. A **blocked row** is an open inventory row
whose fix takes a different shape under different options.

### <a id="q17"></a>Q17. Does a `new` type over a number keep its base's arithmetic?

Raised by [expressions.md §E17.1](expressions.md#e17-1).

**Today.** A brand `type T = new i64` keeps its base's arithmetic within the brand, so
`Instant + Instant` is accepted and means nothing, and an operator declared for it is refused
("can never dispatch").

```vl
type Instant = new i64
const a = 1000 as Instant
const b = 2000 as Instant
print((a + b) as i64) // prints 3000
```

**Options.**
(a) A brand over a number keeps no arithmetic; a module that wants it declares the operators it
means (E17), `function "+"(self: Instant, d: Duration): Instant`, and an undeclared pair is
refused. It breaks every brand that adds today (index and handle brands) until they declare.
(b) A brand keeps its base's arithmetic, and a declared operator replaces the inherited one for
its pair; once a brand declares any `"+"`, an undeclared pair is refused.
(c) Today's behaviour: a brand keeps its base's arithmetic and declares nothing.

**Recommendation: (b).** It is additive, since a brand that declares nothing keeps today's
behaviour, and it lets `std:date` spell `t + d` and `b - a` and refuse `a + b`. A design owes
the interaction with compound assignment (`+=`) and with the numeric intrinsics (`abs`, `min`,
`max`).

### <a id="q19"></a>Q19. What crosses into a `new` type without `as`?

Raised by [functions.md §T10.2](functions.md#t10-2).

**Today.** A literal written at the delivery is admitted directly, and a record literal counts
as one. Every other value needs `as`, including a `const` whose type is a literal type.
The `u8` element rule reads a constant the other way: a constant holding a literal is checked
as that literal at every read, so the two rules disagree on whether a `const` is its literal.

```vl
type Meters = new f64
const m: Meters = 1.0   // a literal at the delivery
print(m)                // prints 1
```

```vl
type Meters = new f64
const k = 1.0
const m: Meters = k     // refused: `m`: expected Meters, got 1.0 — `Meters` is a newtype; convert into it with `x as Meters`
```

**Options.**
(a) Today's behaviour: only a literal written at the delivery crosses. The meaning of the value
is chosen where it is written, in view of the brand.
(b) A value whose type is a literal type of the base, or a union of them, crosses; a record
still crosses only as a fresh literal, since a shared record would hold two brands at once. This
is Go's untyped-constant rule, and it carries Go's footgun: `const timeout = 30` meant as seconds
reaches `sleep(ms: Millis)` with no diagnostic.
(c) Stricter than today: a numeric literal also needs `as` into a brand, as F#'s units of measure
need `30.0<ms>`. It catches `sleep(30)`, and makes every brand over a number noisier.

**Recommendation: (a).** A name carries a meaning the checker cannot read, so a literal-typed
`const` is not as meaning-free as the literal it holds, and branding the `const`
(`const timeout: Seconds = 30`) puts the brand where the meaning is decided. (c) can be weighed
with [Q17](#q17), since both decide how much a brand over a number inherits.

### <a id="q20"></a>Q20. A range type, and what `u8` is

Raised by [types.md §T1.3](types.md#t1-3).

**Today.** No type spells a large closed set of numbers. A union of literals is checked but does
not scale (`0 | 1 | … | 255`). `u8`, `i8`, `u16` and `i16` are storage types only: a literal stored
to one must fit, `x as u8` is exact-or-fail as every numeric cast is, and an element reads back as
`i32`. A computed value stored to one silently keeps its low bits, while an `i64` delivered to an
`i32` is refused. The reason given for the difference is cost: a range check on every store.

```vl
function put(bs: u8[], v: i32) { bs[0] = v }
const bs: u8[] = [0]
put(bs, 300)
print(bs[0]) // prints 44
```

**Options.**
(a) A range type `type Byte = 0..255`: the union of the integer literals it spans, stored as its
base. Arithmetic on it gives the base type. A value enters by a literal, by `as!`, `as?` or `as`,
or by narrowing on comparisons (`if x >= 0 && x <= 255`). `u8` becomes the packed storage of
`0..255`: an element reads back as `0..255`, a store of a value already in range needs no check,
and any other store is spelled `as! u8` (checked) or `as% u8` (the wrap), as an `i64` into an `i32`
is. `u8` could then also be a value type, since a value of it is an `i32` in range.
(b) A range type as in (a), with `u8` unchanged: the storage type that wraps a computed store.
(c) Today's behaviour: no range type.

**Recommendation: (a), designed before it is built.** It removes the one implicit narrowing in
the language, and range facts are what make most of the checks static, so a store pays a check
only where nothing proved the range. The design owes: the narrowing facts (comparisons, `&` with a
constant, `%` by a constant), the migration of existing computed stores, the cost on hot loops
measured against today's wrap, and how a range interacts with [Q17](#q17) and [Q19](#q19).

### <a id="q21"></a>Q21. Giving an expression a type without converting it

Raised by [types.md §T3.1](types.md#t3-1) and [expressions.md §E8.1](expressions.md#e8-1).

**Today.** A value gets context only from where it is delivered: a binding's annotation, a
parameter, a return type. Where that destination is a union the value cannot choose, such as an
empty list into `i32[] | string[]` or a lambda into two function members, the only way out is a
named binding. `as` does not help: it converts numbers, can fail, and gives its operand no context.

```vl
function u(k: i32): i32[] | string[] | string {
  if k == 0 { const e: i32[] = []; return e }
  if k == 1 { const e: string[] = []; return e }
  return "s"
}
```

**Options.**
(a) An ascription expression that gives its operand context and never converts or fails, as in
Scala and OCaml `(e : T)` or TypeScript's `e satisfies T`: `return [] satisfies i32[]`. It is
refused where the operand does not fit `T`. The spelling is the open part: `(e: T)` reads like a
lambda's parameter list, so a keyword (`satisfies`, `of`) may read better.
(b) A typed empty literal only, such as `i32[]()`. It covers lists and not lambdas or records.
(c) Today: a named binding, or a generic helper `function empty<T>(): T[] { return [] }` called
as `empty<i32>()`.

**Recommendation: (a), with a keyword spelling.** One construct covers every value a union
cannot place, and it cannot fail, so unlike TypeScript's `as` it asserts nothing the checker
does not prove.

### <a id="q22"></a>Q22. A block as an expression

Raised by [expressions.md §E13.2](expressions.md#e13-2).

**Today.** `{` after `=` begins a record literal, so a block cannot give a value. A value computed
from several statements needs a helper function or an `if`/`else` expression.

```vl
const foo = { 1 } // refused: expected a field name but found `1`
```

**Options.**
(a) Today: no block expressions.
(b) A keyword block, `const foo = do { const a = 2; a * 3 }`, whose value is its tail expression,
as Rust's blocks and Kotlin's `run {}` give one. `{` alone stays a record literal.
(c) Bare `{ … }` as a block where it cannot be a record. Refused: one token with two meanings
decided by its contents is the ambiguity JavaScript has at statement start.

**Recommendation: (a) until a program asks.** (b) is additive and can come later with no change to
any program; (c) is refused either way.

### <a id="q23"></a>Q23. Exact record types

Raised by [types.md §T3.4](types.md#t3-4).

**Today.** Record types are structural and open: a value with extra fields is accepted wherever
fewer are asked for, and `x is A` holds of a record with extra fields. Only `readonly T[]` limits
what a receiver may do with a value.

```vl
type P = { x: i32 }
function f(p: P): i32 { return p.x }
print(f({ x: 1, y: 2 })) // prints 1
```

**Options.**
(a) Today: every record type is open.
(b) An opt-in exact record type that refuses extra fields, as Flow's `{| |}` does, for a value that
is serialized or compared whole.
(c) Read and write variance on parameters (`Readable<T>` and `Writable<T>`), inferred from the body.

**Recommendation: (a).** No program has asked for (b) or (c); each is additive and can come later.

### <a id="q24"></a>Q24. The cap on an inferred literal union, and the marker that passes it

Raised by [types.md §T2.8](types.md#t2-8).

**Today.** Not built: a string literal widens to `string` at an unannotated binding or return, so no
inferred literal union grows past the literals of one join.

```vl
function k(c: boolean) { return if c { "a" } else { "b" } }
print(k(true)) // prints a
```

**Options.**
(a) A cap of 16 members, and a marker spelled as an annotation, `: infer`, at the binding or return.
`infer` is not reserved today (`type infer = i32` compiles), so the marker makes it contextual.
(b) A cap of 32, and the same marker.
(c) A cap of 16, and a marker spelled `: "…"` (an ellipsis literal), which reads as "the literals
written here" and cannot be a type name.
(d) A cap of 16 and no marker: the refusal offers two fixes, spell the union or annotate `string`.

**Recommendation: (d).** 16 covers a hand-written enumeration with room, and with no marker the
inferred union keeps one spelling, the `type` that names it; a marker can come later without
changing any program. No reference language caps an inferred literal union, so the cap is VL's own.

### <a id="q25"></a>Q25. Type-level helpers

Raised by [functions.md §T11](functions.md#t11), which names a binding's type but computes no new one.

**Today.** No type operator computes a type from another. Narrowing and `x!` remove `null`,
structural records let a narrower record type stand for a wider record, and `typeof x` names a
type inference left unwritten.

```vl
type User = { name: string, age: i32 }
type Named = { name: string }
const u: User = { name: "a", age: 3 }
const n: Named = u
print(n.name) // prints a
```

**Options.**
(a) Today: no computed types.
(b) A few named helpers, first an "every field optional" type for update records (TypeScript's
`Partial<T>`).
(c) A type-level language: conditional types, mapped types, `keyof` and `infer`, as TypeScript has.

**Recommendation: (a), with (b)'s `Partial` first if a program asks.** (c) makes checking slower and
its errors harder to read, and inference already writes most of the types it would compute.

### <a id="q27"></a>Q27. User-written shape-directed functions

Raised by [functions.md §T9.2](functions.md#t9-2): a bound lets a generic body call members of `T`, but
nothing lets it list `T`'s fields or union members, or build a `T` from parts.

**Today.** A generic body is checked at each call's own type arguments ([T9.1](functions.md#t9-1)),
and `is` inside it tests against the instantiated type ([narrowing.md §N2.7](narrowing.md#n2-7)).
So a body can already branch on a scalar `T`. It cannot walk a record, so `fromJson<T>(s)`
cannot be written in VL. The one compiler-written walk that produces VL is deep `is`/`as` over
a `Json` (`compiler/json_walk.vl`, about 1,300 lines). The checker writes VL source for each
target type and checks it again. Structural `==` is the other derived function. The compiler
writes it straight into wasm, one helper per pair of representations
(`docs/architecture/proposals/eq-plan.md`).

```vl
function enc<T>(x: T): string {
  if x is string { return "\"" + x + "\"" }
  if x is i32 { return "int" }
  return "?"
}
type P = { a: i32, b: string }
const p: P = { a: 1, b: "x" }
print(enc(p.a) + "," + enc(p.b)) // prints int,"x"
```

**Options.** These run from what the compiler writes to what a VL author writes. Every example
uses illustrative spelling. The spelling belongs to the rule that follows a ruling.

(a) **Compiler-only derives.** `==` stays as it is today. `fromJson<T>` and `toJson<T>` become
compiler-known std symbols, the sub-choice the serde design recommends under the "no builtin,
ideally" ruling (`docs/internals/serde-design.md`, OQ-1 (b)). The checker writes a decoder
beside deep `is`, one for each shape reachable from `T`.

```vl
import { fromJson } from "std:json"
type P = { a: i32, b: string | null }
const p = fromJson<P>("{\"a\": 1}") // the std declaration has no body; the compiler writes one
```

*Cost:* each format, and later each derive (a binary codec, a `show`), is a generator of its own
in the compiler, in the same class as `json_walk.vl`. Checking speed is unchanged. The generated
code is checked like any other VL, but errors that arise inside it name code nobody can read.
*Deletes:* nothing. It adds a generator for each format.

(b) **A fixed generic representation** (GHC.Generics). The compiler maps `T` to a nested
product and sum of its fields and arms. A library is written once over that small set of type
forms.

```vl
function enc<R>(r: R): string // with one case each for Field, Product, Sum and Leaf,
                              // reached for P through Rep<P>
```

*Cost:* VL has no instance resolution to pick the case for each form, so this needs type
classes or overloading by type. In GHC the straight-line result depends on the optimiser
inlining the nested representation, and a large record pushes it past what the optimiser
inlines. Errors name the representation types, not the user's. *Deletes:* the same as (c), at
the price of a second type system.

(c) **A monomorphized shape walk.** A generic body may test the type parameter itself, and the
taken branch narrows it. It may also unroll a loop over a record type's fields, or over a
union's members, and build a record from one expression per field. The walk is unrolled for each
instance, and the result is checked by the ordinary checker at that instance, as
[T9.1](functions.md#t9-1) already checks every generic body. There is no evaluation at compile time
beyond the unrolling. std's `fromJson<T>`, `toJson<T>` and a derived `toString` are then ordinary
VL with real bodies.

```vl
function enc<T>(x: T): string {
  if T is string { return quote(x) }
  if T is i32 | f64 | boolean { return toString(x) }
  if T is record {
    let out = ""
    for field f of T { out = out + "," + quote(f.name) + ":" + enc(x.[f]) }
    return "{" + out.slice(1) + "}"
  }
  // a list, a union and `null` are walked the same way
}
```

*Cost:* checking a walk costs the same as checking the hand-written function it unrolls to, for
each instance. That is the class of cost deep `is` pays today, and [T9.8](functions.md#t9-8) already bounds the
number of instances. An error is reported at the instance, as [T9.1](functions.md#t9-1)'s are ("the body of `enc`,
used at …"). It needs one addition: the field path the walk took. *Deletes:* the deep-`is`
generator moves to std VL. The stage-3 decoder generator is never written, and neither are
later derives. Rendering composites in templates gets a VL body. `==` could move as well, but it
compares across representations (`i32` against `i64`, packed lists), which is more than `T`'s
shape, so it is the last candidate.

(d) **General evaluation at compile time** (Zig `comptime`, C++26 `consteval` reflection). Any VL
code runs at compile time over type values.

```vl
function enc<comptime T: type>(x: T): string { … for f in fieldsOf(T) { … } … }
```

*Cost:* the compiler needs an interpreter for VL at check time. Checking speed then depends on
what a program computes: Zig puts a limit on how many branches compile-time evaluation may take,
and a program can raise it. An error can come from any compile-time computation. *Deletes:* the
same as (c).

(e) **Syntactic derive macros** (Rust `#[derive]` and proc macros, Swift macros, OCaml ppx). Code
generated from a type's declaration before checking.

*Cost:* a macro sees syntax, not types. VL's types are structural and mostly inferred, so an
inferred record has no declaration to attach a macro to. A marker on one alias is nominal on a
structural type, which is the reason OQ-1 (a) was rejected. *Deletes:* the same as (c), for
declared types only.

**Recommendation: (c).**

- **Soundness by construction.** A walk unrolls to VL that the ordinary checker checks. No second
  generator writes wasm that the checker never saw, which is how `==` and deep `is` are built
  today.
- **Performance.** The walk is unrolled for each instance, so a field read is a static field
  access and a `T is …` test is decided at compile time. Nothing is looked up at run time.
  Swift's `Codable` goes through runtime containers, and GHC's straight-line result depends on
  its optimiser. A walk cannot do either by construction.
- **Inference.** It adds no type-level language ([Q25](#q25) stays at (a)). The walk computes
  values from types, not types from types.
- **"All code that can be VL is VL."** std's codecs become real functions. That answers the
  objection OQ-1 (b) carries against itself: "the std declaration cannot have a real body".

(c) is the narrow part of what Zig's `inline for` over `@typeInfo` and C++26's `template for`
over `nonstatic_data_members_of` do, without their compile-time interpreter.

A design still has to settle:
- the walk order: fields in the record's canonical sorted order, which is spelling-independent,
  and union members in the order serde's OQ-2 fixes;
- how a walk sees a `new` type (serde OQ-6 serializes it as its base);
- how a map `{[K]: V}` and a list are walked;
- the diagnostic's field path.

## <a id="notes"></a>Notes

### <a id="q26"></a>Q26. Facts carried by another value ("witness")

Raised by [narrowing.md §N2](narrowing.md#n2), which narrows a place only by a test on that place.

**Status: [on demand].** Not scheduled. This is an owner note, not a ruling and not a question
put for one; nothing here changes a rule.

**Today.** A test narrows the place it tests. After an `if`, each place reads at the join of its
paths ([N4.2](narrowing.md#n4-2)), so a flag set beside a value carries nothing about it. A union
of records with a `true`/`false` field carries the fact in one value
([N2.4](narrowing.md#n2-4)); it waits on `true` and `false` as types (D18502).

```vl
let witness = false
let testimony: string | null = null
if witness { testimony = "the testimony" }
print(testimony == null) // prints true
```

**The owner's note, 2026-12-06.** "one value can carry type info about another value": after
`witness = true` and `testimony = "…"` in one branch, `if witness { … }` reads `testimony` as
non-null. The same idea covers a parameter whose presence changes a function's error set (a
`gunzip` with no `limit` cannot fail with kind `"limit"`).

**Prior art, narrowest first.** A tagged union carries the fact in its tag (Rust, Swift, the ML
family). A test stored in a `const` narrows where the `const` is tested (TypeScript 4.4,
"aliased conditions"). A function's result implies a fact about its arguments (Kotlin's
`returns(true) implies (x != null)` contracts). Implications between mutable bindings carried
through writes and joins, the owner's example, is relational, path-sensitive narrowing, which no
mainstream language does for plain bindings.

### <a id="q16"></a>Q16. Tuple types

Raised by [records.md §T6.3](records.md#t6-3).

**Status: [on demand].** Not scheduled. This is an owner note, not a ruling and not a question
put for one: [T6.3](records.md#t6-3) stands, and nothing here changes a rule.

**Today.** There are no tuples ([records.md §T6.3](records.md#t6-3), owner 2026-09-29 (B), "No
tuple syntax"). A function returns several values as a record, and a spread fills only a rest
parameter.

```vl
type MinMax = { lo: i32, hi: i32 }
function minMax(xs: i32[]): MinMax {
  let lo = xs[0]
  let hi = xs[0]
  for x in xs {
    if x < lo { lo = x }
    if x > hi { hi = x }
  }
  return { lo: lo, hi: hi }
}
const r = minMax([3, 1, 4])
print(r.lo) // prints 1
print(r.hi) // prints 4
```

**The owner's note, 2026-12-05.** "another reason for tuple types: storing params for a
function. But we don't need to build it now". That is, a tuple as the type of a function's
parameter list, so a call's arguments can be stored and applied later; compare TypeScript's
`Parameters<F>` with a spread, and Rust's and Swift's tuples.

**Reasons already on record.** "Another reason" points at earlier ones:
- Several results from one call. The owner's ruling of 2026-09-29 (B) answered it with a record
  and left the cost to the compiler, which at `-O` inlines a small record's producer and
  returns its fields as multi-value.
- A spread into a fixed-arity call. It is refused because "VL has no tuple type, so a list's
  length is never known at the call" (`docs/guide/collections.md`, "A spread only ever
  fills a rest parameter"). The owner's note is the same gap seen from the other side.
- Composite map keys, where a tuple is one option beside a struct key
  (`docs/internals/collections-representation-design.md`, Q8 (b)).
- List destructuring, which A-destructure (`docs/internals/open-rulings.md`) says the no-tuples
  ruling bounds. Object and parameter destructuring are a separate open question there.

### <a id="q18"></a>Q18. Delivering a value narrowed by `is`

Raised by [narrowing.md §N1.2](narrowing.md#n1-2).

**Status: [on demand].** Not scheduled. This is an owner note, not a ruling and not a question
put for one: [N1.2](narrowing.md#n1-2) stands, and nothing here changes a rule.

**Today.** A record narrowed by `is` is read at the narrowed type and never delivered as it, so a
caller spells the copy. The program below is refused at the push, though no write can reach the
pushed record when `stash` is called with a fresh literal.

```vl
type A = { x: i32 }
type B = { x: 1 | 2 }
const keep: B[] = []
function stash(a: A) { if a is B { keep.push(a) } } // refused: 'a' is narrowed by `is` only for reading its fields; it is still declared A and a later write may widen it, so it cannot be delivered as B
```

**The owner's note, 2026-12-06.** Consider accepting this, especially for the simple cases users
meet first. One shape: infer from `stash`'s body what it needs from `a` ("an `A` that can be
stored as a `B`"), so callers conform, with no new syntax where `a: A` or an unannotated `a`
suffices. This likely belongs to a broader type feature beside `readonly`; Flow's `+`/`-`
variance marks are prior art, with trade-offs not yet weighed.

The soundness question is what other holders of the record do, not whether they exist: after
the push, a holder at type `A` that writes `x = 7` breaks it, and a holder that only reads, or
writes values that fit `B`, does not. A tree transform is the common case: a parent holds each
child, never writes the child's fields, and drops it once every node is converted. So the fact to
infer is "every write to `x` that can reach this record after the delivery fits `B`", not "nothing
else holds it". The effects architecture page (`docs/architecture/effects.md`) states this intent, refusing only when a
later write through the wider type can reach the delivered value, and lacks the write-reachability
fact. Prior art for what is not wanted: Rust moves and Pony's `iso` demand that nothing else
holds the value; Pony's `val` and an immutable record, a new spelling beside
[T4.9](records.md#t4-9)'s `readonly` (not a freeze), demand that nothing writes it at all.

**The owner's second note, 2026-12-06.** The same inference could apply to an annotated
parameter: a `printAll(xs: string[])` whose body never writes `xs`, and never lets it reach a place
that does, may accept an `("a" | "b")[]` as if `xs` were `readonly string[]`
([T4.9](records.md#t4-9)), since nothing can then put a non-member into the caller's list. Both notes
are one fact about a parameter, inferred from the callee's body: what it writes through the
value, and where the value escapes to. A callee that later gains a write changes which arguments
its callers may pass, so the refusal names that write, and hover shows the inferred fact.
