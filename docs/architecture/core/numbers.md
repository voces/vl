# Calculations over written numbers (`core-numbers`)

[Architecture](../README.md) › [`core`](README.md) › `core-numbers`

**Status:** partial. The gaps are below.

**Invariant.** A number has the same value and the same type however many choices it goes through, whichever of their
branches leave, and whether a use of it stands in its own function or in one inside that, or the program is refused.

## Interface

| Asks | Of | Read by |
|---|---|---|
| which variable a value is, as it was read or where a test showed its number | `compiler/core/values.vl:variableOf` | `values.vl:asked`, `calls.vl:handedOn`, `exprs.vl:begins`, `stmts.vl:commonDeclared` |
| what a function inside needs a number from around it as | the record of `values.vl:needsName`, written by `widen`, `narrowed` and `saysNeeds` | `values.vl:hearsNeeds` |
| the name that this record has | `values.vl:needsName` | `values.vl:handsNumbers`, `functions.vl:bringAround` |
| whether a use keeps a parameter an `i32` | `compiler/core/calls.vl:isBlamed`, over `Code.calls` and `Code.checks` | `calls.vl:nearest` |
| what a variable or a parameter is used as | `Instance.raised`, `Instance.narrow`, `Instance.uses` | `values.vl:holderOf`, `calls.vl:useOf` |
| which size a number begins with where something is wrong with what the uses say | `compiler/core/module.vl:asksOwn`, in `Instances.sizes` and `Run.shortArgs` | `record.vl:beginsAs`, `values.vl:widen`, `calls.vl:nearest` |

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

**Radix literals.** `readTree` turns each radix literal of a tree into the decimal number that it is at the type asked
for ([T2.3](../../spec/types.md#t2-3)), and what follows is one path for all numbers. `misread` first refuses what may
not be read: more bits than the type has, a part that `>>`, `>>>`, `~/` or `%` takes and that doesn't fit, and at
several types a number whose bits and digits differ there, or a `>>>` of a negative number anywhere in it. What it has
read is never read again: where no member of a union takes it, `literalInto` refuses it. Beside a float, each number
is the one that it spells. A decimal branch that no operator joins to the radix literal goes to its place as a decimal
calculation does.

A choice with a radix literal is one calculation with it on each branch. `pickTree` marks every branch where they meet,
before an operator goes into them: with the one size that the choice has where no type is asked for (`Tree.wide`), and a
decimal one as `Tree.whole`, which counts with what it comes to. `opTree` hands the mark on, so that `partPast` checks a
decimal branch as it does the hexadecimal one. The size is an `i64` where a branch with a number of more than 32 bits
needs one.

**One reading.** One `Reading` says how the constants of a calculation are taken: exact, or cut under `as%`. The root's
use picks it, and every part is then asked with it, by what estimates the result (`leaves`, `rangeAt`) and by what writes
the code (`partAt`). So a long calculation has the numbers of a short one or is refused. `ownWidth` alone says at how
many bits a `>>>` works where no type is asked for.

**One type.** A long calculation is computed at one type. Where a `>>>` in it needs 32 bits and a number 64 it has none:
the operator that brings the two together refuses it (`needsTwoWidths`), and so does a cast of a choice whose ways need
both (`hasLowWay`), a short one with a `>>>` by an unknown count too. A place of several types takes it at the member
that takes a short one (`unions.vl:longAt`).

**What a constant keeps.** A named constant, or one of more than 16 parts, keeps what it comes to by how it is read
(`consts.vl:keptOf`), so a long sum is worked out once. That holds because nothing that a value rests on changes once it has
been asked for.

**A float cast to a whole type.** `consts.vl:wholeFloat` alone takes a constant float as a whole number, for the test
whether the type holds it and for the value. It makes an integer of it first (`const_exact.vl:cexWhole`): a float keeps
the sign of zero and an integer has none, and what reads the bits or the sign of a number takes integers only.

**Small integers.** A `u8`, `i8`, `u16` or `i16` ([T1.3](../../spec/types.md#t1-3)) is a type of its own that has the
room of an `i32` everywhere but in a list. `shapes.vl:smallRange` says what each holds, and `wideOf` gives a type with an
`i32` for each. Since only a number that is shown to fit becomes one (`shapes.vl:isWithin`, and
`values.vl:asSmall` by the bits that `joints.vl:roomOf` counts), no store cuts anything. `values.vl:asWide` makes an `i32`
of one for an operator. `says.vl:wideAt` answers what a place without a written type that may be written later takes: an
`i32`, but for a value that the program's text says is of a type parameter, or may be of one ([lent](lent.md)).
`unions.vl:asTaken` gives a value that type for a `let` or a part of a new container, `lists.vl:intoSlot` for a write to
one that began empty, `stmts.vl:turnVar` for a loop variable, and `stmts.vl:functionBody` for an assigned parameter
without a type.

**Shifts.** A long calculation's shift count that may be past the type is refused. A shift by an unknown count beside a
decimal is no constant: it takes the count modulo the size of its place or cast
([E6.2](../../spec/expressions.md#e6-2)), so `(1 << k) as% i32` is 256 for a `k` of 40.

**A `let` that a number begins.** Its type can change to the other one of its kind ([T2.5](../../spec/types.md#t2-5)). A
use asks for that by `values.vl:widen`, from the type of the place that the variable goes to: where the place takes an
`i64` and no `i32`, or an `f32` and no `f64`, whatever else it takes. `goesTo` asks it for each value that is stored and
for an arm of a choice whose place is known. A choice says itself which variables its arms read (`Value.reads`, which
`namesMeeting` notes), for a place that is known only later, as the element type of a generic call is. A value that a
cast or a store makes says nothing of it. One that a test made known does (`nulls.vl:readKnown`). A copy that the
compiler makes of a value (`lists.vl:named`, `values.vl:inVariable`) still says what it read. A `const` that the program
begins with it is a variable of its own, whose uses say nothing of the first.

**Needs of functions inside.** A function that is handed a number from around it says what it needs the number as, and
the function that hands it over takes that as a use of its own. The needs stand under the name of the one that has them
and the types of the places that it is handed them in. `values.vl:needsName` alone forms it: both sides ask it, the one
with the types of the values that it hands over, the other with those that it has them at. A `let` is made larger by a
place that says a type ([T2.5](../../spec/types.md#t2-5)): `widen` writes that, and `narrowed` that it has to stay. A
parameter also by what it is handed on to ([T9.5a](../../spec/functions.md#t9-5a)): `saysNeeds` writes the `i64` that
the function, or one that it hands the number on to, puts it in, the first place of another number type, and its
`Use.least`, at the end of its walk. Each has a place of its own (`values.vl:wideAt`, `firstAt`, `leastAt`). The one
that made or called the function takes them at the end of its own walk (`hearsNeeds`), and is walked again if that is
over. It alone decides whether an `i64` goes back to an `i32`. Where it says no (`values.vl:isFirm`), it is walked again
and hands the number over as a plain `i64` (`Binding.wide`), so that the use in the function inside is refused there.
One that nothing in its block calls is asked too (`uncalled.vl:walkAlone`). `handsNumbers` notes which functions it
handed numbers to. So needs go outwards one function at a time, and no function's name tells of who made it, but that a
number was widened and may go back. Where functions share the variable itself (`commonHolder`), its record keeps them.

**A new size begins the function again.** What a walk found before a number changed its size rests on a type that is no
more: the element type of a list that began empty, or a function value that captured the number. So the function begins
again (`values.vl:resized`) with nothing but the sizes of its numbers (`record.vl:widthsOf`), and a round of the whole
module begins each function with those of the round before (`Instances.widths`). In a ring whose result others have read,
that is so at once only for a result that is a number, which holds nothing of the old size; any other has the module go
round again (`Run.stale`). A place that functions share, or a variable of the module, outlives the walk of the function.
So a use that would take back an `i64` after a number grew (`Run.grown`) asks for a round that begins such places empty
(`Run.clears`, `module.vl:clearShared`) and decides after it. All numbers with such a use wait for the same round, each
at most `MOST_DOUBTS` times (`Run.doubted`), and a module has at most `MOST_FORGOT` such rounds (`Run.forgot`), where
each of a chain of numbers waits for the one before. After those a use decides at once. So the rounds do not grow with
the functions. Only a place where an `i32` would fit takes an `i64` back (`values.vl:arrive`): any other refuses the
number at both sizes.

**An `i64` that is stored in a `let`** makes that one larger too (`exprs.vl:store`, a `false` in `Instance.narrow`). It
may have come from another number that goes back to an `i32` in the same round or a later one. So a `let` goes back
where a use needs it to although an `i64` was stored in it, at most `MOST_BACKS` times (`Run.retried`, counted alike for
a function at either size of its parameters, since a call compares them). If the store then says it once more, the
number stays an `i64` (`values.vl:isFirm`), and the use is refused. What a number went back to outlives the round, also
for a function that the next one doesn't make (`Instances.widths`), so each changes its size a fixed number of times,
and this ends. A walk that only tries a function (`Instance.near`) begins again too, and never has the module go round.
A number that went back (`Run.back`) begins the next round as an `i32` (`module.vl:staysBack`), and once a round counts,
however many uses take it back there: so a chain of numbers stored in each other goes back together and not one a round.
Should a module forget its shared places more than `MOST_CLEARS` times, it is refused as one that does not settle.

**Places that take numbers of two sizes.** A place that began empty or as `null` and got an `i32` and an `i64` is an
`i64`, whichever came first. Functions inside each say it for the place alone, so `opens.vl:fill` keeps the wider one,
and `findAnew` keeps the number of a function that is not walked again. `exprs.vl:fills` does it for a `let` that began as
`null`.

**What an `i64` makes wrong keeps an `i32`.** A number may go on to where only an `i32` or a float fits by a way that
tells nothing of it any more: through a place that began empty, the result of a call, or a function value that another
function calls. So where a module that has settled has something wrong, whatever it is, and a number in it became an
`i64`, `module.vl:asksOwn` finds the numbers to blame (`suspects`): among each `let` that did, and each literal that a call
hands over (`Run.wideArgs`) where something is wrong in what the call runs or hands over. A call finds the blame among its
own numbers itself, and leaves it to this search where a `let` may be to blame too ([Literals that are handed
on](handed-literals.md)). A number of another module's function is only among them for what is wrong within
that function. Others share the function, and nothing in its key would tell them that one caller has its number as an
`i32`. For the same reason a call has a captured number of such a function as it is (`calls.vl`, `isOthers`). What a
place still has of a number's old size is no reason, so a round first begins the shared places empty. Each round of the
search then begins from nothing but the sizes that it gives the numbers. They hold for a function at either size of its
parameters (`record.vl:eitherKey`), since that changes with them, and also where a call only tries it. A `let` begins as
an `i64`, so the round shows what is wrong with that, whether or not another use would have made it one. Or it begins as
an `i32`, which a store may change and a use may not. A literal handed over is left to the call (`calls.vl:nearest`), or
stays an `i32`.

The first round has all as `i32`s. What is wrong in it too is no number's fault, and if that is all there is, each gets
its `i64` back. Else two rounds for each bit of a number's place among them have those with the bit as `i64`s, and then
the others: the rounds in which a fault shows spell a number that is alone to blame. Then the rest are `i64`s together,
or, where that is wrong, one half after the other, each beside those that are right. A number that a use takes back
itself was no `i64` in that round, so the round says nothing for it, and it is tried once more at the end. In the end
all but those to blame may be `i64`s, as where a use takes the one to blame back itself. A last round has only those to
blame begin as `i32`s, and the uses say of the others which are `i64`s: one may have become an `i64` only for a number
that is none in the end (`closes`). If no less is wrong than before
the search, or more than `MOST_HALVES` groups were, all are, and the program is refused. So the rounds grow with the
logarithm of the numbers. Only a program that is wrong with each of its numbers an `i64` pays for them, so one that is
refused for such a reason does too. The one to blame stays an `i32` also where a list or record was written with it.
What a call gives and the program then stores doesn't ([T9.5a](../../spec/functions.md#t9-5a)).

**Without a sign.** A `u32` or a `u64` ([T1.8](../../spec/types.md#t1-8)) is a type of its own in the checker and the
machine's `i32` or `i64` in the program: `table.vl:machineOf` gives that one, and `unit.vl:mintedPrim` leaves the mark
(`rep_node.vl:UNSIGNED`) out, so no list, map or helper is made twice. The machine's `i32` holds the low 32 bits of the
number, and only `values.vl:convert` makes 64 bits of them. Only what the sign changes asks `table.vl:isUnsigned`:
`binPrimOp` for `<`, `~/`, `%` and `>>`, a conversion (`values.vl:convert`, whose source kind 2 is a `u32`), a cast
(`casts.vl`), the readings `AT_U32` and `AT_U64` of a constant, and the text of a number (`strings.vl:numberText`). In a
box the type is told by the type key, as any two types are, so `u32 | i32` needs nothing. `fits.vl:widens` says what
converts by itself. `values.vl:holdsRoom` says which value of the other sign fits a place without a cast, by the bits
that `joints.vl:roomOf` counts. An operator never asks it what to compute, only which side to name in the message of a
refusal (`values.vl:fittingSide`): the type of a result follows from the types of the operands (`values.vl:meeting`). A
`u8` or a `u16` is made a `u32` beside an unsigned operand (`values.vl:besideUnsigned`) and an `i32` elsewhere, also for
`==`, which takes one number type only. Two new lists or records are made at one type to be compared.
`overlaps.vl:apartAt` walks the two and that type together and refuses what `overlap` says can't be equal, but where
that type has one number type for both. Which type a parameter takes from its uses is under [Literals that are handed
on](handed-literals.md). A whole constant is worked out at the one number type of its place, whatever typed value it
meets on the way (`unions.vl:onlyNumber`), since what `~`, `>>>` and `<<` give depends on the type, and is refused where
that type doesn't hold it. A place that has that very literal, as `u32 | 1` has a 1, takes the literal. A constant past
the largest `i64` is a tree like others, whose bits `constAt` gives. `code.vl:wholeIn` reads a number back out of an
operand; no literal type is one past an `i64`.

## Prevents by construction

- A `let` whose width depends on what else its place takes, or on the names in other functions.
- A `let` that keeps its width because the type of the place of a choice is known only after the choice.
- A wrong use of an `i64` in a function inside that is taken as right because the number might have been an `i32`.
- A `let` or a parameter that wraps because the use that needs an `i64` is in a function inside that is called or handed
  over, or below a test of it: a tested number keeps its variable in `Value.reads` (`nulls.vl:goesAs`), which `widen`
  and `variableOf` follow.
- A constant read one way by the estimate of a result and another by the code, but for the `>>>` in the gaps below: both
  take the one `Reading`.
- An operator on a `u32` or a `u64` that works with a sign where its type is known: the type picks the instruction.
- An operator whose result changes its type with what a mask or a shift shows of an operand.
- An `==` of two new lists or records that is always false for their number types and says nothing.
- A constant with `~`, `>>>` or `<<` that takes its value from a typed value beside it, at a place of one number type.
- A constant that has the type it has alone because another branch leaves.
- A calculation whose number, or the width of whose `>>>`, depends on whether it has few enough choices to be worked
  out here.
- A calculation with a hexadecimal number that wraps without `as%`.
- A finite constant float that a cast to a whole type takes as another number than the same float computed when the program
  runs, or refuses where that one fits.
- A decimal branch beside a hexadecimal one that is checked by another size than the choice has, before or after an
  operator.

## How it is checked

`tests/cases/numerics/unsigned-*.vl` have each operator, conversion and cast at the ends of the ranges, in each container
and passed through functions.
`tests/cases/numerics/long-choice-reads-its-literals-as-a-short-one.vl` and `tests/vl/core/linked/walk.vl` put long and short
forms of the same calculations side by side.
`tests/cases/numerics/choice-whose-other-branch-leaves-is-its-constant.vl` has each way to leave a branch.
`tests/cases/literals/radix-number-beside-a-calculation-in-another-branch.vl` has calculations of both sizes beside one.
`tests/cases/unions/number-begun-by-a-literal-goes-to-a-place-of-several-types.vl` and
`tests/cases/inference/number-begun-by-a-literal-goes-through-a-choice.vl` overflow an `i32` in each place, and
`tests/cases/inference/number-begun-by-a-literal-goes-through-a-choice-to-a-generic-call.vl` where the place is known only
once the call is. `tests/cases/inference/whole-number-that-a-function-inside-needs-as-an-i64.vl` has the uses in functions
inside and below tests, and
`tests/cases/inference/whole-number-to-blame-beside-others-that-are-stored-in-each-other.vl` has numbers that go back to an
`i32` beside some that don't.

## Gaps

- What a function value that nothing calls does with a number says nothing of it, of a `let` or a parameter: `{ add,
  save: () => to64(total) }` leaves `total` an `i32` where only `add` is called. One that needs an `i32`
  is refused where the number is an `i64`, also through a place that began empty. `uncalled.vl:walkStored` walks such a
  function once all types stand.
- A parameter that a test shows to be one number, and a function inside needs as a `u32`, stays an `i32` and is refused:
  `if x == 1 { ap(() => toU32(x)) }`. `toU32(x)` right there makes it a `u32`.
- A list, map or field that began empty and got an `i32` in a function inside before the code around puts a number in it
  stays one of `i32`s: a list has the type that the functions inside gave it when its walk begins (`opens.vl:typeNow`).
  So that number stays an `i32`: `const c = []`, `ap(() => { c.push(5) })`, `c.push(x)`, `to64(x)`. It is refused where a
  generic call gives it, `c.push(id(x))`, and no other place that began empty has an `i64`.
- A place of one function that took an `i64` may stay one where the number goes back to an `i32` after it.
- Two numbers that are only right as `i64`s together, such as the two sides of an `==`, may both stay `i32`s where a third
  one is to blame and the search halves them apart.
- Where more than about a dozen numbers that have to be `i64`s all go into the same place that began empty, or are each
  to blame in another such way that no fault has for itself, and that place goes where only an `i32` fits, the program
  is refused (`MOST_HALVES`): `l.push(a)`, `to64(a)`, `l.push(b)`, `to64(b)` and so on beside `xs[l[0]]`.
- Of a chain of more than a dozen numbers, each of which goes to the next through a list, map or variable that began
  empty and a function inside (`MOST_FORGOT`), the later ones stay `i32`s: `ap(() => { l.push(a) })`, `b = l[0]`.
- A parameter that goes to an `i64` through a variable which something else began stays an `i32`: `let y = 0`, `y = x`,
  `to64(y)`. Where the variable is stored in that parameter too, `x = y`, it also keeps the variable an `i32`.
- A `let` of a module that only another module puts in an `i64` stays an `i32`, since a module settles alone.
- A number in a function of another module that is an `i64` there is refused where a caller only takes an `i32`:
  `xs[mk()]` for `let a = 1`, `to64(a)`, `return a` in `mk`.
- A search walks a module about twice for each doubling of its numbers, so one with hundreds of them takes ten to twenty
  times as long as without.
- Functions nested in each other that each put the numbers of all those around them in an `i64` take about twice as long
  with each level.
- Two lists of an `i32 | null` and a `u32 | null`, or of an `i64` and an `i32 | string`, are not compared, though a
  value may be both, where two new records with such fields are. Lists join to a union of two list types, and records to
  one record.
- Two new values are not compared by choice where the type they are made at has more than one number type and no member
  of one side is a member of the other, such as a `u32` beside an `i64 | f64`: `==` refuses these types outside a list
  or record too.
- Where no one record type holds two new records, the message names the first two number types that differ, which a cast
  of another field may settle too.
- A shift by a constant of 32 or more is refused at a 32-bit place, though the number has more bits:
  `const u: u32 = 50000000000 >>> 33`.
- A pattern past the largest `i64` is refused beside a `u64`, since no literal type holds it.
- At a place of several number types a constant beside a typed value takes the type that the two meet at: `~0` beside a
  `u32` is 4294967295 in an `i64 | f64`. So it does where the place is not known yet: as the argument of a generic
  function, the result of a callback, the operand of a cast, or in a variable of its own.
- A small integer becomes an `i32` in a new record or an inner list before that meets another: `[{ v: a }, { v: e }]` of a
  `u8` and a `u32` is a `{ v: i32 | u32 }[]`, where `[a, e]` is a `u32[]`.
- A `u8 | null` beside a `u32` in a new list becomes an `i32 | null`: `smallsWidened` looks at the whole type of the small one.
- The range of `u32` and `u64` is spelled in `casts.vl:numberOf`, `shapes.vl:kindsWith`, `consts.vl` and `words.vl` each.
- `std:json` refuses a `u32` and a `u64`, and `std` has no functions of its own for them.
- A `let` that one use makes an `i64` is refused where another needs an `i32` and `narrowed` can't take it back, which it
  does only where the value itself is refused: a generic call with an `i32[]` (`l.fill(x)`, then `m.fill(x)`), a call of a
  function without types that needs an `i32` (`function at(v) { return [5, 6][v] }`), what a callback gives `map`, a choice
  of it that has a name, or a variable that it was stored in.
- A `let` begun by a decimal is refused where a generic call gives it to an `f32[]`.
- Beside a radix literal in another branch, a sum of more than 256 combinations with a number past 32 bits is an `i64`
  even where its sums all fit an `i32`: `3000000000 - 1500000000` is worked out first, `3000000000 + f - 1500000000` with
  nine choices in `f` is not.
- A loop or labelled block that one `break` leaves with a constant is that constant, also for a `const` in a function that
  holds it, where one that several leave is a choice: `n << k` for `const k = while true { break 40 }` is refused.
- A long calculation has one type at an `i32 | i64`, where each number of a short one goes to the type that holds it, so
  `is i32` may answer in another way. One with a shift by an unknown count in it is an `i32` where a short one may be an
  `i64`, and is then refused; a place of several types takes it as what it is alone, and refuses a short one.
- At a union with an `i64`, a decimal calculation with a `>>>` of a negative number picks its member at 32 bits and is
  worked out at 64: `const x: i32 | i64 = 4294967296 + (-1 >>> 4)`. So is one that is a whole branch beside a
  hexadecimal number.
- A type parameter bounded by a small integer type (`<T: u8>`) can't be called with a `u8`, which binds it to an `i32`
  (`generics.vl:smallOrWide`). A type argument that is written, or a `u8[]` beside it, works.
- A generic function doesn't go to a function type with a small integer in it: `const g: (a: u8) => u8 = id`, or `id` for
  the `(t: T) => T` of a call with a `u8[]`. For a parameter `T | T[]` such a call takes the `u8[]` whole. `id<u8>` and
  `(x) => id(x)` work, and so do `xs.map(id)` and an `i32[]`.
- A call that only its second choice for `T` fits ([T9.6c](../../spec/functions.md#t9-6c)) is refused where a function in the
  argument says a `u8[]`: `{ on: (x: T) => void } | { on: (x: T[]) => void, all: boolean }`.
- A list or a record written out in a generic call holds an `i32` for each small integer, also where another argument says
  that `T` is a `u8`: `f([xs, xs[0]])` for `(T | T[])[]`. A `const` of the written type works.
- `const K = 65` is an `i32` in what a generic call gives: `const c: u8 = id(K)` is refused, where `id(65)` is not.
- A function declared in a generic body, or a named lambda, keeps a `u8` parameter where the call hands it one and the
  type parameter is a `u8`, so `c += 1000` in it is then refused.
- `x as? i8` for a `u8 | null`, and `x as? u8` for a `u8 | i64`, are refused. A test, or a cast to `i32` first, works.
- A constant that is infinite, NaN or needs an exponent below -1400 is refused by `as?` and a plain `as`:
  `(1.0 / 0.0) as? i32`. `as!` of it works, and so does each cast of it in a variable with a type.
- The message for `const v: u8 = 0xFFFFFFFF` names -1.
- A long calculation in a `u8[]` needs a cast, as any computed value, where a short one that fits needs none.
- A long calculation (`computedTree`) is refused where an estimate of its result says too much for its type.
