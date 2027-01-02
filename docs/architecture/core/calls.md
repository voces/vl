# What a call ends of what a test showed (`core-calls`)

[Architecture](../README.md) › [`core`](README.md) › `core-calls`

**Status:** partial. Calls of known functions, of host functions and through function types are counted; functions that
an importer stores, that come in by an import or a type parameter, and that a helper calls are under Gaps, as are tests that stand on
trust.

**Invariant.** What a test showed of a part is handed to each function inside another that is called by its name and reads that
part, itself or by a function that it reaches ([N5.3](../../spec/narrowing.md#n5-3)), and ends at each call of a function that, by
the branches its code has, may write a part of that name ([N5.1](../../spec/narrowing.md#n5-1)), and at each call through a type
that a function from outside the module may have ([N5.1a](../../spec/narrowing.md#n5-1a)).

How a fact begins, and how a write in the text ends one, is on [the page of nulls](nulls.md).

## How it works

A call counts as the writes of its function. A walk keeps the field names that it wrote
(`Walk.wrote`) and the variables that functions share, each under the name of its declaration
(`apartName`), with "()" where it called a host function that may call the program back (`hostMayCallBack`; the host's clocks and entropy write nothing), and leaves them on its instance (`Instance.ends`, by `endsOf`). A callee is
walked before its call is counted (`calls.vl:run`), so the call counts those names (`bumpCall`) and
they become the caller's own: the names of a function hold those of all that it calls. The names only grow from
round to round, so a call that asks for no function yet, because an argument has no type in this round,
counts none. A caller reads
them as it reads the callee's result, so functions that call each other go round until the names
stand (`solve.vl:rounds`), and a caller built again from an earlier command asks for them
(`reuse.vl:resultText`). `effects.vl` answers a like question of finished code, after the walk; the
walk needs the names while it types the caller. A name means
the variable that a read of it means (`tops.vl:sharedNamed`).

**A call through a function type** is counted where its code is written (`stands.vl:callThrough`), so there is none that
isn't. It may run each function of the program that stands at the
type, and a walk can't know those: a later module may make one. The call is counted under a name of its own, "()" and the
type's key (`through_writes.vl:throughName`), and that name is among what its function writes, for its callers. The walk is
given what such calls write (`Run.given`), which is nothing at first. A name that is given as writing a step of a
fact ends the fact (`nulls.vl:callEnds`), and a mistake that is left there is the program's. Any other leaves the fact. A
read that uses the fact then notes on the instance each such name that the fact stood over, with its steps
(`nulls.vl:restsOver`, `Instance.relies`), and a fact that nothing reads mostly asks nothing of the program. Where paths part, each
takes along the names that its own way led over (`Fact.over`, `asOfNow`): a call in one branch is none on the other.

Once the program is walked, right or refused, it is asked what its functions write: for each type, the names in
`Instance.ends` of every instance that stands there (`Instance.stands`), and of the types that those call through
(`through_writes.vl:throughWrites`). A function that goes from one function type to another stands at the second as a call
through the first, so that this follows what `routes.vl:arrivals` makes the branches of the call from. Where a noted name
writes a noted step (`through_writes.vl:tookTooMuch`), also in a function that nothing calls, `mend.vl` walks that function again in its place,
given what the walk found, and asks the program anew. The callers' walks stand as long as the function says the same to them
(`reuse.vl:saysAlike`, what a build after another compares). Where it says something else, or is the start of a module, a
variable or a function that stands at a type, the whole program is walked again with what the walk found
(`program.vl:restedOn`). The functions that nothing calls are walked after that, by what the mended ones store and call, and
an instance that no code calls any more is forgotten (`mend.vl:dropped`).

A walk may make a function for a type that a tested part turns out not to have, and what that function writes is no
evidence once it is gone. So what any walk of a function was given and used is noted too, for the whole program (`Run.used`), since the function may
itself be gone: each fact that it took such a call to end, and each type whose places it took as doubted. Where the finished walk
does not bear one of these out (`usedMore`), the whole program is walked again from nothing: the function may have handed it
on, to what it calls, to its variables or to itself. Only one that took too much to stand is walked again in its place.
So a read has the type that the finished program gives it, and no mistake elsewhere changes that. Each
walk is given what the one before found and no more (`givenNext`). Walks that go back and forth, `FREE_WALKS` times, are given
all that was found from then on, and only what they took to hold is asked. After `MOST_WALKS` a last walk is given nothing
(`Run.given` is null): every such call ends every fact in it.

A walk after the first takes nothing from the build before and leaves nothing for the next, which begins with the first
walk again. What the first leaves is written before `mend` changes a function. So the bytes and the refusals are those of a build from nothing.

**A shared variable whose type grows** ([functions.md](functions.md)). Every walk that read the type before is done
again, alone or with its whole module, before anything outside the module's walks reads what it left. `Run.readers` has
who read it (`common_records.vl:commonRaised`), and `values.vl:changed` alone reads that. Such a function begins again
from nothing (`stmts.vl:walkRounds`). The whole module is walked again where others may have what the function said and
won't ask again: its walk is over, its ring read its result, or a part of its own that is still open is known elsewhere
(`Run.fed`). So it is where the reader is no function, where the variable is known by its name alone and takes
functions, and after `MOST_RETOLD` times.

A function that begins again leaves behind the instances that only its dropped walk asked for. The module lets go of
them once its walks are over, before anything reads what its instances give or store (`module.vl:dropLeft`). A variable
that changes in a walk after that has the whole module walked again (`Run.begins`), or, once no module is open, what was
asked for there (`module.vl:askStill`). While they are there they can end a call as one whose types grow, so a program
that is refused after such a walk (`Module.begun`) is asked once more with those modules walked as wholes
(`Run.byModule`, `program.vl:compileCore`), and that answer counts.

**A test that looked at fields** (`u is A`, told by `k: "a"`) stands on trust over a call whose type the walk is given as
writing such a field (`Fact.rests`, `mayRest`). The instance notes the type at the read (`Instance.trusts`), and every assignment to a field
and every new key of a map or element of a set notes its name and the type of its value once (`into_places.vl:logStore`,
`Instance.stores`). Once the program is walked, `writes.vl:brokenTrusts` finds
the places that such a test looked at where a store of that name fails it, in whatever record. The functions that trusted one
are then walked again as above, with those places doubted (`Foreknown.doubted`): what a test showed by looking at one ends at a call by its names, as any
other fact, and every other test keeps its trust.
A trust that a walk notes though it was told of the doubt is refused by name and not walked again (`restsOnWrites`).

**A call of a function that came into the module** ([N5.1a](../../spec/narrowing.md#n5-1a)) may write anything. What calls it may
have read it from a field, a list, a variable or a `??`, so the type that it is called through decides, and each call through a
function type is counted under a second name (`comes_in.vl:handedName`): "()", the module, the function at its top that
has the call, and the type's key. That name ends facts as every other does, is given and noted the same way, and isn't among what
the function writes for its callers: who calls a function knows what it hands in. Once the program is walked,
`comes_in.vl:withHanded` says what each such name writes: anything where a function that can come into the module goes to the type
(`fits.vl:tests`), and nothing where none does. What can come in is read from the one list of what the module's exports
hand out (`export_slots.vl:shownBy`): by its signature where a result is written, and else by the types that the walks gave it, but for the
result of a function with type parameters or a parameter with no written type: a call decides that, and the call may be an importer's.
`shows` follows it both ways: the parameters of a function
that is handed out come in, so does all in what comes in, and so does what can be written in what is handed out, in an exported
`let` too. A function type with a type parameter of an export in it comes in for the calls of that function alone, and goes to each type that it may be
at some type argument (`fits.vl:testsAtSome`).
No walk asks this, so a type that an export takes may rest on any walk (`typeof`), and no answer
depends on the order of the walks or of the declarations. Who imports the module doesn't decide either what comes in.
A value whose functions the module's text names came from nowhere else (`Value.ours`), and a call of it isn't counted under that
name: a lambda, a function by its name, and what a `const` of a module holds or a field of a record that the module keeps to itself
and never writes, where its text gives it one of these (`own_records.vl:ownFunctions`). A `const` inside a function and a choice
take it over, and every other value starts without it. What a call gave has none: a module that ran before may have handed it in.

**A host function that may call back** counts as a write of anything, in every walk, as does a call through a slot that a module
above may fill (`Walk.guest`).
So does a call that is refused before it chose what it runs, in the function that has it (`calls.vl:callEnded`, `endHere`): its callers
aren't told of it, so one mistake has nothing walked again.

## Functions made under a test

A function value takes along what is known of each variable that it captures (`handedKnown`), since none of them
is written once it is made. The one object that every read of a local function's name gives holds them as they are
declared. What a test found inside a list or a record is not kept in the value: a function that
is handed on reads that variable at its declared type.

A function called by its name has a variable around it at its declared type, with what a test showed of the whole value as a fact that
ends as a parameter's does (`functions.vl:bringAround`, `cameKnown`).
A function inside another that is called by its name begins with what stands at the call
([N5.3](../../spec/narrowing.md#n5-3)). `handed_facts.vl:handedFacts` lists the facts of each part of a variable that it,
or a function that it reaches, reads around it, and of each variable of the module that one of them names, also where it is passed on as a value
(`ofModule`). They are part of the instance's key
(`record.vl:Shown`), and the instance's walk takes them as its first facts (`knowHanded`), which end there by the
same counts as any other. So two calls that know different things are two instances, and a body that writes the part
ends the fact for itself. `map` and `filter` call the function that they are given the same way
(`calls.vl:callAgain`); where a call ends one of the facts that the next one begins with, the function is walked
again with the fact ended before the call (`turned`), and a call that assigns a variable that it is handed a fact
of is refused by name.
A function that is stored or handed on may run at any time: it is handed only what a test showed of a name that
nothing assigns again, where the test looked at no field or element (`functions.vl:isLasting`). The one object of a name that is read more than once
holds what stands where the function is declared, and so does the walk of a function that nothing calls. `handedFacts` has
the three cases (`Runs`), so where `keepsWhole` hands a variable at its own type, the fact comes from the same place.
A fact names its variable by the place in `Answer.around` (`Shown.place`): two variables may share a name. One of the module has no
place and goes by the name that the module has for it (`tops.vl:moduleNamed`), whatever a nearer variable hides. A constant of the module that a test looked at is
passed on like a variable around the function, and is told by its key wherever it is compared (`isSame`, `constantsIn`).
What a call hands over for a function further inside has no name in the function between, whose walk counts its writes all the same
(`bringUnnamed`). A mistake at a read there is the program's, and its words say that the test is outside the function
(`advice.vl:nullNote`, `lapsedNote`).

## Interface

- Counts a call: `bumpCall` with the names of its function, `bumpThrough` and `bumpHanded` with a function type, `endHere` for
  one that is refused before it chose what it runs.
- Says what the calls through each type write: `Run.given` for what a walk is given and `Run.found` for what it finds,
  made by `throughWrites` and `withHanded`, compared by `tookTooMuch` and `usedMore`, asked by `mayReach`. `Instance.relies` and `Instance.trusts` have what a
  walk took to hold, and `restedOn` has the last word on whether it does (`Run.broke`).
  What comes into a module has one producer, `comes_in.vl:comingInto`, which reads `export_slots.vl:shownBy` as `openSlots` and
  `fillShown` do; `Run.handed` has the calls that ask. `Value.ours` is set by `ownFunctions` and `closures.vl:asOurs`, and read by `calls.vl:throughEnded`. `testsAtSome` also tells which member of a union decides a type parameter (`bind.vl:closest`). Of a literal, only members that declare all of its fields have a say, where there is one (`bind.vl:declaringAll`); `records.vl:checkFields` refuses it once the types are known, if none of these takes it (`lostAt`).
  `Run.used` has what any walk used of `Run.given`, written only where that is asked (`givenEnds`, `isDoubted`).
- Asks whether a call since a count may write a part: `callEnds`, for facts, for operands (`stillKnown`) and for loops
  (`turned`).
- Walks again what a finished walk rested on wrongly: `mend.vl:mend`, the one writer of a settled instance besides
  `reuse.vl:take`.
- Says what a call writes: `Instance.ends`, made by `endsOf` at the end of a walk and read by
  `calls.vl:run`, `solve.vl:rounds` and `reuse.vl:resultText`.
- Says what a function inside another is handed of what stands around it: `handed_facts.vl:handedFacts`, read by `calls.vl:run`,
  `closures.vl:newFunction` and `uncalled.vl:walkAlone`.
- Says what the walk of a module's shared variable begins with: `handed_facts.vl:handToCell` and `handsOver`, taken by
  `stmts.vl:cellBody` with `knowHanded` ([core-walk](walk.md)).

## Prevents by construction

- An instance that only a dropped walk of a function asked for, read by what comes after the module's walks
  (`takeWanted`, `fillShown`, the start order, the exports). What it gave a variable's type stays (see Gaps).
- A read at a type that a function stored elsewhere has made wrong: every call through a type is counted where its code
  is written, a read has a fact from `factOf`, which notes what it stands over (`use`), and what asks `callEnds` or `stands`
  for itself notes it beside the question (`stillKnown`, `restsOnWrites`, `begunAs`, `turned`, `lapsedAt`, `typedOut`, and `overAs`
  where paths meet), and a program is built only from a walk of which
  every note holds.
- A read after a test and a call, in one function, of a function value that came in by a function type written in an export of the
  module that has the call, and not as the argument of a type parameter, but for a test that stands on trust (`Fact.rests`): each call through a type notes the name whose answer `withHanded` gives, and the answer comes from the list
  that says what an importer may write.
- A read whose type rests on what a mistake or a function that the program doesn't have was taken to write, for a program
  whose walks settle within `FREE_WALKS`: a right program and a refused one give the answer of a walk by the same rule.
- A function inside another that knows less, or something else, than what stands at its call: one list says what is handed over
  (`handedFacts`) and is in the instance's key, and the walk of the function between counts the writes to all of it.

## How it is checked

`tests/vl/core/linked/nulls.vl` compiles programs that store functions in variables, fields and lists and call them
between a test and a read, or call functions inside others through others, and `uncalled.vl` there ones that store a function and never call it.

`tests/cases/narrowing/` has the ways that a function comes in and those that it doesn't (`error-call-of-a-function-out-of-a-parameter-…`,
`call-of-a-function-no-module-hands-in-…`), and `tests/vl/core/linked/reuse.vl` edits what an export takes and what an importer hands in.

## Gaps

- A function that an importer hands to an exported function, which stores it, counts as one of the program's own. So
  whether a module's read after a call through that type is right can depend on who imports the module
  ([N5.1a](../../spec/narrowing.md#n5-1a)).
- A function that calls one that came in doesn't say so to its callers, a lambda or a private helper between included:
  `const g = () => { f() }`, `g()` keeps the facts that `f()` ends.
- A call through a type that fits what an export takes ends facts where the function called is always the module's own, too:
  beside an exported `each(f: () => i32)`, `for f in kept { f() }` for a private list, `kept.a.f()` for a record in a record, `kept.f()` where
  the module also writes `kept` or names it other than for a field, as in `const { f } = kept`, or begins it with a call, a field or a choice,
  `k()` for a `const k: F | null` of the module, a `let` that nothing writes, a `const k = own` of a function that a lambda in it reads, a field of a record that the function makes or a `const` of another module, and `f()` for a parameter of a private function that only the module's own lambdas reach. Common types as `() => void` meet this most. Where the call decides what an export
  with no written result hands out, and that lets the function in, the call ends the fact. To remove this, follow which
  variables and fields a value that came in reaches.
- A parameter of an export with no written type brings in nothing, since each call knows the functions that it gives one.
  Neither does what such a function or one with type parameters hands out with no written result, as the lambda in
  `make<T>(x: T) { return { on: (f: () => void) => { f() } } }`. To remove this, walk it once with each type argument standing for any type.
- What a module imports brings in nothing either, where the module doesn't hand it out: a list, a record or a `let` of another
  module, which a third may write, a function that an imported one gives, or one that it hands to a lambda of this module, also as
  that lambda's plain parameter.
  To remove this, ask `shownBy` of each module that is imported, with the two ways turned round.
- A function type with a type parameter comes in for the exported function alone: where a private `inner<T>(h: { f: (x: T) => T })` has
  the call, the exported one that calls it keeps and hands on its facts. To remove this, note with an instance which of its
  type arguments are those of an exported caller.
- A function that is the argument of a type parameter of an export, or is in it, comes in only by the parameter's bound: `f()` for `f: F`, and
  `h.f()` for an unbounded `h: H`, keep the facts unless another export lets a function of that type in. With a bound, `T: { f: () => void }`,
  `h.f()` ends them, but for a function that the importer writes in the call, which is known by name. A method that a bound asks for,
  `x.area()` for `T: { area(): i32 }`, keeps them too. What the program hands in is asked all the same, so the importer decides. To
  remove this, count a call of a value whose written type is a type parameter under `handedName` too.
- A test that stands on trust (`r is { v: i32 }` for a parameter or a local) goes past the call of a function that came in, and the
  importer decides whether the read is right. To remove this, have a name that `withHanded` gives as writing anything end such a fact.
- A test of a field of a record that no other module can reach, as one that the function made itself, ends at the call of a function that
  came in, too, though [N5.1a](../../spec/narrowing.md#n5-1a) keeps it. To remove this, have `ahead` leave the facts of a
  variable whose record went nowhere.
- A name stands for the fields of that name in every record, and an element's for that key in every list and map.
- A function counts at a type once an instance stands there, also where the value never reaches the call.
- A program that needs a second walk of the whole is walked again in each build, from nothing.
- What the calls of `map` and `filter` and the turns of a loop leave of a list that a test looked into
  (`restsOnWrites`) rests on the whole program's stores in every walk, and is refused by name where one breaks it.
- Where each of `program.vl:FREE_WALKS` walks finds something else, a read may have the wider type for what a function
  writes that the program no longer has, and so be refused or choose another branch by its type.
- A function made only in an early round, for a type that a variable then outgrows, leaves in lists, maps and variables what it put
  there. What that is depends on whether the walk was given what the calls write, so code elsewhere that has the whole
  walked again can give such a read a wider type.
- A program whose walks each break something, `program.vl:MOST_WALKS` times, is refused where a read needs a fact past any
  call through a function type.
- A mistake in a function inside another that is stored and never called is not reported where a parameter has no written type,
  where the function around it is one that nothing calls and has a parameter with no written type,
  where it uses a variable with no written type that it assigns or that holds a list, a map, a record or a function, or where the
  mistake is in another function that it calls or is one that the core names ("not built yet").
- A function inside another that is stored or handed on, and reads a variable outside which is assigned before the test only, or whose name another variable
  that is assigned has, does not know what the test showed. Neither does one whose name is read as a value more than once,
  first above its declaration.
