# Phase-scoped compiler state (`phase-life`)

[Architecture](../README.md) › [Proposals](README.md) › `phase-life`

**Status:** partly built: static release of `[]`/`Map()` tables at emit phases; poisoning and checker/elaboration banks are the named partial.

**Invariant.** Every module-level table of the compiler is released at the entry of the first
phase after the last phase of the running entry that can read it, through the one registry that
resets it per compile, and a read of a released table traps in every build. Built today: a table is
released only when a per-compile reset already clears it and no query export reads it; a read of a
released table gives its initial value, not a trap.

## Prevents by construction

A compile whose live set reaches the heap cap because a finished phase's tables are still
reachable, a payload read of a released checker table, and a reader that silently takes a released
table's emptiness for "no fact".

## How it works

- **One registry.** Each table registers its reset once with its lifetime (the last phase that reads
  it, per entry). Compile start releases every table; a phase entry releases tables whose lifetime
  ended before it. Release happens at the next phase's entry so driver code between phases still
  reads at the earlier level.
- **Phases & query surface.** Entries (`compileSrc`, `modCompile`, `checkSrc`, `checkSrcSym`,
  `lintSrc`, `lintGraph`, `formatSrc`) run front-end, `checkProgram`, then `elabPrepare` /
  `emitProgram` / `emitModule` / `buildCodePayload` (or `lintGraph`), followed by post-compile
  queries (`sym*`, `defAt`, `docAt`, `diag*`, `emitFnSpan*`, `.d.ts`). Lifetimes are per entry.
- **Release rebinds and poisons.** A release replaces the global with a poisoned table (never
  mutating the old object). A released list's element read traps in every build (not a sentinel) so
  bounded length-guarded accessors cannot silently return a sentinel.
- **Phases may re-enter.** A nested re-check stays inside its phase; release occurs only at outer
  phase entries.

## Interface

- **Producer:** `scripts/perf/phase-life.vl` computes static read sets and call-graph lifetimes from
  a `--names` seed. `scripts/perf/phase-release.vl` generates `phaseRelease_<module>` blocks and
  `compiler/phase_release.vl`.
- **Query surface:** every export of `compiler/entry.vl` carries a `// life: <class>` marker
  (`entry`, `post-build`, `lsp`, `setup`, `probe(<setter>)`). Only `post-build` exports keep a
  table alive past an entry; an unmarked export fails generation.
- **Readers:** the driver calls the registry's release at each phase entry and full reset at compile
  start.
- **Per-function emit state** lives in one `FnCtx` created by `fnCtxFresh` per frame builder, never
  read across entries.
- **Owner structs:** a module's table family lives in one unexported struct that the module replaces
  whole, per program (`compiler/emit_rep.vl:msPoolReset`) or per function
  (`compiler/emit_bytes.vl:fbResetLazyFrame`). Readers call the owner's functions, so a reset can't
  miss a column and no other module writes the table. `LazyKeyed` sits outside `FnCtx` because a kept
  unit carries it in its `LazyRows`.

## Entry points

- `compiler/driver.vl:pipelineReset`, `compiler/check_state_reset.vl:checkStateReset`: resets.
- `compiler/driver.vl:compileSrc`, `compiler/driver.vl:modCompile`, `compiler/driver.vl:checkSrc`,
  `compiler/driver.vl:checkSrcSym`, `compiler/driver.vl:lintSrc`, `compiler/driver.vl:lintGraph`,
  `compiler/driver.vl:formatSrc`: releasing entries.
- `compiler/check_pins.vl:checkProgram`, `compiler/emit_sections.vl:elabPrepare`,
  `compiler/emit_sections.vl:buildCodePayload`: phase boundaries.
- `scripts/perf/phase-life.vl:main`: lifetime generator (`--holds` reports payload-holding paths).
- `compiler/name_section.vl:nameUserGlobals`: global-name subsection the generator reads.
- `compiler/emit_elab.vl:elabWorkRelease` and `compiler/inst_delivered.vl:instDeliveredBank`:
  manual release ahead of the registry and its bank.

## How it is checked

- **Per-compile reset:** the generator releases a table only when `emitter-state-audit.vl --names`
  classifies it as cleared by the prologue or a pass, and no `post-build`/`lsp` reader reaches it.
- **Static lifetimes:** `phase-release.vl --check` fails if generated functions drift from committed
  code.
- **Probe arm flag:** probe setters call `phaseProbeArm`, disabling mid-compile releases while armed.
- **Poisoning (not built):** `poisonList`/`poisonMap` will make released reads trap at no hot-path
  cost.

## Status and gaps

Static release of `[]`/`Map()` tables owned by modules `emit_sections` imports is built. Gaps:
- Tables owned by modules before `emit_sections` release only at `emitProgram` entry
  (`phase_release_top.vl`); non-`[]`/`Map()` tables are not yet released.
- `P` struct field names are read from declaration until `--names` emits struct field names.
- `elabWorkRelease` manually releases `ElabWork` before prebuild, serving payload readers through
  `instDeliveredBank` and `elabValueSlotUncalled`; it moves into the registry once FNREP early
  decision banks replace it.
- Payload sub-phases still statically reach checker/elaboration tables through generic readers;
  releasing them requires payload fact banks below.

## Snapshot design: payload banks

After `buildCodePayload` entry, no payload sub-phase reads a checker or elaboration table directly;
it reads a read-only bank produced once at payload entry (`snapshot_<kind>`), whose out-of-key read
traps. Banks are keyed per fact kind (not per sub-phase) over emitted functions/body nodes:

| group (first call from `buildCodePayload`) | what readers ask the checker for | bank |
| --- | --- | --- |
| `irFnrepDecideOnce` | delivered place, uncalled slots, alias substitution (`applyGenAliasTys`, `substTyDeep`) | early-decision record + substituted-type bank |
| `renderGlobalEntries` | held-record rows of global cell layout (`letCellSlot`, `recHeldDecl`), const folds | held-record bank keyed by global |
| `prebuildAgain` | UFCS site targets, return-exit counts (`ufcsSiteTo`, `fnFrameLayout`) | site bank keyed by node |
| `prebuildStarts` | statement positions and keys (`fnPosMo`, `elabKeyAt`, `fnStmtsIndexOf`) | position bank keyed by function |
| `prebuildFns` | instance type facts (`elabGenTy`, `tyAtElabIn`) | substituted-type bank |
| `collectCloThunks` | closure signature keys (`fnSlotCallArgs`) | closure-signature bank |

Each step lands only if `VL_GC_STATS=1` shows >1% peak live reduction and exercises data-dependent
paths (generic aliases, uncalled slots, self-dispatch operators, record-literal globals) with tables
released. Releasing the parser's token list separately requires a compact node-span table.

## How it would be built

1. Generate static lifetime table (`scripts/perf/phase-life.vl`, built).
2. Emit struct field names in `--names` builds; unify `*StateReset` with module releases.
3. Add poisoning release and payload fact banks (delivered-place bank first, then held-record/site,
   then position/instance).
4. Re-measure peak live set and collector-copy bytes.

## Open questions

- Which checker re-entries from emit are real needs vs re-derivations that can be deleted.
- Whether a bank keyed by `(node, instance key)` is smaller than the substitution tables it replaces
  on programs with many generic instances.
- Collector choice (see [`native-backend-design.md`](../../internals/native-backend-design.md)) is
  orthogonal: this page shrinks what any collector copies.
