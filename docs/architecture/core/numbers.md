# Calculations over written numbers (`core-numbers`)

[Architecture](../README.md) › [`core`](README.md) › `core-numbers`

**Status:** partial. The gaps are below.

**Invariant.** A number has the same value and the same type however many choices it goes through and whichever of their
branches leave, or the program is refused.

## How it works

A calculation over numbers written in the source has no type until its place asks for one. `consts.vl` keeps it as a
tree. `opTree` works out each combination of its choices: that is a short calculation. Past 256 combinations the program
computes it (`computedTree`), or it is refused where the place may not hold it: that is a long one.

**A branch that leaves.** A branch that every path leaves gives no number and has no say. Where the other one of the two is
a constant, the choice is that constant, marked as `Tree.chosen`. Every choice that is made when the program runs asks
this first (`exprs.vl:byNumbers`); where the types decide the test, the one arm is the value. A calculation takes it as
the constant alone, so its place decides the type, and a division by one that is 0 is refused. What holds it, casts it
with `as?` or shifts a typed value by it takes it as a choice (`consts.vl:isFixed`), so a `const` of it has a type of its
own. `constOperand` hands it over in a variable, so the end of a range reads no written number either.

**The size of a choice.** Where a way of a choice has a radix literal, one size holds for all of them. A way in decimal
counts with what it comes to (`consts.vl:sizedWay`), as a `const` of it does: 3000000000 - 1500000000 needs no `i64`. A
`>>>` of a negative number stays a calculation, since its place says how many bits it reads, and so does one that passes an
`i64` on its way where wrapping there changes the number, since the radix literal makes it wrap. A way of small numbers that comes to an `i64`
makes the choice one: `Tree.own` says so, is copied with the tree, and has an `i32` place refuse the way and a cast read
64 bits. A larger calculation of constants around the choice still wraps ([T2.3b](../../spec/types.md#t2-3b)).

**One reading.** One `Reading` says how the constants of a calculation are taken: exact for a float, wrapped beside a
radix literal, cut under `as%`. The root's use picks it, and every part is then asked with it, by what estimates the
result (`leaves`, `rangeAt`) and by what writes the code (`partAt`). So a long calculation has the numbers of a short one
or is refused. `ownWidth` alone says at how many bits a `>>>` works where no type is asked for.

**One type.** A long calculation is computed at one type. Where a `>>>` in it needs 32 bits and a number 64 it has none:
the operator that brings the two together refuses it (`needsTwoWidths`), and so does a cast of a choice whose ways need
both (`hasLowWay`), a short one with a `>>>` by an unknown count too. A place of several types takes it at the member
that takes a short one (`unions.vl:longAt`).

**Shifts.** A long calculation's shift count that may be past the type is refused. A shift by an unknown count beside a
decimal is no constant: it takes the count modulo the size of its place or cast
([E6.2](../../spec/expressions.md#e6-2)), so `(1 << k) as% i32` is 256 for a `k` of 40.

**A `let` that a number begins.** Its type can change to the other one of its kind
([T2.5](../../spec/types.md#t2-5)). A use asks for that by `values.vl:widen`, from the type of the place that the variable
goes to: where the place takes an `i64` and no `i32`, or an `f32` and no `f64`, whatever else it takes. `goesTo` asks it
for each value that is stored and for an arm of a choice whose place is known. A choice says itself which variables its
arms read (`Value.reads`, which `namesMeeting` notes), for a place that is known only later, as the element type of a
generic call is. A value that a test, a cast or a store makes says nothing of it. A copy that the compiler makes of a
value (`lists.vl:named`, `values.vl:inVariable`) still says what it read. A `const` that the program begins with it is a
variable of its own, whose uses say nothing of the first.

## Prevents by construction

- A `let` whose width depends on what else its place takes, or on the names in other functions.
- A `let` that keeps its width because the type of the place of a choice is known only after the choice.
- A constant read one way by the estimate of a result and another by the code: both take the one `Reading`.
- A constant that has the type it has alone, and wraps, because another branch leaves.
- A calculation whose number, or the width of whose `>>>`, depends on whether it has few enough choices to be worked
  out here.
- A hexadecimal number that is read as an `i64` because of a number inside another branch's calculation, or as an `i32`
  beside a calculation that comes to an `i64`.
- One with choices of literals that wraps because it had a type before its place asked for one.

## How it is checked

`tests/cases/numerics/long-choice-reads-its-literals-as-a-short-one.vl` and `tests/vl/core/linked/walk.vl` put long and short
forms of the same calculations side by side.
`tests/cases/numerics/choice-whose-other-branch-leaves-is-its-constant.vl` has each way to leave a branch.
`tests/cases/literals/radix-number-beside-a-calculation-in-another-branch.vl` has calculations of both sizes beside one.
`tests/cases/unions/number-begun-by-a-literal-goes-to-a-place-of-several-types.vl` and
`tests/cases/inference/number-begun-by-a-literal-goes-through-a-choice.vl` overflow an `i32` in each place, and
`tests/cases/inference/number-begun-by-a-literal-goes-through-a-choice-to-a-generic-call.vl` where the place is known only
once the call is.

## Gaps

- A `let` begun by a literal stays an `i32` where nothing writes it later and only a function inside its own one gives it
  to an `i64` (`const h = (): i64 => x`), and where a test showed which number it is: `if x == 5 { to64(x) }`. Neither
  read says which variable it is of.
- A `let` that one use makes an `i64` is refused where another needs an `i32` and `narrowed` can't take it back, which it
  does only where the value itself is refused: a generic call with an `i32[]` (`l.fill(x)`, then `m.fill(x)`), a choice
  of it that has a name, a variable that it was stored in, or a function inside its own (`const g = (): i32 => x`).
- A `let` begun by a decimal is refused where a generic call gives it to an `f32[]`.
- Beside a radix literal in another branch, a sum of more than 256 combinations with a number past 32 bits is an `i64`
  even where its sums all fit an `i32`: `3000000000 - 1500000000` is worked out first, `3000000000 + f - 1500000000` with
  nine choices in `f` is not.
- Beside a radix literal in another branch, `(-1 >>> 1) + 1` with no type asked for wraps at 32 bits, where a `const` of it
  is the `i64` 2147483648.
- There too, a sum of more than 256 combinations that may pass an `i32` is an `i64`, so it is refused beside an `f64`, as
  it is with decimals alone.
- There too, a number past an `i64` wraps where such a sum gives it, or a calculation with a number past 32 bits, such as
  `9223372036854775807 + 1`. A short calculation of small numbers is refused, as it is with decimals alone.
  A `const` of such a calculation does not wrap.
- A loop or labelled block that one `break` leaves with a constant is that constant, also for a `const` in a function that
  holds it, where one that several leave is a choice: `n << k` for `const k = while true { break 40 }` is refused.
- A long calculation has one type at an `i32 | i64`, where each number of a short one goes to the type that holds it, so
  `is i32` may answer in another way. One with a shift by an unknown count in it is an `i32` where a short one may be an
  `i64`, and is then refused; a place of several types takes it as what it is alone, and refuses a short one.
- A long calculation that a `u8` doesn't hold is cut in a `u8[]`, as any computed value, and a short one is refused.
- A long calculation (`computedTree`) is refused where an estimate of its result says too much for its type.
