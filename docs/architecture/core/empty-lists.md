# Lists that start empty (`core-empty-lists`)

[Architecture](../README.md) › [`core`](README.md) › `core-empty-lists`

**Status:** partial. Lists, maps and sets that start empty, in variables, fields, arguments, results and generic types.

**Invariant.** A list that starts empty has one element type, which its uses decide, wherever it goes.

## Interface

- `compiler/core/opens.vl`: `openAt`, `rise` and `toldBy` give an empty list its type.
- `compiler/core/opens.vl:partsOf` says where the open parts of a type are, and `withParts` puts others in their place.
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
A result written with a type parameter that a call leaves open is of the written type, at the names that the walk of
the function has for its type parameters (`generics.vl:writtenBound`). Of what a use gives an open part beside other
members of a union, as in `T | f64`, it takes what none of those does (`opens.vl:leftFor`).

**A type parameter that a call leaves out** is `never` ([T9.6](../../spec/functions.md#t9-6)): `none(null)` for
`function none<T>(t: T | null): T[]` gives a list that takes nothing. It is an open part with a mark
(`OpenType.isLeft`, set by `generics.vl:isLeftOut` where an argument goes whole to a member of the union that is not
the type parameter's, and nothing else says a type), so a spread, a choice and a place with a type treat it as one. What
puts a value in a place by the name of the list (`push`, an index, a field) calls `opens.vl:putsIn`, which notes the
first value that would go in such a part, and `stmts.vl:refusePuts` refuses it at the end of the walk.

Each use notes the test that it stands under (`opens.vl:usedIn`). Where two tests need types of which neither fits the
other, and no use outside a test says which, the second use is refused (T6.1a), or the call where a function has both
(`opens.vl:apartIn`).

"Widens": to a type that takes the one it has. A written value that fits a type a number gave leaves
that type and becomes what gave it.

## Prevents by construction

- An empty list that no use can fill once the new value around it is made again, but for a gap below: that type names
  the open parts of the function around, not an instance's (`calls.vl:run`), and `fits.vl:asWritten` keeps the names.
- An empty list that is lost behind the name of a generic type: `opens.vl:partsOf` alone says where the open parts of a
  type are.
- A number in a result that is of another type than its function is written with, where a call leaves a type parameter
  open, but for the gaps below. The result has its written type (`generics.vl:writtenBound`), or the numbers that it has
  outside of functions are compared with the written ones (`generics.vl:otherNumber`), which refuses where a union leaves
  open which of its numbers is meant.

## How it is checked

- `tests/vl/core/linked/told_back.vl` and the programs of `scripts/both-cores.vl`, which run on both cores.

## Gaps

- A result written with a type parameter in a function type, or beside a number type in a union where the function has
  parameters, has the type that the body gives it where a call leaves the type parameter open. With another number type in
  it than the written one, it is refused as not built: `n: 1` in `function mk<T>(): { f: (x: T) => T, n: f64 }`.
- What a function in such a result gives isn't compared: `mk()("a") / 2` is 0 for
  `function mk<T>(): (x: T) => f64 { return (x) => 1 }`. Nor is a number beside the type parameter itself: the 1 in
  `function mk<T>(x: T | null): (T | f64)[] { return [1] }` is an `i32` after `mk(null)`.
- An open part beside a member of the same form takes nothing of that form: `(T | { a: i32 })[]` refuses `{ b: "x" }`.
- An open part beside `null` alone takes no value by a write: `c.v = "a"` is refused after `const c = mk()` for
  `function mk<T>(): { v: T | null } { return { v: null } }`.
- Where a list that starts empty is given records with more and fewer fields, and is also passed to a `K[]` parameter,
  its type can come out as the narrower record, which refuses a later literal with more fields.
