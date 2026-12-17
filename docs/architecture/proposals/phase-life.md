# Phase-scoped compiler state (`phase-life`)

[Architecture](../README.md) › [Proposals](README.md) › `phase-life`

**Status:** partly built: static release of the `[]`/`Map()` tables at the emit phases; poisoning and the checker/elaboration tables are the named partial

**Invariant.** Every module-level table of the compiler is released at the entry of the first
phase after the last phase of the running entry that can read it, through the one registry that
resets it per compile, and a read of a released table traps in every build. Built today: a table is
released only when a per-compile reset (the prologue or an emit pass) already clears it and no
query export reads it; a read of a released table gives its initial value, not a trap.

## Prevents by construction

A compile whose live set reaches the heap cap because a finished phase's tables are still
reachable, and a reader that silently takes a released table's emptiness for "no fact".

## How it works

Today every table lives from its first write to the end of the compile: the driver resets all of
them before a compile (`pipelineReset`, each owner's `*StateReset`), and nothing releases one
earlier. So the live set is the sum of every phase's state, and every collection of the copying
heap copies tables no remaining phase reads. Collection time tracks the bytes copied, so a
release saves collector CPU as well as peak heap. The measurements, the expected and measured
savings of both, and the arithmetic are
[`arch-perf-2026-12.md`](../../internals/arch-perf-2026-12.md) §2, §3, §8 and §10.

- **One registry.** The per-compile reset already enumerates the tables. Each table registers
  its reset once, with its lifetime: the last phase that reads it, per entry. The per-compile
  reset is the registry releasing every table at compile start; a phase's entry releases the
  tables whose lifetime ended before it. There is no second list. Release is at the next phase's
  entry, not at the last phase's exit, because the driver code between two phases still reads at
  the earlier phase's level.
- **Phases.** Each entry runs a sequence of phases: the front end (lex, parse, rename),
  `checkProgram`, then for a build `elabPrepare`, `emitProgram`'s passes, `emitModule` and
  `buildCodePayload`, or for `vl check` `lintGraph`. The last phase of every entry is its
  **query surface**: the exports the host calls after the entry returns (`sym*`, `defAt`,
  `docAt`, `diag*`, `emitFnSpan*`, trap-site and `.d.ts` builds, the row and touch dumps,
  `expInf*`). These queries reach most of the checker, so the caller declares, before the
  compile, which of them will follow it; a table only an undeclared query reads is released with
  the rest, and the lifetime row is per (entry, declared queries).
- **Lifetimes are per entry.** `compileSrc`, its module pipeline `modCompile`, `checkSrc`,
  `checkSrcSym` (the LSP's), `lintSrc` and `formatSrc` reach different readers, so a table's
  lifetime is a row per entry, not one phase.
- **Release rebinds.** A release replaces the table's global with a poisoned table; it never
  mutates the old object, so a reference a reader kept elsewhere stays valid and only keeps its
  memory alive.
- **Release poisons.** A released list keeps no element and no longer passes as an empty list:
  its element read traps in every build. A bounded accessor that guards with the list's length
  and returns its sentinel past it reads a released table as an error, never as the sentinel,
  because the sentinel is exactly the silent wrong value (a single-file build's export scan in
  `compileSrc` reads `P.toks` after `elabPrepare`; a runtime read-before-init message and a
  frame's `@file:line` read token text in emit). A length read of a released table either traps or
  returns the pre-release length, so a length guard cannot turn the release into a sentinel. How
  a release poisons at no cost on the hot path (a fresh header whose length is the old one's and
  whose backing is absent, for one) is the build step's choice; the requirement is that the read traps.
- **Phases may re-enter.** A phase that runs again (a re-check inside `checkProgram`) sits inside
  its phase; release happens at a phase's entry, never at an inner stage's.

## Interface

- **Producer:** the lifetime table, one row per (table, entry): the last phase whose static call
  graph, from that entry, reaches a function that reads the table (`scripts/perf/phase-life.vl`).
  `scripts/perf/phase-release.vl` turns it into one generated function per owner module
  (`phaseRelease_<module>`, between `phase-life:begin`/`end`) and the dispatcher
  `compiler/phase_release.vl`; nothing in them is hand-kept. The lifetime list joins the rollback
  registry (`RB_FAMILIES`) on the column names its rollback walk derives.
- **Query surface:** a `// life: <class>` marker beside every export of `compiler/entry.vl`:
  `entry` (a compile entry), `post-build` (may follow any compile), `lsp` (follows a check or
  lint entry only), `setup` (before a compile), `probe(<setter>)` (reads only what the named setter
  armed). Only `post-build` exports keep a table alive past an entry; an export without a marker
  fails the generator.
- **Readers:** the driver, which calls the registry's release at each phase entry of the running
  entry and its full reset at compile start; every build, where a released read traps, naming
  the table.
- **Inputs:** the static read sets: per function, the tables it reads (`global.get`, or the field
  access for a struct of tables such as the parser's `P`), and the call graph. A phase's reads are
  its whole static closure, stopping only at the per-compile reset. Driver code is walked once per
  path: a read is charged at the level its path has reached, a phase call at the higher of that
  level and the phase's own, arms joining at their end, code after a return or an unconditional
  branch dead, a loop walked again from a risen level, and recursion solved as a fixpoint. An
  indirect call reaches every address-taken function of its canonical type. What the walk does not
  model (exception handlers, a declared supertype, an indirect call that reaches a phase) makes
  the generator refuse to run.
  Over-approximation is the safe side: a table lives at least as long as any phase that could
  read it. Tables are named by the seed's global-name subsection, which `--names` builds carry.
- **Per-function emit state** has a lifetime shorter than a phase: a code entry's per-function
  emit state is one `FnCtx`, made by `fnCtxFresh` at its frame builder, and no field is read across
  entries (#13283 step 2).

## Entry points

- `compiler/driver.vl:pipelineReset`: the per-compile reset the registry becomes.
- `compiler/check_state_reset.vl:checkStateReset`: the checker's per-table resets, registered
  with their lifetimes.
- `compiler/driver.vl:compileSrc`, `compiler/driver.vl:modCompile`, `compiler/driver.vl:checkSrc`,
  `compiler/driver.vl:checkSrcSym`, `compiler/driver.vl:lintSrc`, `compiler/driver.vl:lintGraph`,
  `compiler/driver.vl:formatSrc`: the entries whose phase entries release.
- `compiler/check_pins.vl:checkProgram`, `compiler/emit_sections.vl:elabPrepare`,
  `compiler/emit_sections.vl:buildCodePayload`: the phase boundaries.
- `scripts/perf/phase-life.vl:main`: the lifetime generator, and with `--holds` the call path
  that holds each table to the payload phase or later.
- `compiler/name_section.vl:nameUserGlobals`: the global-name subsection the generator reads.
- `compiler/emit_elab.vl:elabWorkRelease` and `compiler/inst_delivered.vl:instDeliveredBank`:
  the one release made ahead of the registry, and the bank it reads from.

## How it is checked

- **Per-compile reset.** The generator releases a table only when `emitter-state-audit.vl --names`
  classifies it as cleared by the prologue or a pass (the audit ignores the generated blocks), so a
  release never empties state the next compile would have kept; a table with a `post-build` or `lsp`
  reader is never released, because such an export may run on the instance after a compile.
- **Static lifetimes.** The lifetime is the last phase whose static call graph reaches a reader,
  so it is right for every input, not only the inputs a corpus covers. A refresh whose
  generated functions differ from the committed ones fails (`phase-release.vl --check`, in the
  full tier), naming the file.
- **The arm flag.** A probe setter calls `phaseProbeArm` first; a compile on an instance whose flag
  is set releases nothing, so a probe never reads a released table.
- **Poisoning (not built).** A release rebinds to the table's initial value, so a reader the walk
  missed reads an empty table, not a trap. The named partial: a `poisonList`/`poisonMap` intrinsic
  that builds the old length over a zero-length backing makes the read trap at no read-path cost; it
  is its own step, because it touches the rep layer.
- **The dynamic masks** (a seed rewrite recording, per table and per field, which phases of which
  entry read it, over the corpus and each entry) only report the retention the static
  over-approximation keeps.
- **The measure.** The heap walk at forced collections at phase entries reports the live bytes
  held by tables past their last phase. It is zero when the invariant holds.

## Status and gaps

The generator and the release of the `[]`/`Map()` tables owned by modules `emit_sections`
imports are built (steps 1 to 3, for those). Its lifetimes agree with the dynamic masks of the
self-compile (nothing it releases is read later), and the rest release little today: the payload phase can statically re-enter the
checker and elaboration (the function-rep decision, the prebuild of instances, a global cell's
layout), so almost every checker and elaboration table can be read there on some input. The
registry (steps 2 to 4) cannot release them by deleting those re-entries: a hold moves to the next
payload sub-phase, which reads the checker through generic readers (`phase-life.vl --holds --cut`
prices a deletion). Releasing them needs each payload sub-phase to read a snapshot of the checker
facts it uses, which is a design of its own. The measurements and the cut list are
[`arch-perf-2026-12.md`](../../internals/arch-perf-2026-12.md) §12.

Gaps today: tables owned by modules the driver reaches before `emit_sections` release at the driver's
entry to `emitProgram` (`phase_release_top.vl`, phase 5 only); tables whose reset is not the prologue
or a pass, and tables not initialised `[]` or `Map()`, are not released;
the phase entry functions are a list in the generator, which refuses to run when a name in it
matches no function, until the release calls become the boundaries it reads; the field names of `P`
come from its declaration, checked against the struct type's field count and each field's kind,
until the emitter writes field names under `--names` (step 2); and the dynamic mask
instrument is not in the tree.

One release is made by hand ahead of the registry, a chosen deviation from the registry invariant above; it moves into the registry when FNREP's decision reads a delivered-place fact (separate from releasing the checker's tables). The elaboration's working state (`ElabWork`:
the place classes, their declaration index, the inert-type memo and the parameters' hands) is
released in `buildCodePayload` before the prebuild (`compiler/emit_elab.vl:elabWorkRelease`),
behind one accessor that traps once released. The payload's two readers of it read banks taken at
the release: each noted value's uncalled-slot answer, and the delivered place type of every
function value at each key its body is read under (`compiler/inst_delivered.vl:instDeliveredBank`).
A node the banks hold no place type for reads none. The generator still reports a path into the classes, through
`instDeliveredPlace`'s branch taken before the release, which only the released flag excludes; it
goes once FNREP's decision reads a delivered-place fact produced before the payload.

## How it would be built

1. Generate the static lifetime table (per-function read sets and the call graph, from the
   seed). Built: `scripts/perf/phase-life.vl`.
2. Name struct fields in `--names` builds, so the generator reads `P`'s layout from the seed.
   Make each `*StateReset` call its module's release, so a table has one reset path.
3. Release at each phase entry of each entry (built for `emitModule` and the payload), and add
   the poisoning release.
4. Re-measure the peak live set and the bytes the collector copies.

The parser's token list is the largest single table whose release needs a reader change first:
the export scan, the read-before-init message, the frame's `@file:line`, trap-site rows and
lint read token text after the checker. Each reads a span, so a compact span table (start, end
and line per node) produced at parse would replace those readers, and the token list would then
end at `checkProgram` on a build.

## Alternatives

**An explicit hand-off record per phase**: each phase returns the state the next one may read,
and anything not handed off is unreachable, so a later reader cannot name it at all. That is
retention by construction without a registry, but emit reads the checker through most of its
exported queries (report §5), so the hand-off would be the whole checker's query surface. The registry gets the
same release with no reader change.

## Collisions

- [`place-solve`](place-solve.md) and [`built-ty`](built-ty.md) move facts from emit to the
  checker, lengthening check-to-emit lifetimes; the generated lifetime table absorbs that.
- README §4 "State is reset per compilation" becomes this page's invariant; §3's "bounded
  accessors that return a declared sentinel past their length" gains the exception that a
  released table traps.
- The collector itself: [`memory-gc-design.md`](../../internals/memory-gc-design.md) and
  [`native-backend-design.md`](../../internals/native-backend-design.md) (an arena with bulk free)
  cover collector choice. This page reduces what any collector copies; it does not choose one.

## Open questions

- Which re-entries of the checker from emit are a real need and which re-derive a fact the checker
  already produced. Deleting a re-entry shortens a lifetime only when no later payload sub-phase
  reads the same table through a generic reader; otherwise a shorter lifetime needs each
  sub-phase to read a snapshot of the checker facts it uses.
