# Refusals and diagnostics (`refusals`)

[Architecture](README.md) › `refusals`

**Status:** partial

**Invariant.** A refusal is decided once, by the phase that owns its rule, and names the contract
it enforces; an error type carries its origin, so a diagnosed error is never reported again
downstream.

## How it works

**Who refuses what.**
- **Design rules** (what a program means) are refused by the checker, with a diagnostic that names
  the rule. The checker raises through one family of calls anchored at a node
  (`compiler/check_relate_core.vl:tErr`, with a stable code and structured payload through
  `compiler/check_relate_core.vl:tErrCodedData`). The driver returns 2 for a type error
  (`compiler/driver.vl:checkSrc`).
- **The emitter and the IR refuse only as an invariant floor.** After `vl check` accepts a
  program, any refusal is a defect: a clause-2 violation, or an internal error that reads as one.
  The IR builder declines a unit with a named miss (`compiler/ir_build.vl:irBMiss`), the lowering
  with its own (`compiler/ir_lower.vl:irLMiss`), and a unit no one claimed fails the compile with
  "the compiler cannot yet lower …"; a broken verifier rule is an internal error at the unit
  ([`ir-verify`](ir-verify.md)). The driver returns 3 (`compiler/driver.vl:compileSrc`).
  Under `-O` the emitter shapes a module for the optimizer in ways a plain build does not. When it
  refuses that module (3), `compileSrc` compiles the program again as a plain build, every other
  option unchanged, and the optimizer takes that module: an `-O` build has no refusal of its own.
  The first refusal is not reported, and a trap or an optimizer failure is not retried. The second
  compile equals a plain build as far as each compile resets what the last one left, which
  `tests/node/instance_state_leak.ts` holds by compiling each program twice.
- **Driver codes are internal.** The driver's return codes (1 parse, 2 type, 3 emit) are not the
  CLI's exit codes ([diagnostics.md §D5.1](../spec/diagnostics.md#d5-1)): 1 and 2 are the
  program's errors and exit 1; 3, a refusal after a clean `vl check`, is a compiler defect and exits
  70, as an invalid module and a compiler trap do (`compiler/cli.vl:cliFoundBug`).

A reject derived from a dispatch decision calls the predicate that makes the decision rather than
re-listing its cases, so the refused set is by construction the set dispatch passes over. The phase
is chosen by what the predicate reads: a rule about the token stream, such as an operator's arity,
lives in the parser; one that needs a resolved type lives in the checker.

**What a refusal says.** Its wording describes the rule a program broke, not the code path that
fired. A refusal is graded by whether a neighbouring spelling runs and whether its sentence names a
contract (what the program promised) or a mechanism (what the compiler could not do). A refusal
that names a mechanism after a clean check is a capability gap whatever its wording. A bound's
refusal names the parameter and the body site that demanded it, as `line:col` in the text, because
the site is what a reader needs to act on, and text keeps every consumer working until a structured
related location exists.

**What a note suggests.** A note naming what the author likely meant never changes what is
refused (diagnostics.md D2.7). The head for a type read as a value is one sentence,
`compiler/refusal_text.vl:typeNotValueText`, which the undeclared-name note, `typeof` and a
member read on a type all read. Another language's spelling of a name is one `match`,
`compiler/refusal_text.vl:foreignNote`, on the spelling and the receiver class (an
undeclared name, or a member read on a char literal through un-annotated `const`s); the
undeclared-name read and the member floor (`compiler/check_demands.vl:memberFloorErr`) read it.
Another language's keyword is `compiler/lexer.vl:foreignWordNote`, asked only where the
parse is refused already. A value that may be `null` gets the
form that fits where it stands from the check that refuses it
(`compiler/check_operators.vl:operandNote`, `compiler/check_demands.vl:recvNullNote`, and
`compiler/check_mismatch.vl:truthyNote` for a condition), passed to the raise with
`compiler/check_relate_core.vl:hintNext`, which drops it when the diagnostic says what ended a
narrowing.
A string, list or map method misspelt is `compiler/check_suggest.vl`'s method tables: a type kind
gets a rename, a literal's provenance gets a note.
A name one width suffix away from another, either way (`store` for `storeF64`, `sinF64` for `sin`),
is one relation, `compiler/missing_import.vl:mimpWidthPartners`. An undeclared name with a partner
the reading module binds (a binding in scope, a built-in call, a function of its own module, or a
name it imports, `compiler/missing_import.vl:mimpImportsLocal`) is told that name
(`compiler/check_node_rules.vl:undeclaredImportRaise`); else the std exports among its partners and
their import answer it (`compiler/missing_import.vl:mimpStemNote`), and an import's partners in the
module answer an import (`compiler/missing_import.vl:mimpNearMisses`), each ahead of an
edit-distance guess.
What to write for a name that std has dropped is one table, `compiler/std_removed.vl:stdRemovedNote`.
The errors for an import and an undeclared name read it. So do those for a member of a scalar in
today's core, and for an unknown type and any missing method in the new one. A name that the program declares doesn't get
the note. The note comes before a near name in scope, since the spelling is exactly one that std
had, and after a near field of the record that a method is called on.
A cast of a literal is one note, `compiler/check_operators.vl:litCastHint`, which every cast
refusal reads (the numeric-only, the armless-target and the union-member one): it fires where every value the operand yields is a fresh literal
(`compiler/check_fit_rules.vl:freshLitValue`) and the delivery relation takes it at the target as
written (`compiler/check_assignable.vl:fitsExprAsWritten`), so its advice to drop the cast holds.
A cast that does nothing is one refusal, `compiler/check_demands.vl:redundantCastRaise`: the
operand already has the target's type, or is a record contained in a record target that it
delivers to as written (`compiler/check_operators.vl:castRecordContained`, reading the same
`fitsExprAsWritten`); an operand typed by a type parameter is not judged at an instance, and a
contained record the rule leaves is handed back as itself (`castRecordFitAt`).

**One mistake, one refusal.** A recovery that reads the tree the user wrote marks its diagnostic
(`compiler/ast.vl:dgMarkLossless`); one that reads on without some of the tokens marks it dropped
(`compiler/ast.vl:dgMarkDropped`). The check goes on over either, and any unmarked diagnostic stops
it. Lint, rename and the editor's symbols read what the user wrote, so they stop at a dropped token
too, and a check with one in any module hands out no finding's code or payload, which is what a
quick fix is built from (`compiler/driver.vl:checkedPartTree`).

An unmarked refusal silences the parse refusals after it on its line, and a closer with no opener
or an input that ends inside a bracket anywhere below it in its module
(`compiler/parser.vl:faultedBefore`). A statement that cannot be read is skipped whole
(`compiler/parser.vl:refuseStrayStmt`), and a name in the skipped text, or a `return`, raises nothing
where it is then missed, anywhere in the program (`compiler/ast.vl:dgLose`). A closing bracket missing before a line break
is reported at the end of that line, and one the input ends without at its opener.

**A half-typed file costs an editor one declaration.** An unmarked diagnostic stops the check, which
is right for a command and leaves an editor without a hover in the whole file. So an editor asks
`compiler/driver.vl:mendBroken` after each check and, while it says so, stages the graph again and
checks it, five times at most; no other caller asks, so every command sees the written text alone.
The seed then reads each damaged file as `compiler/mend.vl:mendText` gives it: the damaged
declarations set aside, every kept token on its own line and column. Files that do not parse come
first, those they bring in next, and only then what an import leads to and a name declared twice.
- **Where a declaration ends.** A line that starts with a letter or `_` at column 0, other than
  `else`, may start a statement, with the `//` lines right above it. That is only where reading
  resumes after a mistake, since neither a brace nor a quote says so once one is left open. The
  parser decides the rest: a run of lines that does not parse alone goes on over the runs its
  brackets or its string reach, or that its last line asks for (`a &&`), and what then does not
  parse is damaged as one piece. In an unindented body with a brace missing, or past a `"` left open
  before a string of several lines, the piece ends early and what follows raises errors of its own; there the answer may also depend on the file checked before.
- **What stands in for it.** Unless it is a type, the piece with its open string and brackets closed,
  if that parses;
  else the first line of a function, `let` or `const`, yielding a name that reads as unknown; else
  blanks. The names the parser skips in a blanked piece are lost (`compiler/ast.vl:dgLose`), and so
  are those its first words declare (`compiler/mend.vl:loseNames`, which also silence what only
  follows), and the name of a declaration without a written type. An import name its module lacks is blanked alone.
  A file with more than 20 damaged pieces is left as written.
- **What is raised.** The first mistake of each piece, in the words and at the place the whole file
  or the piece alone gives it; a piece right after one that leaves a bracket or a string open raises none. A type error
  in a damaged piece, on the line of a parse refusal, or in a statement that reads a name a damaged
  piece declared, is not raised. An importer of a name a damaged `export { … }` passed on is told
  that the name is not exported.
- **Who sees the mended tree.** The symbol queries, which read declarations outside the damage and
  what is left inside it. A check of a mended file always ends with its mistake, so nothing is
  built; it hands out no finding's code or payload, and lint, formatting, rename and import tidying
  ask of the written text, which does not parse, and refuse.

The text is cut, not the token stream or the tree: past an open `"` every later string is inside
out, so neither of those shows where the next declaration starts.

**The emitter does not halt.** `compiler/emit_bytes.vl:emitFail` records the first failure,
resets the current output buffer and returns `-1`; emission continues. So every reader of a table
a failed step would have filled bound-checks its index, `compiler/emit_sections.vl:emitProgram`
fails if any failure was recorded, and a probe written on `emitFail` says nothing about a program
that compiles.

**Errors do not cascade.** A failed judgement types its node as the error type (`TyErr`),
assignable to and from anything, so the check continues without reporting the same failure at
every consumer. The error type carries its origin, so a diagnosed error is never reported again.
After a wrong-argument-count error the call is typed by the callee's declared return, not the error
type, so an independent error in what reads the result still reports; the error type would absorb
it. Instance elaboration runs only after a clean check: an instance is elaborated from a well-typed
template, and over an ill-typed program it would report cascades with no cause of their own. A
program with both kinds of error is refused in two rounds, template errors first, and is never
accepted.

**A type mismatch is one sentence.** Every type-mismatch diagnostic at a value position
(argument, binding, store, return or tail, parameter default, push/set/add, condition, range
bound, operator operand, index and key, member-call argument, callback, intrinsic argument,
match pattern) is the sentence `compiler/check_mismatch.vl:explainMismatch` builds, raised
carrying `mismatchData(want)`:
`<pos>: expected <WANT>[ (<members>)], got <ACT>[ — <difference or remedy>]`. A site names its
position and builds no sentence. A position that takes a category rather than a type (a number,
an integer, a list, an iterable, a function, a container, a match scrutinee) uses the same
sentence with the category as WANT, through `compiler/check_mismatch.vl:explainKind`, whose
categories are the closed `KIND_*` enumeration. The note naming where a declared WANT is defined rides the
diagnostic's payload and is rendered last, when the message is read (`compiler/driver.vl:vcDiagMsg`),
so every sentence a later step appends precedes it. One shape, `expected X, got Y`, is what human
and LLM readers already parse, and one renderer gives every position the same quality by
construction. The message must stand alone, since a reader cannot hover.

**Speculative checks.** A quiet probe's diagnostics are rolled back with its other tables, so a
refusal is raised only by the check that keeps its result. The checker is one pass, so a value `if`
typed over a module `let x = null` hole cannot be re-asked after consumers read its join; at the
later top-level fill the join is re-derived, kept when it still fits, and otherwise refused naming
the contract (annotate the binding).

## Interface

- **Producers** (decide a refusal): the checker's rule sites through
  `compiler/check_relate_core.vl:tErr` and its coded forms; the IR's decline channels
  `compiler/ir_build.vl:irBMiss` and `compiler/ir_lower.vl:irLMiss`; the emitter floor
  `compiler/emit_bytes.vl:emitFailAt`; the parser's token-stream rules, such as
  `compiler/parser.vl:expectStmtSep`, lossless through `compiler/ast.vl:dgMarkLossless`, so the
  checker still runs (`compiler/tok_load.vl:vcParseBlocked`).
- **The mended text**: `compiler/mend.vl:mendText` makes it, `compiler/driver.vl:mendBroken` keeps the
  last one of each module and `compiler/driver.vl:mended` hands it to the staging. The one caller is
  `lsp/src/wasmChecker.ts`.
- **The mismatch sentence**: `compiler/check_mismatch.vl:explainMismatch` and
  `compiler/check_mismatch.vl:explainKind` with their position forms, the only builders of a
  type-mismatch sentence at a value position; its payload is `mismatchData`.
  A `void` value an un-annotated callee's discarded tail made carries that callee's note
  (diagnostics.md D2.6, `compiler/check_relate_core.vl:voidCalleeNote`) in both builders;
  `compiler/check_relate_core.vl:voidValueErr` attaches one fix position per link of
  `compiler/check_relate_core.vl:voidCalleeChain`, the callees whose block-body tails are each the
  next's `void` call, ending at a tail with a value; the last link is the `cause` paired with
  `discarded-tail-value`. It also adds the note
  to any void-read sentence the builders did not make, for a value whose type mentions `void`, at
  the raises that go through it. The note's producer finds the `void` call a value reads (through
  `??`, an un-annotated `const`, and a value `if`'s arms, nested ones included) and asks
  `compiler/check_scopes.vl:calleeFnOfDecl` which function it runs;
  `compiler/check_relate_core.vl:voidConstAliasFn` follows un-annotated `const` aliases of a
  function, which no assignment can re-point.
- **Readers** (render or count it): the driver's diagnostic accessors
  (`compiler/driver.vl:diagMsgAt` and siblings) for the CLI and the LSP. `vl build`, `vl run` and
  `vl test` print a refusal through `compiler/cli.vl:cliCompileReport`; it and `vl check`'s
  report share one capture (`cliAddDriverDiag`), one line format (`cliFmtPretty`/`cliFmtConcise`)
  and one summary (`cliFoundLine`), and check's adds findings. Its text report orders and
  pairs entries from the rep table (`cliRepSev`, `cliRepIx`, `cliRepLeads`), never from rendered
  text, so pooling, self-order and dedupe cannot part an error from its explainer or misfile a
  severity (diagnostics.md D4.6);
  `scripts/emit-refusal-sites.vl`.

## Entry points

- `compiler/check_relate_core.vl:tErr`: raise a checker diagnostic at a node.
- `compiler/check_relate_core.vl:tErrCodedData`: the same with a stable code and payload.
- `compiler/check_types.vl:TyErr`: the error type a failed judgement leaves.
- `compiler/check_mismatch.vl:explainMismatch`: the one type-mismatch sentence, at every position a value meets a typed slot.
- `compiler/check_mismatch.vl:explainKind`: the same sentence where the position takes a category of type.
- `compiler/refusal_text.vl:typeNotValueText`: the head of every refusal of a type read as a value.
- `compiler/std_removed.vl:stdRemovedNote`: what to write instead of a name that std has dropped.
- `compiler/check_diag_text.vl:foreignMemberNote`: the sentence for another language's string method on a char literal.
- `compiler/driver.vl:mendBroken`: what an editor asks after a check that a mistake in the text ended.
- `compiler/emit_bytes.vl:emitFail`: the emitter's non-halting floor.
- `compiler/ir_build.vl:irBMiss`: the IR builder's decline.
- `compiler/emit_sections.vl:emitProgram`: fails the compile if any refusal was recorded.

## How it is checked

- `tests/cases/known/` holds each program `vl check` accepts and the emitter refuses, graded by the
  corpus oracle at the outcome it is filed under.
- `scripts/emit-refusal-sites.vl` counts the emit and IR refusal sites and their templates;
  the distinct IR decline templates are an architecture ratchet (`scripts/arch-ratchets.vl`).
- `tests/node/lsp_lossless_recovery_wasm.ts` breaks one declaration at a time and compares the errors
  and the hovers elsewhere with the unbroken file's.
- Wording, and whether a refusal names a contract, is not checked mechanically.

## Prevents by construction

A check-clean program refused later for a reason the design does not give, and one mistake
reported several times in different words. A quick fix or a rename worked out from a file the parser
read only in part. One position wording a type mismatch differently from another,
or a difference or remedy reaching one position but not its neighbour. A statement boundary decided
twice, by the parser and by a later pass, with the two disagreeing. A mistake that blanks an
editor's answers outside the declaration it stands in. A note that names a different
function than the one meant: a name one width suffix away from a name in scope or an export is
answered with that name, never an edit-distance neighbour. In the new core, a name that std has
dropped answered differently by an import, a read, a type and a method call.

## Status

Partial. In today's core an unknown type, and a method missing on anything but a scalar, don't name
what replaced a dropped std name; the new core as the default removes that gap. Checker and emitter refusals are separated; the wording, origin and reason are not
carried as data. The second compile `-O` makes after a refusal is deleted when the emitter
refuses nothing `vl check` accepts.
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: refusals$" tests/cases/known`.
