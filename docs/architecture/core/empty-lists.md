# Lists that start empty (`core-empty-lists`)

[Architecture](../README.md) › [`core`](README.md) › `core-empty-lists`

**Status:** partial. Lists, maps and sets that start empty, in variables, fields, arguments, results and generic types.

**Invariant.** A list that starts empty has one element type, which its uses decide, wherever it goes.

## Interface

- `compiler/core/opens.vl`: `openAt`, `rise` and `toldBy` give an empty list its type.
- `compiler/core/opens.vl:partsOf` says where the open parts of a type are, and `withParts` puts others in their place.
- `compiler/core/opens.vl:toldMembers` says which members of a union a use tells. `opens.vl:tellIn` and
  `generics.vl:writtenBound` read it.
- `compiler/core/lists.vl:intoPart` puts a value in such a list.

## How it works

**Lists that start empty.** The element type of `[]` is a name of its own that stands for nothing yet
(`compiler/core/opens.vl`), and it goes wherever the list goes. A use gives the name a type
(`compiler/core/opens.vl:rise`), and the function is walked again with it, so every error comes from the last walk
alone. A type only rises. Two names that meet are one from then on. A call tells its caller what it did with the names
in its arguments (`compiler/core/opens.vl:toldBy`). Where a name with a type gets another, what gave each decides:

| has its type from | a `readonly` place | a number written out | another value written | a slot of a settled type | a place the whole list goes to |
|---|---|---|---|---|---|
| a list of zeros that no use types | changes | changes | changes | changes | changes |
| a `readonly` place | stays | changes | changes | changes | changes |
| a number written out | stays | widens, `i64` to `f64` too | widens, or another number type | changes | changes |
| another value written | stays | widens, a number only | widens | changes | changes |
| a slot of a settled type | stays | stays | stays | stays | changes |
| a place the whole list goes to | stays | stays | stays | stays | stays |

A slot counts only where it would refuse the list as it is (`lists.vl:intoSlot`).

Meeting a list with a type, as one of two arms, counts as a place, with one exception. A small integer would cut or refuse
numbers that the list has elsewhere in the program, whatever comes first. So the list remembers the types of what is
written to it (`OpenType.puts`, `opens.vl:keepsPut`), and never takes a type from a meeting that would cut one of those
(`opens.vl:cuts`). Where a write comes after the meeting, the type that it gave goes, and with it what lists written out
took from that (`values.vl:forgetMet`), and the walk begins again. A place with a type does decide: it refuses a list that
has such a number, and what is written later is cut (T1.3).

A list of zeros that no use gives a type (`compiler/core/floor.vl`) is an `i32[]` until any of these does.

After null alone, the first other value `T` gives the name `T | null`.

A test shows the elements of such a list at the type that it asks for. The name takes that type where the list goes to a
place or is written there (`opens.vl:tell`, `lists.vl:intoPart`), and stays open where it is only read.

A list of three or more of the program's functions takes their union at once, which is what meeting them one by one gives,
unless two of them can't be told apart: those are met one by one, so that the fault names them
(`compiler/core/build_lists.vl:typeOfAll`).

**Open parts in the name of a generic type.** The open parts of `B<T>` are those of its type arguments, as far as its
text says them (`opens.vl:partsOf`). `B` with other arguments in their place is what its declaration says at those
(`Types.namedWith`), so a type that holds itself stays one name, and a part of a nominal type is found like any other.
A result written with a type parameter that a call leaves open is of the written type, where that says enough, at the
names that the walk of the function has for its type parameters (`generics.vl:writtenBound`). Of what a use gives an
open part beside other members of a union, as in `T | f64`, it takes what none of those does (`opens.vl:leftFor`).

**A type parameter that a call leaves out** is `never` ([T9.6](../../spec/functions.md#t9-6)): `none(null)` for
`function none<T>(t: T | null): T[]` gives a list that takes nothing. It is an open part with a mark
(`OpenType.isLeft`, set by `generics.vl:isLeftOut` where an argument goes whole to a member of the union that is not
the type parameter's, and nothing else says a type), so a spread, a choice and a place with a type treat it as one. What
puts a value in a place by the name of the list (`push`, an index, a field) calls `opens.vl:putsIn`, which notes the
first value that would go in such a part, and `stmts.vl:refusePuts` refuses it at the end of the walk.

What a test of an empty list shows, and what a use under it says, is on [a page of its own](tested-empty.md).

"Widens": to a type that takes the one it has. A written value that fits a type a number gave leaves
that type and becomes what gave it.

## Prevents by construction

- An empty list that no use can fill once the new value around it is made again: that type names the
  open parts of the function around, not an instance's (`calls.vl:run`), and `fits.vl:asWritten` keeps the names.
- An empty list that is lost behind the name of a generic type: `opens.vl:partsOf` alone says which open parts a type
  has. Whether a type without their names has a part of no type yet is asked of its shape, see Gaps.
- A new record, list or map in a result that is made at another type than its function is written with, where a call
  leaves a type parameter open and `generics.vl:writtenBound` gives the written type.

## How it is checked

- `tests/vl/core/linked/told_back.vl` and the programs of `scripts/both-cores.vl`, which run on both cores.

## Gaps

- `generics.vl:writtenBound` gives no written type for a result with a type parameter in a function type, only where no
  place tells it (`opens.vl:toldMembers`: beside other members of a union, `{ some: T | null }`, or in one of two members of
  one form, `{ v: T } | { e: E }`), or beside a number type where the function has parameters. Where a call
  leaves the type parameter open, such a result has the type that the body gives it and isn't checked against the
  written one, so another number or type in it passes: `mk().n / 2` is 0 for
  `function mk<T>(): { f: (x: T) => T, n: f64 } { return { f: (x) => x, n: 1 } }`.
- Some places ask the shape of a type for a part of no type yet: `joins.vl:filledAs` by `fits.vl:holdsAny`, which looks
  through types that hold themselves, and `made.vl:madeFor`, `stmts.vl:literalsOf`, `exprs.vl:severalOf`, `beside.vl`,
  `functions.vl:isSaid` and `stands.vl` by `shapes.vl:hasPart`, which doesn't. The step that removes them: they ask
  `partsOf` before the names are taken off.
- An open part beside a member of the same form takes nothing of that form: `(T | { a: i32 })[]` refuses `{ b: "x" }`.
- A nominal type whose type parameter is only beside `null`, `type N<T> = new { v: T | null }`, is refused at `N<string>`
  where a call left `T` open.
- A write to a field whose type has an open part beside other members of a union, or in one of two members of one form,
  is refused where no other use says that part, also if the value fits another member: `c.v = "a"` after
  `const c = mk()` for `function mk<T>(): { v: T | null } { return { v: null } }`.
- Where a type parameter is itself an open list beside another list, as `T | E[]` after `start([])`, a write gives its
  type to `T`'s.
- Where a type parameter is told in one part of a result and not in another, as in `{ r: T[] | i32[], l: T[] }`, a program
  that passes on only the second part, `mk().r`, is refused if nothing else says `T`.
- Where a list that starts empty is given records with more and fewer fields, and is also passed to a `K[]` parameter,
  its type can come out as the narrower record, which refuses a later literal with more fields.
