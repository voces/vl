# What the editor asks the core

[Architecture](../README.md) › [`core`](README.md) › the editor

**Status:** partial. With `VL_CORE=new` and a compiler built from `compiler/entry_tooling.vl`, the editor's
server takes its diagnostics, hover, definitions and completion from the core. What it still lacks is listed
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

## From the server to the core

`compiler/core_ask.vl` holds the exported questions: `coreHoverAt`, `coreDefAt`, `coreMembersAt`, `coreNamesAt`,
`coreTypesAt` and `coreExportsAt`. Each answers with one text of rows, which the host reads through `coreTextAt`.
`lsp/src/wasmChecker.ts` puts them behind the queries that the server's features ask of today's checker, so
the features are the same for both.

- **The program that was checked last is kept** (`compiler/core_build.vl:coreProgram`), also one with
  mistakes in it. A build keeps nothing.
- **A key costs no check.** `coreEdit` compares the staged text with the checked one. Where they differ in at most
  one statement of the top level, it reads and walks that one alone, and every line below it is counted
  from where it stands now. Where that statement doesn't parse, the others still answer. A use elsewhere of
  what the statement declares shows its checked type until the next check, at the place it has now. Anything else,
  an import above all, is checked as a whole.
- **A key hands over what was typed.** The host sends the bytes that changed (`coreSpliceBegin`,
  `coreSpliceEnd`) and scans the changed lines alone for its own tokens (`lsp/src/retokenize.ts`).
- **A check waits for a pause in the typing** that is as long as the last check took, up to a second, so
  that a completion rarely waits for one.
- **A line that is half typed is closed by the server** (`closeLineAt`), as for today's checker. A file with a
  mistake elsewhere is read with the damaged declaration closed or left out (`compiler/mend.vl`).
- **All of std stands beside the program**, as modules that are `aside`: a completion offers their functions, and
  nothing of them is walked, reported or built. Today's checker is given an import of each instead,
  which would make the text differ from the checked one in more than a statement.
- **What reads one text alone** (tokens, lint, format, folding) runs on a second instance of the compiler, so
  that the checked program stays where it is.

## Not answered yet

| Question | What it needs |
|---|---|
| what a place expects, a signature while a call is typed | the walk's own expectation at a place, told to the listener |
| references, highlights, rename, lenses | the uses of each declaration: `Listener.means` has them for one function, so every function of the file is asked, and an exported name in each file that imports it |
| inlay hints | the type of each declared name of a file (`Listener.names`) and the parameter names of each call |
| a name's color by what it stands for | the same as references, for one file |
| the line on what a function writes, reads and costs | the core's own effects, which it has for the start order alone |
| the type of a constant of a std module that the program doesn't use | a walk of that module's top level |
| the type that a constant takes where it is used | the walk's word on the place that asked |
| a name inside `typeof`, in a function literal that stands alone, or in a function that nothing calls where its type rests on the call | a walk of those places |
| a hover on the very statement that doesn't parse, without a check | what `mend.vl` leaves of that statement, read by `coreEdit` |
