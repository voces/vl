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
[T4.9](types.md#t4-9)'s `readonly` (not a freeze), demand that nothing writes it at all.

**The owner's second note, 2026-12-06.** The same inference could apply to an annotated
parameter: a `printAll(xs: string[])` whose body never writes `xs`, and never lets it reach a place
that does, may accept an `("a" | "b")[]` as if `xs` were `readonly string[]`
([T4.9](types.md#t4-9)), since nothing can then put a non-member into the caller's list. Both notes
are one fact about a parameter, inferred from the callee's body: what it writes through the
value, and where the value escapes to. A callee that later gains a write changes which arguments
its callers may pass, so the refusal names that write, and hover shows the inferred fact.
