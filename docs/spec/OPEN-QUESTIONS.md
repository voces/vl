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

Raised by [types.md §T10.2](types.md#t10-2).

**Today.** A literal written at the delivery is admitted directly, and a record literal counts
as one. Every other value needs `as`, including a `const` whose type is a literal type.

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

## <a id="notes"></a>Notes

### <a id="q16"></a>Q16. Tuple types

Raised by [types.md §T6.3](types.md#t6-3).

**Status: [on demand].** Not scheduled. This is an owner note, not a ruling and not a question
put for one: [T6.3](types.md#t6-3) stands, and nothing here changes a rule.

**Today.** There are no tuples ([types.md §T6.3](types.md#t6-3), owner 2026-09-29 (B), "No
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
  length is never known at the call" (`docs/guide/collections-design.md`, "A spread only ever
  fills a rest parameter"). The owner's note is the same gap seen from the other side.
- Composite map keys, where a tuple is one option beside a struct key
  (`docs/internals/collections-representation-design.md`, Q8 (b)).
- List destructuring, which A-destructure (`docs/internals/open-rulings.md`) says the no-tuples
  ruling bounds. Object and parameter destructuring are a separate open question there.
