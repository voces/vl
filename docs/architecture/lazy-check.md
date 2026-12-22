# Lazy check (`lazy-check`)

[Architecture](README.md) › `lazy-check`

**Status:** partial

**Invariant.** Leaving a std function out of the parse or the check changes a compile's cost, and
never what the program does or what a diagnostic about the program says.

Spec: [diagnostics.md D4.7](../spec/diagnostics.md#d4-7) (a check reads, of a dependency, at most
the code the program can reach).

## Scope

The driver leaves std functions out of the parse (`compiler/driver.vl:lazyReach`), then prunes std
function bodies and std global initialisers (`lazyStartSet`). It does neither when the program holds
no std module, when std is the entry, for an editor host (`setLazyCheck`, whose completion reads
every std declaration's checked facts), and for a module check that banks modules (`skArmed`,
`wiLiveNow`), since a banked module holds no pruned body. A module checked with a pruned body is not
banked (`wiBankWhole`). An error inside a std function the program does not reach is reported only
where std is checked whole, as when a std module is the entry.

## How it works

**The spelled names.** `lazyReach` reads the other modules' token streams once, before any parse,
for the names they can reach std by (`stdSpelled`): each name imported from std, followed through
re-exports (`modExportOrigin`), and each member, operator and index spelling
(`compiler/std_reach.vl:stdSpelledIn`), which may pick a std method, getter or overload with no
import. Both steps below start from this one set.

**The parse.** `compiler/std_reach.vl:stdUnreached` walks the std modules' top-level statements,
whose starts the module scan records (the first column outside every brace, so a std module is laid
out as `vl fmt` prints it), and drops each named function no reached statement spells. Every other
statement stays, so everything that runs on import does. Names match by spelling alone across all of
std, a superset of what binding can resolve: a method bound's member is matched by the call that
uses it, and is satisfied only from names in scope. A top-level binding with no annotation is typed
by its uses, so a statement that reads one also reaches each function that mentions it, whether to
write it or to deliver it, by its own name, by an import's alias or by another binding set from it
(`useTyped`). The two calls no token spells are added: a template hole reaches `TPL_RENDER_EXPORT`,
and that reaches `TPL_INTO_EXPORT`; the driver's renames read the same two constants.
`vcLoadToksMod` skips the dropped token ranges, so no node, type or name of a dropped function
exists. An instance that keeps parses for a later compile (`parse_bank.vl`) banks a module with the
ranges left out of it and replays it only for the same ranges, so a reused instance builds the
module a fresh one does.

**Near names.** A "did you mean" search is the one reader that asks for a name the program did not
spell, and it notes itself (`compiler/check_types.vl:nearNamesNote`). When a check that reports
errors ran one and the parse had dropped something, the driver compiles again with std whole
(`STD_RERUN`), so a diagnostic reads the same either way.

**The starting set.** `lazyStartSet` decides which parsed std statements stay unpruned before the
check. Its roots are every std statement that runs on import (anything but a function or a global
`rfDeclName` files) and each function or global whose stem (`rfStem`) is a spelled name.
`reachFirstCompute` then reaches over the std statements alone, with the check's operator picks and
layouts unknown (`rfPreCheckSet`: only a literal global is filed). The other modules' `ImportDecl`s
stay in its list, which tells the reach the program is modular (it is not `single`), so an
import-free std module keeps only what is reached. Every std statement neither reached nor a root
has its body or initialiser pruned (`nodesPrune`).

**The mask.** `compiler/symbols.vl:astPruned` is one entry per node of the arena at prune time:
1 plus the function whose pruned body holds the node, `PRUNE_DECL` at a pruned declaration,
`PRUNE_ASKS` at a declaration a demand may read whose body is not pruned (a held function, a
top-level `let` whose type comes from its uses, a pruned declaration or a function nested in a
pruned body once unpruned), else 0. A declaration the lazy check holds any state for is never 0.
A node minted later answers for the node it copies (`maskOrigin`, through `instTemplateOf` and
`nodeSrcOf`); the live view fixes a minted node's answer at its first read until the next unprune.

**Demand.** Every body a kept site's reference reaches is unpruned and checked before any pass reads
its facts. Every table that maps a site to a declaration records through `siteDeclRecord`, which
calls the checker's `compiler/lazy_check.vl:lazyDemandAt`. A kept site's reference to a pruned
function unprunes its body (`nodeUnprune`), queues it, and replays every reference already recorded
inside it, which may demand more. A site whose declaration the mask leaves at 0 can demand nothing
and skips the call. Reading a top-level binding whose type comes from its uses ([statements.md
S2.2](../spec/statements.md#s2-2)) demands every pruned body that writes or delivers it
(`lazyWritersBuild`), so a declaration's type never depends on what the importer reaches.

**The settling read and the drain.** Pass 2 skips a pruned declaration: a function's signature
is resolved and its statement typed at it, and `lazySkipNote` records the skip. Reading the type
of an unannotated function no check has reached yet (`compiler/check_scopes.vl`, the settling
read) demands it and checks it on the spot. A fact read alone (`fnBodySettleNow`) checks the body
without keeping it (`lazyDemandFact`) until a kept site promotes it. After pass 2, the drain
(`lazyDrainNext`) checks each demanded body pass 2 skipped; a drained body may demand more.

**Demand by union instance.** A std function a union member's instance may specialise
(`compiler/check_union_inst.vl:unionHoldsBody`) holds its body's references to functions: the
starting set's reach does not follow them, and the checker records them without demanding until
the instances settle (`lazyHeldSettleFn`), then demands those of the arms reached
(`lazyRelease`).

**The place sets.** A declaration whose body is still pruned is one no checked body reaches, so
the place sets, the fn-tag walk and the global reach skip it (`declBodyPruned`, `nodePruned`).

**The live view.** From the elaboration on (`liveFreeze`), the passes that walk the arena walk the
nodes outside every pruned body (`liveNodeNext`). A body demanded after that point would be
missed by them, so the driver reports the first such demand as an internal error. The build
guard (`prunedKeptNames`) refuses a function the emitter keeps whose pruned body no check read.

## Cost model

- The spelled names cost one pass over the non-std tokens and one over the import rows, and the
  parse filter one pass over the std tokens and one more over the reached ones. The starting set
  walks the parsed std statements once.
- A std function nothing spells costs its lexing and nothing after it. A compile with a near-name
  diagnostic pays its check twice.
- Pruning fills the mask once and walks each pruned body once.
- A demand walks the one body it unprunes, plus its recorded references.
- `siteDeclRecord`, `declBodyPruned` and `liveNodeNext` answer a node outside every pruned body
  from its own mask entry; only a node minted after the mask follows its copy chain, once per
  unprune.

## Interface

- **Producers:** `compiler/driver.vl:lazyReach` (the spelled names and the parse filter, from
  `compiler/std_reach.vl:stdSpelledIn` and `stdUnreached`),
  `lazyStartSet` (the starting set), `compiler/symbols.vl:nodesPrune`,
  `nodesHold` and `nodeUnprune` (the mask), `compiler/lazy_check.vl:lazyDemand` (demand).
- **Readers:** `vcLoadToksMod` (the parse filter), `modCompileHome` (`STD_RERUN`), `siteDeclRecord`
  (the demand gate), `nodePruned`, `nodePrunedOwner`, `declBodyPruned`, `prunedDecls` (the checker's
  skips and the place sets), `liveNodeNext` (the elaboration's walks), `prunedKeptNames` (the build
  guard).

## How it is checked

- `tests/cases/std/lazy-pruned-signature-union-arm-row.vl` pins a pruned std function typed at
  its signature, and every corpus case that imports std builds with its std bodies pruned.
- `tests/cases/std/lazy-near-name-of-unreached-function.vl` pins a suggestion that names a std
  function the program does not reach.
- `tests/node/parse_replay.ts` holds the modules of an instance with the parse bank on and one with
  it off identical, over programs that reach different std functions, and holds a std binding typed
  by an unreached function to the type it has with std whole.
- `VL_CHECK_COST=1` prints, per std file, the bodies kept, still pruned, and demanded late
  (`compiler/check_stats.vl:csBodyRows`).
- The build guard and the late-demand error turn a missed demand into an internal error, not a
  miscompile.

## Prevents by construction

An unreached std body costing the check its bodies' work or refusing the program; a reached body
going unchecked because no pass happened to read it; a declaration's type depending on which
bodies the importer reaches.

## Status

Partial: built for std bodies; any other dependency is checked whole.
