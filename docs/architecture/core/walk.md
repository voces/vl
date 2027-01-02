# The core's walk (`core-walk`)

[Architecture](../README.md) › [`core`](README.md) › `core-walk`

**Status:** partial. It compiles programs of numbers, booleans, strings, [lists and
records](containers.md), nominal types, vectors, declared functions, module variables and what the
host gives and takes, of any number of modules. Anything else is refused by name.

**Invariant.** Each function is checked and its code written in one walk, at the types of one call. What it learns of
another declaration comes through `answerOf` and the instance it calls, and nothing in what the walk leaves depends on
storage, on the order of functions (but see Gaps), on their number or on who asked first.

## How it works

1. `compiler/core/module.vl:walkProgram` takes the modules in order, each after those it imports. It
   walks a module's top level, every function a call asked for, and the module's functions whose types
   are all written. A function that its own module never calls and whose types are not all written is
   walked with nothing known (`UNKNOWN`) of those it leaves out.
2. A call names an **instance**: a function at the types of its parameters
   (`compiler/core/record.vl:instanceOf`). Two calls at the same types share it,
   from whichever modules they come.
3. `compiler/core/exprs.vl` and `compiler/core/stmts.vl` type each expression and write its code in
   the same step, as the IR's own statements ([`ir-unit`](../ir-unit.md)). Where the IR has a rep the
   code holds a core type, and where it has a function's number it holds the instance's key.
   `walk_state.vl` holds the state of one walk (`Walk`) and what an expression leaves (`Value`), `values.vl` the
   operands and variables made of those, and `into_places.vl` how a value gets into a place. Of the expressions,
   `equality.vl` has the operators of two values and `choices.vl` the values that are one of several.
4. `compiler/core/glance.vl` reads all the code once for what the whole file depends on, such as which types
   are compared. `compiler/core/unit.vl:buildProgram` gives each type its rep and each function its number, and
   hands every function to the IR's passes and lowering, one at a time.
   No two exports of a file have one name: `buildProgram` finds a function named as the program's memory is, which is the
   compiler's one export without `__` around its name, and `program.vl:memoryTaken` reports it.
   `compiler/core/places.vl` says which function and which statement built each run of the file's bytes, for
   the names and lines of a trap. A read of an element has a run of its own, but not where a pass wrote its loop
   out: a copy goes with its statement.

**Names.** What is wrong with a name needs no type, so it is found on each module's syntax tree
(`compiler/core/names.vl:namesOf`): a value or a type that nothing declares, a name that its scope binds twice, a read
above the declaration in its own block, and a name that belongs to the compiler. `_` is no name (S2.7): neither the
variables of a module (`module.vl:declareTop`) nor those of a walk (`values.vl:bringIn`) hold it, so two never meet
and none is found. Any read or write of it is told, and so is the first `_` of a node in `names.vl:namedBy`, which
lists what a node names other than a variable or a parameter; `program.vl:wrongText` tells those without a node, an
`extern` function and a re-export. Code that nothing calls is covered, and each mistake is told once however often its
function is walked. Reads above one declaration that hides another name are told at the first, since one renaming repairs them all. `namesOf` is the only one that reports these. The walk gives a wrong name no type and goes on, and
`compiler/core/program.vl` drops what the walk says at the same place, along with what is not built yet, which is no
fault of a program that has another. `uses` gives the declaration that each use means, by node.
`compiler/core/name_words.vl` finds the name that was probably meant, and runs only for an error.

**Results.** The result of a function with no written one is found by walking its body at the call that asks
(`compiler/core/solve.vl:settle`). Functions that call each other go in rounds: a result begins as `never` and only
rises, and the outermost of them is walked again until nothing a caller reads of any of them changes. One limit on
rounds holds for a ring and those inside it. A ring that passes it is a fault of the compiler and is reported.

What the functions of a ring write (`Instance.ends`) grows with the rounds too, and mostly tells a walk nothing. So a
walk notes each call it made of a function that still waits (`Instance.leans`), and each name whose writes
it asked after (`Instance.relied`). Where writes alone grew in a round, `spread` hands them along those calls, and the
ring is walked again only if a walk had relied on a name that a call turns out to write.

**Returns of nothing.** What a `return` without a value, or the end of the body, gives in a function with no written result is
decided once at the end of each round (`stmts.vl:givesNulls`): null if another `return` has a value, and else nothing. The
result tells the next round. Beside a value it is refused, unless the function is a lambda whose place has a function type
(`functions.vl:isWrittenPlaced`). A call of which no one knows yet what it gives says nothing, so functions that call each
other and have no `return` with a value all give nothing, whoever is asked first. A function that waits gives null for nothing
anyway, so there a value that is only null doesn't count as one.

**Results that hold themselves.** The result type of a function is the same whichever function of its ring is asked
first, and a type that closes over its own records is told by its shape. In `function chain(n) { … return { n, next:
chain(n - 1) } }` each round would wrap the result of the one before. Where a record of a round's result holds one of
its own **kind** out of the rounds before (the same field names, and the same literals in fields limited to them),
`self_held.vl:tied` makes the kind a type that holds itself. Its members are those of this round, with that type where
they held a member of an older one. Functions that go in rounds together (`solve.vl:others`) are tied together, each
with kinds of its own. The next round walks the body with the type. If all that the body gives fits, the type stands,
and is the same as a declared `type N = { n: i32, next: N | null }`. A ring whose results close so, or are refused, is
walked anew from the function that is written first (`solve.vl:goesFirst`), so what its rounds find does not depend on
who asked. Each instance is walked anew at most once, so a ring that is refused can cost its rounds twice: with many
functions, or callbacks that wrap callbacks, that is seconds.

A result with no record between it and itself (`[f(n - 1)]`) never closes (`neverCloses`). For any other the rounds have
two limits, past which the function is refused by name: how often its result may get deeper (`levelsOf`, the
number of names and tags in it), and how often the results of its ring may change (six times that). A function in
which every way out waits for what its own call gives begins once more, with a value of no type in place of that call.

**Variables that functions share.** A module's variable that a function holds or an import can name is a **cell**
(`Answer.cell`): an instance whose body is the value it begins with. Each module is walked until the types of its cells
stand (`settleModule`), and then they are closed: a later module reads them and cannot change them
([M7.1](../../spec/modules.md#m7-1)). While a `let` has no written type, a function whose types are not all written is
walked there with those left out, so that what it stores counts as well, in both arms of a test of a parameter. Without
such a `let` only the exported ones are (`module.vl:walkLoose`), and only where a list or map is still empty once the
rest of the module has settled. Functions with written types come before them, also those that an export hands out
(`export_slots.vl:fillShown`). A module of `std` is walked only as far as a program uses it, so no other function of it
counts, and one that only declares is started where code of the program uses its variables: every walk that code comes
of, those of `mend` too, ends with `module.vl:settle`, which starts such modules and makes the calls of the loop. A
top-level variable that no function holds and no import names is a local of the module's start. The walk of a cell
begins with what the tests above its declaration showed of the variables that its first value names (`Instance.shown`).
The start finds that out (`handed_facts.vl:handToCell`). Once a round changes nothing else, `handsOver` gives each cell
what is news, what uses gave the variables goes, and the module is walked again. A fact can rest on a type that a use
gives, so none is taken from a round before that. Each such step settles the cells whose facts rest on settled ones, and
`settleModule` allows as many as for the other types. A shared list that starts empty takes its type from the uses in
its own module, and one whose slots can hold records with more fields is a slot of its written type.

**A value read again.** A temp and the variable that an `if` leaves its value in are read once, and one that the
program may assign keeps its place but not its value. Code that reads an operand again, or in a loop, takes it
from `values.vl:lasting`, which holds it in a variable where it doesn't stay.

**Arguments.** A parameter with no written type takes its argument's. The body has a say only in what is new in the
call, a number, a list or a record ([T9.5b](../../spec/functions.md#t9-5b)): `Instance.uses` says what it does with each
parameter, and the call tries an `i64` where some use takes one, keeping it if nothing is wrong in the instance and in
what that calls (`calls.vl:chosen`). What a function only hands on is
[on its own page](handed-literals.md). A parameter whose type has a type parameter in it is the same:
`calls.vl:boundAt` binds the call's types anew from what the body makes of the argument, and keeps them if every other
argument still goes in.

**Type parameters.** `compiler/core/generics.vl` holds what they add. In a signature, `T` is a type of its own that
stands for nothing (`Signature.holes`). `boundBy` finds each one's type from the arguments at a call, or `atGiven`
reads it from `f<A>(…)`, and the instance is made at the types that result, so its body never meets a `T`. One that no
argument fixes, as in `make<T>(): T[]`, is open like the element of an empty list ([empty-lists](empty-lists.md)), and the
uses of the result give it a type. Where the types that the arguments give are bound and the place refuses the result at
them, a parameter that has only new values takes its type from the place (`generics.vl:atPlace`): `const f: f64[] =
one(2)` with `one<T>(x: T): T[]` binds `f64`, as long as the whole result goes there then. The invariant: a call's own
types stand wherever the place takes them, and others only where the place takes the whole signature's result at those.
The name of a number is no new value, and the name of a text is; [reached calls](reached-arguments.md) go further. The
place decides nothing where it asks for two types for one parameter, as `{ a: f64[], b: (f64 | string)[] }` does of `{
a: A[], b: (A | B)[] }`, or has a union inside where the result has none. `isBounded` asks of each type found what the
bound names ([T9.2](../../spec/functions.md#t9-2)). A field that a bound asks for may be written, so it is one that a
parameter of that type takes. A `readonly` one is found where `deliver` gives every value of the field to the asked type
as it is (`generics.vl:fieldIn`). A record written out in the call is built as the bound says where each argument can be
(`asBounds`), an empty list in it too. A record with a part that no use has told yet is asked at once. `growth.vl`
refuses types that grow without end ([T9.8](../../spec/functions.md#t9-8)): a call that is reached from itself three
times, each time at types that hold those of the time before. `grows` finds it by the chain of first callers, which ends
the walk, and `refuseGrowing` among all calls once the walk is over, so it doesn't matter which call comes first. A call
that hands on a type written out asks for the same instance from everywhere and doesn't grow.

**A `let` with neither a type nor a value** ([S2.3](../../spec/statements.md#s2-3)). Its first store declares it
(`exprs.vl:firstStore`), by the functions that `let x = v` goes through (`typeBegun`, `begins`): no path reads it
before. Where it is a shared variable of the module, the store walked first says its type for the next round, and that
round judges every other store by it. A store in a function never says it. A `null` beside another type joins what the
round knows (`addsNull`). A function made before the variable is assigned on every path can't use it
(`functions.vl:usesTyped`).

**The host.** `compiler/core/hosts.vl:declareHosts` turns each `extern` declaration into a signature, or
into a variable whose value is there from the start. Two modules that declare one name have to agree on it. `compiler/core/exports.vl:exportsOf` gives the
entry module's public functions, each as an instance at its written types, and its public numbers and
booleans; any other variable is not exported. A parameter with no written type takes the type of the
program's first call of the function, then the first typed place that the body puts it in, and else the
export is refused. An `extern` function may run every export, which the
check of [what a start reads too early](start-order.md) takes into account.

**The machine's functions.** A `__name__` that `std` calls is found by `compiler/core/machine.vl:machineCall` in the
tables of `check_intrinsics.vl`: linear memory, atomics, vectors, and the host's files, processes and streams. A lane
is a literal in the source; an offset may also be a constant's name. What a build says of its memory (`FACTS`: where
the heap begins and ends, the io window) is a read of a variable of that name in the function's code. `unit.vl` puts
the number there, so no walk rests on a build's settings.

**What is left out.** An `if` statement whose test is a constant has code for one arm. The other is walked for its
mistakes, and what it calls is checked without a place in the file (`code.vl:neverRuns`). A variable
of a module that the program sets and never reads, and that the host doesn't see, has no global
(`unit.vl:isIdle`): its value is still computed and then dropped. `unread.vl:dropUnread` drops what a
function computes and never reads, and takes out a copy of a variable, or a value made of variables and constants. Whether a variable has a
global is part of what kept code asks for (`needsOf`), since a new read elsewhere brings it back.

**The file.** `unit.vl` numbers the host's functions first, then the program's, and writes one start function that runs
each module's top level in order. `compiler/core/abi.vl:abiOf` writes how each exported value crosses
([`js-embed`](../js-embed.md)), and a program whose exports take or give strings or `u8[]`s carries the helpers that a
host makes and reads them with. The memory is there only where the code touches it.
`compiler/core/boundary.vl:boundaryOf` gives `vl build --dts` what it declares: the file's imports, exports and memory.

**Nominal types.** A value of `type N = new B` is stored as a `B`. A literal goes to an `N` as it stands, and any other
value needs a cast (`casts.vl:renamed`), which gives the same value under the other name: the slots of the type it is
cast to are given what it holds, so a write through either name is asked of both. `compiler/core/newtypes.vl:atBase`
runs an operator at the base and gives an `N` back where the result has the base's type; two nominal types don't meet in
one. `lists.vl:madeAs` opens an `N` for a literal of a list, a map or a record. Operators, getters and `flat` layouts
have [their own page](declared.md).

**What std is written with.** `floor.vl:floorCall` builds the calls of `vl:intrinsics` that work on lists, strings and
traps; `numbers.vl:numberOp` builds those on numbers from the table of `compiler/check_intrinsics.vl`. A name in neither
is undeclared. A cast that can fail (`casts.vl:checked`) tests first that its type holds the number: a float by the
type's bounds, and by cutting off its fraction unless it was just rounded; a whole number by its low bits, or for a
small integer by its least and most. What a cast names is one `Target` (`casts.vl:targetOf`), its bits and the least and
the most that it holds, which every such test, the cut of `as%` and the messages read. Where the type doesn't hold it,
one function of the file prints the cast's place, the number and why, and the program traps. The report is a call so
that a small function around a cast stays small enough to be copied into its callers. A whole number in a string is a
hole of the join around it (`strings.vl:wholeHole`), which writes its digits in place with std's own function. So is a
call of `std:fmt`'s `toString` on one (`std_calls.vl:isWholeText`), and no string is made for its digits.

**One name for several functions.** `overloads.vl:meaningsOf` lists what a name means in a module: its own functions and
those it imports, whose first parameters are of kinds that share no value ([M5.1a](../../spec/modules.md#m5-1a)). The
parser names each of several in one module `name@Self`, and `Module.shared` lists them under the plain name. An import
brings those of them that are public ([M1.1](../../spec/modules.md#m1-1)).

A method call takes the function whose `self` takes the receiver as an argument, or is of its kind, member by member
where a type parameter is in it (`overloads.vl:takersOf`, `admits`). Where several do, the one of its kind is called; with none, as for `show(self: P)` and
`show(self: R)` on a record with the fields of both, the call is refused. So is one on a union whose members, each asked
alone, find different functions (`overloads.vl:takersOf`, and `besideFound` across modules), or some of which hold the
method in a field and fit no member of `self` with it (`overloads.vl:heldPast`). A member that `self` writes out isn't
asked across modules: the function is written for it. A type parameter in `self` is what the call binds; alone it writes
no member, and where nothing binds it (T9.6), it fits none (`generics.vl:selfWith`). Next a call asks the module that
declares the receiver's named type (`overloads.vl:byTypeName`), then the methods built in for its kind, then std's
module for that kind (`overloads.vl:homeOf`). A plain call has no receiver to go by and is refused. Operators are found
the same way, and so is what meets a bound, which asks another module only where one has none, never where it has
several (`overloads.vl:Found`), and binds nothing by the bound's own parameters.

**A type's name goes with it.** The same types under other names can find other methods, so the declared names in a
call's types are part of the instance's key (`record.vl:givenKey`), at any depth, with the arguments of each (`shapes.vl:namesKey`). An argument that no member shows counts, so a recursion that grows only there is refused (T9.8). A function whose parameter has no
written type, or a type parameter, then finds what the call's own types bring
([E11.6](../../spec/expressions.md#e11-6)), whichever call comes first.

**On pages of their own:** [what a start reads too early](start-order.md), [calculations over written numbers](numbers.md),
[functions as values](functions.md), [methods that a bound asks for](lent.md) and [functions at a bound](bounds.md),
[`typeof`](typeof.md), [null and what a test shows](nulls.md), [what a call ends of that](calls.md),
[values of several types](unions.md), [`match T` and walks over fields](kinds.md),
[records that get their fields one by one](building.md), [code that does nothing](findings.md),
[results taken from another build](reuse.md) and [what the editor asks](editor.md).

**Refusals.** A fault is a question the program answers badly, at a place
(`compiler/core/asked.vl:Asked`). Questions with the same facts share a record, and each fact has a
name: a type, a count, a written name, another node. A step reports one with
`compiler/core/walk_state.vl:fault`, and `compiler/core/words.vl:words` alone makes the message. A new
question is a name in its record's `q`, and `words.vl` doesn't compile until it has a sentence for it.

**Two types without values.** `NEVER` is the type of what gives no value, a faulty expression too, and
nothing after it is reported. `UNKNOWN` is the type of a value that nothing is known of: it fits every
place, every operation on it gives another, and no fault rests on it. An instance walked with it is
there for its faults, and no program holds its code. An arm whose value is `NEVER` ends in a stop that nothing reaches
(`choices.vl:chosen`), so that the code after the choice knows that it gives no value.

**Where a mistake is reported.** Each instance keeps its own faults and calls, and
`compiler/core/place.vl:placeFaults` places them once every instance is settled:

1. A fault is the function's own where its parameters are all written, where every instance that its
   own module made has it and so does a walk at `UNKNOWN`, or where the question is about the text alone
   (`isAlways`). No call of another module decides this.
2. Any other comes from the types of a call. `climb` goes up from the instance to its callers, as long
   as the caller's own open parameters decide the type, and reports the fault at the first call that
   chose it, in whichever module. A call in `std` is not it: that goes on to the call that reached `std`.
3. `blamed` finds the argument by walking the function again with half of its open parameters at
   `UNKNOWN`. These walks have a budget, the number of instances and 64 more. Past it the call is
   reported and not the argument.
4. One argument gets one error, which counts the other lines it breaks (`merged`).

Each function that the code of an instance runs is in `Instance.calls`, also one that only the compiler calls
(`served.vl:stdFunction`), since that list alone leads to its faults. One that isn't there would be built without the
statement that is wrong, and nobody would hear of it.

A fault that finds no call is reported in the function, so a program with one is always refused. The
walks at `UNKNOWN` that placing asks for are forgotten after it, so no build takes one from another.

**What nothing reaches.** A statement after every path has left is walked for its mistakes, and its code is
dropped, in a block and at the top level alike (`stmts.vl:onPath`). A call in it asks for no instance, so its values have no type to store.

## Compiling for `-O`

`compiler/core/unit.vl:buildProgram` builds every function first, plans them together
([units](../ir-unit.md)), and only then writes code: a small record goes between functions as its
fields, so a function's code depends on all of its callers. That is why nothing is offered to a caller,
kept or taken from the build before at `-O`. A function's type comes from its planned code
(`unitSig`), never from its signature in the source. The same plan stores a list of small records with their
fields side by side ([`flat-lists`](../flat-lists.md)); the core's list operations do not change for it.
`calleesFirst` orders the file's functions, so `wasm-opt` mostly puts callees into one before copying it. Rings (handed-over functions count as called), `==` and key functions, and helpers may stand later.

A record that the host may hold is never taken apart. The host sees what the export section names, and
the plan has to know each of those functions and variables (`umExports`, `umHostGlobals`). `fileOf` writes
the section from one list, and a name in it that the plan was not told of stops the build.

A function that asks which of a few texts it was handed has a copy for each fixed text that calls hand
it, eight at most (`text_copies.vl:textCopies`). `caseOf(cp, "upperAscii")` in a loop then asks nothing. The
copies are made of the code that the walk left, so no type and no message depends on them. A parameter that
its function writes is never taken as known.

## Prevents by construction

- A variable of `std` read before its module has started, or a timer or task that nothing calls, because the code that uses
  it was walked late.
- A loop's bound read from a place that its body has given to another value.
- A body checked at one type and compiled at another.
- A call on a union that runs another function than one on its member, but where `self` writes that member out.
- A call refused for what it puts around a new value, at a place that takes the value alone, but for the cases above.
- A variable that functions share at another type than the start of its module knows where it declares it.
- A `let` whose type depends on whether its first value stands in the declaration or below it.
- A cast whose constant, whole-number, float and low-bit forms disagree on the range of its target.
- A second pass that adds conversions, or solves types again, after checking.
- Code that changes because an unrelated function was added.
- A result type that depends on which function of a ring is called first.
- A `_` that one scope or reader takes for a name and another does not.
- A module refused, or typed differently, because of one it does not import.

## How it is checked

`tests/vl/core/linked/` holds the tests that compile. `walk.vl` compiles small programs and compares their output or
their refusal, and the shape of a function's code where that is the point. `names.vl` holds the sentences for names.
`optimized.vl` compiles for `-O`. `scripts/other-builds.vl` builds every program that runs once more with `-O`, and every
fourth one a second time from the cache folder, as it is and with a line added (`--all` takes all of them), and compares
what they do. It also builds one program again and again in processes of their own, and harms the files between two builds.

## Gaps

- A shared `let` that begins as `null` and is stored a new value made of a variable that a test showed to be `null`, where
  another function stores something else in that one: after `if a != null { panic("x") }`, `let b = a`, `let c = null` and
  `c = box(b)` with `() => { b = "z" }` is refused. `let c: { v: string | null } | null = null` works.
- `stmts.vl:listLoop`, not `values.vl:lasting`, says whether the list of a `for` stays (a `const` that is no cell).
- An `if` that gives a value, a loop, `&&` and `||` keep the code that a constant test rules out. `-O` drops it.
  Where the build alone knows the constant (`FACTS`), `unit.vl:chosen` picks the arm, of a statement too.
- A record that holds functions and has more fields than its type says is refused in a variable declared with no value
  (`let g: F`, then `g = wide`), which takes only that type (`stmts.vl:declare`).
- A loop that gives a parameter's record of functions is held as what a slot gave is, so a write of another function to
  its field is refused where a wider record is in a slot of the type (`loop_values.vl:holdsMore`).
- Several `extern`s or re-exports of a module that are named `_` are all told at the first.
- A variable that only its own assignments read (`hits = hits + 1`) counts as read.
- `p({ f: 1 }, (t) => ({ q: t }))` is refused where `p` bounds the type of its first argument by `{ f: f64 }`.
- An exported function that nothing calls is refused where its body takes more than one of seven types for a parameter:
  every number type, `boolean`, `string` and `i32[]`. One that takes one of them is accepted.
- A few legal rings of functions with no written types never settle and are refused as that fault. So is a variable whose
  type a store widens, where a function that uses it is both put in a list and returned.
- Some results that have a type are refused, as if they never ended or at a field: functions that each hold the
  results of two others, a list or map that the body fills with results of several kinds, a literal in one record
  that is any string in another, leaves that move to another depth in each round, and an empty list or map in a
  first `return` beside a null link. A written result type settles each.
- Whether such a ring is accepted can depend on which of its functions is written first, where one of them fills a
  list or a map with what another gives.
- A list written out around a call that may give `null` (`kids: [f(n - 1)]`) is refused where the first `return`
  gives `null`: its elements have no type in the first round.
- New records of the same fields that a function returns meet first, and become one type whatever stands between
  them (T4.10, `stmts.vl:inOrderOfSay`). In an `if`, a `match` or a list they meet in the order written, so whether
  three of them have a type can depend on it. Three also never settle, in any order, where one lacks a field and
  holds a record with only `null` in another, and the two others have values of different kinds in both. A written
  result type settles it.
- A function in a list or map that holds the result, and that reads that list or map, is refused.
- A `let` of a module that starts empty and is filled with the function's own results has the type of the first round.
- A list that a module fills only with a parameter that has no written type, or below a test of it, is refused at that store:
  `function f(t) { if t is i32 { xs.push([t]) } }`. So is one that only a function with a bounded type parameter fills.
  Write the list's type.
- A list filled both with a value and from another list that a later function fills takes the first one's type, so the
  order of the two functions can decide whether it is accepted.
- A function with written types that an exported one without them hands out, or that a handed-out function gives in turn,
  comes after the exported ones without written types: beside `add(_t) { xs.push(1.5) }`,
  `maker(_t) { return (n: f32) => { xs.push(n) } }` makes `xs` hold an `f64`. Alone, its store is refused.
- A list that nothing fills takes its type from a comparison in an exported function without written types, or in a
  function that an export hands out. So two that compare it with lists of different types are refused, also where one of
  them is in a module that imports the list.
- While a `let` of the module has no written type, a store in a function without written types has a say in every list:
  `xs.push(1.5)` makes one that else holds an `f32` hold an `f64`. Whether a helper stands above the function that calls
  it can matter then.
- A branch that no call reaches, in a function that is called, is not walked at `UNKNOWN`.
- For a `let` with neither a type nor a value, a module's function above it, and a module's lambda, may store in it
  before the module does; a function declared between it and its first store is refused. An empty list as the first
  store of a module's shared one takes no elements, and a number that is null first doesn't become an `i64`. The
  store walked first alone types a module's: a later one of a wider number, or a use at an `f32`, is refused.
- A program's last call leaves no frame for its caller in a trap's trace.
