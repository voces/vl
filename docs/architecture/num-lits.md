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
an integer). A lexeme's exact value is `emit_bignum.vl:numLexParse`'s and every float rounding is
`cxRoundFloat`'s; the fold (`cexOfLexeme`, `cexFrac`) and the literal encoder (`ieeeBytes`) both
read them, so a literal's folded value and its emitted bits cannot differ. The same walk, `cexEvalAt`, computes a tree at a width: under `cexEvalWide` each
integer step wraps at 32 or 64 bits, except that a quotient the width does not hold is no constant and
traps at run time, and a reader that only judges the tree also reads a join whose
paths share one value. An integer `/` or `%` whose dividend the fold does not take is judged by
its divisor computed at the operator's width (`cexZeroDivisorCheck`); one over a literal tree, whose
width its destination still chooses, is judged once every width is in (`cexZeroDivisorsSettled`). An un-annotated
`const` holding one is judged at each read, whose copy has that read's width. A division whose width is
not the checker's to know, in an open function's body or an unread `const`, is refused only where its
divisor is 0 at both widths (`widthUndecided`).
Under a cast to a float a radix tree is computed at the cast's width and rewritten to that value
(`castTreeSettle`), where a radix literal alone is the value its digits spell; `cexIsTree` tells the
two apart, and a name reads as the constant it holds. A cast settles a join's arms only where every arm
is an integer constant; any other arm fixes the join's type, which the cast converts. Joined with
values of one float type, a radix tree folds to its exact value where that float holds it (`radixLeavesAtFloat`). At a
union with an `i64` and no `i32` member a tree is its `i64` pattern at a delivery, a `??` default and an arm alike
(T2.3), an arm's context being the type of the other arms (`numLitAdoptJoin`); an arm beside literals alone is delivered as the tree alone is. The
types of a join's values decide it for arms and list elements alike (`joinIntsOf`): where each typed one is an
`i32` a radix tree is its `i32` pattern before the join meets a destination (`radixJoinAt32`), where the join is `i64`,
by a typed value or by a literal `i32` does not hold, it is the 64-bit pattern, and where the typed ones hold
both an `i32` and an `i64` it is the value it spells. An arm takes the nearest join with a typed value
(`njRadixTy`), an element its list (`radixElemsAtInts`). An inner join takes its own arms' type first, so a tree in one with
no integer value beside it is its pattern before the outer join reads it (`joinArmsSettle`). An arithmetic or ordering operand beside
a union with an `i64` and a float member has one lexeme for each: its exact value at the float and its pattern at the
`i64` (`cexI64LexNote`), and beside such a union with no `i32` a value within `i64` that
the float does not hold is refused (`radixLitAdoptPeer`). An equality beside a union
with an `i64` and no `i32` member reads the pattern, and beside one with both, as a `??` default there, the value a
delivery there stores (`radixAtBothInts`). Any other operand beside both integers and no float meets each member at that member's
width, its 64-bit pattern a second lexeme. A divisor written as a zero literal is the `divide-by-zero` warning instead where the
division is a float one: by its spelling (`0.0`), or by the operator's type for an integer `0`. A tree the fold cannot decide without a width (radix bit patterns, `~`, a
width-dependent shift, a float past the double range) is kept whole (`cexKeepWhole`) and computed
at the width it is read at. A read of an un-annotated `const` holding a kept tree is a copy of that
tree (`lbiInlineTree`), so it computes at the read's width as the tree written there does: a parameter
default naming one (`lbiDefaultTree`) and a tree over one (`cexNameTree`) included. The IR
builder computes an operation over two float immediates at their width (`immFold`), its NaN the
canonical quiet one, so a kept tree's bits never take the engine's NaN sign.
A literal tree over one `if` or `match` whose tails are literal trees of one kind (decimal, radix,
float) is rewritten by the resolve-time lowering into that join with the tree pushed into each
tail (`joinTreeDistribute`, from `compiler/lower.vl`), so each path is a straight-line constant tree, folded and admitted by its
value, and the condition still runs once.

A string hole is no destination: the checker seeds its value from none and leaves it, a join's tails
included, at its own type (`callFtyArgAssign`), a radix tree among those tails at its pattern (`tplJoinSettle`). An instance builds a literal at its destination, so
one that is the whole hole is exempted there (`widenPlanOf`). An assignment's value is its
right side's (E7.1). A join whose type is a union of number types still takes a destination.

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

- **Producers** (write the fact): `compiler/emit_bignum.vl:numLexParse` (a lexeme's exact
  value) and `compiler/emit_bignum.vl:cxRoundFloat` (the float nearest an exact value),
  `compiler/check_num_lit_state.vl:lbiSolveOne` and
  `compiler/check_num_lit_state.vl:lbiApplyPins` (a binding's type),
  `compiler/check_num_lit_state.vl:lbiApplyHolePin` (a hole-pinned binding's kind, `lbiHolePinInt`),
  `compiler/check_num_adopt.vl:numLitWidthAtPin` (a literal's width at a pin, the rule the
  concrete adoption applies),
  `compiler/check_fit_rules.vl:cexTryFold` (a tree's folded value),
  `compiler/check_num_lit_state.vl:joinTreeDistribute` (a literal tree over one join, read per
  path by pushing it into the join's tails in the resolve-time lowering),
  `compiler/check_fit_rules.vl:cexZeroDivisorCheck` (a `/` or `%` by a constant zero divisor),
  `compiler/check_fit_rules.vl:cexZeroDivisorsSettled` (the same over a literal tree, at its settled
  width),
  `compiler/check_num_adopt.vl:castTreeSettle` (a radix tree's value under a cast to a float),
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
  decimal literal is, at every position that delivers it; `litTreeValueAt` is the gate of a delivery, `radixLeavesAtFloat` of an arm, element or return beside one float type, and `radixTreeAtFloatMember` of an operand beside a number union, a radix
  tree at any value context and any integer tree at a float, which the delivery seam's `i64` test
  (`litTreeI64ReadAt`) reads too; a negation over one leaf wider than 32
  bits at a union with both integer members is no such tree, but that leaf's `i64` negated, as at `i64`;
  beside a float operand a literal tree is read as at that float destination by
  `compiler/check_fit_rules.vl:radixLitAdoptPeer` (which notes a second lexeme with
  `cexI64LexNote` for a union's `i64` member), a join's through `radixLitAdoptTails`, the
  join entry a float destination takes, and answers the operand's new type to the operator;
  `litTreeAdoptPeer` reads a tree the operator still holds at an integer, which is a speculative
  check where `radixLitAdoptDst` records nothing, or a tree it refused, never a join);
  `compiler/check_num_adopt.vl:litTreeAdoptWrap` (a radix tree under `as%` folded by the same fold
  and rewritten to its value wrapped once, `cexWrapSigned`, each path of a join on its own; a wrap
  cannot fail, so it admits nothing);
  `compiler/check_num_lits.vl:numIntMemberIn` (whether a union is a float context for an integer
  literal, which `radixFloatMember` and `writeMemberTy`'s float landing both read);
  `compiler/tyquery.vl:numLandMember` (the member of a number union a literal of no member's type
  is delivered in, `i64`, else `f64`, else `f32` for an integer: `numDstPrim` reads it for `==`
  and a map key, and `numLitByValueMember` for `is <literal>` over a union with no integer
  member, so the three read a literal at one member, T3.4);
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
- **Readers** (consume it): the assignability and call checks through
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
- `compiler/check_num_lit_state.vl:cexEvalWide`: its value with each step wrapped at a width.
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
A literal whose constant-folded value and emitted IEEE bits differ.
A radix tree whose value differs between an `i64` destination, a cast to one width and a divisor at
that width: each takes `cexEvalAt`.
A zero divisor refused in one spelling of a constant and accepted in another: the refusal reads the
same evaluator as the fold. The same holds for a range's direction and zero step, which
`checkRangeNeverRuns` reads through `cexConstI32At`, and for a bound's width, which a named bound
and a folded one meet through the same admission.
A literal whose member at a number union depends on the delivery position: a lone literal, a join
tail and a `??` default each take the member `numLitDstTy` chooses for the value they hold.
`==`, `is` and a map key answering differently for one literal over one union value with no
integer member: each reads the member `numLandMember` chooses.
A constant over one `if` or `match` join whose value or admission depends on the path the compiler
typed: each path is the straight-line tree.
A constant shift whose value depends on the radix of a count: `>>>` read as a value acts at its
left operand's width, which the count's spelling does not choose.

## Status

Partial. Literals and literal-spelled trees meet the invariant at every delivery position except a
few that round or wrap a tree at the wrong width: an un-annotated `let` over a tree whose value differs by width,
an un-annotated `const` over a join of trees, an arm in an open function, whose one value serves every call, a
returned or `break` value beside an `i32` and an `i64` one, an inner join delivered to one float type, a join of
trees as an operand beside both integers, a tree as an arithmetic operand beside both integers and a float, and the
arm of a `match` whose later arms hold one integer type and whose earlier ones the other, since a `match` is lowered to
nested links. A tree with a leaf past `i32` in an `i64` join delivered to a union with both integers reads its exact
value, a list with a `null` or an `i64 | f64` element reads a tree at 32 bits, and an assignment in a string hole to an
`i64` or `f64` cell takes the cell's width. A tree over two or more joins, or over a `break` join, is not read per path.
A tree past the `i64` range that no float member holds wraps beside an `i64 | f64` operand, and an `f64` or `f32`
parameter's default naming a constant past `i64`, or an infinity at `f32`, is refused. One store does not join the
width solve.
The checker does not judge a zero divisor whose width an instance decides, so that division traps.
A tree operand a
float member does not hold is rounded, not refused, beside a union with an `i32` member. An operand beside a hole parameter is
computed at 64 bits and converted in a float instance, not read as its exact value. `castConstDecide` still picks
the width of an integer cast itself, `widenPlanOf` picks an instance's literal by its destination, and
`immFold` computes a kept tree in the IR; each goes when the
fold rewrites every kept tree at its settled width.
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: num-lits$" tests/cases/known`.
