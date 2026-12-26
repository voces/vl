# Phase-scoped compiler state (`phase-life`)

[Architecture](README.md) › `phase-life`

**Status:** partial

**Invariant.** Every module-level table of the compiler is released at the entry of the first
phase after the last phase of the running entry that can read it, through the one registry that
resets it per compile, and a read of a released table traps in every build.

## Prevents by construction

A compile whose live set reaches the heap cap because a finished phase's tables are still
reachable, a payload read of a released checker table, and a reader that silently takes a released
table's emptiness for "no fact".

## How it works

- **Lifetimes.** Each table's lifetime is the last phase that reads it, per entry. The phases rank
  `front`, `check`, `lint`, `elab`, `passes`, `emitModule`, `payload`. Entries (`compileSrc`,
  `modCompile`, `checkSrc`, `checkSrcSym`, `lintSrc`, `lintGraph`, `formatSrc`) run the front end
  and `checkProgram`, then `elabPrepare`, `emitProgram`, `emitModule` and `buildCodePayload`,
  followed by post-compile queries (`sym*`, `defAt`, `docAt`, `diag*`, `emitFnSpan*`, `.d.ts`).
- **Release at the next phase's entry.** A table that no later phase and no post-build query
  reads is rebound to a poisoned table at the entry of the phase after its last reader, so driver
  code between phases still reads it. Compile start resets every table.
- **Phases may re-enter.** A nested re-check stays inside its phase; release happens only at outer
  phase entries.
- **Probes.** A probe setter arms a flag first, and a compile with the flag armed releases nothing.
- **Owner structs:** a module's table family lives in one unexported struct that the module replaces
  whole, per program (`compiler/emit_rep.vl:msPoolReset`) or per function
  (`compiler/emit_bytes.vl:fbResetLazyFrame`). Readers call the owner's functions, so a reset can't
  miss a column and no other module writes the table. `LazyKeyed` and `LazyPlans` sit outside
  `FnCtx` because a kept unit carries them in its `LazyRows`.
- **Per-function emit state** lives in one `FnCtx` created by `compiler/gen_state.vl:fnCtxFresh`
  per frame builder, never read across entries.

## Interface

- **Producer:** `scripts/perf/phase-life.vl` computes static read sets and call-graph lifetimes from
  a `--names` seed. `scripts/perf/phase-release.vl` writes one `phaseRelease_<module>` function per
  owner module and the dispatchers `compiler/phase_release.vl` and `compiler/phase_release_top.vl`.
- **Query surface:** every export of `compiler/entry.vl` carries a `// life: <class>` marker
  (`entry`, `post-build`, `lsp`, `setup`, `probe(<setter>)`). Only `post-build` exports keep a
  table alive past an entry; an unmarked export fails generation.
- **Readers:** `compiler/emit_sections.vl:phaseAt` calls `compiler/phase_release.vl:phaseEnter`
  and releases `emit_sections`' own tables; `compiler/today_build.vl:phaseTop` calls
  `compiler/phase_release_top.vl:phaseEnterTop` and the driver's own release.

## Entry points

- `compiler/today_build.vl:pipelineReset`, `compiler/check_state_reset.vl:checkStateReset`: resets.
- `compiler/check_pins.vl:checkProgram`, `compiler/emit_sections.vl:elabPrepare`,
  `compiler/emit_sections.vl:buildCodePayload`: phase boundaries.
- `compiler/phase_life.vl:phaseProbeArm`: the probe flag.
- `compiler/ast.vl:tokStreamPack`: token stream to columns.
- `scripts/perf/phase-life.vl:main`: lifetime generator.
- `compiler/name_section.vl:nameUserGlobals`: global-name subsection the generator reads.
- `compiler/emit_elab.vl:elabWorkRelease` and `compiler/inst_delivered.vl:instDeliveredBank`:
  manual release ahead of the registry and its bank.

## How it is checked

- **Per-compile reset:** the generator releases a table only when `emitter-state-audit.vl --names`
  classifies it as cleared by the prologue or a pass, and no `post-build`/`lsp` reader reaches it.
- **Static lifetimes:** `phase-release.vl --check` fails if generated functions drift from committed
  code.

## Status and gaps

- **No poisoning.** A release rebinds a table to its initial value, so a read after release gives
  that value, not a trap. Deleted when release rebinds to a poisoned table whose element read
  traps (`poisonList`/`poisonMap`).
- **Only `[]`/`Map()` tables release.** Tables of modules ahead of `emit_sections` release only at
  the `emitModule` rank (`phase_release_top.vl`). Deleted when the generator releases every
  table kind at every phase entry.
- **Release and reset are two writers.** Each module's generated `phaseRelease_<module>` sits
  beside its hand-written `*StateReset`. Deleted when the generator emits the module's reset and
  the release calls it.
- **One-shot release.** An instance that builds once (`setOneShot`) drops the module and entry
  token banks at the emitter's entry, moves the token stream to columns and empties what only the
  check reads (`compiler/check_pins.vl:checkedDrop`), by hand in `phaseTop`; the second compile
  `compileSrc` may make for `-O` scans the sources again. Under `VL_COMPILE_GC=null`, which frees
  nothing, the columns are extra. Deleted when the generated `phaseRelease_driver` does both.
- **`P` struct fields** are read from the declaration until `--names` emits struct field names.
- **`elabWorkRelease`** releases `ElabWork` by hand before prebuild, serving payload readers through
  `instDeliveredBank` and `elabValueSlotUncalled`; it moves into the registry once FNREP's early
  decision banks replace it.
- **Payload sub-phases read checker and elaboration tables** through generic readers, so those
  tables live to the payload. Releasing them needs payload fact banks: after `buildCodePayload`
  entry, each sub-phase reads a read-only bank made once at payload entry, keyed per fact kind,
  whose out-of-key read traps.

| group (first call from `buildCodePayload`) | what readers ask the checker for | bank |
| --- | --- | --- |
| `irFnrepDecideOnce` | delivered place, uncalled slots, alias substitution (`applyGenAliasTys`, `substTyDeep`) | early-decision record + substituted-type bank |
| `renderGlobalEntries` | held-record rows of global cell layout (`letCellSlot`, `recHeldDecl`), const folds | held-record bank keyed by global |
| `prebuildAgain` | UFCS site targets, return-exit counts (`ufcsSiteTo`, `fnFrameLayout`) | site bank keyed by node |
| `prebuildStarts` | statement positions and keys (`fnPosMo`, `elabKeyAt`, `fnStmtsIndexOf`) | position bank keyed by function |
| `prebuildFns` | instance type facts (`elabGenTy`, `tyAtElabIn`) | substituted-type bank |
| `collectCloThunks` | closure signature keys (`fnSlotCallArgs`) | closure-signature bank |

Each bank lands only if `VL_GC_STATS=1` shows a peak live reduction over 1% and the data-dependent
paths (generic aliases, uncalled slots, self-dispatch operators, record-literal globals) run with
the tables released. Releasing the packed token stream needs a compact node-span table.

## Open questions

- Which checker re-entries from emit are real needs and which are re-derivations that can be deleted.
- Whether a bank keyed by `(node, instance key)` is smaller than the substitution tables it replaces
  on programs with many generic instances.
- Collector choice (see [`native-backend-design.md`](../internals/native-backend-design.md)) is
  orthogonal: this page shrinks what any collector copies.
