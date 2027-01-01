# The search for the numbers that stay `i32`s (`core-number-search`)

[Architecture](../README.md) › [`core`](README.md) › `core-number-search`

**Status:** partial. The gaps are below.

**Invariant.** A number that began as an `i32` and that a use needs as an `i64` stays an `i32` only where something in the
program is wrong with the `i64`, and which one does follows from the program alone: the walks that a module keeps begin
from nothing but the numbers that stay `i32`s.

## Interface

| Asks | Of | Read by |
|---|---|---|
| which size the number of a variable begins with | `Instances.sizes`, by `compiler/core/number_search.vl:asksOwn` | `record.vl:beginsAs`, `values.vl:widen` |
| which literals of calls are `i32`s, and which are `i64`s though something is wrong with that | `Run.shortArgs` and `Run.longArgs`, by `asksOwn` | `calls.vl:nearest` |
| which literals of calls may be to blame | `Run.wideArgs` and `Run.blamedArgs` (`compiler/core/calls.vl:notesAsked`) | `number_search.vl:suspects` |
| which numbers a use took back | `Instance.narrow` (`compiler/core/values.vl:narrowed`) | `number_search.vl:wentBack` |

## How it works

`module.vl:settleModule` asks `asksOwn` each time that the walks of a module have settled, and has it walked again until
that says no. Each round of the search begins from nothing but the sizes that it gives the numbers.

**Which numbers.** `suspects` finds them: each `let` that became an `i64`, and each literal that a call hands over where
something is wrong in what the call runs or hands over. A call finds the blame among its own numbers itself, and leaves it
to this search where a `let` may be to blame too ([Literals that are handed on](handed-literals.md)). A number of another
module's function is only among them for what is wrong within that function. Others share the function, and nothing in
its key would tell them that one caller has its number as an `i32`. For the same reason a call has a captured number of
such a function as it is (`calls.vl`, `isOthers`). What a place still has of a number's old size is no reason, so a round
first begins the shared places empty.

**What a size is.** They hold for a function at either size of its parameters (`record.vl:eitherKey`), since that changes
with them, and also where a call only tries it. A `let` begins as an `i64`, so the round shows what is wrong with that,
whether or not another use would have made it one. Or it begins as an `i32`, which a store may change and a use may not. A
literal handed over is left to the call (`calls.vl:nearest`), or stays an `i32`.

**One that is alone to blame.** The first round has all as `i32`s. What is wrong in it too is no number's fault, and if
that is all there is, each gets its `i64` back. Else two rounds for each bit of a number's place among them have those
with the bit as `i64`s, and then the others: the rounds in which a fault shows spell a number that is alone to blame.

**Those that are wrong together.** Then the rest are `i64`s together, or, where that is wrong, one half after the other,
each beside those that are right. Functions of the program that run one another have their numbers searched together, as
a share (`Share`, `partsOf`), since what is wrong in one of them may be the fault of a number of the other. A function
inside another counts as that one, and a literal is in the function called. A round tries a group of every share, and
what is wrong counts for the share of the function that it is in, or for each that runs that (`faultyIn`). So functions
that have nothing to do with each other take as many rounds together as one of them alone. Where all shares are not
right together, the numbers are searched once more as one share. A number that a use takes back itself was no `i64` in
that round, so the round says nothing for it, and it is tried once more at the end.

**The end.** A last round has only those to blame begin as `i32`s, and the uses say of the others which are `i64`s: one
may have become an `i64` only for a number that is none in the end (`closes`). Where nothing is wrong, but a use took a
number back and another one is an `i64` because of what was stored in it (`Run.tookWide`), the search is that last round
alone. So a size is the same whether or not something else in the module is searched. If no less is wrong than before
the search, or more than `MOST_HALVES` groups of one share were, all are `i64`s, and the program is refused. The one to
blame stays an `i32` also where a list or record was written with it. What a call gives and the program then stores
doesn't ([T9.5a](../../spec/functions.md#t9-5a)).

So the rounds grow with the logarithm of the numbers. Only a program that is wrong with each of its numbers an `i64` pays
for them, so one that is refused for such a reason does too.

## Prevents by construction

- A function that has other sizes for an unrelated one beside it, which begins a search or uses up its limit.
- A number that stays an `i32`, and wraps, for the mistake of another one of its call or its function.
- A size that is left from one that was only tried, and that a build from the saved modules doesn't have.

## How it is checked

`tests/cases/inference/whole-number-to-blame-beside-others-that-are-stored-in-each-other.vl` has numbers that go back to an
`i32` beside some that don't, `tests/cases/inference/whole-number-argument-beside-a-variable-to-blame.vl` has arguments
beside variables, and `tests/cases/inference/whole-numbers-to-blame-together-in-many-functions.vl` has many functions that
are each searched. `tests/vl/core/linked/reuse.vl` builds one twice. `tests/vl-scaling/scaling_shape.test.vl` counts the
work for more numbers of each kind.

## Gaps

- Two numbers that are only right as `i64`s together, such as the two sides of an `==`, may both stay `i32`s where a third
  one is to blame and the search halves them apart.
- Where more than about a dozen numbers that have to be `i64`s all go into the same place that began empty, or are each
  to blame in another such way that no fault has for itself, and that place goes where only an `i32` fits, the program
  is refused (`MOST_HALVES`): `l.push(a)`, `to64(a)`, `l.push(b)`, `to64(b)` and so on beside `xs[l[0]]`.
- A number in a function of another module that is an `i64` there is refused where a caller only takes an `i32`:
  `xs[mk()]` for `let a = 1`, `to64(a)`, `return a` in `mk`.
- A search walks a module about twice for each doubling of its numbers, so one with hundreds of them takes ten to twenty
  times as long as without.
