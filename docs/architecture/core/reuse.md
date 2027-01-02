# Taking results from another build (`core-reuse`)

[Architecture](../README.md) › [`core`](README.md) › `core-reuse`

**Status:** implemented for what the [walk](walk.md) compiles.

**Invariant.** A build that takes modules or code from another gives the bytes of a build from nothing, and its
refusals in the same order.

## Taking a module from the build before

`compiler/core/reuse.vl` fills an instance or a module from the build before, instead of walking it,
when two things hold:

1. Its **face** is the same: its syntax tree, its imports and exports, and the types it imports.
2. Every question it asked of another declaration has the answer it had.

A record doesn't say which of the host's functions the program has itself (`served.vl:isServed`), so builds share
records only where all have the same host modules (`driver.vl:setHostModules`). A copy of the native `vl` serves one
command, so its builds do. A compiler that may be given the records of wasm builds turns them off
(`core_build.vl:keepClosed`).

`record.vl:noteAsk` logs each question on the instance that asks, before the answer is known, so an
"absent" is a question like any other. `savedWalks` writes the answers as text once a build is done.
Text is compared, never a type's number, and a declared type is told by its module and a digest of its
declaration and of the types that it reaches (`identity.vl`).

| Question | Its answer |
|---|---|
| `name`, `public` | what a name of a module is: its kind, signature, constant value and defaults, with whether each is written as a literal |
| `below` | whether a module that the module rests on has a public name (`tops.vl:hasBelow`) |
| `call` | what an instance gives. Where that is written, `name` has it already |
| `guard` | what a test that calls a function says of an argument, with whether null passes the type it tests (`nulls.vl:guardOf`) |
| `uses` | how an instance uses its parameters and which calls it hands them on to, asked for what is written in the call, and of each instance that this is handed on to |
| `body` | what the text of a function's body says to a call (`Body`): whether it gives a value, makes a function or only looks into its first parameter, and which type parameters it looks at; what it tests is `guard` |
| `texts` | the unions of the program with a `toString`, each with its module (`overloads.vl:unionTextsSay`). `inspect` finds one by its members in any module |
| `right` | whether anything is wrong in an instance and in what it calls, and whether it is `bent` ([literals that are handed on](handed-literals.md)). It is asked again of each instance of another module that the answer rests on |
| `cell` | the type of a module's variable |
| `code` | nothing that a walk rests on: it is asked while code is written |

A module's own instances stand or fall together, since its variables' types rest on all of them, and so do the
instances of modules below that only its file can hold (its guests, below).
Such a module is asked nothing of its instances, only what it asked of others, and that includes what its
functions asked in rounds that were thrown away (`keepAsks`): those gave its variables their types. An
instance made later, for another module's call, stands on its own, with the functions of its module
that it forms a ring with, if the ring is entered where it was: what its functions give can rest on
which of them was asked for first (`Instance.ring`). An instance is asked for in the build before
once, before its first round. No record rests on an importer, and a module's holds only the instances it has
whatever program it is in (`Module.own`), not those that the host's exports asked for: a fact that depends on one, such as
whether a function is called at all, is found for the whole program on each build. An
argument's open parts are named by their places (`opens.vl:anyOpen`), and an open part of an instance by
the instance and the node, so the next build finds the same names. The answer to `call` says what the
instance did with them (`opens.vl:openText`). The record of a variable has what the tests above it showed
(`Instance.shown`), since a function in its first value is named by that.

Only a program's first walk takes and leaves records. One that is refused at a call through a function type is walked
again from nothing with what the first found ([core-calls](calls.md)), and leaves the first walk's records.

What a function of the module itself is follows from the text and the face, so it isn't asked
(`isSettledByText`), but for one with type parameters or a default, which may be a constant of another
module. What its body finds (`casts`, `guard`, `body`) is always asked, as that rests on the functions that it calls.
Any other name is asked of once in a build (`Run.means`), but for one whose written types rest on a variable of
its module, which is asked again once that has its type (`tops.vl:forgetTyped`), and so is an instance that has settled with no
open part (`Instance.told`). A question that was found to hold is not asked again until instances are forgotten
(`Ask.holds`): the answer stands then too, but the instance has to be made again.

**A new kind of question needs a kind of its own in `About`, a `noteAsk` before the answer, and a line
in `answerNow`.** A walk that reads another declaration without one gives a stale build.

**A walk reads no body of another module's function.** What it may ask of one is in `bodies.vl:askBody`, which notes
the question, or in what a walk of that function says. `bodies.vl:bodyIn` is the one producer: the text of the body
alone settles its answer, which stays with the module (`Facts.bodies`), so that no build parses a body for it. The name
of a function finds it in the next build. One inside another has none there, so its place among the module's
nodes stands for it, and what knows such a function rests on its module's whole file (`Module.rests`).
What a test that calls a function says of an argument has a question too, asked where nothing reaches the call as
well (`nulls.vl:sawCallee`).

In the linked tests (`tree.vl:watchBodies`) a read of a node in such a body traps while an instance is walked,
unless `tree.vl:readFrom` opened that module for what answers a question. That sees no read between two walks, none of a
token, and none of the declaration of a function inside another. Nor does it see a question that is noted where no record
has it, which the next paragraph is about.

**What a written type asks is asked by the instance that needs it.** Types are read on an instance that is thrown away.
One made for a walk notes its questions on the instance walked (`record.vl:asideBy`). The types of a declaration are read
once for all who name it, so its `Answer` keeps what they asked, as `typeof` of an imported name does, and each
instance that names it, and the one that walks it, rests on that (`record.vl:restOn`).

## What the cache folder keeps

Every `vl check` and `vl build` takes from the last build of each module and leaves what the next may
take, both as bytes. A build that takes nothing decodes nothing, and one in the same process goes
through the same bytes (`record.vl:Saved`).

| File of a module | What it holds | What its name follows from |
|---|---|---|
| walks (`saved.vl`) | the instances of the module and its guests: what each gives, asks, does and writes, and its body | the compiler, the module's path and its text. The module's face has its name as this build spells it, which messages and code repeat |
| text (`texts.vl`) | what the module's text alone settles, and what its linter found (below) | the compiler, the module's path and its text |
| code (`kept.vl:savedUnits`) | the code of the module's functions, each under its key | the compiler and the path, so that an edit finds the code of the functions it left alone |

- **Nothing in a file counts what one process has met.** A type is written by its shape and its
  declaration, a node or a token by its place in its module, a text once and then by its place
  (`bytes_io.vl`). Two builds of one program write the same bytes.
- **A file's bytes stay in memory once**: a reader points into them (`bytes_io.vl:skipBytes`), and each question of a
  module's functions is written once, where the first asks it (`saved.vl:putAsks`).
- **What can't be said is not saved.** A kind of statement, fact or place that the writer doesn't list sets
  `Out.why`, and the module has no file. **A new number in a statement that stands for a type, as in
  `ref.test`, needs an arm of its own in `saved_code.vl`**: it would be written as a number.
- **One walk writes and reads the fields of `record.vl:Walked`, and each build finds those of `Walking` anew.** A field
  reaches the instance through `takeWalked` or, for what it was asked for as, `saved.vl:getInstance`. What a number
  means, a type, a node or a count, is a letter in `letterOf` for `Walked` and in `sortsOf` for the records in it.
  Only the number of letters is checked: a renamed field needs its letter moved, and a new one of `Walked` a line in
  `takeWalked`. A kind of field in `Facts` that `saved_code.vl:put` doesn't list stops the compiler.
- **What a module's walk made stands or falls together** (`reuse.vl:groupOf`): its own instances, those of the
  functions inside others among them, and its **guests**. A guest is an instance of a module below that was made
  while the module was walked and that no file of its own module can hold: it can come back to the module
  through another (`reuse.vl:comingBack`), however many calls are between, or it knows a function inside another.
  What such a ring gives can rest on where it was entered, so the module that entered it has it in its file,
  beside a digest of the face of each module below that the guests are of (`Module.below`).
  An instance that calls a function of a module below as one of a written type (`stands.vl`) is a guest of each
  module that hands the function to such a place, whichever made it.
- **An instance that is saved alone knows no function inside another and doesn't come back** (`isTellable`). An
  operator with a `/` in its name counts as one, and is worked out again. Nor is
  anything taken that rests on what is still being walked, and what is taken asks its questions in the order
  that a walk comes to them (`stillSays`).
  Such a one is taken when the walk of its module may already stand, so its file has the answers to its questions
  about that module too, which an instance of the group follows from.
- **How a function inside another was made is in no file, but which instance made it is** (`Instance.makes`). Where
  something asks for it in a module that was taken, that instance is walked once more on a copy
  (`reuse.vl:remadeOf`): all it asks has settled, so it says what it said. One that is itself inside another first
  needs what is around it, which a walk of what calls it gives (`tops.vl:remade`). Its callers are tried in turn until one
  does, as one that it calls itself needs it first. What a failed try lacked isn't in `Run.lost`: that walk was of a copy,
  and a function that it did make is found only under a name with the types of all that it captured. An instance is walked
  so once at a time, since what calls it may ask for the same function. Where nothing tells, the build starts
  again from nothing (`Run.lost`) and leaves no file of that module. What values may hold asks for such functions
  after the last walk, so `compileCore` looks at its end too.
- **`functionOf` and `heldBy` are the only readers of how a function was made**, messages included (`Types.knownText`):
  `Run.funcs` and `Run.held` lack those of a taken module until something asks.
- **A field of `Instance` that no file has must not be read on a taken one.** What an instance inside another gets
  from its caller (`around`, `reach`, `shown`) is there once `Run.placed` has it. What a call gives is in the file only
  for an instance with `stands`, which `resultAt` reads.
- **What only the text of a body tells is kept with the module's facts** (`Facts.bodies`), and
  what its text and the types it imports tell with the module (`Module.twins`), since its face has both: the
  bodies of a taken module are not parsed.
- **A module that knows a function which another's walk made rests on that module's whole file** (`Module.rests`):
  its own has the digest of that file, and counts only where the other was taken whole out of the same one. The
  face would not do: what such a function reaches may come from a third module. Several modules may have made
  one function (`Run.makers`); one that did itself rests on none of the others for it.
- **The variables that functions share are in the file of the module whose walk made them** (`Module.commons`), with
  the types that uses gave them.
- An editor asks about bodies, so its builds walk a module with functions inside others again (`Before.whole`).
- **Where types grow, a build takes nothing and saves nothing** (`growth.vl:noteGrowing`). A call that grows is
  refused (T9.8) by its askers one above the other, and a build that takes part of them doesn't see those. So
  each build looks for an instance that comes to three of its function at wider and wider types, or to half as
  many as the deepest chain of calls that is allowed. If it took something before that shows, it starts again.
  What a place or a test says of a value (`held`, `seen`, `proved`) adds a level to its type once and never one in
  each round, so it doesn't count as wider (`growth.vl:bare`). A function known by itself does: one made around another
  adds a level each round.
  **Instances are forgotten through `letGo`**, which looks first: a call may have been refused among them. Only
  an editor's question about an edited statement (`editor.vl:withoutTrace`) forgets directly: its build has
  saved its records already.
- **What a round that is gone asked is kept apart** (`Module.thrown`). It has to be answered as before, since it gave
  the variables their types, and the instances made to answer it are forgotten. What it asked of a guest is left out:
  the guest's own questions are kept in its place (`module.vl:keepAsks`).
- **What a reader sees of another module's declaration is in the answer's text** (`reuse.vl:textOf`): that it is
  a lambda, or that a getter is public.
- **A finished body is bytes but while something reads it** (`Code.rest`, `saved_code.vl:open` and `close`): the
  bodies of a large program don't fit beside each other as objects. One that this build walked has its types
  by their numbers in the table (`bytes_io.vl:ownOut`). A file has the bodies of a module in one part, with one list of the
  types that they use (`Shared`), which is read once something asks for a body: a type of the compiler can reach a
  thousand others, too many for each function to say. A body's types have no names, so no message shows one by its name.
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
- **A copy of the native `vl` holds the records in memory** (`tools/vl/native.vl:Copy`). It compiles several files one
  after the other, and each takes what the ones before it checked. It writes none to disk. It ends with its starter,
  or after a file that leaves it with more than 512 MB, since the next would add to that.
- `VL_WALK_LOG=file` lists the modules that a command walked, one a line.

## Reading only what changed

What a module's text alone settles (`record.vl:Facts`) is kept beside its walk: whether its numbers and names
are right, which of its variables are held, what the bodies of its functions say, and what the linter found. The
linter's findings also rest on what the types answered at its sites, so those are kept with them (`driver.vl:plSitesKnown`).

A parse of a text that a build knows **leaves out the function bodies** (`Outline`). The lexer steps over
each, and the parser holds its place with as many nodes, tokens and spellings as it makes, so every number is
that of a whole parse, and so is every name that the parser makes up: `Gap.pats` counts on for those of record
patterns (`patTempName`). The core reads the tree through `tree.vl`: the first look into a body that is left out
parses its module whole, in place (`driver.vl:readBodiesOf`), and `readAll` parses all modules that findings
are shown in at once. The rows of the other modules after the first are taken out for that and put back, and
where each opened moves by what a parse added (`ast.vl:pbOpenMoved`).

- **What the core reads of a node or a token comes through `tree.vl`.** An import from `ast.vl` in its place
  meets the node that stands for a body.
- **State of the parser that outlives a body needs a count in `Gap`**, or the body is always parsed, as one that
  declares a type is: such a type is the module's (`ParseCx.btSeq`).
- What the core still takes from `ast.vl` asks about a declaration that is always parsed (`declBoundOf`,
  `declHasExportKw`, `exprBodyOf`), or reads a table once `bindInto` has read the module whole (`recDupList`,
  `shapeRowN`).
- **A look through every body needs a note in `Facts` of whether there was anything to find**, as
  `Facts.twinsWithin` has for unions, and a finding asks for its place only where its words show one
  (`words.vl:ofFinding`), or it reads the bodies of the whole program in each build.
- **What the whole text says of the modules it needs is in its `Outline`** (`lexer.vl:HomeCalls`), since a scan that
  leaves bodies out doesn't see their words: the home modules of its method calls, and by key each module that serves
  in place of a host (`driver.vl:HostModule`). An outline that lacks a key of this build isn't used (`modScan`).
- An editor's builds, the formatter and the linter parse everything.

## Keeping the code of a function

`compiler/core/kept.vl` holds the code of the last build's functions, on `Run`. `unit.vl:buildProgram` writes down every function's IR, and generates code only where the
[code store](../ir-unit.md) has none under the function's key. The key holds:

| What the code follows from | Where the key has it |
|---|---|
| the body the walk wrote: its statements, constants, texts and the names it calls | a digest (`saved_code.vl:digestOfBody`) of the body with each type as its key, and with which statements one syntax node made |
| how each type is stored, with the layouts the program puts in its slots | the storage graph of each type the function uses |
| what it calls, and the body of a small function that is copied into it | the callees' rows |
| for a function that `partOf` writes, the layouts it tests and how it converts each part | the layouts' storage, and the part's place in each. `partOf` asks a type for nothing else |
| whether the program deletes from a map, for a function that uses a map or a set | a mark of its own, `unMapDeletes` |
| the numbers of functions, variables and heap types | nothing: the code names them, and the link fills them in |

`compileCore` lets go of what only walks and checks read before it makes code (`record.vl:dropWalks`), but for an
editor. **A field of `Instance` that it empties can't be read by the code generator.**

A type's key leaves out names, so a type that is only declared again keeps the code that
uses it. **It writes every field of every statement, and a function with a kind that it doesn't know is
generated on each build.** **A new field of `Code` itself, or of its variables, callees and globals, has
to be added to `putCode` and `fill` by hand.**
A `new` type whose declaration changed is another type, so what uses one is generated again.

## Prevents by construction

- Code kept from a build whose storage or callees were different.
- A tree read with a body missing from it.
- A module that the text needs and a scan without its bodies doesn't see.
- A walk that rests on what a call reads in another module's body, or a type written with `typeof`, with nothing in its
  record.
- An instance's record that differs with the program it was built in.
- A message that differs with what the build took.
- A field of a record that is written in one place or form and read in another.

## How it is checked

`tests/vl/core/linked/reuse.vl` edits programs and compares each build that takes from the one before with a
build from nothing: the bytes, the refusals and which modules were walked. `kept.vl` does the same for the
functions that were generated. [`core-walk`](walk.md#how-it-is-checked) says what `scripts/other-builds.vl` builds twice.
`tests/vl-seed/vl_host_in_vl.test.vl` compiles programs that share modules in one copy of the native `vl`, which has
modules that serve in place of a host.

## What a program pays for `std`

A new program takes the modules of `std` from the cache folder like any other, whichever program left them
there: their types follow from their own text ([M7.1](../../spec/modules.md#m7-1)), so an importer changes none.
What depends on it is which instances it asks for (`indexOf` in a list of its own record type, a function that takes
its lambda), and the code of a function, whose key holds how the program stores each type.

## Gaps

- That builds which share records have the same host modules rests on their caller. With the keys of the host modules
  that a module's text asks for and the build serves in its face (`reuse.vl:faceOf`), nothing would need to turn
  records off.
- A file of a module holds the instances and the code of the last program that walked or generated any, so programs
  that use different functions of `std` in turn each make theirs again. In a parallel batch the last to write wins.
- A function that another module asks for first, and that makes or takes a function inside another, is walked by each
  build (`saved.vl:isTellable`), and what it calls with it. Its code is still kept.
- So is a module that knows a function made inside such a one, and one whose file `Run.lost` leaves out, with all that
  rests on it: nothing says there how that function was made.
- The copy that `remadeOf` makes has no `asker`, so a generic function that calls itself through another could ask there
  for another instance than its first walk did (`calls.vl:isAround`). No program is known that shows it.
- A program in which one function comes to fifty others of itself is walked whole by each build (`growth.vl:isDeep`).
- An edit of one file still costs work that grows with the program: every file is loaded and its text outside function
  bodies parsed, each kept record is read and its questions asked, and `brokenWrites`, `refuseGrowing` and
  `storage.vl:closed` look at the whole program. The step that removes it: a summary of each file for the checks of the
  whole program, and one digest of all that a file rests on, compared before its record is opened.
