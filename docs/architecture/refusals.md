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
- **Driver codes are internal.** The driver's return codes (1 parse, 2 type, 3 emit) are not the
  CLI's exit codes: the host maps all three to exit 1, "a compile error"
  ([diagnostics.md §D5.1](../spec/diagnostics.md#d5-1)); only a compiler trap or an invalid
  module exits 70. A refusal after a clean `vl check` is a defect by this page's rule, not by its
  exit code.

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
`compiler/check_diag_text.vl:typeNotValueText`, which the undeclared-name note, `typeof` and a
member read on a type all read. Another language's spelling is one table,
`compiler/check_diag_text.vl:FOREIGN_NAMES`, keyed on the spelling and the receiver class (an
undeclared name, or a member read on a char literal through un-annotated `const`s); the
undeclared-name read and the member floor (`compiler/check_demands.vl:memberFloorErr`) read it.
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
A cast of a literal is one note, `compiler/check_operators.vl:litCastHint`, which every cast
refusal reads (the numeric-only, the armless-target and the union-member one): it fires where every value the operand yields is a fresh literal
(`compiler/check_fit_rules.vl:freshLitValue`) and the delivery relation takes it at the target as
written (`compiler/check_assignable.vl:fitsExprAsWritten`), so its advice to drop the cast holds.
A cast that does nothing is one refusal, `compiler/check_demands.vl:redundantCastRaise`: the
operand already has the target's type, or is a record contained in a record target that it
delivers to as written (`compiler/check_operators.vl:castRecordContained`, reading the same
`fitsExprAsWritten`); an operand typed by a type parameter is not judged at an instance, and a
contained record the rule leaves is handed back as itself (`castRecordFitAt`).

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
  (`compiler/driver.vl:diagAt` and siblings) for the CLI and the LSP. `vl build`, `vl run` and
  `vl test` print a refusal through `compiler/cli.vl:cliCompileReport`; it and `vl check`'s
  report share one capture (`cliAddDriverDiag`), one line format (`cliFmtPretty`/`cliFmtConcise`)
  and one summary (`cliFoundLine`), and check's adds findings. Its text report orders and
  pairs entries from the rep table (`cliRepSev`, `cliRepIx`, `cliRepLeads`), never from rendered
  text, so pooling, self-order and dedupe cannot part an error from its explainer or misfile a
  severity (diagnostics.md D4.6);
  `scripts/emit-refusal-sites.vl` and `scripts/capability-probes.vl`.

## Entry points

- `compiler/check_relate_core.vl:tErr`: raise a checker diagnostic at a node.
- `compiler/check_relate_core.vl:tErrCodedData`: the same with a stable code and payload.
- `compiler/check_types.vl:TyErr`: the error type a failed judgement leaves.
- `compiler/check_mismatch.vl:explainMismatch`: the one type-mismatch sentence, at every position a value meets a typed slot.
- `compiler/check_mismatch.vl:explainKind`: the same sentence where the position takes a category of type.
- `compiler/check_diag_text.vl:typeNotValueText`: the head of every refusal of a type read as a value.
- `compiler/check_diag_text.vl:foreignMemberNote`: the sentence for another language's string method on a char literal.
- `compiler/emit_bytes.vl:emitFail`: the emitter's non-halting floor.
- `compiler/ir_build.vl:irBMiss`: the IR builder's decline.
- `compiler/emit_sections.vl:emitProgram`: fails the compile if any refusal was recorded.

## How it is checked

- `scripts/capability-probes.vl` (gate row "capability probes"): each probe is a program
  `vl check` accepts; a refusal is a clause-2 violation and a silent wrong answer a clause-1 one.
  `--live-sites` pins the refusal literals known to be reachable.
- `scripts/emit-refusal-sites.vl` re-derives the emit and IR refusal populations by template;
  the distinct IR decline templates are an architecture ratchet (`scripts/arch-ratchets.vl`).
- `scripts/goal-scoreboard.vl` counts programs that run; it is a lower bound on the probe runner.
- Wording, and whether a refusal names a contract, is not checked mechanically.

## Prevents by construction

A check-clean program refused later for a reason the design does not give, and one mistake
reported several times in different words. One position wording a type mismatch differently from another,
or a difference or remedy reaching one position but not its neighbour. A statement boundary decided
twice, by the parser and by a later pass, with the two disagreeing. A note that names a different
function than the one meant: a name one width suffix away from a name in scope or an export is
answered with that name, never an edit-distance neighbour.

## Status and gaps

Partial: checker and emitter refusals are separated, but the wording, origin and reason are not
carried as data.
- `voidConstAliasFn` is a second answer to which function a name runs, beside `calleeFnOfDecl`;
  removed when `calleeFnOfDecl` follows an un-annotated `const` alias of a function.
- A code point that is not a char literal (`s[i]`, `for ch in s`, a list element) carries no
  provenance, so another language's string method on it gets the `std:fmt` import note.
- A contained record the redundant-cast rule leaves (an instance, or one whose field storage keeps
  it from delivering as written) is handed back typed as itself, not as the target; removed when
  `castRecordFitAt` answers the target there.
- `fitsExprAsWritten` judges a literal's own type before a binding adopts it, so a record literal
  omitting a nullable field (`{ x: 1 } as R`, `R` with `y: i32 | null`) gets no literal-cast note
  though the annotation takes it; removed when the shape-adapter judgement reads the adopted type.
- The statement-separator refusal is withheld where another error lies on its line, and compares
  that error's line without its module, so in a module graph an error in another module on the
  same line number withholds it; the program is refused by that error all the same.
- Shared mismatch helpers render a sentence without the call node or the contract, so a refusal
  names the types, not the rule.
- Each site chooses its raise: a site that calls `tErr` with a rendered sentence drops
  `mismatchData`, so the payload is per site, not by construction. The member-argument
  (`memberArgErr`) and argument (`argMismatchErr`) raises attach it.
- Refusals that keep a sentence of their own, as separate contracts: `print`'s domain
  (`compiler/check_diag_text.vl:printRefRefusal`), a function delivered where its parameters'
  container operations are not met (`compiler/check_demands.vl`, "cannot be delivered as"), a
  store through a union whose member stores it differently (`compiler/check_operators.vl`), and
  the container-variance refusals in `compiler/check_fit_rules.vl`; each takes the renderer's
  type spelling.
- Deferred re-checks (`binCstrRefusalText`, `argFlowErr`, the hole-link and null-started `let`
  deliveries) have no source node, so ACT is the type, not the literal, and some have no position.
- Remedies appended after the renderer (`tErrWant`'s constant and brace notes, `tErrPush`'s
  narrowing and adoption notes, the literal-default notes) are outside its two-part cap.
- A design refusal whose answer depends on a generic's pin (a stored record a template's join
  widens in place at one pin) has no deferred row the call asks, so the emitter refuses it; removed
  by a bound row carrying the arm's delivery to the call ([`hole-infer`](hole-infer/README.md)).
- Error types do not record whether they were diagnosed, so a cascade can re-report.
- Some relation judgements are boolean, so the reason a relation failed is lost before the
  sentence is written.
- The checker still has a capability channel (the `unsupported-lowering` code) that names a
  mechanism rather than a contract.
- The IR's decline channels let an unhandled case refuse instead of being unrepresentable
  ([`ir-closed`](ir-closed/README.md)).

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- wording: from `docs/internals/emit-refusal-wording-2026-09.md`
- check-reject-grading: from `docs/internals/check-reject-audit-2026-09.md`
- reachability: from `docs/internals/emit-refusal-reachability-2026-09.md`
