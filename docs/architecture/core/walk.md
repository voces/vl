# The core's walk (`core-walk`)

[Architecture](../README.md) › [`core`](README.md) › `core-walk`

**Status:** partial. It compiles programs of numbers, booleans, strings, [lists and
records](containers.md), nominal types, vectors, declared functions, module variables and what the
host gives and takes, of any number of modules, when `VL_CORE=new` asks for it. Anything else is refused by name.

**Invariant.** Each function is checked and its code written in one walk, at the types of one call. What it learns of
another declaration comes through `answerOf` and the instance it calls, and nothing in what the walk leaves depends on
storage, on the order of functions (but see Gaps), on their number or on who asked first. A build that takes from
another gives the bytes of a build from nothing, and its refusals in the same order.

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
4. `compiler/core/glance.vl` reads all the code once for what the whole file depends on, such as which types
   are compared. `compiler/core/unit.vl:buildProgram` gives each type its rep and each function its number, and
   hands every function to today's passes and lowering, one at a time.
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
function is walked. `namesOf` is the only one that reports these. The walk gives a wrong name no type and goes on, and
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
([M7.1](../../spec/modules.md#m7-1)). A function whose types are not all written is walked there with those left out,
so that what it stores whatever it is called with counts as well. A module of `std` is walked only as far as a program
uses it, so no other function of it counts. A top-level variable that no function holds and no import names is a local
of the module's start. A shared list that starts empty takes its type from the uses in its own module, and one whose
slots can hold records with more fields is a slot of its written type.

**A value read again.** A temp and the variable that an `if` leaves its value in are read once, and one that the
program may assign keeps its place but not its value. Code that reads an operand again, or in a loop, takes it
from `values.vl:lasting`, which holds it in a variable where it doesn't stay.

**Order of the start.** `Instance.events` lists what a body declares, reads, writes and calls, in order. Whether a call
comes too early, and which declaration moves up for it, is [a question of its own](start-order.md).

**Numbers.** A calculation over numbers written in the source has no type until its place asks for one. `consts.vl` keeps
it as a tree. `opTree` works out each combination of its choices; past 256 the program computes it (`computedTree`), or it is
refused where the place may not hold it. A shift by an unknown count beside a decimal is no constant: it takes the count
modulo the size of its place or cast ([E6.2](../../spec/expressions.md#e6-2)), so `(1 << k) as% i32` is 256 for a `k` of 40.
A `let` that begins as one takes an `i64` where a later use needs it.

**Arguments.** A parameter with no written type takes its argument's. The body has a say only in what is new in the
call, a number, a list or a record ([T9.5b](../../spec/functions.md#t9-5b)): `Instance.uses` says what it does with each
parameter, and the call tries an `i64` where some use takes one, keeping it if nothing is wrong in the instance and in
what that calls (`calls.vl:chosen`). Where a function only hands a parameter on as it came in (`Called.hands`), the
first place of the functions that it hands it to counts, in the order of its calls (`calls.vl:firstPlace`). That is
looked up only for a call that is wrong otherwise, and never in the walks that the answer goes into, or it would rest on
itself and on where a ring of calls was entered. A parameter whose type has a type parameter in it is the same:
`calls.vl:boundAt` binds the call's types anew from what the body makes of the argument, and keeps them if every other
argument still goes in.

The search goes through **near** instances (`Instance.near`): the same functions walked with calls that look no further
than the function called, and that ask for near ones only (`Instances.near`). They stand in a list of their own, which
only that search reads: what goes through the program's instances never meets one, and no record keeps one.
`values.vl:askAmong` is the one switch between the two, and drops the answers about types that rest on either. A near
walk leaves no type in what other walks read: a variable that functions share, or an open part of another instance
(`values.vl:mayTell`, `opens.vl:mayTell`). The names of shared variables, of functions inside others and of open parts
tell of the walk that made them, so `chosen` takes only types without such names out of the search, but for those that
the call's own arguments have (`opens.vl:isPlainBeside`). `Instance.bent` marks a function in which a call took such a
type. Where nothing that a call reaches is bent, near walks would say what these say, so none are made.

**Type parameters.** `compiler/core/generics.vl` holds what they add. In a signature, `T` is a type of its own that
stands for nothing (`Signature.holes`). `boundBy` finds each one's type from the arguments at a call, or `writtenArgs`
reads it from `f<A>(…)`, and the instance is made at the types that result, so its body never meets a `T`. One that no
argument fixes, as in `make<T>(): T[]`, is open like the element of an empty list ([containers](containers.md)), and the
uses of the result give it a type. Where the types that the arguments give are bound and the place refuses the result at
them, a parameter that has only new values takes its type from the place (`generics.vl:atPlace`): `const f: f64[] =
one(2)` with `one<T>(x: T): T[]` binds `f64`, as long as the whole result goes there then. The invariant: a call's own
types stand wherever the place takes them, and others only where the place takes the whole signature's result at those.
The name of a number is no new value, and the name of a text is. The place decides nothing where it asks for two types
for one parameter, as `{ a: f64[], b: (f64 | string)[] }` does of `{ a: A[], b: (A | B)[] }`, or has a union inside
where the result has none. `isBounded` asks of each type found what the bound names
([T9.2](../../spec/functions.md#t9-2)). A field that a bound asks for may be written, so it is one that a parameter of
that type takes. A `readonly` one is found where `deliver` gives every value of the field to the asked type as it is
(`generics.vl:fieldIn`). A record written out in the call is built as the bound says where each argument can be
(`asBounds`), an empty list in it too. A record with a part that no use has told yet is asked at once. `growth.vl`
refuses types that grow without end ([T9.8](../../spec/functions.md#t9-8)): a call that is reached from itself three times, each time at types that hold
those of the time before. `grows` finds it by the chain of first callers, which ends the walk, and `refuseGrowing` among
all calls once the walk is over, so it doesn't matter which call comes first. A call that hands on a type written out
asks for the same instance from everywhere and doesn't grow.

**Methods that a bound asks for** come from the caller. How the body finds them is on [their own page](lent.md), and what a function at a bound does on [another](bounds.md).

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
[order of the start](start-order.md) takes into account.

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

**Nominal types.** A value of `type N = new B` is stored as a `B`. A literal goes to an `N` as it
stands, and any other value needs a cast (`casts.vl:renamed`), which gives the same value under the other name: the
slots of the type it is cast to are given what it holds, so a write through either name is asked of both.
`compiler/core/newtypes.vl:atBase` runs an operator at the base and gives an
`N` back where the result has the base's type; two nominal types don't meet in one. `lists.vl:madeAs`
opens an `N` for a literal of a list, a map or a record.
Operators, getters and `flat` layouts have [their own page](declared.md).

**What std is written with.** `floor.vl:floorCall` builds the calls of `vl:intrinsics` that work on lists,
strings and traps; `numbers.vl:numberOp` builds those on numbers from today's table of them. A name in
neither is undeclared. A cast that can fail (`casts.vl:checked`) tests first that its type holds the
number: a float by the type's bounds, and by cutting off its fraction unless it was just rounded; a
whole number by its low bits. Where the type doesn't hold it, one function of the file prints the
cast's place, the number and why, and the program traps. The report is a call so that a small
function around a cast stays small enough to be copied into its callers. A whole number in a string is a hole of the join around it
(`strings.vl:wholeHole`), which writes its digits in place with std's own function. So is a call of `std:fmt`'s
`toString` on one (`std_calls.vl:isWholeText`), and no string is made for its digits.

**One name for several functions.** `overloads.vl:meaningsOf` lists what a name means in a module: its
own functions and those it imports, whose first parameters are of kinds that share no value
([M5.1a](../../spec/modules.md#m5-1a)). The parser names each of several in one module `name@Self`, and
`Module.shared` lists them under the plain name. An import brings those of them that are public
([M1.1](../../spec/modules.md#m1-1)).

A method call takes the function whose `self` takes the receiver as an argument, or is of its kind
(`overloads.vl:takersOf`). Where several do, the one of its kind is called; with none, as for
`show(self: P)` and `show(self: R)` on a record with the fields of both, the call is refused. Next it asks
the module that declares the receiver's named type (`overloads.vl:byTypeName`), then the methods built in
for its kind, then std's module for that kind (`overloads.vl:homeOf`). A plain call has no
receiver to go by and is refused.

**A type's name goes with it.** The same types under other names can find other methods, so the declared
names in a call's types are part of the instance's key (`record.vl:givenKey`), at any depth. A function whose
parameter has no written type, or a type parameter, then finds what the call's own types bring
([E11.6](../../spec/expressions.md#e11-6)), whichever call comes first.

**Functions as values.** Lambdas, functions inside others and function types are on
[their own page](functions.md).

**`typeof`.** Whose type it gives, and the rings that it can close, are on [their own page](typeof.md).

**Null.** A value that may be null, and what a test of a variable shows, are on [their own page](nulls.md). What a
call ends of that is on [another](calls.md).
A value of several types, `is` and `match` are on [another](unions.md), `match T` and walks over the fields
of a type on [a third](kinds.md), and records that get their fields one by one on [a fourth](building.md).

**Findings.** Code that does nothing, as a test that is always true, is on [its own page](findings.md).

**Refusals.** A fault is a question the program answers badly, at a place
(`compiler/core/asked.vl:Asked`). Questions with the same facts share a record, and each fact has a
name: a type, a count, a written name, another node. A step reports one with
`compiler/core/values.vl:fault`, and `compiler/core/words.vl:words` alone makes the message. A new
question is a name in its record's `q`, and `words.vl` doesn't compile until it has a sentence for it.

**Two types without values.** `NEVER` is the type of what gives no value, a faulty expression too, and
nothing after it is reported. `UNKNOWN` is the type of a value that nothing is known of: it fits every
place, every operation on it gives another, and no fault rests on it. An instance walked with it is
there for its faults, and no program holds its code.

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

A fault that finds no call is reported in the function, so a program with one is always refused. The
walks at `UNKNOWN` that placing asks for are forgotten after it, so no build takes one from another.

**What nothing reaches.** A statement after every path has left is walked for its mistakes, and its code is
dropped (`stmts.vl:stmts`). A call in it asks for no instance, so its values have no type to store.

## Taking results from another build

[Its own page](reuse.md): which modules and functions a build takes from the one before, what it asks first, and
what the cache folder keeps.

## Compiling for `-O`

`compiler/core/unit.vl:buildProgram` builds every function first, plans them together
([units](../ir-unit.md)), and only then writes code: a small record goes between functions as its
fields, so a function's code depends on all of its callers. That is why nothing is offered to a caller,
kept or taken from the build before at `-O`. A function's type comes from its planned code
(`unitSig`), never from its signature in the source. The same plan stores a list of small records with their
fields side by side ([`flat-lists`](../flat-lists.md)); the core's list operations do not change for it.

A record that the host may hold is never taken apart. The host sees what the export section names, and
the plan has to know each of those functions and variables (`umExports`, `umHostGlobals`). `fileOf` writes
the section from one list, and a name in it that the plan was not told of stops the build.

A function that asks which of a few texts it was handed has a copy for each fixed text that calls hand
it, eight at most (`text_copies.vl:textCopies`). `caseOf(cp, "upperAscii")` in a loop then asks nothing. The
copies are made of the code that the walk left, so no type and no message depends on them. A parameter that
its function writes is never taken as known.

## What a function's code holds of other declarations

A caller that keeps a function's code has to walk it again when one of these changes, a signature or
not:

| Fact | Where it shows |
|---|---|
| a parameter's name, place, written type and default | which value goes where, and how it is converted |
| its type parameters and their bounds | which instance is called, and whether it may be |
| a constant's value and type | written into the code |
| what the callee gives, `never` too | the type of the call, and whether what follows it is code at all |
| how the callee uses a parameter (`Instance.uses`) | the type of a number written in the call |
| whether anything is wrong in the instance and in all that it calls | whether that number may be an `i64` |
| whether a number inside gave the callee's result its type (`Instance.wide`) | whether a use may keep it an `i32` |

## What the editor asks

[Its own page](editor.md): a name's type and declaration, and what can stand at a place, come from walking the
function around it once more.

## Prevents by construction

- A loop's bound read from a place that its body has given to another value.
- A body checked at one type and compiled at another.
- A call refused for what it puts around a new value, at a place that takes the value alone, but for the cases above.
- A `let` whose type depends on whether its first value stands in the declaration or below it.
- A calculation with choices of literals that wraps because it had a type before its place asked for one.
- A second pass that adds conversions, or solves types again, after checking.
- Code that changes because an unrelated function was added.
- A result type that depends on which function of a ring is called first.
- A literal handed on at a type that depends on which call, module or build reached the function first, but for what
  Gaps says of variables that functions share and of calls through a function type.
- A `_` that one scope or reader takes for a name and another does not.
- A module refused, or typed differently, because of one it does not import.

## How it is checked

`tests/vl/core/linked/` holds the tests that compile. `walk.vl` compiles small programs and compares their output or
their refusal, and the shape of a function's code where that is the point. `names.vl` holds the sentences for names.
`reuse.vl` edits programs and compares each build that takes from the one before with a build from nothing: the bytes,
the refusals and which modules were walked. `kept.vl` does the same for the functions that were generated.
`optimized.vl` compiles for `-O`, and `scripts/both-cores.vl -- --opt` runs every program that is right once more,
built with `-O`. `-- --records`, a part of `--check`, builds one program again and again in processes of their own,
and harms the files between two builds. `--check` also builds every fourth program that is right a second time from
the cache folder and compares that with a build from nothing; `--again` takes all of them.

## Gaps

- `stmts.vl:listLoop`, not `values.vl:lasting`, says whether the list of a `for` stays (a `const` that is no cell).
- A calculation with a choice whose other branch leaves (`{ return }`) has the choice's own type and may wrap.
- A long calculation (`computedTree`) is refused where an estimate of its result says too much for its type.
- An `if` that gives a value, a loop, `&&` and `||` keep the code that a constant test rules out. `-O` drops it.
  Where the build alone knows the constant (`FACTS`), `unit.vl:chosen` picks the arm, of a statement too.
- A call tries its literals at other types (`calls.vl:nearest`), and what a try that it drops stores in a variable
  that functions share gives that variable a type. A store of another type is then refused. What it calls through a
  function type counts in the order of the start.
- A parameter that a function inside another captures before it is handed on to its place has the captured value's type
  as its first place, so `ap(() => { print(v[0]) })` before `deep(v)` refuses a literal that `deep` takes.
- A literal that is handed on is not built at a type that needs the name of a function made inside another, or of one
  that shares a variable, where the literal's own type does not have it. A direct call builds it.
- A literal whose empty list has its function type only from a test can give a module that does not validate, called
  directly or handed on.
- A place whose own type comes from another literal that is handed on (`[mid(5)]`) counts at the type that this one has
  by itself.
- A long chain or ring of functions that hand a literal on takes more than linear time.
- Several `extern`s or re-exports of a module that are named `_` are all told at the first.
- A variable that only its own assignments read (`hits = hits + 1`) counts as read.
- `p({ f: 1 }, (t) => ({ q: t }))` is refused where `p` bounds the type of its first argument by `{ f: f64 }`.
- A type that bounds another (`T: { … }`) has no names checked in the body of a bound's alias.
- An exported function that nothing calls is refused where its body takes more than one of seven types for a parameter:
  every number type, `boolean`, `string` and `i32[]`. One that takes one of them is accepted.
- A few legal rings of functions with no written types never settle and are refused as that fault. So is a variable whose
  type a store widens, where a function that uses it is both put in a list and returned.
- A list or a map that starts empty and is a part of a result that holds itself has its type from the function's own
  body: what a caller puts in it later adds no type.
- Some results that have a type are refused, as if they never ended or at a field: a field that takes a number of
  another type in each function of a ring, functions that each hold the results of two others, a list or map that the
  body fills with results of several kinds, a literal in one record that is any string in another, leaves that move to
  another depth in each round, and an empty list or map in a first `return` beside a null link. A written result type
  settles each.
- Whether such a ring is accepted can depend on which of its functions is written first, where one of them fills a
  list or a map with what another gives.
- A list written out around a call that may give `null` (`kids: [f(n - 1)]`) is refused where the first `return` gives
  `null`: its elements have no type in the first round. A list that `push` fills is accepted.
- New records of the same fields that a function returns meet first, and become one type whatever stands between them
  (T4.10, `stmts.vl:inOrderOfSay`). In an `if`, a `match` or a list they meet in the order written, so whether three of
  them have a type can depend on it. One field that is an empty list in one and a record in the other is refused beside
  a third record. Three also never settle, in any order, where one lacks a field and holds a record with only `null` in
  another, and the two others have values of different kinds in both. A written result type settles it.
- A function in a list or map that holds the result, and that reads that list or map, is refused.
- A `let` of a module that starts empty and is filled with the function's own results has the type of the first round.
- A branch that no call reaches, in a function that is called, is not walked at `UNKNOWN`.
- A `let` with neither a type nor a value is not built where a function declared inside another uses it, or a lambda
  there that may run before one of its stores. A module's function above it, and a module's lambda, may store in it
  before the module does; a function declared between it and its first store is refused. An empty list as the first
  store of a module's shared one takes no elements, and a number that is null first doesn't become an `i64`. The store
  walked first alone types a module's: a later one of a wider number, or a use at an `f32`, is refused.
- `std:test` and other modules whose functions have type parameters are refused with them.
- A program's last call leaves no frame for its caller in a trap's trace.
- `saidAt` knows nothing of the name after `typeof` and of a built-in function such as `print`.
- In a statement that is being typed, a list that starts empty has the type its own text gives it: uses
  in other functions don't count until the next check.
- A type that a read takes out of a record or a list is shown by its fields, not by the name it was given.
- A top level is walked as one function, so the first question there costs as much as all of its code.
