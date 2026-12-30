# Lists that start empty (`core-empty-lists`)

[Architecture](../README.md) › [`core`](README.md) › `core-empty-lists`

**Status:** partial. Lists, maps and sets that start empty, in variables, fields, arguments, results and generic types.

**Invariant.** A list that starts empty has one element type, which its uses decide, wherever it goes.

## Interface

- `compiler/core/opens.vl`: `openAt`, `rise` and `toldBy` give an empty list its type.
- `compiler/core/opens.vl:partsOf` says where the open parts of a type are, and `withParts` puts others in their place.
- `compiler/core/opens.vl:toldMembers` says which members of a union a use tells whole, and `opens.vl:pairedWith` which
  member of the other type tells one of several records.
- `compiler/core/shapes.vl:isVacant` says that no value can be of a type yet. `membersOf` leaves such a member out, and
  `allMembers` has it.
- `compiler/core/lists.vl:intoPart` puts a value in such a list, and `compiler/core/stands.vl:toldParameter` hands one
  to a function whose type parameter is open.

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

The place of the result gives a list that began empty its type through a `readonly T[]` parameter too, where that
parameter alone says the result's type (`calls.vl:readThrough`). The parameter itself fixes nothing: the list keeps its
own type where another use has settled it, where the call writes its type arguments, where it comes through a choice, or
where the place lacks a field of its records, and a later number may still widen it.

A list of zeros that no use gives a type (`compiler/core/floor.vl`) is an `i32[]` until any of these does.

Null alone says nothing of what else is there. The first other value `T` in the same walk gives the name `T | null`, and
from the next walk on the name is null beside an open part of its own (`opens.vl:typeNow`, `OpenType.isRest`), which a
later use gives its type. Each part is split so before a walk begins (`opens.vl:besideNulls`), so a list of such lists
has the open part too, whichever comes first. That part never hears null. Where no use says it, no value has its type: a
test for the rest leaves none, and a message shows the null alone. What is read out of such a list is a plain null, so it says nothing of
the list, wherever it goes (`lists.vl:elementAt`, `opens.vl:isNullSoFar`). A choice of a new list and null, as `if c {
[] } else { null }`, says both to the list that it goes into (`lists.vl:intoSlot`). Of the elements of two lists, `T`
and `U | null`, the first take the whole of the other type, and `U` hears nothing.

What a name took out of a new record or list that a place then makes again at another type is found anew. That happens
before the next walk, since later uses in this one still read the type that is no more (`Opens.remakes`). An open part
of a result that a caller asks for keeps its key from the first walk on (`opens.vl:adopted`): counted anew, it would
take that of another part which has a type since. A value that takes the type which it just gave a place of no type is
not made again (`values.vl:remade`): two lists that fill each other would be made at each other's part in turn.

A test shows the elements of such a list at the type that it asks for. The name takes that type where the list goes to a
place or is written there (`opens.vl:tell`, `lists.vl:intoPart`), and stays open where it is only read.

A list of three or more of the program's functions takes their union at once, which is what meeting them one by one gives,
unless two of them can't be told apart: those are met one by one, so that the fault names them
(`compiler/core/build_lists.vl:typeOfAll`).

**Open parts in the name of a generic type.** The open parts of `B<T>` are those of its type arguments, as far as its
text says them (`opens.vl:partsOf`). `B` with other arguments in their place is what its declaration says at those
(`Types.namedWith`), so a type that holds itself stays one name, and a part of a nominal type is found like any other. A
result written with a type parameter that a call leaves open is of the written type, at the names that the walk of the
function has for its type parameters (`stmts.vl:functionBody`), so each value in a `return` meets the number types that
are written, as in a function without type parameters. That holds inside a function type. A union keeps an open member
by its name beside the others (`shapes.vl:unionFresh`, `untyped`): `T | null` has the shape of a null until a use says
`T`, and is `string | null` after `"a"`. Compared before that, it is a null (`exprs.vl:equal`). `shapes.vl:allMembers`
gives those members too, and what asks for a value's representation asks its shape. A lambda there takes the type
parameter as if it were written `(x: T)` (`functions.vl:isOfParameters`). A call through the function type tells it as a
value put in a list does, by the table above, so `f(1)` and then `f(2.5)` give an `f64`, and `f([])` says that it is a
list (`stands.vl:toldParameter`). What a use says goes to the open part itself, wherever the function's type went: a
function that captures it keeps it by itself and by the type of its place, as an argument is (`closures.vl:keptType`),
and what one call says of a part that came in with another call's argument reaches that call's caller in the next round
(`opens.vl:noteRise`). Several callers of a function without a written result share the names in the type that it gives:
a call through that function type leaves those as they are and takes its own types (`Walk.placed`, `calls.vl:run`), so
`b()("a")` says nothing of `b()(2.5)`. A call that may give a function takes names of its own inside another body
(`calls.vl:mayGiveFunction`). A place that the function goes to tells it too (`opens.vl:tellIn`). A function that is
handed to another keeps the type of its place beside its own name (`opens.vl:anyOpen`); a caller that asks a function
for its result again names only one of the two (`opens.vl:anyResult`), since the function may know no more there. Only
the caller's uses say what its open type parameter is: neither the body of the function that has the parameter nor the
walk of a function at the type of a place gives it one where a value goes to a wider place, such as the `T | null` that
`(x) => x` returns at (`opens.vl:isAround`). A value's `T | null` hears nothing of `T` from a value beside it, such as
another `return`, nor from a place that a parameter goes to (`Opens.isChoice`, `opens.vl:isOfArgument`). Where nothing
says the `T` of a `T | null` or a `T | string`, a test for the rest, `is`, a `match` arm or `!= null`, leaves no value
of `T` (`opens.vl:hasNoValue`), so the code behind it is not reached, as for a `never`. An empty list that goes to a `(T
| null)[]` is of that type, since the elements of a list have the type of its place. Where no use says it, no value has
the type of such a parameter `x`. Nothing calls that function, so it is checked and has no code
(`values.vl:isUncallable`). Of what a use gives an open part beside other members of a union, as in `T | f64`, it takes
what none of those does (`opens.vl:leftFor`).

**A record that no value can be yet.** `succeed("a", [])` for `succeed<T, E>(v: T, errs: E[]): Ok<T> | Err<E>` leaves
`E` open. No value has a type that nothing says, so none is an `Err<E>` with a field `error: E` (`shapes.vl:isVacant`).
The type of the result is the whole union by name, and its shape is that of `Ok<string>` alone (`shapes.vl:absorbed`).
What asks which value is there reads the shape: `==`, a test, a place, the code that is built. What asks what is written
reads `allMembers`, or `isNullAlone` for a null that is all there is: a new record finds its member there
(`records.vl:oneFor`), a test for the rest leaves the other member, of which there is no value (`opens.vl:hasNoValue`),
a `match` may have an arm for it (`matches.vl:hasPatterns`), a variable takes one, and a field that tells the members
apart has the texts of all (`records.vl:readField`). A nominal type made of such a union stays one of several
(`types.vl:isWide`). A record that no value can be comes to a place only in code that no value reaches, so any place
with a type takes it (`deliver.vl:land`). A list of such records is read as any other, by its `for`, `map` and `==`.
Where one would go into a union that leaves it out (`shapes.vl:isLeftOf`), or a test finds one in a value
(`unions.vl:narrowedTo`), no value gets to that code: a stop is written there, and the rest of that body leaves no code
(`code.vl:isOver`). It is still walked, since it may say the type. An `Err<E>` with `errors: E[]` can be there, with an
empty list. Once a use says `E`, the walk is made anew and the member is one like the others. Where every member is such
a record, the shape has them all.

A place that is asked by its shape has lost the names of open parts. Where a function goes to one, as the setter of
`cell(succeed("a", []))` for `cell<T>(v: T): { set: (x: T) => void }`, each parameter of one shape goes by the name that
the function has it by (`stands.vl:asItTakes`), so what the setter takes later still says `E`.

The one type of two values has the records that each is written with, in its parts too (`joins.vl:withLeft`): two types
of one shape can differ in what they leave out, so none may simply stand for the other. An `if` with a plain `null` in
one arm and such a null in the other is still an `Err<E> | null`, and so is the field of two records that meet. Of two
types that hold themselves one stays as it is. Open parts that meet are merged so too (`opens.vl:rise`). Two calls that
leave a like record open say it once (`exprs.vl:withoutAlike`). A `let` that begins as such a null keeps its type, and
each store says what `E` is by the table above, where a `let` that begins as a plain `null` takes the type of its first
value (`exprs.vl:fills`). Whether a value may be null is read off the shape: what a map or `.pop()` gives may be, and a
`!` on a value that is only null so far stops there.

A test for that member rules its arm out, as one that no value gets to. After `let q = S([])`, a store `q = { e: 1 }`
that the walk comes to later may say `E`, and the arm may say more of it, `if q != null { q.e = 2.5 }`. So the part
notes that an arm was skipped (`OpenType.tested`), and once a use gives it a type, one round begins with none again and
walks those arms too (`opens.vl:walksSkipped`). A function that skipped one tells its caller so (`opens.vl:toldBy`) and
is walked for that round by a key of its own (`opens.vl:walksArms`). Past an `if`, a `match` or an `&&`, the arm counts
all the same unless it leaves (`paths.vl:knowBeside`): `r` is again of the whole type there, so `let all = r.ok` takes a
`false` later. A record that holds itself, `{ e: E, causes: Err<E>[] }`, has no value either while its `E` is open.

A use tells the parts of one of several records by the member of the other type that may be the same value
(`opens.vl:pairedWith`): one may go to a place of the other, where a part of no type yet may be of any
(`deliver.vl:mayGo`). A value that another member takes says nothing of this one, so `{ v: T } | { v: E }` hears nothing
of `E` from its `T`. Where several are left, a value that a place takes tells the first that can hold it, and any other
use of that one decides instead (`opens.vl:tellsFirst`). So does a call at such a place (`generics.vl:askedOf`). A
record that a test found to be of a type is stored as one of that type (`unions.vl:viewed`), so that is a use of an
empty list in it, a read alone too.

The open parts of a result that no argument has are told apart by their order among themselves (`opens.vl:resultAt`),
which stays when an argument's part gets its type.

**A type parameter that a call leaves out** ([T9.6](../../spec/functions.md#t9-6)), as `none(null)` does for
`function none<T>(t: T | null): T[]`, takes its type from later uses like any other open part
(`opens.vl:rise`), and is `never` where none says it. Its mark, `OpenType.isLeft`, is set by `generics.vl:isLeftOut` where
an argument goes whole to a member of the union that is not the type parameter's, and nothing else says a type. What a
call gives is without it where it is a member of a union: `id(null)` for `id<T>(x: T | null): T | null` is a null
(`opens.vl:withoutLeft`), and one in a field, a list or a function of the result stays open.

What a test of an empty list shows, and what a use under it says, is on [a page of its own](tested-empty.md).

"Widens": to a type that takes the one it has. A written value that fits a type a number gave leaves
that type and becomes what gave it.

## Prevents by construction

- An empty list that no use can fill once the new value around it is made again: that type names the
  open parts of the function around, not an instance's (`calls.vl:run`), and `fits.vl:asWritten` keeps the names.
- A first null taken as the whole type of a list: `opens.vl:openAt` gives a walk no part of its own that is null and
  closed. For a part that came in with an argument see Gaps.
- An empty list that is lost behind the name of a generic type: `opens.vl:partsOf` alone says which open parts a type
  has. Whether a type without their names has a part of no type yet is asked of its shape, see Gaps.
- A new record, list, map or function in a result that is made at another type than its function is written with:
  there is no other type for it, whatever a call leaves open.

## How it is checked

- `tests/vl/core/linked/told_back.vl` and the programs of `tests/cases/`.

## Gaps

- The check never ends for a function that calls itself with its own result in a new record, `return if k == 0 { x ??
  { n: 1, next: null } } else { t({ n: 1, next: x }, k - 1, e) }` for a parameter `x: M<E> | null`: each call has a
  longer type. The step that removes it: such an argument is given the written type of the parameter before the call
  is looked up.
- An arm that leaves by a call that gives `never`, an endless loop or a `match` whose arms all leave counts as one
  that comes to its end (`paths.vl:fallsOut`), so `const t: true = r.ok` after `if !r.ok { panic("x") }` is refused,
  as `r.ok` is a `boolean`. The step that removes it: the walk of a ruled-out arm says whether it leaves.
- A literal put in a variable or a field where a value with a member that no value can be yet is held, `r = { ok:
  false, error: "x", ms: 1 }` after `let r = succeed("a", [])`, says nothing of `E` and is refused. The step that
  removes it: it finds its member in `allMembers`, as in a `return`.
- Two results whose numbers have different types don't meet once one is in a variable, an `if` arm or another call:
  `q = p` for `let q = S([2.5])` and `const p = S([1])`. A call written at the place takes the place's type
  (`generics.vl:askedOf`), but only for numbers written out: `const w: Box<f64> = mk(n, [])` is refused for
  `const n = 5` and `mk<A, B>(a: A, b: B[]): Box<A> | Box<B>`. The step that removes it: the arms are asked at the type
  that they meet at, and `generics.vl:atPlace` counts an argument that the body converts.
- `find` on a result of two list types, `one(1, []).find((x) => true)` for `one<T, E>(t: T, e: E[]): Ok<T>[] |
  Err<E>[]`, is "not built yet", since its call is made for each of the two and gives an open part. The step that
  removes it: the two results meet as two arms do.
- A store under a test that works out a wider number from the field itself, `w.e = w.e + 0.5` after `{ e: 1 }`, is
  refused in a function called through another one and in a loop over the elements of a list, and so are some longer
  mixes of stores, tests and calls. The step that removes it: what an earlier round said stands while the skipped arms
  are walked.
- Of two like records, the first store decides one: `{ e: 1 }` and then `{ e: 2.5 }` is refused where the other record
  has a text. The step that removes it: a weak answer widens like a number.
- Two arguments for one type parameter, `pick(S([]), null)`, and `a.concat(b)` have the type of the first alone, so
  what the other leaves open is not kept. The step that removes it: the type parameter is told `withLeft` of the two.
- A record made by an `if` in the variable's own text, `const r = if b { { e: "s" } } else { { v: [] } }`, refuses
  `r.v.push("a")` under `if r is { v: string[] }`: the list there is of two types, before the test and after it.
- A field of a nominal type made of several records can be read where a call left all but one of them open.
- An empty list in a `return` is refused where the result is one of two lists, `{ v: T }[] | { e: E }[]`, as in a
  function without type parameters.
- A function that is given another one whose parameter has an open part is refused, `mk([], (f) => f(["q"]))` for
  `mk<T>(v: T, up: (f: (x: T) => void) => void)`. The step that removes it: a place keeps the names of its open parts, so
  that `asItTakes` has nothing to find again.
- Compiling takes time in the square of the program in two shapes, which matters from hundreds of them in one function.
  Tests that open one another, `if !a.ok { take(b) }`, `if !b.ok { take(c) }` and so on, take a walk of the function each,
  since an arm is walked again only once the one before it has said its type: 160 links take 5 s. The step that removes
  it: walk only the arms that wait for the part. A written list of calls that each leave a part open,
  `[good(0), good(1), ..]`, asks every part of the list so far at each element: 3,200 take 3 s. The step that removes it:
  one open part for all members of one shape.
- A type parameter that takes a function has the type of the first one where a function gives another function:
  `mk()(() => 4)(() => 5)` is refused for `function mk<T>(): (x: T) => (y: T) => f64`. The step that removes it:
  the type parameter takes the union of the functions, as a list does.
- Numbers of two types that go through a function without types to one with an open type parameter, held in a record,
  are refused: `use(r, 1)` and then `use(r, 2.5)` for `function use(r, x) { return r.f(x) }` and `r = { f: id() }`.
  The step that removes it: the second call raises what the first said, as for `r.f(1)` and `r.f(2.5)`. So are `e(1)`
  and then `e(2.5)` where `T` is told through a `T | null` that a variable of the function holds.
- A `const` of the module that holds a function which captured one with an open type parameter is refused where
  another function calls it: `const w = wrap(id())` for `function wrap(f) { return (x) => f(x) }`, with `w(2)` in a
  function. The variable has the function by two types, one from before the call told the part. The step that removes
  it: both are compared at what uses gave the part (`values.vl:deliveredNow`). So is a `const` of the module that
  holds two functions of one variable, `const c = cell(null)`, where no use anywhere says the `T` of `cell<T>(v: T |
  null)`.
- A cell that began with null takes no other such cell, `b.set(cell(null))` for `const b = cell(null)`: the open `T` of
  the one in it is refused beside its own. The step that removes it: a part that an argument brings in keeps a name of
  its own where the other has none (`opens.vl:toldBy`).
- A function that returns its `T | i32` as a `T` is accepted where the call leaves `T` out, `G(5)` for `function
  G<T>(v: T | i32): T { return v }`, and gives the 5; T9.6 refuses it. With a place of another type it is refused, in
  other words. The step that removes it: what goes to a `T` out of a `T | i32` tells it the `i32` (`opens.vl:tellIn`).
- Nothing checks that code calls no function that `values.vl:isUncallable` leaves without code, or that no value comes
  to a part that `opens.vl:hasNoValue` says has none; only that every use reaches
  the part keeps it so. The step that removes it: a call of one is a fault.
- Null alone in a part that came in with an argument stays the whole type past the walk that heard it, since `typeNow`
  leaves those as they are, so `rise` says beside null in that walk too. The step that removes it: a caller is told of
  the part beside null as of any other (`opens.vl:toldBy`).
- Two uses of one function that say two types, `c("a")` and `c(1.5)` for `const c = konst(2)` and
  `konst<A, B>(a: A): (b: B) => A`, are refused
  (`generics/unbound-type-param-result-uses-disagree.vl`). That is the rule, and no step removes it.
- Some places ask the shape of a type for a part of no type yet: `joins.vl:filledAs` by `fits.vl:holdsAny`, which looks
  through types that hold themselves, and `made.vl:madeFor`, `stmts.vl:literalsOf`, `exprs.vl:severalOf`, `beside.vl`,
  `functions.vl:isSaid` and `stands.vl` by `shapes.vl:hasPart`, which doesn't. The step that removes them: they ask
  `partsOf` before the names are taken off.
- An open part beside a member of the same form takes nothing of that form: `(T | { a: i32 })[]` refuses `{ b: "x" }`.
- A nominal type whose type parameter is only beside `null`, `type N<T> = new { v: T | null }`, is refused at
  `N<string>` where a call left `T` open.
- A write to a field whose type has an open part beside other members of a union, or in one of two members of one form,
  is refused where no other use says that part, also if the value fits another member: `c.v = "a"` after
  `const c = mk()` for `function mk<T>(): { v: T | null } { return { v: null } }`.
- Where a type parameter is itself an open list beside another list, as `T | E[]` after `start([])`, a write gives its
  type to `T`'s.
- Where a type parameter is told in one part of a result and not in another, as in `{ r: T[] | i32[], l: T[] }`, a
  program that passes on only the second part, `mk().r`, is refused if nothing else says `T`.
- Where a list that starts empty is given records with more and fewer fields, and is also passed to a `K[]` parameter,
  its type can come out as the narrower record, which refuses a later literal with more fields.
