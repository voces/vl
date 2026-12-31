# Open questions

These are surface questions that the spec found unsettled. For each one, either no ruling
covers it, or two sources disagree. Each question names the chapter rule that raises it,
gives what the compiler does today, and lists options with a code sample apiece. It ends
with a recommendation. The spec states only today's behaviour until the question is ruled.
The owner rules on language spec changes (`AGENTS.md`). Once a question is ruled, the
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

Raised by [types.md §T3.1a](types.md#t3-1a) and [expressions.md §E8.1a](expressions.md#e8-1a).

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

**Decided: not `as`.** `as` stays a conversion, including on a bare literal;
if (a) is taken it gets its own keyword.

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
fewer are asked for, and `x is A` holds of a record with extra fields. Only a `readonly` list,
map or set limits what a receiver may do with a value.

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
`infer` also names a binding in a type match's pattern ([functions.md §T9.11](functions.md#t9-11)), so
this marker would be its second meaning.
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

### <a id="q26"></a>Q26. Facts carried by another value ("witness")

Raised by [narrowing.md §N2](narrowing.md#n2), which narrows a place only by a test on that place.

**Status: [on demand].** Not scheduled. This is an owner note, not a ruling and not a question
put for one; nothing here changes a rule.

**Today.** A test narrows the place it tests. After an `if`, each place reads at the join of its
paths ([N4.2](narrowing.md#n4-2)), so a flag set beside a value carries nothing about it. A union
of records with a `true`/`false` field carries the fact in one value
([N2.4](narrowing.md#n2-4)); it waits on `true` and `false` as types.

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

### <a id="q27"></a>Q27. An empty list joined with lists of two element types

Raised by [records.md §T6.1a](records.md#t6-1a).

**Today.** The list takes the type of the first one it is joined with, so its answer depends on
the order of the joins.

```vl
function isInts(x) { return x is i32[] }
const yes = true
const e = []
const a = if yes { e } else { ["x"] }
const b = if yes { e } else { [1] }
print(isInts(b)) // prints false
```

**Options.**
(a) Refuse the program, as [S2.2](statements.md#s2-2) plans for writes and deliveries of two
types. It would refuse programs that [T6.1a](records.md#t6-1a) accepts today.
(b) Today's behaviour: the first join decides.

**Recommendation: (a), built with [S2.2](statements.md#s2-2)'s rule.** The list has no one type that fits both, and an
answer that depends on statement order is what [S2.2](statements.md#s2-2) removes.

### <a id="q28"></a>Q28. Operators written as record fields

Raised by [expressions.md §E17.1](expressions.md#e17-1).

**Today.** The spec leaves this out for now, and the compiler still accepts it: a field named for an
operator is called for it.

```vl
function box(v: i32) { return { "[]": (k: i32) => v + k } }
print(box(10)[1]) // prints 11
```

**Options.**
(a) Only a declared function is an operator. Data the operator uses has to be a field.
(b) A field may be one too, so a value can keep that data private. It then needs a way to write such a
field in a `type`, and an order between a field and a declared operator.

**Recommendation: (a) for now.** (b) can be added later without breaking a program that uses (a).

### <a id="q29"></a>Q29. An escape for a surrogate

Raised by [lexical.md §L7.2](lexical.md#l7-2).

**Today.** The numbers `0xD800` to `0xDFFF` stand for no character. JavaScript and JSON use two of them together for
one character above `0xFFFF`. In a string, VL silently puts U+FFFD for each one. In a char literal it gives the
number.

```vl
print("\uD83D\uDE00".cpLen()) // prints 2
print("\uD83D\uDE00" == "\u{1F600}") // prints false
print('\u{D800}') // prints 55296
```

**Options.**
(a) Refuse such an escape, in strings and char literals. For a pair, the error names the one escape that means
the character: `\u{1F600}`.
(b) Read a pair as one character, as JavaScript does, and refuse one alone. There are then two ways to write
the character.
(c) Today's behaviour.

**Recommendation: (a).** Text copied from JavaScript or JSON loses its character today without a message. (b) can
be added later without breaking a program that uses (a).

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
- Composite map keys, where a tuple is one option beside a struct key.
- List destructuring, which the no-tuples ruling bounds. Record patterns are ruled ([S2.6](statements.md#s2-6)); parameter patterns stay
  open there.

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
else holds it". It would refuse only when a later write through the wider type can
reach the delivered value. Prior art for what is not wanted: Rust moves and Pony's `iso` demand that nothing else
holds the value; Pony's `val` and an immutable record, a new spelling beside
[T4.9](records.md#t4-9)'s `readonly` (not a freeze), demand that nothing writes it at all.

**The owner's second note, 2026-12-06.** The same inference could apply to an annotated
parameter: a `printAll(xs: string[])` whose body never writes `xs`, and never lets it reach a place
that does, may accept an `("a" | "b")[]` as if `xs` were `readonly string[]`
([T4.9](records.md#t4-9)), since nothing can then put a non-member into the caller's list. Both notes
are one fact about a parameter, inferred from the callee's body: what it writes through the
value, and where the value escapes to. A callee that later gains a write changes which arguments
its callers may pass, so the refusal names that write, and hover shows the inferred fact.
