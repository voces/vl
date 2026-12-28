# What the editor asks the core

[Architecture](../README.md) › [`core`](README.md) › the editor

**Status:** partial. With `VL_CORE=new` and a compiler built from `compiler/entry_tooling.vl`, the editor's
server takes all that it asks of a checked program from the core. What it still lacks is listed
[below](#not-answered-yet).

## In the core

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
  another, and each use the number type that the walk makes it at (`madeAt`).
- **The names in a function's type** (`(fn: i32) => i32`) are part of no type. They are read off the annotation of the
  variable, or of the declaration that it names (`namesWritten`).
- **A type parameter keeps its name** in the function that has it: the copy is walked with a name for each
  type that the call gives. The call shows what they stand for.
- **A refused call still says what is written in it.** While a call is typed it is short of arguments, and no walk of the
  callee follows. `exprs.vl:hearRefused` then walks the value before the dot and the arguments, for the listener alone.
  A lambda among them stays unanswered: its parameters rest on the callee.
- **A declaration whose written type is a bare `typeof`** shows that before the type (`typeofWritten`).
- **More than one instance.** A parameter with no type shows the union of what the calls give it, and a
  call shows the instance it runs. In a function that nothing calls, a type is shown only where it
  doesn't rest on what no call says.
- **An arm that a test rules out** is not walked. `nulls.vl:hearDead` tells the listener what the variables that it names
  are: `never` for the one that the test leaves nothing of, and for the others what the walk knows of them. Past a `return` that takes
  every value, the walk itself says `never` (`exprs.vl:readNamed`).
- **A function held in a variable** shows the function's own parameters and result, and its definition is
  the variable. Tokens inside a lambda or a local function are answered by walking that one, as each call
  made it (`Editor.inner`).
- **Names that no walk meets.** What a function's first line or an import names is answered at its
  declaration, and a type's name from the declarations of its module, with the fields as they are written.

- **A type is said by its name.** A record or union that has no name of its own takes the one that the file can read for
  it, and a union of three or more members the only one that the program declares (`titlesOf`).

**What the names of a file stand for** (`compiler/core/uses.vl:usesOf`). One table, by token: where each name is declared,
and whether it is a variable, a parameter, a function, a field, a method or a getter. References, highlights,
rename, lenses and colors all read it.

- The syntax tree comes first: `bindInto` finds the declaration of every variable and parameter, also in a function that
  nothing calls. Then each function is walked, for the names whose meaning rests on a type: overloads, methods, getters.
- A name after a dot whose receiver has no known type stands for the one function of that name that the module can
  call there, if there is one, so that a rename doesn't pass it by.

**What stands beside the text** (`hintsOf`): the type of each `const`, `let` and parameter that has none written, what a function
gives, and the parameter's name before a literal argument. Where the calls of a function give a parameter different
types, there is none.

**What `vl type` lists** (`compiler/core_listing.vl`): `saidAt` of every name in the file, with the path and the kind that
`declared.vl` reads off the syntax tree. So a declaration that no walk meets has a row too, with no type.

**What it offers while a name is typed** (`compiler/core/offers.vl`). The text holds some name at the
place, the part already typed or one that the editor puts there.

- **`membersAt`, after a dot**: the fields and methods of what stands before it, the getters that take it, then every function of the
  program whose `self` takes that. In a function made at several types, only what each of them has.
- **`namesAt`, elsewhere**: the variables that the walk could read there (`hearNear` notes them when the walk
  comes to the name), then the top-level names of the module and its imports.
- **A statement that is being typed is walked alone.** `takeEdit` puts it in the place of the checked one,
  in a copy of the module. A function is walked at the types that its callers gave it, matched by
  parameter name, and everything it calls answers from the check. A variable that no function read has
  the type that a walk of the start gives it. So the cost is one walk of the statement, and once one of
  the start, whatever the size of the module. What the walk adds to the program, such as instances
  for new calls, is taken out again (`withoutTrace`).

**What a place expects** (`compiler/core/expects.vl`). `expr` tells the listener the type that is wanted of each
name and literal it walks (`hearDue`), `==` and `!=` that of their other side, and `is` and `match` the
type of the value they test. From that type come the literals that fit and, for each record in it, its
fields as the declaration orders them. The server takes out what the text has already.

**What a call takes** (`callAt`): of a function that a module declares, the names, written types and default
values of its parameters, without the one that stands before the dot. A parameter with no type shows what
the calls give it. A type that the core builds no value of yet is read from the annotation.

## From the server to the core

`compiler/core_ask.vl` holds the exported questions: `coreHoverAt`, `coreDefAt`, `coreMembersAt`, `coreNamesAt`,
`coreTypesAt`, `coreExportsAt`, `coreDueAt`, `coreCallAt`, `coreUsesAt` and `coreHintsAt`. Each answers with one text of rows, which the host reads through `coreTextAt`.
`lsp/src/wasmChecker.ts` puts them behind the queries that the server's features ask of today's checker, so
the features are the same for both.

- **The program that was checked last is kept** (`compiler/core_build.vl:coreProgram`), also one with
  mistakes in it. A build keeps nothing.
- **A key costs no check.** `coreEdit` compares the staged text with the checked one. Where they differ in at most
  one statement of the top level, it reads and walks that one alone, and every line below it is counted
  from where it stands now. Where that statement doesn't parse, the others still answer. A use elsewhere of
  what the statement declares shows its checked type until the next check, at the place it has now. Anything else,
  an import above all, is checked as a whole.
- **A question about a whole file is answered once for each check** (`wasmChecker.ts:wholeFile`). After a key the core gives the
  rows of the statement that changed and says which lines they replace, and the server moves the rows below them.
- **A key hands over what was typed.** The host sends the bytes that changed (`coreSpliceBegin`,
  `coreSpliceEnd`) and scans the changed lines alone for its own tokens (`lsp/src/retokenize.ts`).
- **A check waits for a pause in the typing** that is as long as the last check took, up to a second, so
  that a completion rarely waits for one.
- **Where the stack runs out, the error names the longest chain.** V8's stack is small, and the walk of each `else if`
  or arm of a `match` is a call inside the last one's. After such a stop the host has a new instance parse the
  program and look for a chain of over 500 links (`wasmChecker.ts:chainDiags`, `core_build.vl:setChainsOnly`). This
  reports a failure and prevents none: the chain is the likely cause, not a proven one. No length is refused
  beforehand, because how many links fit depends on the engine. Without such a chain the report is that the compiler
  stopped.
- **Checks, builds and lints run one after another** (`wasmChecker.ts:inTurn`). A question about a place is not in that
  queue: a check that loses the instance to one before its walk stages its file again. Each check keeps the modules it
  read (`checkGraph`), and an edit of one of them checks the file again. A check that stopped without a chain keeps none.
- **A line that is half typed is closed by the server** (`closeLineAt`), as for today's checker. A file with a
  mistake elsewhere is read with the damaged declaration closed or left out (`compiler/mend.vl`).
- **All of std stands beside the program**, as modules that are `aside`: a completion offers their functions, and
  nothing of them is walked, reported or built. Today's checker is given an import of each instead,
  which would make the text differ from the checked one in more than a statement.
- **What reads one text alone** (tokens, lint, format, folding) runs on a second instance of the compiler, so
  that the checked program stays where it is.

## Not answered yet

A test of `tests/node` that asks for one of these, or for a gap that [core-switch.md](../../internals/core-switch.md)
lists, is marked `newCoreLacks`.

| Question | What it needs |
|---|---|
| the type of what an arm that no value reaches declares, and of names in such an arm of a `match` | a walk of arms that the check leaves out |
| the fields of a record that a generic function takes at `T` | the type that the other arguments give `T`, as `Listener.dues` of an open type |
| the signature of a method that a bound asks for | the bound's own member, told at the call |
| names inside a lambda or a local function of the statement being typed | the instances that the walk of that statement makes, kept for `around` |
| the line on what a function writes, reads and costs | the core's own effects, which it has for the start order alone |
| the type of a constant of a std module that the program doesn't use | a walk of that module's top level |
| a name inside `typeof`, or in a function that nothing calls where its type rests on the call | a walk of those places |
| a hover on the very statement that doesn't parse, without a check | what `mend.vl` leaves of that statement, read by `coreEdit` |
