# The core's walk (`core-walk`)

[Architecture](../README.md) › [`core`](README.md) › `core-walk`

**Status:** partial. It compiles programs of numbers, booleans, strings, [lists and
records](containers.md), nominal types, vectors, declared functions, module variables and what the
host gives and takes, of any number of modules, when `VL_CORE=new` asks for it. Anything else is refused by name.

**Invariant.** Each function is checked and its code written in one walk, at the types of one call.
What it learns of another declaration comes through `answerOf` and the instance it calls, and
nothing in what the walk leaves depends on storage, on the order of functions, on their number or on
who asked first. A build that takes from another gives the bytes of a build from nothing, and its
refusals in the same order.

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
4. `compiler/core/unit.vl:buildProgram` gives each type its rep and each function its number, and
   hands every function to today's passes and lowering.
   `compiler/core/places.vl` says which function and which statement built each run of the file's bytes, for
   the names and lines of a trap.

**Names.** What is wrong with a name needs no type, so it is found on each module's syntax tree
(`compiler/core/names.vl:namesOf`): a value or a type that nothing declares, a name that its scope
binds twice, a read above the declaration in its own block, and a name that belongs to the compiler.
Code that nothing calls is covered, and each mistake is told once however often its function is
walked. `namesOf` is the only one that reports these. The walk gives a wrong name no type and goes
on, and `compiler/core/program.vl` drops what the walk says at the same place, along with what is
not built yet, which is no fault of a program that has another. `uses` gives the declaration that
each use means, by node. `compiler/core/name_words.vl` finds the name that was probably meant, and
runs only for an error.

**Results.** The result of a function with no written one is found by walking its body at the call
that asks (`compiler/core/solve.vl:settle`). Functions that call each other go in rounds: a result
begins as `never` and only rises, and the outermost of them is walked again until nothing a caller
reads of any of them changes. One limit on rounds holds for a ring and those inside it. A ring that
passes it is a fault of the compiler and is reported.

**Variables that functions share.** A module's variable that a function holds or an import can name
is a **cell** (`Answer.cell`): an instance whose body is the value it begins with. Each module is
walked until the types of its cells stand (`settleModule`), and then they are closed: a later module
reads them and cannot change them ([M7.1](../../spec/modules.md#m7-1)). A function whose types are not
all written is walked there with those left out, so that what it stores whatever it is called with
counts as well. A module of `std` is walked only as far as a program uses it, so no other function
of it counts. A top-level variable that no
function holds and no import names is a local of the module's start. A shared list that starts empty
takes its type from the uses in its own module, and one whose slots can hold records with more fields
is a slot of its written type.

**Order of the start.** `Instance.events` lists what a body declares, reads, writes and calls, in
order. Whether a call comes too early, and which declaration moves up for it, is [a question of its
own](start-order.md).

**Numbers.** A number written in the source has no type until it is used. `compiler/core/consts.vl`
keeps an expression over such numbers as a tree and computes it at the type its use asks for. A
`let` that begins as one takes an `i64` where a later use needs it, and its function is walked again
with that type (`Instance.raised`).

**Arguments.** A parameter with no written type takes its argument's. The body has a say only in a
number written in the call ([T9.5](../../spec/functions.md#t9-5)): `Instance.uses` says what it does
with each parameter, and the call tries an `i64` where some use takes one, keeping it if nothing is
wrong in the instance and in what that calls.

**Type parameters.** `compiler/core/generics.vl` holds what they add. In a signature, `T` is a type of its
own that stands for nothing (`Signature.holes`). `boundBy` finds each one's type from the arguments at a
call, or `writtenArgs` reads it from `f<A>(…)`, and the instance is made at the types that result, so its
body never meets a `T`. One that no argument fixes, as in `make<T>(): T[]`, is open like the element of an
empty list ([containers](containers.md)), and the uses of the result give it a type. `isBounded` asks
of each type found what the bound names ([T9.2](../../spec/functions.md#t9-2)). `growth.vl` refuses types
that grow without end ([T9.8](../../spec/functions.md#t9-8)): a call that is reached from itself three times, each
time at types that hold those of the time before. `grows` finds it by the chain of first callers, which ends the
walk, and `refuseGrowing` among all calls once the walk is over, so it doesn't matter which call comes first. A
call that hands on a type written out asks for the same instance from everywhere and doesn't grow.

**The host.** `compiler/core/hosts.vl:declareHosts` turns each `extern` declaration into a signature, or
into a variable whose value is there from the start. Two modules that declare one name have to agree on it. `compiler/core/exports.vl:exportsOf` gives the
entry module's public functions, each as an instance at its written types, and its public numbers and
booleans; any other variable is not exported. A parameter with no written type takes the type of the
program's first call of the function, then the first typed place that the body puts it in, and else the
export is refused. An `extern` function may run every export, which the
[order of the start](start-order.md) takes into account.

**The machine's functions.** A `__name__` that `std` calls is found by
`compiler/core/machine.vl:machineCall` in the tables of `check_intrinsics.vl`: linear memory, atomics,
vectors, and the host's files, processes and streams. A lane is a literal in the source; an offset may also be
a constant's name. What a build says of its memory (`FACTS`: where the heap begins and ends,
the io window) is a read of a variable of that name in the function's code. `unit.vl` puts the number there,
so no walk rests on a build's settings.

**The file.** `unit.vl` numbers the host's functions first, then the program's, and writes one start
function that runs each module's top level in order. `compiler/core/abi.vl:abiOf` writes how each
exported value crosses ([`js-embed`](../js-embed.md)), and a program whose exports take or give strings
or `u8[]`s carries the helpers that a host makes and reads them with. The memory is there only where
the code touches it. `compiler/core/boundary.vl:boundaryOf` gives
`vl build --dts` what it declares: the file's imports, exports and memory.

**Nominal types.** A value of `type N = new B` is stored as a `B`. A literal goes to an `N` as it
stands, and any other value needs a cast. `compiler/core/newtypes.vl:atBase` runs an operator at the base and gives an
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
(`strings.vl:wholeHole`), which writes its digits in place with std's own function.

**One name for several functions.** `overloads.vl:meaningsOf` lists what a name means in a module: its
own functions and those it imports, whose first parameters are of kinds that share no value
([M5.1](../../spec/modules.md#m5-1)). The parser names each of several in one module `name@Self`, and
`Module.shared` lists them under the plain name. A name with both public and private ones is not
built. A method call takes the one whose `self` takes the receiver. Next it asks the module that declares the receiver's named type (`overloads.vl:byTypeName`), then the
methods built in for its kind, then std's module for that kind (`overloads.vl:homeOf`). A plain call has no
receiver to go by and is refused.

**A type's name goes with it.** The same types under other names can find other methods, so the declared
names in a call's types are part of the instance's key (`record.vl:givenKey`), at any depth. A function whose
parameter has no written type, or a type parameter, then finds what the call's own types bring
([E11.6](../../spec/expressions.md#e11-6)), whichever call comes first.

**Functions as values.** Lambdas, functions inside others and function types are on
[their own page](functions.md).

**Null.** A value that may be null, and what a test of a variable shows, are on [their own page](nulls.md).
A value of several types, `is` and `match` are on [another](unions.md), and so are
[records that get their fields one by one](building.md).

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

## Taking a module from the build before

`compiler/core/reuse.vl` fills an instance or a module from the build before, instead of walking it,
when two things hold:

1. Its **face** is the same: its syntax tree, its imports and exports, and the types it imports.
2. Every question it asked of another declaration has the answer it had.

`record.vl:noteAsk` logs each question on the instance that asks, before the answer is known, so an
"absent" is a question like any other. `savedWalks` writes the answers as text once a build is done.
Text is compared, never a type's number, and a declared type is told by its module and a digest of its
declaration and of the types that it reaches (`identity.vl`).

| Question | Its answer |
|---|---|
| `name`, `public` | what a name of a module is: its kind, signature, defaults and constant value |
| `call` | what an instance gives. Where that is written, `name` has it already |
| `uses` | how an instance uses its parameters, asked for a number written in the call |
| `right` | whether anything is wrong in an instance and in what it calls. It is asked again of each instance of another module that the answer rests on |
| `cell` | the type of a module's variable |
| `code` | nothing that a walk rests on: it is asked while code is written |

A module's own instances stand or fall together, since its variables' types rest on all of them, and so do the
instances of modules below that only its file can hold (its guests, below).
Such a module is asked nothing of itself, only what it asked of others, and that includes what its
functions asked in rounds that were thrown away (`keepAsks`): those gave its variables their types. An
instance made later, for another module's call, stands on its own, with the functions of its module
that it forms a ring with, if the ring is entered where it was: what its functions give can rest on
which of them was asked for first (`Instance.ring`). An instance is asked for in the build before
once, before its first round. No record rests on an importer, and a module's holds only the instances it has
whatever program it is in (`Module.own`), not those that the host's exports asked for: a fact that depends on one, such as
whether a function is called at all, is found for the whole program on each build. An
argument's open parts are named by their places (`opens.vl:anyOpen`), and an open part of an instance by
the instance and the node, so the next build finds the same names. The answer to `call` says what the
instance did with them (`opens.vl:openText`).

**A new kind of question needs a kind of its own in `About`, a `noteAsk` before the answer, and a line
in `answerNow`.** A walk that reads another declaration without one gives a stale build.

## What the cache folder keeps

Every `vl check` and `vl build` takes from the last build of each module and leaves what the next may
take, both as bytes. A build that takes nothing decodes nothing, and one in the same process goes
through the same bytes (`record.vl:Saved`).

| File of a module | What it holds | What its name follows from |
|---|---|---|
| walks (`saved.vl`) | the instances of the module and its guests: what each gives, asks, does and writes, and its body | the compiler, the module's path and its text. The module's face has its name as this build spells it, which messages and code repeat |
| code (`kept.vl:savedUnits`) | the code of the module's functions, each under its key | the compiler and the path, so that an edit finds the code of the functions it left alone |

- **Nothing in a file counts what one process has met.** A type is written by its shape and its
  declaration, a node or a token by its place in its module, a text once and then by its place
  (`bytes_io.vl`). Two builds of one program write the same bytes.
- **What can't be said is not saved.** A kind of statement, fact or place that the writer doesn't list sets
  `Out.why`, and the module has no file. **A new number in a statement that stands for a type, as in
  `ref.test`, needs an arm of its own in `saved_code.vl`**: it would be written as a number.
- **What a module's walk made stands or falls together** (`reuse.vl:groupOf`): its own instances, those of the
  functions inside others among them, and its **guests**. A guest is an instance of a module below that was made
  while the module was walked and that no file of its own module can hold: it can come back to the module
  through another (`reuse.vl:comingBack`), however many calls are between, or it knows a function inside another.
  What such a ring gives can rest on where it was entered, so the module that entered it has it in its file,
  beside a digest of the face of each module below that the guests are of (`Module.below`).
  An instance that calls a function of a module below as one of a written type (`stands.vl`) is a guest of each
  module that hands the function to such a place, whichever made it.
- **An instance that is saved alone knows no function inside another and doesn't come back** (`isTellable`). Nor is
  anything taken that rests on what is still being walked, and what is taken asks its questions in the order
  that a walk comes to them (`stillSays`).
- **How a function inside another was made is in no file.** Where a walk asks for it in a module that was taken
  (`known_funcs.vl:functionOf`), the build starts again from nothing (`Run.lost`, `reuse.vl:tookWrongly`). So a module
  has no file when another asks that after it closed (`Run.sought`). An editor asks about bodies, so its builds walk
  a module with such functions again (`Before.whole`), and so does one whose start runs out of order.
- **Whether types grow without end (T9.8) shows only in a walk of everything** (`growth.vl:grows`). So a build in
  which a function comes to itself at types that hold its own (`noteGrowing`) takes nothing and saves nothing: if
  it took something before that shows, it starts again.
- **What a round that is gone asked is kept apart** (`Module.thrown`). It has to be answered as before, since it gave
  the variables their types, and the instances made to answer it are forgotten. What it asked of a guest is left out:
  the guest's own questions are kept in its place (`module.vl:keepAsks`).
- **What a reader sees of another module's declaration is in the answer's text** (`reuse.vl:textOf`): that it is
  a lambda, or that a getter is public.
- **A body stays bytes until something reads it** (`Code.rest`, `saved_code.vl:fill`). A check reads the
  bodies that the order of a start rests on, and a build all of them. A body's types have no names, so no
  message shows one by its name.
- **A module that was taken whole keeps its file**, so two programs that share a module, each with
  instances of its own, walk only what the other's file lacks.
- **A program of one file has its records under its path**, and a module of std that only declares has
  a walk with no start.
- **The host owns the files** (`scripts/vl-host/src/records.rs`). It gives a module's with its text, and
  takes what the build left once the command that built is done (`core_build.vl`). A file has a digest of its name and its bytes: one
  that is cut, damaged or of another kind counts as missing. It is written beside its place and renamed, so two
  builds at once each leave a whole one. The compiler reads a file's bytes as its own writing and checks
  nothing in them again. The folder's size limit and `VL_NO_CACHE` are those of the
  [caches](../../cli.md#caches).
- `VL_WALK_LOG=file` lists the modules that a command walked, one a line.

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

## Keeping the code of a function

`compiler/core/kept.vl` holds the code of the last build's functions, on `Run`. `unit.vl:buildProgram` writes down every function's IR, and generates code only where the
[code store](../ir-unit.md) has none under the function's key. The key holds:

| What the code follows from | Where the key has it |
|---|---|
| the body the walk wrote: its statements, constants, texts and the names it calls | a digest of the body's bytes (`saved_code.vl:bodyBytes`), with which statements one syntax node made |
| how each type is stored, with the layouts the program puts in its slots | the storage graph of each type the function uses |
| what it calls, and the body of a small function that is copied into it | the callees' rows |
| for a function that `partOf` writes, the layouts it tests and how it converts each part | the layouts' storage, and the part's place in each. `partOf` asks a type for nothing else |
| whether the program deletes from a map, for a function that uses a map or a set | a mark of its own, `unMapDeletes` |
| the numbers of functions, variables and heap types | nothing: the code names them, and the link fills them in |

`bodyBytes` says types without their names, so a type that is only declared again keeps the code that
uses it. **It writes every field of every statement, and a function with a kind that it doesn't know is
generated on each build.** **A new field of `Code` itself, or of its variables, callees and globals, has
to be added to `bodyBytes` and `fill` by hand.**
A `new` type whose declaration changed is another type, so what uses one is generated again.

## Prevents by construction

- A body checked at one type and compiled at another.
- A second pass that adds conversions, or solves types again, after checking.
- Code that changes because an unrelated function was added.
- A module refused, or typed differently, because of one it does not import.
- Code kept from a build whose storage or callees were different.
- A module's record that differs with the program it was built in.

## How it is checked

`tests/vl/core/linked/` holds the tests that compile. `walk.vl` compiles small programs and compares
their output or their refusal, and the shape of a function's code where that is the point. `names.vl`
holds the sentences for names. `reuse.vl` edits programs and compares each build that takes from the
one before with a build from nothing: the bytes, the refusals and which modules were walked. `kept.vl`
does the same for the functions that were generated. `optimized.vl` compiles for `-O`, and
`scripts/both-cores.vl -- --opt` runs every program that is right once more, built with `-O`. `-- --records`, a part of
`--check`, builds one program again and again in processes of their own, and harms the files between two builds.
`--check` also builds every fourth program that is right a second time from the cache folder and compares
that with a build from nothing; `--again` takes all of them.

## Gaps

- A type that bounds another (`T: { … }`) has no names checked in the body of a bound's alias.
- An exported function that nothing calls is refused where its body takes more than one of seven types
  for a parameter: every number type, `boolean`, `string` and `i32[]`. One that takes one of them is
  accepted.
- A few legal rings of functions with no written types never settle and are refused as that fault.
- No cast that gives `null`.
- A branch that no call reaches, in a function that is called, is not walked at `UNKNOWN`.
- A method that a bound asks for is the caller's, and the body looks it up from its own module. A
  call is refused as not built where the two differ (`generics.vl:foundIn`).
- `std:test` and other modules whose functions have type parameters are refused with them.
- There are no warnings.
- A program's last call leaves no frame for its caller in a trap's trace.
- A module with a function inside another, or one that hands a function on as a value, is walked by each build
  (`saved.vl:isTellable`): only the walk around such a function knows what it reaches. So is one that
  comes back to itself through a module below. Its code is still kept.
- A check that takes everything still reads and lints every file.
- `saidAt` knows nothing of the name after `typeof` and of a built-in function such as `print`.
- In a statement that is being typed, a list that starts empty has the type its own text gives it: uses
  in other functions don't count until the next check.
- A type that a read takes out of a record or a list is shown by its fields, not by the name it was given.
- A top level is walked as one function, so the first question there costs as much as all of its code.
