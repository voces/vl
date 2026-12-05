## A collection whose element nothing writes fits every `is T[]`; a write through a narrowing pins it (2026-11-14) — D16047

### An empty list joined with a fixed one keeps its own element until a write reaches the join (coordinator ruling, 2026-12-04) — D16047, D2209, D18439, D18441

**Amends the section above** (coordinator, 2026-12-04): its "calls to one non-generic function
share its result's element" holds where that element is solved inside the body; a result that joins
a caller's empty literal with a fixed list is per call.

**Ruled by the coordinator 2026-12-04.** The join of an unwritten `[]` with a fixed `K[]` (a value
`if`, a `match`, a function returning either argument) is a `K[]` that records the literal. A write
that reaches the joined value, by any spelling, fixes the literal at `K`, as D16047 says. Without
one, the literal is still built at `K`'s representation, but its element stays its own, and an `is`
test of the joined value answers as for the open literal. D16047's "calls to one non-generic function
share its result's element" now holds only where the result's element is solved inside the body. A
result that joins a caller's literal is per call. D2209 is amended to match: the literal is built at
its member's representation (the sibling's), and it is fixed at the sibling's type only by a write.

**Why.** The element type is a fact of the value (owner ruling (a), D16342). Pinning at the join made
an unwritten literal answer `is` by its sibling's element (D18437 to D18441). The union join
`open[] | K[]` was measured and not taken: 25 hand programs that run became type errors on `.push`,
indexing and delivery. Dropping the pin outright lost writes through a reassigned alias and broke the
literal's representation (n7, D18433). The join row is the checker's
(`compiler/check_open_join.vl`); emit reads its open tag through `openJoinTagNode`. The literal's
static element is solved to `K` when the row is minted, so every later reader, a function's result
type included, types it at `K`; only the open tag waits for the write test, and the literal stays
open to a pin until then. Solving it at the settle instead left a result type built before the
settle holding the unsolved element, which emit could not lower (D18549's neighbour, gt_s3_0079).

**Unknown pins** (coordinator, 2026-12-04). Sometimes the write test cannot model a consumer of the
joined value: a callee value, an annotated holder, a spread, an operand (D18444). Then the literal
is fixed at `K`, which is master's answer. A pin costs at most an `is` answered by `K` for a literal
nothing writes. A mark on a value something writes would let a narrowed write store another element
in a `K` list. **An `is` operand is an accounted use** in the covariant write analysis
(`cwUseAccounted`, coordinator, 2026-12-04): the test narrows the same binding and hands no
reference on.
