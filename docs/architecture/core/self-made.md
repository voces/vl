# Functions made from what a place held (`core-self-made`)

[Architecture](../README.md) › [`core`](README.md) › `core-self-made`

**Status:** partial. Variables, and parts of new lists, maps and records are covered.

**Invariant.** A place whose functions are made from all that it had, three times one after the other, has from there on the
one type of its functions, written or else that of their calls, or is refused by name after six.

## Interface

- `self_made.vl:closedOver`: the type for a place that uses give another function. Variables ask it in `self_made.vl:rise`,
  open parts of new lists, maps and records in `opens.vl:rise`, through `Types.knownEnds`.
- `self_made.vl:noteCalled`: notes what a function with a parameter of no written type is called with. `calls.vl:run`, which
  every call of a function value comes to, calls it.
- `types.vl:isByCalls`: whether a function type comes from calls. `stands.vl:callThrough` and `isCalled`, `fits.vl:funcs`,
  `bind.vl` ask.
- `types.vl:asMet`: whether the type of functions that meet comes from calls: only where all of theirs do. `types.vl:oneFunc`
  and `joins.vl:joinGroup` ask it.
- `types.vl:oneFunc`: the one type of functions that meet, written or from calls. `values.vl:oneOf` and
  `self_made.vl:oneWritten` ask it.
- `known_funcs.vl:isPast`: whether the same code makes another function in place of this one by now.
- `values.vl:noteFrom`: says what a function or a shared variable was made from. `closures.vl:newFunction` and
  `common_records.vl:commonName` call it, the only two that make such names.

## The problem

The type of a function value names the function and what it captured. In `h = counted(h)` the new function captures the old
one, so `h` holds one more type after each round, and the next round makes one from that. The names of shared
variables grow in the same way, since a shared variable is named after the types that the function around it is called at.
Neither the number of rounds nor the length of a name tells this from a valid program: a chain of 34 states makes a name in
each round too, and ends.

## How it works

1. **Where a function comes from.** Its type has what it captured. A shared variable is known by a name alone, so the
   instance that makes one notes the types that it was called at under that name (`values.vl:noteFrom`, `Run.madeFrom`), and
   the maker of a function notes its type arguments and facts. `self_made.vl:timesMade` follows both back to what the place
   had. An argument that the function doesn't capture says nothing of it.
2. **What a place had.** Each variable and each open part keeps the types that it had and its functions (`Remade`). A new
   function counts once more than the last made of the functions that were at hand where it was made, if the value there could
   be any of several, or of a part that has no type yet. One made from a single function of the place counts as that one. So a
   chain that the program makes by itself, `b = w(a)`, `c = w(b)`, counts once however long it is and wherever it is written
   from, and a function that comes back in each round counts when it is new. Where no such type was at hand, the rounds that
   brought new ones count (`Remade.rounds`): one ends when an instance that wrote such a function is walked again.
3. **The end.** From a count of three on (`REMADE`) the place has the one written type of its functions. A function made
   from it then captures that type, so the next round finds nothing new. A call of the place goes through the written type, as
   at any place that the program writes one at.
4. **Functions with no written type** have the types of their calls (`oneCalled`). A call goes to each function that the place
   may hold, so what the program calls the place with is noted at those. One that captures nothing of its maker's argument
   may be in other places too, so only what all of them are called with counts. If that is one type, the place has the
   function type with these parameters and the result that every one of its functions gives there. A `let` of generic functions takes a value of such a type (`isCalled`), as it takes the
   functions themselves. Without calls, or with calls at several types, the place is refused after six (`MOST`).
5. **A type from calls converts nothing.** An `i32` would go into a parameter of type `f64` and calculate as one, where the
   functions themselves take it as it is. So the type says that it comes from calls (`types.vl:calledFunc`), and is another
   than the same one written by the program. A call through it with an argument of another type than the parameter is refused
   by name (`stands.vl:callThrough`), and it fits no function type with other parameters (`fits.vl:funcs`). Where a type
   parameter stands for such a parameter, the other arguments say first what it is (`bind.vl:metBySaid`).
6. **Where a written type meets it**, the written one counts, which converts as the program says: a place, the arms of an `if`
   and the fields of records that meet take it (`types.vl:oneFunc`), and so does a place whose type is written. A type
   holds in the whole program, so a written function that a branch gives to the place counts for the calls before that branch
   too.
7. **Calls after the function around the place**, as in `function stack() { let h = f; h = w(h); return h }`, are noted once
   that has given a value, and later still where a list or a record holds that value. So a place whose functions no code has
   called waits for another round of the walks, as long as the round before found types or calls that no round had
   (`Run.mayWait`). Such rounds are counted apart from the others, and are at most as many (`module.vl:beginRound`).
8. **Reuse.** A walk that is taken from the build before notes no calls. So a program where a place asks for the calls
   (`Run.byCalls`) is walked whole, and leaves nothing for the next build (`reuse.vl:tookWrongly`, `savedWalks`).

What a place had outlives a walk of its instance from the beginning (`Instance.remade`), and for an open part the instance
too (`Opens.remade`, by the name that each round of the module gives the part), where its type doesn't: such walks are what
the functions bring about, and a count that began again would never end.

**A function that captures itself in a loop**, as in `const prev = act; act = () => prev() + m()`, needs no call to grow.
From the fourth inside each other on it knows what it captures by the written type of those functions alone
(`closures.vl:newFunction`, `NAMED_NESTED`). That is a count of its own, since no place is written there. One that still
holds sixteen of its own declaration is refused (`MOST_NESTED`): a place that gets four or more in a row holds twelve
before its count is three.

**Functions of the round before.** A function captures a shared variable as a record whose type says what the variable holds.
Once a use gives the variable more, the same code makes a function with the new record, and a place that keeps both would
run the old one's code, which knows too little. So `isPast` compares the record with the last that was made under its name
(`Run.commonNow`), and the place lets the old function go.

**Functions of a value that the next round knows.** From the first store in a `let` that begins as `null` on, nothing is
known in that round of what it holds ([nulls](nulls.md)), and a function made then captured an unknown. The next round
makes it with the type, so `isPast` is true of the first one, and `values.vl:raise`, `madeAgain` and `madeInstead`
leave no type that names it. `values.vl:isForNext` tells such an unknown from that of a function which nothing calls and
which stays unknown: calls lead from the walk back to a function that is walked with everything known.

**A list, map or record that a function around this one made.** The function knows its slots at the types they have by now,
which are no open parts. What it writes there and they don't hold is noted (`Run.wants`). Where a round of the module ends
and nothing else asks for another, `export_slots.vl:takeWanted` gives it to the parts with just those functions. A part begins each
round with what it had, and may still have functions of the round before, so parts are compared without them.

**What a round begins with** (`Opens.filled`) has one writer, `opens.vl:fillAs`, and `openAt` reads it. Each walk of a maker for
a result type that a caller asks for has parts of its own. A part that has no type goes in a type there by the name that it has
in the walk which no caller asks, also where a variable has a copy of it, so a function that captured it has one name in every
walk and round. A type that the functions of the maker give a part when it has ended goes under that name (`fill`) only
where it is the same for every caller. Where the walk that made the function has a part that its caller gives a type, the function
may have it from there (`ys.push(xs[0])`), so it goes under the walk's own name, as does a type that a use in a walk gave (`hasType`).
The caller hears of a type that its walk's functions gave the result (`hearsOuts`) and asks for it in the next round. A part
without a type is never what another begins with.

A function that captured a list, map or record goes when a use has given that its type, in the walk that asks
(`known_funcs.vl:isPast`). The part begins the next round with the type then: such a function may run before its maker ends,
and the walk that finds the new function in the place runs nothing that gives the type again. So rounds go on until one ends with
what it began with (`module.vl:settleModule`), and a type that a round began with asks for no other (`values.vl:noteRises`). A
module may begin as many rounds with something new as four for each part that has a type to begin with or takes functions made
from its own, and four more. One that needs more is refused as types that don't settle.

**What one caller's lists hold.** `takeIn` notes the functions of a place that took some (`Run.mixed`). Two of one declaration
are apart where the lists, maps, records or shared variables that they captured hold different types in any way, but for a part that has no type yet
(`known_funcs.vl:areApart`). The test asks for the types alone: callers that put the same type in are no trouble. A call at a place with two such functions may take and give
only plain values, numbers, texts, booleans and null, of the same type for all (`sets.vl:isOthers`). Any other call is refused by
name: what one caller put in would reach another's slot through a new record, a list or a function that the call takes.
A place that settles on one function type by what its functions give (`Run.ends`) takes no function of the same declaration that
gives numbers of another type, or whose lists show that it may put such numbers in one (`known_funcs.vl:mayConvert`): they
would convert though the program writes that type nowhere (`stands.vl:isOthersEnd`).

**A call that asks again for what it made.** A function in the result of a maker may have captured a list of records with a
function in them. Each walk that the call asks for names the place of that function anew, so the next is asked for another
type. A call that has asked for more than forty types is refused by name once
twenty of them had another function of a declaration that one before had (`calls.vl:asksOn`). A program has only so many
declarations, so a call that goes on gets there, and one that asks once for each of many lists, each filled from the next
(`for v in c.x1 { c.x0.push(v) }`), doesn't.

**Walks that only look for a literal's type** (`Instance.near`, [handed-literals](handed-literals.md)) leave no type, no call and
no wanted function in what other walks read. They may cost a round. In them a place whose functions have no written type is
refused after six.

**An imported module** has its types before an importer calls what it hands out. So `export_slots.vl:fillShown` walks the
functions made inside others, or at type arguments, that it hands out, at the types they are written with, where it makes a
list, map or record that holds functions, or a list or map that nothing gives a type: `use: (g: (f: F) => F) => { h = g(h) }`
gives `h` the type `F` beside them. One of a third module that captured nothing and has no parameter that holds a function is
left out, so that its edits don't walk this module again.

**Open parts that meet.** Two parts of new lists that uses bring together are one from there on. `opens.vl:gives` never gives a
part a type that leads back to the part itself.

## Prevents by construction

- A walk that goes on because a place's functions are made from its own, or because a call asks its maker for what it made.
- An open part whose type holds itself.
- A call that would hand a value between the lists of two callers of a maker, where the place holds the functions of both.

## How it is checked

`tests/vl/core/linked/remade.vl` runs programs that wrap a function in a variable, list, map, record and loop.

## Gaps

- Refused by name: a function that nothing calls, where one inside it fills a list, map or record of the outer one and goes to
  a place that has functions already. `Run.wants` is taken where a round of the module ends, not in the walks of such functions
  after it (`module.vl:askStill`). A place there that takes functions made from its own may be said to hold nothing that can be
  called.
- Refused as types that don't settle, or by name: a function that captured a list, map or record with no written type, where a
  function inside the one that declares both puts it in a variable (`set = () => { f = () => xs.length }`), or where a function
  around the maker has the list and puts something in only through that function.
- Refused by name: calls of such functions of a maker (`{ xs, first: () => xs[0] }`) whose callers put different types in the list,
  unless the call takes and gives only plain values, the same type for all. That refuses a few programs that read a number of
  another type and print it as it is (`move: () => { ys.push(xs.pop()!) }` with `last: () => ys[ys.length - 1]`). A place has the
  functions of all callers, since `takeIn` finds it by the functions that it holds, and takes none where callers with more than 16
  types want theirs there (`export_slots.vl:isCrowded`). One such maker has every other place that waits for functions this way
  refused too.
- Refused by name, or with "the element type of a container that is never written", which is not true: a function of a maker that
  reads a field of a list's records (`{ xs, r: () => xs[0].v }` with `xs.push({ f, v: 7 })`, or with `xs.push({ v: 7 })` and
  `xs[0].v ~/ 2`). Where another function gives back what the maker returns (`function m2() { return mk() }`) or is generic,
  "called value is not a function", which is not true either, comes before the refusal.
- Refused by name: a function of a maker that copies from one list to another in a field that others replace, where callers put
  different numbers in the first and both have the same type of fraction in the second.
- Refused by name: a function that copies from one list of its maker to another, in a record that the maker keeps in a variable
  and gives back in its result (`const o = { n: () => { ys.push(xs[0]) } }`, `return { xs, ys, o }`), also with one caller. It
  runs where the lists have a written type, or where the result names the function itself (`n: o.n`).
- Refused by name: a call of a maker with more than 41 lists, each filled while the program goes over the next, with functions
  that one function makes (`c.x0.push(wrap({ a: 1 }))`) at another type each time. It runs where the lists have a written type.
- Slow: each call has a count of its own, so where another function makes a new record of a maker's result, a call that asks
  without end takes about nine minutes to be refused, and longer through two. Two calls of a maker whose lists get functions that
  call each other's take more than a minute. A maker with 45 lists that one function in its result captured, each filled from the
  next outside the maker, takes 45 seconds, and one with 24 lists and two callers of different types 30 seconds.
- Refused with "expected i32", which is not true: a function that copies from a list to a map of its maker
  (`put: () => { m["k"] = xs[0] }`), where a caller reads the map with a whole number as the default (`?? 0`) and the list holds
  fractions. It runs with `?? 0.0`.
- Refused by name: a function in the result of a maker that captured one of the maker's lists, whatever it does, where a caller
  puts records or lists that hold a function in that list.
- Refused by name, or with "expected nothing", which is not true: a function that captured a list of its maker and takes the place of another in a field, list
  or map of its maker (`o.f = () => xs.length`), or a maker inside another, where callers give the list several types or one gives it
  none. Refused as types that don't settle: a function that puts one list in a variable in place of another (`set: () => { m = xs }`),
  where a caller puts nothing in either, and a variable that begins with null and gets an element.
- Fractions for whole numbers: `{ xs, add: (v) => { xs.push(v) } }` that one caller uses with fractions and another with whole
  numbers. `add` has one type, so both lists are `f64[]`, and so it is with functions that give such numbers, or a record or list that holds one (`from: (r) => { xs.push(r.v) }`). A function that is handed over and called for an element
  (`on: (f) => { ys.push(f()) }`) does the same, and so do functions that give the list itself or a part of it (`all: () => xs`,
  `slice`, `values()`): in one order of the callers the numbers are fractions, in the other the second caller is refused. A
  variable of the maker that the callers put functions in (`set: (f) => { g = f }`) has the functions of all, so a call of it
  gives fractions where one of them does, as it does for `let g = () => 7` with `g = () => 1.5` after it.
- A call that a literal is tried at counts as one of the calls, also where the literal is built at another type then. The
  place is refused for calls at two types.
- A literal is not built at the type of a place that it reaches only through a place whose functions have the type of their
  calls.
- Refused by name, with the advice to write a type: functions with several written types, and functions with no written type
  that the program never calls, or calls at several types. Calls of the functions in other places count too, and so do those
  of each instance of a generic function around the place.
  Such a place that also meets a function of a written type, with calls at two types, is among them.
- Refused, with a text that shows both types alike: such a function in a value of a generic type with a name,
  `const z: Box<F> = box(h)`.
- Refused by name: such places in an imported module, whether an importer calls them or not, unless the module calls them itself or
  the functions that they hold have written types (`{ up: () => { h = w(h) }, run: (x: i32) => h(x) }`). A module has its
  types before an importer calls it, and a written parameter of the function that calls the place is not enough.
- Refused by name: such a place beside a function that the program writes types for, in one list or as two arguments of one
  type parameter (`pick(h, (x: i32) => x)`, `reduce`). Two functions that no loop made are refused in a list of records too.
- Refused by name: a function in a loop, one that wraps itself twice at a time, or one of six or more variables that take
  functions from each other in a ring and are captured, that holds sixteen of its own declaration
  before the count of its place is three.
