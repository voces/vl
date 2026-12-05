# Open questions

These are surface questions that the spec found unsettled. For each one, either no ruling
covers it, or two sources disagree. Each question names the chapter rule that raises it,
gives what the compiler does today, and lists options with a code sample apiece. It ends
with a recommendation. The spec states only today's behaviour until the question is ruled.
The coordinator rules (CLAUDE.md §Rulings); the owner may overrule. Once a question is ruled, the
chapter's `Open question:` line becomes a `Ruling:` line naming who ruled, and the question's
section here is deleted. This file holds only open questions, and the owner notes below.
An owner note that is not put for a ruling may also be recorded here, under Notes, with no
options or recommendation.

## The questions in the order to rule them

The order puts first a question whose ruling an open inventory row is waiting on, since
the row cannot be closed correctly until then. Next come questions where two rulings, or a
ruling and the compiler, disagree today. Then come std names, which are close to permanent
once programs use them ([std.md §STD2.3](std.md#std2-3)), so they are cheapest to settle now. New surface
comes after that, and lexical spelling last. A **blocked row** is an open inventory row
whose fix takes a different shape under different options.

### <a id="q17"></a>Q17. Operators on a `new` type over a number

Raised by [expressions.md §E17.1](expressions.md#e17-1).

**Today.** A brand `type T = new i64` inherits its base's arithmetic within the brand, so
`Instant + Instant` is accepted and means nothing, and a declaration `function "+"(self: Instant,
…)` is refused ("can never dispatch"). A declaration on a record `new` type whose `other` is
another nominal type checks clean, and no use reaches it ("operator '+' mixes …").

```vl
type Instant = new i64
type Duration = new i64
const a = 1000 as Instant
const b = 2000 as Instant
print((a + b) as i64) // prints 3000
```

**Options.**
(a) A brand inherits no operators; arithmetic goes through functions or `as`. It breaks every
brand that adds today (index and handle brands).
(b) Opt-in declarations on a brand, with `other` free to be another brand:
`function "+"(self: Instant, d: Duration): Instant`. A declared operator replaces the inherited
one for that pair, and once a brand declares any `"+"`, an undeclared pair is refused.
(c) Today's behaviour, with each module documenting its brand's gap.

**Recommendation: (b).** It reuses the operator declarations E17 already has, so it needs no new
syntax. It is additive, since a brand that declares nothing keeps today's behaviour, and it lets
`std:date` spell `t + d` and `b - a` and refuse `a + b`. A design owes the interaction with
compound assignment (`+=`), with the numeric intrinsics (`abs`, `min`, `max`), and how a
cross-brand operator is found when neither operand's module is imported.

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
print(r.lo)   // prints 1
print(r.hi)   // prints 4
```

**The owner's note, 2026-12-05.** "another reason for tuple types: storing params for a
function. But we don't need to build it now". That is, a tuple as the type of a function's
parameter list, so a call's arguments can be stored and applied later; compare TypeScript's
`Parameters<F>` with a spread, and Rust's and Swift's tuples.

**Reasons already on record.** "Another reason" points at earlier ones:
- Several results from one call. The owner's ruling of 2026-09-29 (B) answered it with a record
  and left the cost to the compiler: [DECISIONS.md §"`-O` inlines a small record's producer"](../../DECISIONS.md#-o-inlines-a-small-records-producer-2026-09-29--plumb-pl-057058-owner-ruling-b)
  and [DECISIONS.md §"`-O` returns a small record's fields as multi-value"](../../DECISIONS.md#-o-returns-a-small-records-fields-as-multi-value-2026-10-04--sunpa-owner-ruling-b-d3625).
- A spread into a fixed-arity call. It is refused because "VL has no tuple type, so a list's
  length is never known at the call" (`docs/guide/collections-design.md`, "A spread only ever
  fills a rest parameter"). The owner's note is the same gap seen from the other side.
- Composite map keys, where a tuple is one option beside a struct key
  (`docs/internals/collections-representation-design.md`, Q8 (b)).
- List destructuring, which A-destructure (`docs/internals/open-rulings.md`) says the no-tuples
  ruling bounds. Object and parameter destructuring are a separate open question there.
