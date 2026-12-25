# The core's walk (`core-walk`)

[Architecture](../README.md) › [`core`](README.md) › `core-walk`

**Status:** partial. It compiles programs of numbers, booleans, strings, [lists and
records](containers.md), nominal types, vectors, declared functions, module variables and what the
host gives and takes, of any number of modules, when `VL_CORE=new` asks for it. Anything else is refused by name. Taking a module from the build before works within one process; no command does it yet.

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
of each type found what the bound names ([T9.2](../../spec/functions.md#t9-2)). `grows` refuses a function
that calls itself at ever larger types ([T9.8](../../spec/functions.md#t9-8)).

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

**What std is written with.** `floor.vl:floorCall` builds the calls of `vl:intrinsics` that work on lists,
strings and traps; `numbers.vl:numberOp` builds those on numbers from today's table of them. A name in
neither is undeclared. A cast that can fail (`casts.vl:checked`) takes the nearest value that its
type has and compares it with the number: where they differ, the program traps with the cast's place
and the number as its reason. A whole number in a string is a hole of the join around it
(`strings.vl:wholeHole`), which writes its digits in place with std's own function.

**One name for several functions.** `overloads.vl:meaningsOf` lists what a name means in a module: its
own functions and those it imports, whose first parameters are of kinds that share no value
([M5.1](../../spec/modules.md#m5-1)). The parser names each of several in one module `name@Self`, and
`Module.shared` lists them under the plain name. A name with both public and private ones is not
built. A method call takes the one whose `self` takes the receiver. Next it asks the module that declares the receiver's named type (`overloads.vl:byTypeName`), then the
methods built in for its kind, then std's module for that kind (`overloads.vl:homeOf`). A plain call has no
receiver to go by and is refused.

**Functions as values.** Lambdas, functions inside others and function types are on
[their own page](functions.md).

**Null.** A value that may be null, and what a test of a variable shows, are on [their own page](nulls.md).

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
"absent" is a question like any other. `keepAnswers` writes the answers as text once a build is done.
Text is compared, never a type's number: two builds share one table, and a declared type's key has
the edition of its module's face.

| Question | Its answer |
|---|---|
| `name`, `public` | what a name of a module is: its kind, signature, defaults and constant value |
| `call` | what an instance gives. Where that is written, `name` has it already |
| `uses` | how an instance uses its parameters, asked for a number written in the call |
| `right` | whether anything is wrong in an instance and in what it calls. It is asked again of each instance of another module that the answer rests on |
| `cell` | the type of a module's variable |
| `code` | nothing that a walk rests on: it is asked while code is written |

A module's own instances stand or fall together, since its variables' types rest on all of them.
Such a module is asked nothing of itself, only what it asked of others, and that includes what its
functions asked in rounds that were thrown away (`keepAsks`): those gave its variables their types. An
instance made later, for another module's call, stands on its own, with the functions of its module
that it forms a ring with, if the ring is entered where it was: what its functions give can rest on
which of them was asked for first (`Instance.ring`). An instance is asked for in the build before
once, before its first round. No record rests on an importer: a fact that depends on one, such as
whether a function is called at all, is found for the whole program on each build. For the same reason
an instance's parameters have the names of types that are written on them, never those of a call. An
argument's open parts are named by their places (`opens.vl:anyOpen`), and an open part of an instance by
the instance and the node, so the next build finds the same names. The answer to `call` says what the
instance did with them (`opens.vl:openText`).

**A new kind of question needs a kind of its own in `About`, a `noteAsk` before the answer, and a line
in `answerNow`.** A walk that reads another declaration without one gives a stale build.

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

`compiler/core/editor.vl:saidAt` answers what the name at a token is: its type as text, and the token of
its declaration. A build keeps neither, so the answer comes from walking the function around the
token once more, as each instance that a call made of it, with a listener (`compiler/core/hear.vl`).

- **The walk speaks, the listener notes.** `expr` tells it the type of each expression, `bind` that of
  each name it declares, and the places that look up a name tell it which declaration they found and
  which instance a call runs. `heard` is null unless someone listens to the very instance being
  walked, so a build pays one test for each.
- **A copy is walked.** Every callee has settled and every module is closed, so the walk finds the
  types that the check found. `walkedAgain` gives the copy maps of its own, and the record of the
  instance, the instances of the program and the open lists stay as they are. The second walk makes
  the same code.
- **A constant has no type of its own**, so its name is told the type it takes where nothing asks for
  another.
- **A type parameter keeps its name** in the function that has it: the copy is walked with a name for each
  type that the call gives. The call shows what they stand for.
- **More than one instance.** A parameter with no type shows the union of what the calls give it, and a
  call shows the instance it runs. In a function that nothing calls, a type is shown only where it
  doesn't rest on what no call says.
- **Names that no walk meets.** What a function's first line or an import names is answered at its
  declaration, and a type's name from the declarations of its module, with the fields as they are written.

**What it offers while a name is typed** (`compiler/core/offers.vl`). The text holds some name at the
place, the part already typed or one that the editor puts there.

- **`membersAt`, after a dot**: the fields and methods of what stands before it, then every function of the
  program whose `self` takes that. In a function made at several types, only what each of them has.
- **`namesAt`, elsewhere**: the variables that the walk could read there (`hearNear` notes them when the walk
  comes to the name), then the top-level names of the module and its imports.
- **A statement that is being typed is walked alone.** `takeEdit` puts it in the place of the checked one,
  in a copy of the module. A function is walked at the types that its callers gave it, matched by
  parameter name, and everything it calls answers from the check. A variable that no function read has
  the type that a walk of the start gives it. So the cost is one walk of the statement, and once one of
  the start, whatever the size of the module. What the walk adds to the program, such as instances
  for new calls, is taken out again (`withoutTrace`).

## Keeping the code of a function

`compiler/core/kept.vl` holds the code of the last build's functions, on `Run`, for the next build that
takes from it. `unit.vl:buildProgram` writes down every function's IR, and generates code only where the
[code store](../ir-unit.md) has none under the function's key. The key holds:

| What the code follows from | Where the key has it |
|---|---|
| the body the walk wrote: its statements, constants, texts and the names it calls | a number, the same one for two bodies that `same.vl:sameBody` finds equal |
| how each type is stored, with the layouts the program puts in its slots | the storage graph of each type the function uses |
| what it calls, and the body of a small function that is copied into it | the callees' rows |
| for a function that `partOf` writes, the layouts it tests and how it converts each part | the layouts' storage, and the part's place in each. `partOf` asks a type for nothing else |
| whether the program deletes from a map, for a function that uses a map or a set | a mark of its own, `unMapDeletes` |
| the numbers of functions, variables and heap types | nothing: the code names them, and the link fills them in |

`sameBody` compares types without their names, so a type that is only declared again keeps the code that
uses it. **It goes through every field of every statement, and a kind of statement or field it doesn't
know counts as a difference**, so a new one costs reuse until `same.vl` has it and never gives old code.
**A new field of `Code` itself, or of its variables, callees and globals, has to be added to `sameBody` by
hand.**
A `new` type of a module whose text changed is another type, so what uses one is generated again.

The code is kept in memory only. On disk it would need the compiler's identity in the key, and content in place of the
two kinds of number that count what one process has met: a body's, and the store's for a storage graph.

## Prevents by construction

- A body checked at one type and compiled at another.
- A second pass that adds conversions, or solves types again, after checking.
- Code that changes because an unrelated function was added.
- A module refused, or typed differently, because of one it does not import.
- Code kept from a build whose storage or callees were different.

## How it is checked

`tests/vl/core/linked/` holds the tests that compile. `walk.vl` compiles small programs and compares
their output or their refusal, and the shape of a function's code where that is the point. `names.vl`
holds the sentences for names. `reuse.vl` edits programs and compares each build that takes from the
one before with a build from nothing: the bytes, the refusals and which modules were walked. `kept.vl`
does the same for the functions that were generated. `optimized.vl` compiles for `-O`, and
`scripts/both-cores.vl -- --opt` runs every program that is right once more, built with `-O`.

## Gaps

- A type that bounds another (`T: { … }`) has no names checked in the body of a bound's alias.
- An exported function that nothing calls is refused where its body takes more than one of seven types
  for a parameter: every number type, `boolean`, `string` and `i32[]`. One that takes one of them is
  accepted.
- A few legal rings of functions with no written types never settle and are refused as that fault.
- No union but a type with `null`, and no cast that gives `null`. A decimal number
  in a string is refused, since std's function for its digits takes a union.
- Operators declared for a nominal type, getters, `flat` types, `__callsite__`, a cast of a record to a
  nominal type and a value of one in a string are refused.
- A type parameter that a record's type takes and does not use, as `T` in `type Rows<T> = { n: i32 }`, is
  not fixed by an argument of that type.
- A branch that no call reaches, in a function that is called, is not walked at `UNKNOWN`.
- A build is taken from only while the process lives: records have no file format.
- The code store never forgets the texts it numbered: about two for each edit of a function.
- A method that a bound asks for is the caller's, and the body finds it by name in its own module. A
  call is refused as not built where the two differ (`generics.vl:hasToo`).
- A receiver whose type is not written, or is a type parameter, has no named type, so no method of
  that type's module is found through it.
- `std:test` and other modules whose functions have type parameters are refused with them.
- There are no warnings.
- A program's last call leaves no frame for its caller in a trap's trace.
- The places of a function taken from the build before are those of the text it was walked in.
- `saidAt` knows nothing of the name after `typeof` and of a built-in function such as `print`.
- In a statement that is being typed, a list that starts empty has the type its own text gives it: uses
  in other functions don't count until the next check.
- A type that a read takes out of a record or a list is shown by its fields, not by the name it was given.
- A top level is walked as one function, so the first question there costs as much as all of its code.
