# Lists that start empty (`core-empty-lists`)

[Architecture](../README.md) › [`core`](README.md) › `core-empty-lists`

**Status:** partial. Lists, maps and sets that start empty, in variables, fields, arguments, results and generic types.

**Invariant.** A list that starts empty has one element type, which its uses decide, wherever it goes.

## Interface

- `compiler/core/opens.vl`: `openAt`, `rise` and `toldBy` give an empty list its type.
- `compiler/core/opens.vl:partsOf` says where the open parts of a type are, and `withParts` puts others in their place.
- `compiler/core/opens.vl:toldMembers` says which members of a union a use tells. `opens.vl:tellIn` and
  `generics.vl:writtenBound` read it.
- `compiler/core/lists.vl:intoPart` puts a value in such a list, and `compiler/core/stands.vl:toldParameter` hands one to
  a function whose type parameter is open.
- `compiler/core/generics.vl:numberedIn` gives the numbers of a new value the types that are written for them where
  `writtenBound` gives none.
- `compiler/core/generics.vl:numbersLeft` says which call gives numbers that nothing compares with their written type.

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
A result written with a type parameter that a call leaves open is of the written type, where that says enough, at the
names that the walk of the function has for its type parameters (`generics.vl:writtenBound`), also inside a function
type. A union keeps an open member by its name beside the others (`shapes.vl:unionFresh`, `untyped`): `T | null` has the
shape of a null until a use says `T`, and is `string | null` after `"a"`. Compared before that, it is a null
(`exprs.vl:equal`). `shapes.vl:allMembers` gives those members
too, and what asks for a value's representation asks its shape. A lambda there takes the type parameter as if it were
written `(x: T)` (`functions.vl:isOfParameters`). A call through the function type tells it as a value put in a list
does, by the table above, so `f(1)` and then `f(2.5)` give an `f64`, and `f([])` says that it is a list
(`stands.vl:toldParameter`). What a use says goes to the open part itself, wherever the function's type went: a function
that captures it keeps it by itself and by the type of its place, as an argument is (`closures.vl:keptType`), and what
one call says of a part that came in with another call's argument reaches that call's caller in the next round
(`opens.vl:noteRise`). Several callers of a function without a written result share the names in the type that it gives:
a call through that function type leaves those as they are and takes its own types (`Walk.placed`, `calls.vl:run`), so
`b()("a")` says nothing of `b()(2.5)`. A call that may give a function takes names of its own inside another body
(`calls.vl:mayGiveFunction`). A place that the function goes to tells it too (`opens.vl:tellIn`). A function that is
handed to another keeps the type of its place beside its own name (`opens.vl:anyOpen`); a caller that asks a function
for its result again names only one of the two (`opens.vl:anyResult`), since the function may know no more there. Only
the caller's uses say what its open type parameter is: neither the body of the function that has the parameter nor the
walk of a function at the type of a place gives it one where a value goes to a wider place, such as the `T | null` that
`(x) => x` returns at (`opens.vl:isAround`). A value's `T | null` hears nothing of `T` from a value beside it, such as
another `return`, nor from a place that a parameter goes to (`Opens.isChoice`, `opens.vl:isOfArgument`). Where nothing says the `T` of a `T | null` or a
`T | string`, a test for the rest, `is`, a `match` arm or `!= null`, leaves no value of `T` (`opens.vl:hasNoValue`), so the
code behind it is not reached, as for a `never`. An empty list that
goes to a `(T | null)[]` is of that type, since the elements of a list have the type of its place. Where no use says it,
no value has the type of such a parameter `x`. Nothing calls that function, so it is checked and has no code
(`values.vl:isUncallable`). Where the result alone names a type parameter, no use can say it and a number type is
written beside it, as in `{ a: T, n: f64 }[] | { a: string }[]`, the call is refused unless what the function gives is of the
written type already but for its literals (`generics.vl:isAsWritten`), or its place has a type that is known in full, which compares the numbers (`generics.vl:numbersLeft`). Of what a use gives an open part beside other members of a
union, as in `T | f64`, it takes what none of those does (`opens.vl:leftFor`).

**Several members of one form.** In a result `{ v: T, n: f64 } | { e: E, n: f64 }`, no use tells the `E` of a call that
gives the first record. The result has the type that the body gives it then, without the second record, which no reader
could take. Only the `i32` numbers in a new value of a `return` take what is written for them, where all records with that
field write one number type, and the list or field that they are in is `readonly` where all of them write it so
(`generics.vl:numberedIn`, `numbered.vl`). Which record the value is isn't asked: a reader can't tell either once they are
joined. The value then meets the other returns as one written with such numbers does, `n: 1.0` for `n: 1`. Where the
returns come to several list types in one place, `f64[] | (f64 | null)[]`, and one of them is what they are together, the result has
that one, if each value has it already or is new, also in a function that gives it (`generics.vl:oneListIn`,
`Instance.isWhole`). Where something is refused with it, the function is walked anew without it, and keeps its written numbers.
A new `[3]` goes then to the one that is its own with the written number (`values.vl:remade`), as `[3.0]` does. In functions
that call each other the result keeps several, and the numbers stay (`isTorn`). A number in a
type that holds itself stays, below the first layer. So do all in a function that calls itself, where its result takes a
part of its own: each round would find a type with another layer. Where something in a function is refused with such
numbers, it is walked anew without them (`stmts.vl:goesUnnumbered`). That holds for what is refused in the function itself, not in a
lambda or a function that it calls. A caller that compares a number of such a result with one of another function's, or
puts one in a variable that began with the other (`let b = t(1, []).n`, then `b = o([]).n`), sees an `i32` beside an `f64`,
and is refused.

**A type parameter that a call leaves out** is `never` ([T9.6](../../spec/functions.md#t9-6)): `none(null)` for
`function none<T>(t: T | null): T[]` gives a list that takes nothing. It is an open part with a mark
(`OpenType.isLeft`, set by `generics.vl:isLeftOut` where an argument goes whole to a member of the union that is not
the type parameter's, and nothing else says a type), so a spread, a choice and a place with a type treat it as one. What a call gives is without it where it
is a member of a union: `id(null)` for `id<T>(x: T | null): T | null` is a null (`opens.vl:withoutLeft`), and
one in a field, a list or a function of the result stays open. What
puts a value in a place by the name of the list (`push`, an index, a field) calls `opens.vl:putsIn`, which notes the
first value that would go in such a part and what the place takes without it (`Put.to`), and `stmts.vl:refusePuts` refuses it at the end of the walk.
So does a call of a function that puts its `x: T` there: `b.add("a")`, where `b` is `box(null)` and `add` pushes into a
`T[]`. A value handed to a function whose parameter has an open type, or a part of a written function's type, says as much
of the part as a write does and puts nothing anywhere (`OpenBy` "call", `opens.vl:isWrite`).

What a test of an empty list shows, and what a use under it says, is on [a page of its own](tested-empty.md).

"Widens": to a type that takes the one it has. A written value that fits a type a number gave leaves
that type and becomes what gave it.

## Prevents by construction

- An empty list that no use can fill once the new value around it is made again: that type names the
  open parts of the function around, not an instance's (`calls.vl:run`), and `fits.vl:asWritten` keeps the names.
- An empty list that is lost behind the name of a generic type: `opens.vl:partsOf` alone says which open parts a type
  has. Whether a type without their names has a part of no type yet is asked of its shape, see Gaps.
- A new record, list, map or function in a result that is made at another type than its function is written with, where a call
  leaves a type parameter open and `generics.vl:writtenBound` gives the written type.

## How it is checked

- `tests/vl/core/linked/told_back.vl` and the programs of `scripts/both-cores.vl`, which run on both cores.

## Gaps

- Where `generics.vl:writtenBound` gives no written type, only the numbers of a new value take theirs
  (`generics.vl:numberedIn`). Not compared with the written type are: a record put later into such a
  result that is itself an empty list or map (`r.push({ v: "b", n: 1 })` for `{ v: T, n: f64 }[] | { e: E, n: f64 }[]`), a number
  beside `o([]).ms`, where the way taken gives `ms: null` for an `f64 | null` (`(o([]).ms ?? 1) / 2` is 0) or for an `f32 | null`
  (the 1 beside a fraction), a list for an `(f32 | null)[]` that an `if` chooses, where only one arm has a null, a function in it, also one that gives the records, a record that the function has as a variable of another type
  (`{ v: T, n: i32 }`), a field of a wrong type (`n: "x"`), a field of a nominal type (`p: P` for `type P = new { x: f64 }`), a
  whole number past `i32` for an `f64`, a fraction for an `f32`, a number in a type that holds itself which comes from
  elsewhere, and a number for which two types are written (`f64 | i64`, or `n: f64` in one record and `n: i32` in the other), lists of two types in functions that call each other,
  a list that one record writes `readonly` and the other not, and the numbers of a function that builds a tree by calls of
  itself. A place with an `i32` that the result goes to later makes the number one. The step that removes the
  gap: every reader of a value leaves out the members of its type that nothing says the type parameter of, and
  `writtenBound` always gives the written type.
- Lists at written numbers are refused, or not compared, where the same lists of whole numbers are taken: a list held in a variable,
  `const l = [null, 3]`, that is returned beside the result of a function which gives a list from `map` or `filter`
  (`{ a: [1, 2].map((x) => x) }`); `[[1, 3], [4.0]]` for an `f32[][]` whose function another one calls; and `g([]).a == [3.0]`
  where `a` is `f64[] | (f64 | null)[]` ("not built yet"). The step that removes it is the one above, as `a` has one type then.
- The check of a function that holds its own result in a variable of the written type doesn't end where a call leaves a type
  parameter open: `const rest: M<E> | null = if k > 0 { t(k - 1, e) } else { null }`, then `return { n: 1, next: rest }`. The
  step that removes it is the one above: the result has the written type from the first round on.
- A type parameter that takes a function has the type of the first one where a function gives another function:
  `mk()(() => 4)(() => 5)` is refused for `function mk<T>(): (x: T) => (y: T) => f64`. The step that removes it:
  the type parameter takes the union of the functions, as a list does.
- Numbers of two types that go through a function without types to one with an open type parameter, held in a record, are
  refused: `use(r, 1)` and then `use(r, 2.5)` for `function use(r, x) { return r.f(x) }` and `r = { f: id() }`. The step that
  removes it: the second call raises what the first said, as for `r.f(1)` and `r.f(2.5)`. So are `e(1)` and then `e(2.5)`
  where `T` is told through a `T | null` that a variable of the function holds.
- A `const` of the module that holds a function which captured one with an open type parameter is refused where another
  function calls it: `const w = wrap(id())` for `function wrap(f) { return (x) => f(x) }`, with `w(2)` in a function. The
  variable has the function by two types, one from before the call told the part. The step that removes it: both are
  compared at what uses gave the part (`values.vl:deliveredNow`). So is a `const` of the module that holds two functions of
  one variable, `const c = cell(null)`, where no use anywhere says the `T` of `cell<T>(v: T | null)`.
- A cell that began with null takes no other such cell, `b.set(cell(null))` for `const b = cell(null)`: the open `T` of
  the one in it is refused beside its own. The step that removes it: a part that an argument brings in keeps a name of
  its own where the other has none (`opens.vl:toldBy`).
- A function that returns its `T | i32` as a `T` is accepted where the call leaves `T` out, `G(5)` for
  `function G<T>(v: T | i32): T { return v }`, and gives the 5; T9.6 refuses it. With a place of another type it is refused,
  in other words. The step that removes it: what goes to a `T` out of a `T | i32` tells it the `i32` (`opens.vl:tellIn`).
- A put into a list whose type a call left out is accepted where the function that pushes is itself handed to another one,
  which calls it, and the list then has the type of the value. The step that removes it: a function value says which of its
  parameters it puts somewhere.
- Nothing checks that code calls no function that `values.vl:isUncallable` leaves without code, or that no value comes
  to a part that `opens.vl:hasNoValue` says has none; only that every use reaches
  the part keeps it so. The step that removes it: a call of one is a fault.
- Two uses of one function that say two types, `c("a")` and `c(1.5)` for `const c = konst(2)` and
  `konst<A, B>(a: A): (b: B) => A`, are refused, as today's core does
  (`generics/unbound-type-param-result-uses-disagree.vl`). That is the rule, and no step removes it.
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
