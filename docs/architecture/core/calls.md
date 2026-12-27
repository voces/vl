# What a call ends of what a test showed (`core-calls`)

[Architecture](../README.md) › [`core`](README.md) › `core-calls`

**Status:** implemented for calls of known functions, of host functions and through function types.

**Invariant.** A call ends what a test showed of a part only where a function that it may run writes a part of that name
([N5.1](../../spec/narrowing.md#n5-1)), and always there. Which functions a call through a function type may run is said
by the instances that the code of such a call branches to, and by nothing else.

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

**A call through a function type** (`calls.vl:throughEnded`) may run each function of the program that stands at the
type, and a walk can't know those: a later module may make one. The call is counted under a name of its own, "()" and the
type's key (`through_writes.vl:throughName`), and that name is among what its function writes, for its callers. In a first
walk such a name ends every fact but those about a variable that no call can write. A program that is right so is done.

One that is refused, where a walk lost a fact at such a call alone (`Instance.rested`), is walked again
(`program.vl:compileCore`) with what the walk before found: for each type, the names in `Instance.ends` of every instance
that stands there (`Instance.stands`), and of the types that those call through (`through_writes.vl:throughWrites`). These
are the instances that `routes.vl:arrivals` makes the branches of the call from. In that walk a call through a type ends a
fact where one of its names is a step of the fact (`nulls.vl:callEnds`), and the mistake that is left there is the
program's. A walk that keeps more facts may make other instances, so its own answer is compared with what it was told
(`covers`): the program is built from a walk that found nothing more, and else is walked once more with both.

A walk after the first takes nothing from the build before and leaves nothing for the next, which begins with the first
walk again. So the bytes and the refusals are those of a build from nothing.

**A test that looked at fields** (`u is A`, told by `k: "a"`) stands over such a call on trust in the first walks
(`Fact.rests`, `mayRest`). The instance notes the type at the read (`Instance.trusts`), and every assignment to a field
notes its name and the type of its value (`Instance.stores`). Once the program is walked, `writes.vl:brokenTrusts` finds
the reads that a store of another type in a field of that name breaks, in whatever record. The program is then walked
again with no trust (`Run.trusting`): the call ends such a fact by its names as any other.

**A call of a function that the module can't see** (`Walk.guest`, `endHere`,
[N5.1a](../../spec/narrowing.md#n5-1a)) and one of a host function that may call back count as a write of anything, in
every walk.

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
nothing assigns again, where the test looked at no field or element. A mistake at a read there is the program's, and its words say that the test is outside the function
(`advice.vl:nullNote`, `lapsedNote`).

## Interface

- Counts a call: `bumpCall` with the names of its function, `bumpThrough` with a function type, `endHere` for one that
  came in from anywhere.
- Asks whether a call since a count may write a part: `callEnds`, for facts, for operands (`stillKnown`) and for loops
  (`turned`).
- Says what a call writes: `Instance.ends`, made by `endsOf` at the end of a walk and read by
  `calls.vl:run`, `solve.vl:rounds` and `reuse.vl:resultText`.

## Prevents by construction

- A read at a type that a function stored elsewhere has made wrong: the last walk's answer holds what every instance that
  a call through the type branches to writes, or the program is walked again.
- A refusal of a read whose part no function behind the call writes.

## How it is checked

`tests/vl/core/linked/nulls.vl` compiles programs that store functions in variables, fields and lists and call them
between a test and a read.

## Gaps

- A name stands for the fields of that name in every record, and an element's for that key in every list and map.
- A function counts at a type once an instance stands there, also where the value never reaches the call.
- A program that needs a second walk is walked again in each build, from nothing.
- What the calls of `map` and `filter` and the turns of a loop leave of a list that a test looked into
  (`restsOnWrites`) rests on the whole program's stores in every walk, and is refused by name where one breaks it.
- After six walks that each find more the first one's refusal stands (`program.vl:MOST_WALKS`).
- A mistake in a function inside another that nothing calls is not reported.
