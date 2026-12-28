# What a call ends of what a test showed (`core-calls`)

[Architecture](../README.md) › [`core`](README.md) › `core-calls`

**Status:** partial. Calls of known functions, of host functions and through function types are counted; what a program
that is right in its first walk loses, and functions that an importer stores, are under Gaps.

**Invariant.** A call ends what a test showed of a part wherever a function that it may run, by the branches its code
has, writes a part of that name ([N5.1](../../spec/narrowing.md#n5-1)).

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
type's key (`through_writes.vl:throughName`), and that name is among what its function writes, for its callers. In a first
walk such a name ends every fact but those about a variable that no call can write. A program that is right so is done.

One that is refused, where some walk lost a fact at such a call alone (`Instance.rested`), is walked again
(`program.vl:compileCore`) with what the walk before found: for each type, the names in `Instance.ends` of every instance
that stands there (`Instance.stands`), and of the types that those call through (`through_writes.vl:throughWrites`). A
function that goes from one function type to another stands at the second as a call through the first, so that this
follows what `routes.vl:arrivals` makes the branches of the call from. A type that the walk before called nothing through
counts as a write of anything. In that walk a call through a type ends a
fact where one of its names is a step of the fact (`nulls.vl:callEnds`), and the mistake that is left there is the
program's. A walk that keeps more facts may make other instances, so what it found is compared with what it was told
(`covers`): the answer, right or refused, is that of a walk that found nothing more, and else the program is walked once
more. A refused second walk is also the answer where being told what it found would end the same tests (`stillEnds`).
The third walk is told what the second found, without the functions that only the first one made; each later one is told
both.

A walk after the first takes nothing from the build before and leaves nothing for the next, which begins with the first
walk again. So the bytes and the refusals are those of a build from nothing.

**A test that looked at fields** (`u is A`, told by `k: "a"`) stands over such a call on trust in the first walks
(`Fact.rests`, `mayRest`). The instance notes the type at the read (`Instance.trusts`), and every assignment to a field
notes its name and the type of its value (`Instance.stores`). Once the program is walked, `writes.vl:brokenTrusts` finds
the reads that a store of another type in a field of that name breaks, in whatever record. The program is then walked
again with no trust (`Run.trusting`): the call ends such a fact by its names as any other.

**A call of a function that the module can't see** (`Walk.guest`, `endHere`,
[N5.1a](../../spec/narrowing.md#n5-1a)) and one of a host function that may call back count as a write of anything, in
every walk. The first is a call of a parameter of an exported function (`calls.vl:isHanded`).

## Functions made under a test

A function value takes along what is known of each variable that it captures (`handedKnown`), since none of them
is written once it is made. The one object that every read of a local function's name gives holds them as they are
declared. What a test found inside a list or a record is not kept in the value: a function that
is handed on reads that variable at its declared type.

A function called by its name has a variable around it at its declared type, with what a test showed of the whole value as a fact that
ends as a parameter's does (`functions.vl:bringAround`, `cameKnown`).
A function inside another that is called by its name begins with what stands at the call
([N5.3](../../spec/narrowing.md#n5-3)). `handed_facts.vl:handedFacts` lists the facts of each part of a variable that it
reads around it, and of each variable of its module that it names. They are part of the instance's key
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
A fact names its variable by the place in `Answer.around` (`Shown.place`): two variables may share a name. A mistake at a read there is the program's, and its words say that the test is outside the function
(`advice.vl:nullNote`, `lapsedNote`).

## Interface

- Counts a call: `bumpCall` with the names of its function, `bumpThrough` with a function type, `endHere` for one that
  came in from anywhere.
- Says what the calls through each type write: `Run.through` for what a walk is given and `Run.found` for what it finds,
  made by `throughWrites`, compared by `covers`, asked by `mayReach`. `Instance.rested` asks for another walk.
- Asks whether a call since a count may write a part: `callEnds`, for facts, for operands (`stillKnown`) and for loops
  (`turned`).
- Says what a call writes: `Instance.ends`, made by `endsOf` at the end of a walk and read by
  `calls.vl:run`, `solve.vl:rounds` and `reuse.vl:resultText`.
- Says what a function inside another is handed of what stands around it: `handed_facts.vl:handedFacts`, read by `calls.vl:run`,
  `closures.vl:newFunction` and `uncalled.vl:walkAlone`.

## Prevents by construction

- A read at a type that a function stored elsewhere has made wrong: every call through a type is counted where its code
  is written, and a program is built only from a walk that was given all that the functions behind its calls write.

## How it is checked

`tests/vl/core/linked/nulls.vl` compiles programs that store functions in variables, fields and lists and call them
between a test and a read.

## Gaps

- A program that is right in its first walk keeps the types of that walk, where a read after a call through a function type
  has the declared type of its part. Another function, or a mistake elsewhere, can ask for a second walk, in which that
  read has the tested type. So what takes its type from the read (`const t = p.v`, the arm of a `match T`, a list made
  of it) can have another type, two functions that are each right can be refused in one program, and a mistake can
  bring others with it.
- One broken trust ends all trust: a test that looked at fields then ends at each call that writes such a name, also where
  what is written fits.
- A function that an importer hands to an exported function, which stores it, counts as one of the program's own. So
  whether a module's read after a call through that type is right can depend on who imports the module
  ([N5.1a](../../spec/narrowing.md#n5-1a)).
- A name stands for the fields of that name in every record, and an element's for that key in every list and map.
- A function counts at a type once an instance stands there, also where the value never reaches the call.
- A program that needs a second walk is walked again in each build, from nothing.
- What the calls of `map` and `filter` and the turns of a loop leave of a list that a test looked into
  (`restsOnWrites`) rests on the whole program's stores in every walk, and is refused by name where one breaks it.
- After six walks that each find more the first one's refusal stands (`program.vl:MOST_WALKS`).
- A mistake in a function inside another that nothing calls is not reported.
- A function inside another that reads a variable outside which is assigned before the test only, or whose name another variable
  that is assigned has, does not know what the test showed. Neither does one whose name is read as a value above its declaration.
- A function inside another that calls or reads a function beside it stops the compiler, where that one uses a constant of
  the module that a test around both looked at.
