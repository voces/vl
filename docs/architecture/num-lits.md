# Numeric literals and constants (`num-lits`)

[Architecture](README.md) › `num-lits`

**Status:** partial

**Invariant.** A numeric literal or constant tree is evaluated exactly and rounded once, at the
width of its use, and the three lossless widenings (`i32`→`i64`, `i32`→`f64`, `f32`→`f64`) are
the only implicit numeric conversions; and a literal's kind (integer or float) is its
spelling's: no use, store or pin changes it.

## How it works

Three facts are decided at check time, in this order, and the emitter only renders their result.

**1. A literal binding's type.** An un-annotated `let` or `const` bound to a literal takes its
type from its uses (spec T2.4–T2.5). The checker records one candidate row per such binding and
one constraint per typed use: a delivery into a typed parameter, field, element, return or store,
and edges between bindings that flow into one another. `lbiSolveOne` picks the type from the
rows through the literal-binding lattice in `check_num_lits.vl` (`lbiChoose`: the join of the
typed uses, else the meet of the destinations, else the narrowest type the rows need).
`lbiApplyPins` writes each solved type back as the declaration's annotation, and the program is
checked again as if the author had written it. The literal's spelling fixes the binding's kind;
its uses choose only its width within that kind. A store of a hole types the binding as that
hole (`lbiHoleStoreTy`); `lbiApplyHolePin` records the binding's kind with the pin
(`lbiHolePinInt`), each store into it then records an `OP_INTKIND` demand, and every instance's
pin is judged against that kind (`binOpDefinedFor`), so no instance makes it a float.

**2. A constant tree's value.** A literal, or an operator tree whose leaves are literals or
folded constants, is evaluated in exact arithmetic (`const_exact.vl`): integers as arbitrary
precision limbs, floats as the exact fraction each double is, each float operation rounded as
IEEE-754 rounds it. `cexTryFold` rewrites a foldable tree in place into the literal of its value,
or reports the check error the value carries (overflow, division by zero, a non-whole value at
an integer). An integer `/` or `%` whose divisor alone is a constant tree is judged once the
operator is typed (`cexZeroDivisorCheck`), with the same `cexDiv`/`cexRem` zero test, so the fold
and the operator refuse one zero set between them: a constant dividend is the fold's, any other the
operator's. A divisor written as a zero literal is the `divide-by-zero` warning instead where the
division is a float one: by its spelling (`0.0`), or by the operator's type for an integer `0`. A tree the fold cannot decide without a width (radix bit patterns, `~`, a
width-dependent shift, a float past the double range) is kept whole (`cexKeepWhole`) and computed
at the width it is read at. A read of an un-annotated `const` holding a kept tree is a copy of that
tree (`lbiInlineTree`), so it computes at the read's width as the tree written there does. The IR
builder computes an operation over two float immediates at their width (`immFold`), its NaN the
canonical quiet one, so a kept tree's bits never take the engine's NaN sign.
A literal tree over value joins, any number of them, of any join form the one tail traversal
lists ([join-tail](proposals/join-tail.md)), whose tails are literal trees, is read per path (E9.1)
without copying it, after the tails meet as T3.6 joins them. At its delivery, where `cexTryFold`
folds a straight-line tree, `cexPathsAt` evaluates it bottom-up, each node yielding its paths'
values: a join the union of its tails', none for an arm that exits
([value-join](proposals/value-join.md)), its answers retired by a later `callNever` mark, so a
`panic` arm typed after a first read is an exit too, and an operator, unary or binary, its operands' values
combined pairwise through `cexApplyBin` or `cexApplyUn`, the dispatchers `cexEvalAt` also folds
through, so a
path's value, its error and its farthest constant shift count are the straight-line spelling's. A
path whose fold is undecided makes the tree a kept tree, computed at its read width.
Each node keeps its distinct values up to `CEX_PATHS_K` (E9.1 fixes the bound), a float distinct
by its bits (so `0.0` and `-0.0` are two), and always its bounds: an operator monotone in each
operand (`+`, `-`, `*`, unary `-` and `~`, `/` by a divisor of one sign, `<<`, `>>`) takes them
from its operands' extreme combinations, exact while theirs are; `%`, `&`, `|`, `^` and `>>>`
give a sound hull, and above a hull the bounds are bounds, not values; a NaN or infinite bound
leaves the hull unbounded. Past the bound a non-monotone operator is admitted only where the
bounds prove it fits and its divisor's exclude zero, else refused naming E9.1's rule, with the
hint to annotate the operand's width. Each distinct root value with its path's farthest shift
count, or past the bound the root's bounds and the farthest count of any path, is admitted by
`cexPathsDeliver` through `cexFitsAt`, the value-level test a folded literal's `cexDeliver` also
asks; at a float
destination the bounds admit only within the float's exact integers (±2^53, ±2^24), since an
interval says nothing of a middle path's exactness.
`cexPathsDeliver` (at a destination) and `cexPathsWidth` (with none) are the one writer of the
tree's operator and join types: `numLitAdoptTails`,
`radixLitAdoptTails` and `litTreeAdoptDst` leave the tails and operators of a tree it reads alone.
The tree has the type `T` its position gives it: an integer destination, `as` or `as%` target or,
for the `>>>` pick only, an operand peer (its pair reads the root at `W`, below); `i64` at a number union; the T2.1 type of its widest path with no destination.
It computes once at the width `W`, the condition running once, and converts once at the root to
`T`. `+`, `-`, `*`, `<<`, the bitwise operators and unary `-` and `~` wrap modulo the width, so a
root the width holds is exact through them; `/`, `%`, `>>` and `>>>` read their operands' high
bits, so only their operands must be held too:
- a decimal tree computes at the narrowest of `i32` and `i64`, no narrower than `T`'s integer
  carrier (`i32` at a float `T`), at which the root and every direct operand of `/`, `%`, `>>`
  and `>>>` hold their bounds and every shift count is below the width; past `i64` it is refused;
- a decimal `>>>` over a join acts at its straight-line width, never at `W`: `T`'s carrier at an integer `T`,
  else its left operand's T2.1 width, picked at run time by the left value where the left's bounds
  straddle `i32` (E6.1), and at 64 bits where a count path reaches 32 (E6.2); its result extends
  to `W`. A position imposing `i64` pins every `>>>` over a join at 64 bits (`shruPin64`), and a
  by-value pick never overrides a pin. The expected type `seedExpected` pushes down (an annotated
  binding, return, argument, field, element or assignment, at `i64` or a union where an integer
  literal lands in `i64`, a literal member taking only its own value: `intLitDstI64`) pins the
  tree it reaches, and the tree's own check applies the pin; a straight-line tree the pin reaches
  in an `if` or `match` arm is adopted at `i64` there (`cexPathsArmsSettle`), as at the
  destination itself; `cexPathsSettle` pins at a cast and the peer arms of an `if` or `match`
  (`cexPathsArmsSettle`), descending the tree's joins. At an operand peer `cexPathsPeerSettle`
  pins by the peer's own type; a literal peer is the tree's own, `i64` where a leaf only `i64`
  holds (`cpOwnI64`), never the tree's typed width `W`. The paths shift that side's `>>>`s at
  64 bits by the same predicate, and a `>>>` the paths shift at 64 bits makes the tree compute
  at `i64` (`cpStrictNeed`), so the emit shifts it at the width the paths did. Where the tree's
  type is its own (an unannotated binding, return or element, or a type
  parameter inferred from it), `cexPathsWidth`'s by-value pick stands;
- at a number union the root's member is picked at run time by its value, one range test over the
  member intervals `writeMemberTy` assigns, none where every root value selects one member; a root
  value past `i64` is refused there, as `W` cannot compute it;
- a float tree computes at its destination's float width; a radix tree at the width
  `radixPinWidth` gives it.

The conversion from `W` to `T` is a delivery coercion, made where the root is read: the root's
node holds `W` and the delivery's record holds `T`, as at every other delivery, and no node is
added to the tree, so every source reader sees the tree as written. At a number `T` the record is
the numeric pair `W`→`T` (`nodeNumPair`), the record any delivered number's conversion is read
from, written by the delivery `cexPathsDeliver` admits, whose operator is typed from `T`, not from
the root's node. A widening pair is the ordinary delivery's
(`numPairStamp`). The one narrowing pair, `i64` to `i32`, is a wrap, exact because `T` holds the
root: `cexPathsRecord` is its one writer, `numPairStep` keeps it against a later stamp,
`numPairAt` does not carry it to a node the root's type flows to, and the IR's `rootNarrowed`
is its one reader, which wraps the root's value once where it is built, as `RNumWiden`'s wrap, so
every consumer of the root reads `T`. At a number union
the box record holds `T`, and the member is the one `writeMemberTy`'s intervals select for the
root's value, chosen statically where every root value selects one, else by one range test in the
coercion plan; `numUnionPairOf` writes no pair at such a root. An `as` or `as%` target is the cast
itself, which reads its operand at `W`, and writes no pair.

**3. Admission at the destination.** A folded tree keeps the farthest constant shift count it held
(`cexFoldedShift`), and `cexDeliver` refuses it at an `i32` or `i64` destination whose width the
count reaches, as the same shift over a typed operand is refused. `cexDeliver` then asks whether
the destination type holds the constant exactly: an integer that does not fit, or a float constant at an integer, is refused
naming the value, whole or not; only a cast crosses kinds. For
`f32`, a decimal-point literal is typed `f32` from birth and rounded once at 24 bits; an integer
literal is admitted only when `f32` holds it exactly (`isF32AdoptingLitExpr`,
`intLexemeIsExactF32`), so `16777217` is refused rather than silently changed. A float tree
whose destination is `f32` is re-evaluated in `f32` arithmetic where it stands, not folded as a
double and rounded again. A literal is built at the width the checker gives the position that
consumes it (a numeric-union member, a `const` reference's delivered type), not at one node type per
literal; an emitter caller that computed the width itself would be a second producer of that fact.

**Implicit conversion.** Between non-literal values, `numWidensName` is the lattice: the three
lossless edges plus identity. Mixed arithmetic widens the narrower operand to the wider
(`mixesNumeric`); every other numeric conversion is an explicit `as`. The emitter inserts the
convert at the boundary the checker typed and writes float bit patterns through `ieeeBytes`
from the folded literal's text, so no second rounding happens in codegen.

## Interface

- **Producers** (write the fact): `compiler/check_num_lit_state.vl:lbiSolveOne` and
  `compiler/check_num_lit_state.vl:lbiApplyPins` (a binding's type),
  `compiler/check_num_lit_state.vl:lbiApplyHolePin` (a hole-pinned binding's kind, `lbiHolePinInt`),
  `compiler/check_num_adopt.vl:numLitWidthAtPin` (a literal's width at a pin, the rule the
  concrete adoption applies),
  `compiler/check_fit_rules.vl:cexTryFold` (a tree's folded value),
  `compiler/cex_paths.vl:cexPathsAt` (a literal tree over joins: each path's value, kept as a set
  up to `CEX_PATHS_K` and as exact extremes always), `compiler/cex_paths.vl:cexPathsDeliver` (its
  admission at a destination and the width `W` it computes at), `compiler/cex_paths.vl:cexPathsRecord`
  (the delivery's narrowing pair `i64`→`i32` at the root), `compiler/cex_paths.vl:cexPathsWidth`
  (its type with no destination), `compiler/check_expected.vl:seedExpected` (the
  `>>>` pin, `shruPin64`, at an expected `i64`), `compiler/cex_paths.vl:cexPathsSettle` (that pin at
  a cast), `compiler/cex_paths.vl:cexPathsPeerSettle` (at an operand peer, a literal peer by its own
  type), `compiler/cex_paths.vl:cexPathsWidth` (each decimal `>>>`'s by-value
  pick, `shruByValue`), `compiler/cex_paths.vl:cexPathsArmsSettle` (the pin at a join's peer arms,
  and an arm's pinned straight-line tree adopted at `i64`),
  `compiler/check_fit_rules.vl:cexZeroDivisorCheck` (a `/` or `%` by a constant zero divisor),
  `compiler/ir_inline.vl:immFold` (a kept tree's value at its width, over immediates),
  `compiler/check_fit_rules.vl:cexDeliver` (admission at a width),
  `compiler/check_types.vl:intLitTextBaseTy` (a literal's base type, its sign included),
  `compiler/check_num_lits.vl:radixPinWidth` (the width a radix pattern is read at, through
  `radixCtxWidth` for a union's context and `radixFloatMember` for its float context), the one
  width a radix tree also computes at (`compiler/check_num_lit_state.vl:radixTreeAtI64`, read by
  `litTreeWideTy`, and `compiler/check_num_adopt.vl:litTreeRadixPin` pinning each leaf);
  `compiler/check_num_lit_state.vl:cexRadixTree` (whether a literal tree is a radix tree: a
  shift's count makes none; the one reading `radixOpTree`, `radixLitTreeAt`, `litTreeWideTy` and
  the exact `>>>` take, the `>>>` reading a decimal leaf outside `i32` as 64 bits beside it);
  `compiler/check_num_adopt.vl:litTreeAdoptDst` (a literal tree in a value context folded into
  the literal of its value, its leaves read as values under `cexAtRadixValue`, exactly, and adopted
  at `radixFloatAt`'s float or `i64`, then admitted by `cexDeliver`, through `litTreeDeliverFn`, as a
  decimal literal is, at every position that delivers it; `litTreeValueAt` is the one gate, a radix
  tree at any value context and any integer tree at a float, which the delivery seam's `i64` test
  (`litTreeI64ReadAt`) reads too; a negation over one leaf wider than 32
  bits at a union with both integer members is no such tree, but that leaf's `i64` negated, as at `i64`;
  beside a float operand a literal tree is read as at that float destination by
  `compiler/check_fit_rules.vl:radixLitAdoptPeer`, a join's through `radixLitAdoptTails`, the
  join entry a float destination takes, and answers the operand's new type to the operator;
  `litTreeAdoptPeer` reads a tree the operator still holds at an integer, which is a speculative
  check where `radixLitAdoptDst` records nothing, or a tree it refused, never a join);
  `compiler/check_num_adopt.vl:litTreeAdoptWrap` (a radix tree under `as%` folded by the same fold
  and rewritten to its value wrapped once, `cexWrapSigned`; a wrap cannot fail, so it admits
  nothing);
  `compiler/check_num_lits.vl:numIntMemberIn` (whether a union is a float context for an integer
  literal, which `radixFloatMember` and `writeMemberTy`'s float landing both read);
  `compiler/check_num_lits.vl:cexFloatMemberIn` (the float member, `f64` first, that an integer
  constant no integer member holds lands on, which `writeMemberTy`, `numLitDstTy` and
  `litTreeAdoptDst` all take);
  `compiler/check_num_adopt.vl:numLitAdoptDst` (a literal retyped at the member `numLitDstTy`
  chooses at its destination; a join whose tails are all integer literals is delivered at the
  union of the members each selects (`numLitArmsUnion`, through `numLitAdoptTails`), and a `??`
  default beside a number union is delivered at that union, as a compared literal is at its peer;
  in an operator over a number union that takes a float operand,
  `check_operators.vl:numLitOperandAt` reads an integer literal no integer type holds as the
  float member it lands on, so each member pair is judged against it);
  `compiler/check_num_lit_state.vl:cexFloatUse` (a past-`i64` literal met a float that holds it
  exactly: at the `numLitAdoptDst` and `litTreeAdoptDst` retypes and the `f32` / `f64` literal
  grants in `check_assignable` and `check_operators`), read by
  `compiler/check_program.vl:cexCheckWideLits`, which refuses an unmarked one as overflowing `i64`.
- **Readers** (consume it): the numeric pair at a tree's root through `numPairAt` (`widenPlanOf`,
  `numWidenTail`) and, for its narrowing, `compiler/ir_build.vl:rootNarrowed`; a `>>>`'s width
  pick through `compiler/ir_build.vl:shruByValueIr`; the assignability and call checks through
  `compiler/check_ty_relate.vl:numWidens`; the store hook
  `compiler/check_assignable.vl:intKindStoreDemand` and its judge
  `compiler/check_relate_core.vl:binOpDefinedFor` (`OP_INTKIND`), whose refusal
  `compiler/check_demands.vl` words through `compiler/check_num_lits.vl:intKindNote`; the emitter's literal writers in
  `compiler/emit_bignum.vl`; the range-direction check
  `compiler/check_node_rules.vl:checkRangeNeverRuns`, which reads each bound and step through
  `compiler/check_num_lit_state.vl:cexConstI32At` (a constant tree's value within `i32`), so a
  named constant and its literal are the same range, and `compiler/check_fit_rules.vl:cexDeliverBound`,
  which refuses a bound or step kept as names whose value `i32` does not hold, with the overflow
  message a delivery at `i32` gives (a folded one is refused by assignability instead, and one
  whose shift is refused is left to that refusal); the oracle, which reads the solved adoptions as a checker-sourced
  fact (see [`oracle`](oracle.md)).

## Entry points

- `compiler/const_exact.vl:cexOfLexeme`: the exact value of one literal lexeme.
- `compiler/check_num_lit_state.vl:cexEvalAt`: the exact value of a constant tree.
- `compiler/check_fit_rules.vl:cexTryFold`: fold a tree in place, or report its error.
- `compiler/check_fit_rules.vl:cexZeroDivisorCheck`: refuse an integer `/` or `%` by a constant
  zero, or warn a float one by a zero literal.
- `compiler/check_fit_rules.vl:cexDeliver`: refuse a constant its destination type does not hold.
- `compiler/check_num_lits.vl:intLitMisfitAtMember`: the inexactness note a union refusal adds when
  the member an integer literal selects, or the union's float context, does not hold it.
- `compiler/check_num_lits.vl:lbiChoose`: the lattice rule that types a literal binding from its rows.
- `compiler/check_num_lits.vl:isF32AdoptingLitExpr`: the one predicate every `f32` literal grant asks.
- `compiler/check_ty_relate.vl:numWidensName`: the implicit widening lattice.
- `compiler/emit_bignum.vl:intLexemeIsExactF32`: whether `f32` holds an integer lexeme exactly.

## How it is checked

- `scripts/oracle/gen.ts` generates well-typed programs over arithmetic, mixed widths, casts and
  constant folding; `scripts/oracle/fuzz.sh --gen arith` grades them against the oracle's
  definitional arithmetic.
- `scripts/oracle/radix-float-grid.ts` is the acceptance grid for a radix literal in a float
  context, one program per literal and position.
- The corpus oracle (`scripts/lib/corpus-oracle.vl`) checks the literal-binding adoptions the
  oracle reads against the compiler, case by case; `oracle.ts cases --write-adoptions` regenerates
  them.
- `tests/cases/numerics/` pins exact constant arithmetic, overflow refusals and `f32` literal
  positions.

## Prevents by construction

A constant whose printed value depends on the order the compiler folded, rounded and widened it.
A binding whose numeric kind depends on which stores or instance pins reach it.
A zero divisor refused in one spelling of a constant and accepted in another: the refusal reads the
same evaluator as the fold. The same holds for a range's direction and zero step, which
`checkRangeNeverRuns` reads through `cexConstI32At`, and for a bound's width, which a named bound
and a folded one meet through the same admission.
A literal whose member at a number union depends on the delivery position: a lone literal, a join
tail and a `??` default each take the member `numLitDstTy` chooses for the value they hold.
A constant over value joins whose value or admission depends on the join's type rather than the
path: each path's value is the straight-line tree's, by the same operations, and the tree computes
at a width every path holds. A check whose cost grows with the number of paths: each node keeps at
most `CEX_PATHS_K` values (the bound and its measurement are under [Detail](#detail)).
A constant shift whose value depends on the radix of a count: `>>>` read as a value acts at its
left operand's width, which the count's spelling does not choose.

## Status and gaps

Partial: literals and literal-spelled trees meet the invariant at every delivery position except
the paths below, which still round or wrap a tree at the wrong width; one store does not join the
width solve.

- Two producers decide a range's constant bounds: `check_node_rules.vl:checkRangeNeverRuns` reads
  `cexConstI32At`, while `check_range_var.vl:constRangeParts`, which types the loop variable and
  drives unrolling, follows `const` declarations to literals on its own (`rvConstIs`), so
  `0 until N + 0` is not a constant range to it. The step is for `constRangeParts` to read
  `cexConstI32At` and for `rvConstIs` to be deleted.
- An annotated literal `const` is no constant to `cexEvalName`, which resolves un-annotated ones
  only, so the readers of `cexEvalAt` (a zero divisor, a range's direction) see a run-time value.
- A named constant's finite tree is folded as a double and rounded again at `f32`: the `f32`
  re-evaluation covers literal-spelled trees only, not a tree reached through a `const` name.
  A kept tree's read is a copy, but the fold sees the name, not the copy, so a sibling beside it
  (`(1.0e30 * 1.0e30) / INF`) is still folded as a double.
- A whole store of a hole into an integer-literal `let` (`s = x`) takes no part in the width
  solve, so the binding keeps its literal's default where `s = s + x` widens it.
- A literal tree's width is fixed when a generic template is checked rather than per instance, so
  an instance at another width reads the template's bit pattern. Beside a type parameter or hole
  a kept `i64` tree is typed at the template's integer width: a float instance computes a tree
  `compiler/check_num_lit_state.vl:radixSpelledI64Tree` names at 64 bits and converts it without the fold and admission, and
  refuses any other wide tree (`x + (-3000000000 >>> 11)`) (where `num-lits` meets
  [`inst`](inst/README.md)).
- Beside a float, a join of lone literal tails is delivered by `numLitAdoptPeer`, which does not
  read it at that float as `radixLitAdoptTails` does at a float destination, so a wide one is
  refused as a mixed pair and an inexact one is refused with that message, not as inexact. The
  step is for the operator's peer entry to send every value join beside a float through
  `radixLitAdoptDst`.
- The record- and list-copy fit rule (`compiler/check_fit_rules.vl:recNumWidens`) keeps its own
  widening edge list instead of reading `numWidensName`, so the lattice has two producers.
- Two producers choose the union member a numeric literal is stored at: the checker's
  `compiler/check_relate_core.vl:writeMemberTy`, which the emitter's box and the flow narrowing
  read, and the node re-typing `compiler/check_num_lits.vl:numLitDstTy` (`numDstPrim`). They agree
  because both read the literal's pinned value and take a past-`i64` constant's float member from
  `cexFloatMemberIn`, each behind its own does-not-fit-`i64` test; the step is for `numLitDstTy` to
  take its member from `writeMemberTy`, which deletes the `numLitDstTy` and `litTreeAdoptDst` copies.
- `as f32` and `as f64` are not float contexts to `litTreeAdoptDst`, so a radix tree under them
  computes at 32 or 64 bits and wraps, while a decimal tree under them is folded at `i64` and
  refused past it.
- A literal tree over a `??` default or a loop's or labelled block's `break` values is not read
  per path, since the tail traversal does not list those joins: it is typed at the join's type and
  wraps there. The step is for join-tail's `joinTail` to list them.
- A literal tree over joins delivered into a number union is not value-picked: the root's one
  delivery record holds the narrowing or the box, not both, so a root whose computing width is no
  member is refused. In a list the element join adopts a sibling literal at the tree's computing
  width, so `[1, tree]` delivered to `i32[]` is refused. The step is for the record to hold the
  member pick, which `numUnionPairOf` and the list join read.
- Only an annotated binding's, an argument's, a return's and a field's delivery
  (`assignableExprIn`) calls `cexPathsDeliver`. A typed peer operand, a compound assignment, an
  index, a range bound and an optional's delivery read the root at `W`, and with no destination
  `cexPathsWidth` types it at `W` rather than its widest path's T2.1 type, so a root `i32` holds
  is refused where an `i32` reads it (`const k = tree` then `f(k)`). The step is for the
  operator's peer entry and those positions to call `cexPathsDeliver`, and for `cexPathsWidth` to
  type the root at its own T2.1 width.
- A tree whose operand or root passes `i64` on some path has no computing width and is refused,
  at an integer or a float destination alike. The refusal is read at the root's delivery only: a
  tree in an `if` or `match` arm at an `i64` destination is delivered to the arm's join, which
  reads no value set, so it is admitted at its own width and wraps where the same tree as the
  initializer is refused. The step is for the arm's delivery to the join to call
  `cexPathsDeliver` at the destination the join banks.
- Folds that still read a tree on their own path rather than through `litTreeValueAt`:
  `litTreeAdoptWrap` (`radixTreeExact` at 64 bits, wrapped by `cexWrapSigned`), the `as` arms in
  `check_operators.vl` that adopt a radix tree at `i64` under a 64-bit or wrap target,
  `radixLitAdoptTails`' float loop, and `litTreeWideTy`'s `f64` arm. The step is for each to take
  its value from the gate.
- A pattern-context radix tree computes whole when written in place, but a decimal `const` it
  reads is checked against the use's width on its own first, so the same tree held by a `const`
  is refused where in place it wraps.
- A list delivered to a union of float lists (`f32[] | f64[]`) does not reach
  `unionMemberOfWrite`'s `f64` preference.
- Two producers type a join of literal tails at a float: the decimal path (`numLitAdoptDeep`)
  and `compiler/check_fit_rules.vl:radixLitAdoptTails`, needed because the seam runs
  `numLitAdoptDeep` before `litTreeAdoptDst` folds a value-context radix tree. The step is to
  fold those trees first and delete the radix branch, and with it the emitter's `i64`-at-`f32`
  widening (`compiler/emit_plan_union.vl:widenPlanOf`) of a tail the checker left at `i64`.
- A past-`i64` literal `??` default reaching a number union with a float member is not delivered
  when the `??` is typed at one integer type, so `cexCheckWideLits` refuses it; the step is for
  `numLitAdoptDeep`'s `??` arm to deliver its default whenever the destination is a number union.
- A `??` default and a compared literal are delivered at their peer's number union by calls in
  `check_operators` (the equality arm's two and `numLitOperandAt`), not by the destination seam:
  `litAtDstStorage` retypes no literal at a union, and the built-type flip
  (`proposals/built-ty.md`) deletes the rep-stamp side table it feeds. The step is for that flip's
  built-type producer to deliver at number unions and the calls to go.
- `litTreeDeliverFn`'s default admits nothing and reports nothing, as its sibling late-bound
  hooks do; a pass that runs before `checkProgramPass` installs it would drop the admission.
- A float division whose divisor is written `0` under a type parameter or a hole is not warned:
  its kind is known only at the instance, and a finding raised there does not reach the report.

## Detail

**`CEX_PATHS_K`.** E9.1 fixes K = 8: the largest power of two at which the worst case, a sum of
joins whose tails are distinct powers of two (every path's value distinct), costs under 5% of a
2000-operator chain's check time. It cost 3.7% at 8 values and 10.1% at 16; past the set's dedup,
which hashes, the cost grows with the values kept, so a cheaper evaluator raises K
(`scripts/perf/cex-paths-k.vl`, against a build with the bound raised).

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- f32 literals: from `docs/internals/contextual-f32-literals-design.md`
- determinism: from `docs/internals/numeric-determinism-rulings.md`
- numeric types: from `docs/internals/selfhost-numeric-types-design.md`
