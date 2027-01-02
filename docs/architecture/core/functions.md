# Functions as values (`core-functions`)

[Architecture](../README.md) › [`core`](README.md) › `core-functions`

**Status:** partial. Functions inside others, lambdas, functions as arguments and written function
types are built. A variable, a list, a map or a field holds known functions, or any function of a written type.

**Invariant.** A function has one storage whatever its type says, so a function type changes no layout, and a call never asks
how the function that it runs is stored. A lambda in an argument is one function in every round: its place, noted once per
walk of the call, gives its types.

## Interface

- `closures.vl:functionValue`: the object of a function that code names. `functions.vl:lambdaHere`: a lambda where its
  place gives it types.
- `calls.vl:callValue`: every call of a value. It goes to a known function by name, to `sets.vl:callOneOf` for one of
  several, and to `stands.vl:callThrough` for one of a written type.
- `stands.vl:stood`: every function that goes to a written type.
- `deliver.vl:agreeing` and `ofResult`: which of several function types a function takes, for every caller that asks.
- `into_places.vl:isAt` and `into_places.vl:heldWithWritten`: which places hold a list, map or record that knows its functions by name.
  `storage.vl:allBroken`: what a write through one reaches, for `writes.vl` and `export_slots.vl:takeWritten`.
- What a call through a written type may write is "anything" where a module is walked, since one above may put a function
  there: `nulls.vl:bumpCall` ends what tests showed, and `unused.vl:isLoud` keeps the call.

## How it works

A function value is an object that holds the function's number and, after that, the variables that it captured
(`closures.vl`). A function that captures none is one object, made once, so `===` ([T8.4](../../spec/functions.md#t8-4))
compares references.

A function declared inside another that uses what is around it is one object per run of its block. Where the function around
it says its name as a value more than once, in a loop, or in a function inside (`functions.vl:isSaidOften`), the name has a
variable of its own for the object (`Local.object`). The first read makes the object and the others take it
(`closures.vl:functionValue`), and a function that says the name captures the variable. The object holds each variable at one
type, so a function that says the name gets what the object captures at the variable's own type, with what a test showed of
it beside (`functions.vl:keepsWhole`). The type of the object is known where a function that says the name is made
(`closures.vl:formObjects`), since a module above may be the first to call that one. A variable that functions share is a
record known by its name or by its fields alone, and the object keeps the name where a read gives it (`closures.vl:asKept`).
A lambda makes a new object at each evaluation.

**A known function.** The type of a function value names the declaration (`known`), so a call of it is a call by name:
`dispatch.vl` and the number take no part. The function is walked at the types of that call, as a call of a declared function
is. That is how `map` and `filter` (`list_calls.vl`) and an un-annotated parameter call what they are given.

**A generic function at written type arguments** (`id<i32>`, [T9.1](../../spec/functions.md#t9-1)) is a known function whose
type parameters are bound as those of a function around it are (`generics.vl:atWritten`), so its calls ask for the instances
that calls with these arguments ask for. Its name ends in the arguments and counts as an inner one: a later build knows it
only where a module makes it.
A call that writes only the first ones has a signature with those in place of their type parameters (`generics.vl:atGiven`),
and `boundBy` alone binds the rest, as if none were written (`Holes.told`). The type arguments at a call are those of the
function that it calls: while `boundBy` asks what a function among the arguments gives, `walk_state.vl:typeArgsAt` has none for it.

**One of several functions.** A place with no type written has the set of functions that it may hold for its type, a union of
known functions ([T9.14](../../spec/functions.md#t9-14)). A write adds to the set (`exprs.vl:store`), and the next round
walks each call at the whole set, so a call counts the writes after it. The call (`sets.vl:callOneOf`) branches on the number
and runs each function at the types of its own arguments, and gives each result at its own type (`choices.vl:choose`). A set at
a written type stands there function by function. A `let` that begins with a generic function which the program names there
takes only generic ones (`Binding.generic`, [T9.3](../../spec/functions.md#t9-3)).

**A variable whose type is a type parameter** that stands for a generic function ([T9.10](../../spec/functions.md#t9-10))
holds what is written to it as that function (`closed_params.vl:holdsOther`). Another generic function has to have the same
signature. One with written types goes in where the function around calls what it has of that type at those types alone,
which is judged once its calls are known (`Walk.closings`, `closed_params.vl:judgeClosings`).

**A list, a map or a field that begins with functions** is an open part of its type (`opens.vl:openFunctions`), so it takes
each function that is written there later, by any name, also where the functions are inside records or lists that go into it.
Two such containers that meet have one set. A write through a place of a written type `F`, as in `const b: F[] = a; b[0] =
g`, adds `F` to the set: at once where the write's place still names the functions, or a list that the walk knows is what the
write reaches (`lists.vl:intoPart`), and else once the module's logs say which slots are given that list
(`export_slots.vl:takeWritten`), after which the module is walked again. A new record or list that a call gives has such
parts too (`opens.vl:openSets`). Where its uses add a function, the call asks for the instance that makes it at that type, so
what another call of the function gives keeps its own set.

**A list, a map or a record at a written type** is the same object, and each function in it stands at the type that the place
has for it, at any depth (`into_places.vl:functionsInside`). A container of functions counts as one that varies
(`types.vl:varies`), so the closing check asks every other name of it about a write through the written type (`writes.vl`). A
test for a union member reads a record's other fields: its layout says nothing of its functions, so the test is refused where
only their types differ (`looks.vl:functionsSay`).

**A function inside another** (`functions.vl`) becomes an instance that takes the variables it reads around it as parameters
after its own. `reachedBy` finds them, by itself or through a function that it calls, also as a method (`x.f()`), and
`bringAround` gives them their names back in the instance. A name nearer than the function's declaration doesn't hide them
(`meantAt`). A function value captures the same variables, and a call reads them out of the object (`capturedBy`).

**A shared variable that changes** (`common_vars.vl`). A `let` or a parameter that a function inside reads, and that
something writes, lives in a record of one field, which all that share it hold. Each run of the declaration makes a new
one. Its type is named after the declaration and the types that the function around it is called at, and is kept outside
any one instance (`Run.commons`). When it grows, every walk that read it is done again, from nothing and alone or with
its whole module ([calls.md](calls.md), `values.vl:changed`). A call that may write the variable ends what a test showed
of it (`nulls.vl`). One declared with no value holds null there until its first write, and every read is checked to come
after one (`common_vars.vl:commonLate`, `values.vl:commonType`). A loop's variable is another at each turn, in such a
record only where the body writes it once a function that uses it is made, and a range goes on from what the record
holds when the turn ends (`stmts.vl:ofTurn`). A variable that nothing writes once a lambda which uses it is made
(`isDoneBefore`) is captured by its value, and a function called by name is handed what tests showed of it. A function
value keeps what a test of the variable alone showed, if nothing writes it ([N5.3](../../spec/narrowing.md#n5-3),
`nulls.vl:handedOn`). What a test found inside the value is lost, since a holder may change it. A constant of the module
that a test showed something of is captured too (`keptConst`), and the function's name says which.

A function has one object however many functions read it, so all of them have to agree on what it knows. That is what
stands where it is declared (`Walk.declared`). A function that reads another as a value may run elsewhere, so it is handed
that too (`functions.vl:sinceFacts`), also where nothing calls it (`walkAlone`). A read that may come before the
declaration leaves nothing to hand over.

**A declaration that a function uses above its line** (`late.vl`, [S9.1](../../spec/statements.md#s9-1)). A function
may get another name there (`const g = f`) before the variable has its value. Before each statement of a block, `readied`
makes the records of the variables below that such a function uses, empty, as for a value that holds its own functions.
Until the value is there, a call of the function or a use of it as a value is refused
(`common_records.vl:refusesLate`).

**A variable whose value holds functions that use it** (`common_records.vl`), as in `const st = { count: 0, inc: () => {
st.count += 1 } }`. None of those functions runs before the variable has its value (S3.2a), so the walk makes the variable's
record first, empty, and each function captures that. The type of the record can't be a part of the functions' types, since
those are a part of what it holds. A function therefore knows the record by a name alone (`values.vl:isByName`), and the
record is an object of the kind that functions are, which the function casts to its own type. What the variable holds is kept
under the name from round to round (`stmts.vl:holdsItself`), and open parts in it belong to the name (`opens.vl:keptBy`), as
any of the functions may give them a type. Only a function that stands in the literal itself, at any depth, may capture the
variable early (`partsOf`); a call there that reaches the variable is refused.

A function inside another may have type parameters of its own. Its instance is named by the types of the
instance that declares it (`Local.within`) and then its own, so its own calls and those from beside it ask for
the same one. What a call leaves open (`first([], 1)`) is named by its place, as in a call of a function of the module, so
a function that calls itself with an empty list has one instance, not one for each level. Its body ties such a type
parameter to what its parameters have in that place (`generics.vl:bindTypes`). One that nothing calls is walked where it is declared, for what is wrong in it (`uncalled.vl:walkAlone`). Its type parameters, and the types that its parameters leave out, are unknown there. One that is only stored, and has a written type for each parameter, is called as itself
once its module is walked (`uncalled.vl:walkStored`), unless it uses a variable without a written type that it assigns or that has parts. Nothing is known of its type parameters there. [Findings](findings.md) says how these walks end.

A function that a call gives belongs to the instance that made it, so a module where a function inside another
gets out, or shares a variable that changes, is walked anew in each build (`saved.vl:isTellable`).

**A written function type** `F` ([T8.3](../../spec/functions.md#t8-3)). A name written at `F` that only ever holds one
function keeps that function known beside `F` (`seenAs`). Anywhere else a value is known as `F` alone, and a call goes
to one function per type (`callThrough`), which branches on the number (`dispatch.vl`). That function is laid out before
its callers and after those it calls (`unit.vl:calleesFirst`), so both can be inlined. Each function that goes to a
place of type `F` is delivered there once (`stood`): an instance of its own (`Instance.stands`) takes the arguments at
`F`'s types, calls the function, and gives the result at `F`'s type. That walk checks that the function fits, so its
faults are told where the function was handed over (`place.vl`). A lambda written there gives the result of `F` as if
that were written on it, and the parameters of `F` that it leaves out are in its signature as `_`
(`functions.vl:lambdaHere`). `placeFor` alone decides that, by what the lambda is written with: not where a `T` may take it. Where
a place holds only functions that take one number of parameters, and one known by name has a type for each, `knownCount` gives that number; what a function got from its caller doesn't name them. One
known at `F` may go on to a type whose parameters are part of `F`'s where its own are written (`stands.vl:passesOn`).

A place written at `F` knows its function by itself only where `F` changes nothing that the function takes or gives
(`stands.vl:staysKnown`): a choice, a record or a result may bring it together with the plain function, and forget
`F`. A record that it gives may be one that came out of a place, as a call through `F` gives it so too. Else the place knows `F` alone. A lambda takes the parameter types that its place says, so it stays known there,
as does one in a call of a function with type parameters (`calls.vl:placedArgument`): the call counts what it writes.

A function of which only its type `F` is known, or whose way through `F` changes a value, goes to another
function type `G` by an instance that calls through `F` (`stands.vl:relayed`): `i32` that becomes `f64` at `F`
stays `f64` at `G`. The call through `G` branches to that instance for each function that stands at `F`, as
`routes.vl` finds them, by the shortest way. The object keeps its one number, so `===` holds.

**A type parameter from a function.** A call binds one from the types that the function handed over has written, and from
what it gives at the types bound so far. Of several functions the results are joined (`generics.vl:givenIn`). Beside the
parameter by itself, as in `T | (() => T)`, a function binds the same types with and without a written result:
`bind.vl:addWritten` asks what it gives where none is written, and what the other arguments say comes first (`Met.asked`).
While no walk knows that yet, the parameter by itself says nothing either, and waits for a later round (`Shared.waits`). One
that gives nothing binds a type parameter to `void` where every function met there gives nothing (`bind.vl:typeOf`), and to `null` in `T | E` (`generics.vl:asHeld`). A call of it gives null exactly where the type of its place has null: `stands.vl:callThrough` for a function known by its name, and `stmts.vl:isNullable` for a `return` inside one. So a forgotten `return` is an error wherever the place has no null, and no type without a result stands for a function that gives null. One that
several functions meet at stands for each of them, unless one of them has a written type (`: F`, or a parameter `(f: F)` that
gives it back), alike but for its functions, and all the others go there: it stands for the first such type
(`bind.vl:atWrittenType`). A bound on any type parameter of the called function switches that off. A variable typed by one
that stands for a function ([T9.10](../../spec/functions.md#t9-10)) takes any function of the same signature, and holds that
one (`generics.vl:isAnother`).

**A type parameter around a function that a use decides** ([T9.6](../../spec/functions.md#t9-6)), as in `mkId()(1.5)` where
`mkId<A>()` gives `(x: A) => x`. The argument of such a call is an open part of the instance that makes it, by the name that
it has there, and not a nameless one that all callers share (`opens.vl:isOwnOpen`, `record.vl:argumentKey`). The function in
the result has that name in its own types, so each call makes one apart. What the function is called with (`calls.vl:run`),
and the written type of a place it goes to (`stands.vl:tellsFunctions`), give the part its type, and the next round asks for
the maker at that type. A variable, field or list that held the function of the round before takes the new one in its place
(`opens.vl:withoutPast`). Only the instance that made the call may give the part a type, and a call in the maker's own body
of a function that names the part is refused, as nothing outside says what it is. A call in a function that is on the way to
itself has a nameless part, or each turn would ask for another instance. Only a function known by name tells a place
anything, so a type that holds none is not walked for it (`fits.vl:namesFunc`, whose answer stays with the shape).

**A place whose type gives `never`** ([S8.2](../../spec/statements.md#s8-2)) takes a lambda each path of which ends.
Where the result of a body is `never`, `stmts.vl:giveBack` refuses a `return` that comes back and `stmts.vl:functionBody` an
end that is reached. A function that has no such result itself is refused where it would stand at the type
(`stands.vl:callThrough`), except as under Gaps.

**A lambda in an argument whose parameter's type has a type parameter of the call** reads the parts of its place that are
known. `functions.vl:besideHoles` follows the type down the argument, through new records, lists, blocks and choices, and
notes the place of each lambda that it meets (`Walk.sits`). Everything else in the argument is walked with no type asked of
it, since the call binds the type parameter from what that is. The noted place goes before the type that a round gave the
literal around the lambda, so the lambda is the same function in each round. A record, list or choice that may be the type
parameter itself, at `T | { f: F }`, notes none, nor does a `T | F` inside one: the lambda may be part of the `T`. A lambda
that is the whole argument reads the `F` of `T | F`. Where a place says all of a lambda's result, the lambda gives that, also
where each path through its body ends without a value, so one that reaches its end is refused there. Where a place's result
is a part that nothing gave a type yet, as in `sel((x) => dbl(x))(4)`, it takes what the lambda gives there
(`stands.vl:tellsBack`), once or as a wider number later: one that holds the parameter would grow each round.

**A union of function types.** Members that only their function types tell apart have the one storage, so each has a
numbered arm of the union (`shapes.vl:placesIn`) and a box of that arm's own type, a record too, and `is` and `match` read
which box it is. An arm belongs to one union: a value that goes to another gets the box it has there. The function that goes
to `F | G` is put at the one it fits. Where it fits both, it takes the one with its parameters, then the one with its result
(`deliver.vl:agreeing`, `ofResult`). One with an unwritten parameter goes where what is written allows several only if it
gives the same at each (`stands.vl:oneResult`, [T8.3](../../spec/functions.md#t8-3)). A lambda in place that could go to
several is one like any other, and gets no types from them. Function types that meet stay several, so a choice keeps what
each came as (`joins.vl:meets`), with the function that a `const` is known to hold (`into_places.vl:oneOf`). At a place of
several function types each is of the one that it goes to there (`choices.vl:choiceOfFunctions`). Every call, a method's such
as `map` too, and a type parameter that its result says go through one type of them (`into_places.vl:calledAs`): the one that
takes the others, or with the same parameters one that gives any result. Out of a variable of no written type the number
says which it is (`unions.vl:byFunction`), and one that fits two types there is refused. A test asks whether the member fits
the tested type, so a function put at `F` is a `G` too where `F` fits `G`. A function that came as a wider type than the
tested one, which no member of its union is (`fits.vl:testsIn`), is told by its number: is it one of the program's functions
that come to such places, also through a place of a third function type, and fit the tested type (`looks.vl:byNumber`)? A
second test for a member that a test or an assignment took away is refused (`joins.vl:inParts`). Past a test that passed it is called as
its place says (`calls.vl:asCallee`). A function inside a record or a list is tested by its written type. A tested type
parameter that is one function in the call is refused, since it stands for the type that function is written with. A read of
such a field out of one of several records stored alike tests the record first (`records.vl:memberAsked`).

**Known functions beside a written type.** A function written into a list, map or record is known to every name that calls
out of it, or the program is refused. A variable or list that takes functions of the module and a value of type `F` holds the
set and `F`. All of them are stored as one type (`shapes.vl:tellOne`), so such a list goes to a place of type `F[]` as it is,
and the place keeps both types. A place whose type is a written function container claims it as the value's own only if the
value's type names no function (`into_places.vl:isAt`). Any other value is held there, also where a variable or a new list meets
one of type `F[]` (`into_places.vl:heldWithWritten`), so each write through the place is asked of the whole program
([containers](containers.md)). What such a write reaches takes `F` beside its own functions in the next round
(`export_slots.vl:takeWritten`), whichever module's function writes, also one that an export hands out and only a module
above calls (`fillShown`), or the program is refused. Each of its functions then stands at `F` (`into_places.vl:functionsInside`),
and a call compares the number in the object with theirs before it goes to `F`'s dispatcher (`sets.vl:callOneOf`).

**What a module above may put into an export's list.** A list, map or record field that an export hands out, and that can be
written, holds beside its own functions any of the type `F` they are written with ([M7.1](../../spec/modules.md#m7-1)). Once
the types of a module's variables hold still, `export_slots.vl` finds those slots in what its exports and their results are,
adds `F` to each, and the module is walked once more. So the type comes from the module alone, whoever imports it. Another
slot of the module that is given what one of those holds takes `F` in the same way (`Run.wants`). Where the functions have
several written types, the slot keeps to them, and a write of another is refused.

**A parameter with no written type in such a slot** ([T9.14a](../../spec/functions.md#t9-14a)). `(q) => q` takes a value
of any type, so `F` is `(T) => T`, where `T` is a nominal type of its own for each such parameter (`fits.vl:anyOf`).
`export_slots.vl:anyAt` walks each function of the slot once at `F`. One that asks something of `q`, such as
`q.name`, has a fault there, and the slot keeps to its own functions.
So does one that an exported function uses from around it, which knows its own functions (`export_slots.vl:isCaptured`).

A call of a function that another module put there finds one version of it, whatever is given (`stands.vl:callThrough`). The
argument goes in a new record with one field, a `T` is a reference to any such record, and the result comes out of it at the
type that the argument had. So the caller has the same object back. The slot's own functions are called by name, at the types
of the call. Where the written type `(i32) => i32` is, such a function fits as `T` takes the `i32` and gives it back
(`fits.vl:funcs`), and the same call stands between the two (`stands.vl:relayed`).

Nothing may depend on what a `T` holds, since the function has no way to tell. `==`, `is`, `match`, a test for null (`!`,
`??` and `?.` too) and a map's key are refused by name (`tests.vl:ANY_TEST`). Inside such a function `q` is a `G`, the type
of what one call was given (`fits.vl:givenOf`), stored as a `T` is. `stands.vl:standingBody` turns the one into the other. So
only a type that names `G` may hold a value of the call, as a function that captured one does (`fits.vl:mayHoldGiven`). `F`
names only `T`, and `pages[0]` can be stored anywhere. A `G` stays in its call, as the next may give another type: no
variable, list or map around the function takes one (`opens.vl:rise`, `values.vl:raise`), and neither does a type that names
`T` (`values.vl:hidesGiven`). A test for a type that names `G` is refused too (`tests.vl:untold`), since a record may have a
field that another call left there. Beside `null` or another type it stays the reference it is (`unions.vl:restored`). A call
by name of a lambda in the slot opens the `T` of its signature (`calls.vl:atCall`).

A call through such a slot (`Run.lent`) may run a function that this module never sees, so it counts as one that writes
anything ([N5.1a](../../spec/narrowing.md#n5-1a), `calls.vl:callValue`), whichever functions the program puts there.
So does one of a function that came into the module by what its exports take or hand out, for the function that calls it alone
([core-calls](calls.md)).

**A call through a variable** names no arguments ([T8.1](../../spec/functions.md#t8-1)), and gives a rest parameter as
one list. A default that the call leaves out is filled in as in a call by name, but for `__callsite__`, and a rest
parameter left out is an empty list (`calls.vl:fillsIn`, [E11.3a](../../spec/expressions.md#e11-3a)). A `const` that a lambda begins is such a variable, inside a
function too (`closures.vl:hasNoName`). `tops.vl:signatureOf` refuses a rest parameter whose type is no list, its own type parameter included ([T8.2](../../spec/functions.md#t8-2)); one of a function around it is what the call says.

**What a call of a set gives** is the join of the results ([T9.14](../../spec/functions.md#t9-14)): `i32` beside `f64` gives
`f64`. A call of a `let` gives nothing where a function that the `let` began with (`Binding.begins`) gives nothing at that
call ([T9.15](../../spec/functions.md#t9-15)). Where each of those gives a value and a later one doesn't, the write of the
later one is refused (`sets.vl:refuseVoid`).

**A function of the host or the machine as a value** is a known function like any other (`closures.vl:isUsable`). One of the
machine's on numbers, such as `sqrt`, has no written types (`numbers.vl:machineAnswer`): each call works at the types of its
arguments. A `__name__` that std is written on has a row in one table (`machine_sigs.vl:floorSigOf`): the types that it takes
and gives, and the fewest arguments that it needs. A call by name and one of the value both read their types there and build
the same code (`floor.vl:floorCall`), the second from values that are walked already (`machine.vl:Given`). A value takes
neither an offset nor a lane, which are parts of the instruction, so one with a lane can only be called, as can
`__array_new_default__`, whose element type its value could not say (`machine_sigs.vl:onlyCalled`). `__trap__`, whose reason
may be left out, also goes to `() => never`. A call of one of several functions doesn't see the type that its result goes to.

**A function made from the one before it**, as in `h = logged(h)`, has a new type in each round of the walk. A page of its own
says [where that ends](self-made.md).

A number is a slot of the unit until the module's functions are laid out (`Code.numbers`), and the
branches of a type are the functions that `Code.uses` says stand there. So the code of a function
that hands one over names both, and changes with neither the numbers nor the other functions.

## Prevents by construction

- A function stored one way and called another: every function value has the one storage.
- A call through `F` that reaches a function nobody checked at `F`: the branches are the instances that the check walked.
- A function that a choice puts in a union as another type than it goes as (but see Gaps).
- A function of the machine that takes or gives one type by its name and another as a value.
- A lambda in an argument that is one function in one round and another in the next.
- A function written through one name of a list, map or record, and called through another that doesn't know of it.
- A type parameter that binds differently because a function's result is written or not, at `T | (() => T)` (but see
  [open work](../../internals/core-open-work.md)).
- A write to a copy: whoever can write a shared variable holds the record, never its value.
- A value given to one call of a function in an export's list, read by another as its own type (but see Gaps), and arguments packed into what is no list.
- A `call_ref` that an engine can't inline: a call through a type is a branch to calls by name.
- A function that takes one member of a union in place and another through a variable: `deliver.vl:agreeing` chooses for both.
- A type argument written for one function and read by another that the same call hands over.

## How it is checked

`linked/function_instances.vl` and `linked/functions.vl` compare what programs print, or their refusal.

## Gaps

Each of these is refused by name.

- A function that a place of a written type adds to a list which another list, map or record knows by its own functions, or
  that belongs to another module. This is asked by type, so two such lists that never meet count as one.
- Such a write by a handed-out function of the top of a module (`{ add }`), one that such a one gives (`api()().on(f)`), in a
  callback, with a rest, type or untyped parameter, or through a variable of a third module.
- A variable of a module that is only given such a list, a `let` or where anything writes some `F[]`, has it take `F`. A call
  then gives what `F` says: `a[0](1) + 1` is refused for `i32 | null`, and `a[0](7) / 2` is 3.5 for `f64`.
- A function put into an export's list whose own functions are written with several types, or read a field of a parameter with
  no written type, compute with it, or give `[q]`; or one put there that tests what it is given or keeps it.
- A function that captured what a call was given, put where the type is `F` or into something around the function, also where it
  never gives that back or the place ends with the call: `const r = { f: pages[0] }` and then `r.f = (z) => q`.
- A lambda from such a slot for `(a: A) => A`, where only a later use says what `A` is: `ap(pages[0])(3)`.
- Accepted, not refused: a record with what a call was given in it, kept at a type without that field and then tested for it, as
  `all[0] is { n: i32, v: i32 }`: no, whatever was given. For `v: v128 | v128[]`, stored as a `G`, yes, and a read can trap.
- `let g = w; g = s` at `W | S`, where `s` fits `W` too. To remove it, ask which functions come to `W` (`looks.vl:functionsAt`).
- Accepted, not refused: a return, a `let` or a field that joins functions to one type before such a union has them go as that.
- Accepted, or "not built yet": a call that leaves out a type argument only the body names, where no result is written.
- `void` as a written type argument, `call<void>(f)`: it is bound only where a function gives nothing.
- Accepted, not refused: `const z: "x" = k` inside a function, for a `const k: string = "x"` of the module. A function reads such a `const` as its literal, since it has no variable there that could keep what a test showed.
- Accepted, not refused: a function with no written result at a type that gives `never`, where every path of its body gives what a call that never comes back gives, `const h = () => panic("x")`.
- A lambda whose block only ends in calls that never come back, where its result has a type parameter of the call, or one
  that leaves out parameters and is given by a lambda for `f: (x: T) => (y: i32) => R`, as `(x) => () => x`.
- A lambda that leaves out parameters beside a function in a list literal, `[(s: string) => s, () => "a"]`, in a
  place that may hold null or another value that is no function, `let f = null`, or beside a function with an
  optional, default or rest parameter. The step that removes it: the place of each says what `knownCount` reads.
- Accepted, not refused: in a generic function called with `i32 | null` for `T`, the lambda
  `const h: () => T = () => { if c { return x } }`. Its place gives the result that `T` stands for in that call.
- N5.1a for a parameter of an exported function with no written type: each call knows the functions that it gets, so a
  test stands past the call wherever none of them writes what it looked at, and the module takes more than the rule does.
- A test of a field past a call into a module that runs such functions, where no other module reaches the record. It
  stands for a field of a module's `const` that is only ever read and written by its fields, and that no function
  writes (`own_records.vl`).
- `functions.vl:takesWritten` judges what a function is written with beside `stands.vl:standsAt`, which judges all of it.
  The step that removes it: `standsAt` tells a fault of a parameter from one of the body.
- A call of a value of type `F | G` that no test has narrowed, where their parameters differ and neither takes the other.
- A `const` that a function uses above its line and that holds a lambda beside values that would have to move, and one that
  reads a list or record which the function writes or hands on.
- A function that captures one made at its own place, eight deep, written in a loop to what it captures (`closures.vl:nestedIn`).
- A function that reaches one function type by two ways that make different types of what a call hands over or
  gets back, as `i32` for the one and `f64` for the other. A call of a choice of
  three number types is refused for this in a program that also calls a choice of two of them.
- A type parameter that two arguments give different unions of function types, where neither takes the other. Written type
  arguments accept it.
- A call of a choice between known functions and a value that is itself of a union of function types.
- A variable that a lambda without a written parameter type at a union writes a function into, `(a) => { hs.push(() => a) … }`:
  asking for its result at each member (`stands.vl:oneResult`) adds what it would write at the others, so `hs[0]()` gives
  the types of all of them.
