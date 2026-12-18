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
reachable, a payload read of a released checker table, and a reader that silently takes a released table's emptiness for "no fact".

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

- **Banks:** one `snapshot_<kind>` producer per fact kind and one reader accessor, listed in the
  snapshot design.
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

The snapshot design below covers the checker and elaboration tables; none of it is built. The generator and the release of the `[]`/`Map()` tables owned by modules `emit_sections`
imports are built (steps 1 to 3, for those). Its lifetimes agree with the dynamic masks of the
self-compile (nothing it releases is read later), and the rest release little today: the payload phase can statically re-enter the
checker and elaboration (the function-rep decision, the prebuild of instances, a global cell's
layout), so almost every checker and elaboration table can be read there on some input. The
registry (steps 2 to 4) cannot release them by deleting those re-entries: a hold moves to the next
payload sub-phase, which reads the checker through generic readers (`phase-life.vl --holds --cut`
prices a deletion). Releasing them needs each payload sub-phase to read a snapshot of the checker
facts it uses (the snapshot design below). The measurements and the cut list are
[`arch-perf-2026-12.md`](../../internals/arch-perf-2026-12.md) §12.

Gaps today: tables owned by modules the driver reaches before `emit_sections` release at the driver's
entry to `emitProgram` (`phase_release_top.vl`, phase 5 only); tables whose reset is not the prologue
or a pass, and tables not initialised `[]` or `Map()`, are not released;
the phase entry functions are a list in the generator, which refuses to run when a name in it
matches no function, until the release calls become the boundaries it reads; the field names of `P`
come from its declaration, checked against the struct type's field count and each field's kind,
until the emitter writes field names under `--names` (step 2); and the dynamic mask
instrument is not in the tree.

One release is made by hand ahead of the registry, a chosen deviation from the registry invariant above; it moves into the registry when both its banks go: the delivered-place bank with [R4-7](../fnrep/r4-7.md)'s reader 4, which reads the early decision's record, and the uncalled-slot bank (`elabValueSlotUncalled`), which the snapshot design below extends (separate from releasing the checker's tables). The elaboration's working state (`ElabWork`:
the place classes, their declaration index, the inert-type memo and the parameters' hands) is
released in `buildCodePayload` before the prebuild (`compiler/emit_elab.vl:elabWorkRelease`),
behind one accessor that traps once released. The payload's two readers of it read banks taken at
the release: each noted value's uncalled-slot answer, and the delivered place type of every
function value at each key its body is read under (`compiler/inst_delivered.vl:instDeliveredBank`).
A node the banks hold no place type for reads none. The generator still reports a path into the classes, through
`instDeliveredPlace`'s branch taken before the release, which only the released flag excludes; it
goes with the bank in [R4-7](../fnrep/r4-7.md)'s reader 4, which reads the early decision's record after the release.

## Snapshot design: the payload reads banks, not the checker

The registry cannot release a checker or elaboration table at the payload entry, because the
payload's sub-phases reach them through generic readers on data-dependent paths the self-compile
never takes (`phase-life.vl --holds` on the current tree, which counts 16,050 tables: `cliNext` reaches 11,126 of
them in the payload phase, `compileSrc` 9,719; the dynamic mask finds 421 MiB of the self-compile's live set dead at
payload entry and the static table releases 55.6 MiB of it). A release is sound only if every
reader that can run after it reads something that still exists. This design makes that true by
construction: **a fact the payload can ask for is read from a bank taken at the release, and the
table it came from is released.**

- **Invariant.** After the payload entry, no payload sub-phase reads a checker or elaboration
  table. It reads a bank: a read-only, keyed copy of one fact kind, produced by one function at the
  payload entry from the tables about to be released. The checker stays the only writer of a
  fact; each bank is built by one `snapshot_<kind>` function with no other writer, and its reader is
  the one accessor that replaces the table's read. A read of a bank outside its key set traps (never
  a sentinel, which is the silent wrong value this page prevents). Step one's deliverable is
  `phase-life.vl --holds` failing when a payload sub-phase still reaches a released table (today it
  only reports the path), so a reader that bypasses a bank is found by the walk, not by a trap on
  some input. A bank is complete when that check passes with its source tables released.
- **A bank is per fact kind, not per sub-phase.** The holds are many sub-phases reading few kinds:
  the reader chains in the table below end in the same few accessors (`eplSlotDelivered`,
  `kindOf`/`substTyDeep`, `elabKeyAt`/`fnStmtsIndexOf`, held-record rows). A sub-phase
  gives up the checker by its accessor changing its source, so the reader change is the accessor's
  body, not each caller.
- **Rows are the payload's keys, not the checker's.** A bank holds the rows the payload's accessor
  can be asked for: the functions it will emit and the nodes of their bodies. A table keyed by
  every node of the program, of which the payload asks about one function's nodes at a time, is
  the case where a bank is smaller than its source; where a fact is a pure function of other banked
  facts, the bank holds the inputs and the accessor derives it, as `instDeliveredBank` does.
- **The existing bank is the first instance.** `instDeliveredBank` and the banks of
  `elabWorkRelease` already answer the delivered-place and uncalled-slot facts for the classes
  `ElabWork` held; the largest cut (`irFnrepDecideOnce`) ends in `eplSlotDelivered` through
  `elabValueSlotUncalled`, so extending that bank to the FNREP decision's reads is step one and
  carries the group a deletion cannot.

| group (first call from `buildCodePayload`) | dead MiB at entry | what the readers ask the checker for | bank |
| --- | ---: | --- | --- |
| `irFnrepDecideOnce` | 255 | delivered place of a function value, uncalled-slot answers, alias substitution (`applyGenAliasTys`, `substTyDeep`) | the early decision's record ([R4-7](../fnrep/r4-7.md) reader 4), which lives until the payload's last reader, so the registry releases it after the payload; a substituted-type bank keyed by (node, instance key) |
| `renderGlobalEntries` | 32 | held-record rows of a global cell's layout (`letCellSlot`, `recHeldDecl`), constant-fold literal facts | held-record bank keyed by global |
| `prebuildAgain` | 18 | UFCS site targets, return-exit counts (`ufcsSiteTo`, `fnFrameLayout`) | site bank keyed by node |
| `prebuildStarts` | 16 | statement positions and keys (`fnPosMo`, `elabKeyAt`, `fnStmtsIndexOf`) | position bank keyed by function |
| `prebuildFns` | 8 | instance type facts (`elabGenTy`, `tyAtElabIn`) | substituted-type bank |
| `collectCloThunks` | 5 | closure signature keys (`fnSlotCallArgs`) | closure-signature bank |

The sizes are those of `arch-perf-2026-12.md` §12. The sixth hold there, driver code (28 MiB, the
lexer's intern table, read by `lexInternReset`), is not a bank: a reset that rebinds instead of
clearing in place frees it, and it measured 0.13% of peak, so it is left out of the sum (334 MiB,
an upper bound on what the banks release, before their own size). Past these groups the walk finds the generic
readers (`emitStartFnCode`, `irNoteVerifyFacts`, `emitSlotCode` hold 5,324, 1,695 and 898 tables
after the cuts), which the banks above are expected to serve. That is not shown: whether the generic readers
(`kindOf`, `substTyDeep`, `nodeAt`-style) reduce to a handful of fact kinds is the open question
that decides whether this is a bank per kind or the hand-off record again. The difference from that
alternative is the key: a bank is keyed and sized by the payload's accessors, not the checker's
full query surface.

- **What a bank costs, and the gate on each step.** A bank is live memory, and a release's payoff
  is the peak it removes, not the sizes of the tables: releasing the lexer's intern table at
  payload entry lowered the self-compile's peak live set by 0.13%, though the table was in the
  cut list. A step lands with its measured peak and collector-copy delta (`VL_GC_STATS=1` on the
  self-compile and `wasmEmit.vl`), and a step that removes under 1% of peak is not built. The self-compile never takes the
  data-dependent paths (generic aliases, uncalled value slots, self-dispatch operators, record-literal
  globals, the `post-build` and `lsp` exports), so a step also runs a program exercising each path it
  covers, from the distilled cells, with the tables released.
  The ceiling is the 334 MiB in the table against the self-compile's peak of about 1,333 MiB, about
  25% of tables and not a promise of peak, before bank cost; a bank that does not shrink its
  source is not built; the parser's token list (the largest single table, 117.8 MB payload) is a
  separate step that needs a span table first (How it would be built).
- **Order.** Delivered-place bank widening first (255 MiB; the existing bank is the mechanism, and step one
  first checks that `eplSlotDelivered` and `elabValueSlotUncalled` end in it); the
  held-record and site banks next; position and instance banks last, since their readers are the
  generic ones. Each step releases at the payload entry only the tables whose every payload
  reader now reads a bank.
- **What this does not do.** It does not release anything the payload reads directly on its own
  account (emit's own tables), it does not choose a collector, and it does not make the payload
  independent of the checker's query surface after the compile (the `post-build` and `lsp`
  exports keep their tables, as the registry already treats them).

## What static release leaves

The census counts shallow container bytes (element count times element size) at payload entry,
for the tables the table-size probe covers and joins by name to the lifetime table; retained bytes
and a peak delta are not measured. Tables no payload reader reaches (the static release's
remainder: the registry already releases the `[]`/`Map()` tables that are dead by phase) are 25.9
MiB in the self-compile (1.9% of its 1,333 MiB peak) and 10.6 MiB in `wasmEmit.vl` (1.3% of about
827 MiB); none is read after entry. The largest tables are node-indexed `i32[]` arrays (9.3 MiB
each in the self-compile) that stay payload-reachable; about 55 MiB of the top 20 are
payload-reachable but run no read after entry in the self-compile (one program's trace), which
only a bank could release, about 4% of peak. The tables the probe covers total 319 MiB of the peak,
so the 334 MiB ceiling above (retained dead groups, not shallow table bytes) is not a subset of
them; the rest of the peak is heap those tables do not hold, and is the open measurement. Each figure is shallow
and 1.9% to 4%, near the 1% line, so a peak delta from `VL_GC_STATS=1` decides before either is
built; none is built on the census alone.

## The collector shape is the second lever

The copying heap sits at its cap (RSS about 4.15 GB at about 3x the 1.38 GiB peak live set)
whatever the initial heap size, and a run with collection off (`VL_COMPILE_GC=null`) exits with the
heap exhausted, so no collection-free time exists. The self-compile takes about 49 s under V8 (generational: about 4.9 s,
10% of wall, in collection; 2.9 GB peak RSS) against about 68 s under wasmtime (25 copying
collections; 4.2 GB); `wasmEmit.vl` takes 25.6 s against 31.5 s (V8 collection about 2.0 s, 8%).
The V8 share is a generational collector's and the wall difference mixes engine and collector;
the native host's own collection share is not measured, so the size of this lever is unknown.
Releasing tables (above) shrinks both; the collector's shape is the second lever. The checker's and
elaboration's tables are written once and live to the compile's end, and a copying collector
copies them on every cycle: an old space the collector does not copy (non-copying or generational)
would take them out of the per-cycle cost and out of the 2x semispace reserve. This page does not
choose it (Collisions). The bound to measure before a proposal is the bytes that survive two or
more collections, which is the most an old space could stop copying; it is not measured here.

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
exported queries (report §5), so the hand-off would be the whole checker's query surface. The
registry gets the same release with no reader change for the tables only emit's phases read. The
checker's tables are the case the registry cannot cover, and the banks above answer it without
that surface: a bank's surface is the payload's accessors, a handful of fact kinds, and a
bank's reader is the one function that replaces a table's read.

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
  already produced: a re-derived fact needs no bank, and its re-entry is deleted.
- A bank's size against its table's, per fact kind: the sizes in the snapshot table are the
  tables', not the banks'. The first step (the widened delivered-place bank) measures it before the
  later ones are scheduled.
- Whether the generic readers reduce to a handful of fact kinds (the snapshot design's premise).
- Whether a bank keyed by (node, instance key) is smaller than the substitution tables it replaces
  on a program with many generic instances; the self-compile has few.
