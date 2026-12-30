# Calculations over written numbers (`core-numbers`)

[Architecture](../README.md) › [`core`](README.md) › `core-numbers`

**Status:** partial. The gaps are below.

**Invariant.** A calculation over written numbers gives the same number however many choices it has, or it is refused.
A `let` that a number begins has the same width whether it goes to a place itself or as an arm of a choice.

## How it works

A calculation over numbers written in the source has no type until its place asks for one. `consts.vl` keeps it as a
tree. `opTree` works out each combination of its choices: that is a short calculation. Past 256 combinations the program
computes it (`computedTree`), or it is refused where the place may not hold it: that is a long one.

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
generic call is. Any other value that is made from a variable, by a test, a cast or a store, says nothing of it.
A copy of a value (`lists.vl:named`) still says which variable it was read from.

## Prevents by construction

- A `let` whose width depends on what else its place takes, or on the names in other functions.
- A `let` that keeps its width because the type of the place of a choice is known only after the choice.
- A constant read one way by the estimate of a result and another by the code: both take the one `Reading`.
- A `>>>` whose width depends on whether there are few enough choices to be worked out here.

## How it is checked

`tests/cases/numerics/long-choice-reads-its-literals-as-a-short-one.vl` and `tests/vl/core/linked/walk.vl` put long and short
forms of the same calculations side by side.
`tests/cases/unions/number-begun-by-a-literal-goes-to-a-place-of-several-types.vl` and
`tests/cases/inference/number-begun-by-a-literal-goes-through-a-choice.vl` overflow an `i32` in each place, and
`tests/cases/inference/number-begun-by-a-literal-goes-through-a-choice-to-a-generic-call.vl` where the place is known only
once the call is.

## Gaps

- A `let` begun by a literal stays an `i32` where nothing writes it later and only a function inside its own one gives it
  to an `i64` (`const h = (): i64 => x`), and where a test showed which number it is: `if x == 5 { to64(x) }`. Neither
  read says which variable it is of.
- A `let` that a generic call gives to an `i64[]` and another to an `i32[]` is refused (`l.fill(x)`, then `m.fill(x)`),
  as is one that goes to an `i64` and, by a choice with a name, to an `i32`: `narrowed` takes an `i64` back to `i32` only
  where the value itself is refused.
- A long calculation has one type at an `i32 | i64`, where each number of a short one goes to the type that holds it, so
  `is i32` may answer in another way. One with a shift by an unknown count in it is an `i32` where a short one may be an
  `i64`, and is then refused; a place of several types takes it as what it is alone, and refuses a short one.
- A long calculation that a `u8` doesn't hold is cut in a `u8[]`, as any computed value, and a short one is refused.
- A long calculation (`computedTree`) is refused where an estimate of its result says too much for its type.
