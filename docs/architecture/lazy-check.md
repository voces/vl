# Lazy check (`lazy-check`)

[Architecture](README.md) › `lazy-check`

**Status:** partial

**Invariant.** Leaving a dependency's function out of the parse or the check changes a compile's
cost, and never what the program does or what a diagnostic about the program says.

Spec: [diagnostics.md D4.7](../spec/diagnostics.md#d4-7) (an error in a
dependency's function the program cannot reach is not reported).

## Scope

A dependency is a std module or a module under another root than the entry's
(`compiler/driver.vl:modIsDep`, diagnostics.md D4.7). The driver leaves dependency functions out of
the parse (`compiler/today_build.vl:lazyReach`), then prunes dependency function bodies (`lazyStartSet`).
It does neither when the program holds no dependency or std is the entry. For an editor host, whose
completion reads every imported std declaration's checked facts (`setLazyCheck`), it does so only to
a module no import reaches. An error inside a dependency function the program does not reach is
reported only where the dependency is checked whole, as when its own module is the entry. A module
of the entry's own project is always read whole, and so is every module but std's on a host that
stages no root.

## How it works

**The spelled names.** `lazyReach` reads the project's token streams once, before any parse, for the
names they can reach a dependency by (`depSpelled`): each name imported from one, followed through
re-exports (`modExportOrigin`), each member, operator and index spelling
(`compiler/dep_reach.vl:depSpelledIn`), which may pick a dependency's method, getter or overload
with no import, and each method a generic's bound names, which a function of that name satisfies.
Both steps below start from this one set.

**A module only a home edge reaches** ([home-methods](home-methods.md)) has no name the project
imports, so more of it is left out: `depNameDecls` lets the parse drop its types and bindings as it
drops functions.

**The parse.** `compiler/dep_reach.vl:depUnreached` walks the dependencies' top-level statements and
drops each named function no reached statement names. Every other statement stays, so everything
that runs on import does. One table holds what a name stands for: the functions declared under it
and the import and re-export lists that give it (`DepLink`), each followed to what it lists. A name
read in a body reaches what it stands for in that body's module, so what another module calls the
same never keeps a function. A member (`x.f`, or a bound's `f(): T`) reaches every function with a
`self` that `f` stands for in any module: no type is known yet, and the type's home module or the
caller's scope may lend it (E11.4, T9.2). `depStream` finds the statements by bracket depth and
line, whatever the layout, and a function is dropped only when its row is exactly one function. The
two calls no token spells are added: a template hole reaches `TPL_RENDER_EXPORT`, and that reaches
`TPL_INTO_EXPORT`; the driver's renames read the same two constants. `vcLoadToksMod` skips the
dropped token ranges, so no node, type or name of a dropped function exists. An instance that keeps
parses for a later compile (`parse_bank.vl`) banks a module with the ranges left out of it and
replays it only for the same ranges, so a reused instance builds the module a fresh one does.

**Bindings typed by their uses.** A top-level binding with no annotation takes its type from its
uses ([statements.md S2.2](../spec/statements.md#s2-2)), and any function that holds its value may
be one of them. A dependency is filtered only when `dep_reach.vl:depFixed` proves that no function
left out can change a binding's type; otherwise it is read whole, and so is every module that
imports it, directly or not (`depOpenDrop`). The proof is per binding: it is annotated, it is a
`const` of a literal or of arithmetic on numbers, or it is such a `let` that is not exported. Only
its own module can name that `let`, so a reached mention of it reaches every function that names it,
each of which must annotate its parameters and hold no lambda or nested function. A spelling the
proof does not know makes the module whole, so it costs time and never an answer. Nothing in such a
module is pruned either. A project module that a dependency imports is held to the same proof.

**Near names.** A "did you mean" search is the one reader that asks for a name the program did not
spell, and it notes the name it looks for (`compiler/check_types.vl:nearNamesNote`). When a check that
reports errors ran one that a dropped function's name could answer (within the search's edit budget,
or the prefix a keyed name starts with), or a module was held out of the merge, the driver compiles
again with the dependencies whole (`DEP_RERUN`), so a diagnostic reads the same either way.

**The starting set.** `lazyStartSet` decides which parsed dependency statements stay unpruned before
the check. Its roots are every dependency statement but a function, and each function whose stem
(`rfStem`) is a spelled name. `reachFirstCompute` then reaches over the dependency statements alone,
with the check's operator picks and layouts unknown (`rfPreCheckSet`: only a literal global is
filed). Every dependency statement neither reached nor a root has its body pruned (`nodesPrune`).

**The mask.** `compiler/symbols.vl:astPruned` is one entry per node of the arena at prune time: 1
plus the function whose pruned body holds the node, `PRUNE_DECL` at a pruned declaration,
`PRUNE_ASKS` at a declaration a demand may read whose body is not pruned (a held function, a
top-level `let` whose type comes from its uses, a pruned declaration or a function nested in a
pruned body once unpruned), else 0. A declaration the lazy check holds any state for is never 0. A
node minted later answers for the node it copies (`maskOrigin`, through `instTemplateOf` and
`nodeSrcOf`); the live view fixes a minted node's answer at its first read until the next unprune.

**Demand.** Every body a kept site's reference reaches is unpruned and checked before any pass reads
its facts. Every table that maps a site to a declaration records through `siteDeclRecord`, which
calls the checker's `compiler/lazy_check.vl:lazyDemandAt`. A kept site's reference to a pruned
function unprunes its body (`nodeUnprune`), queues it, and replays every reference already recorded
inside it, which may demand more. A site whose declaration
the mask leaves at 0 can demand nothing and skips the call. Reading a top-level binding whose type
comes from its uses ([statements.md S2.2](../spec/statements.md#s2-2)) demands every pruned body
that writes or delivers it (`lazyWritersBuild`), so a declaration's type never depends on what the
importer reaches.

**The settling read and the drain.** Pass 2 skips a pruned declaration: a function's signature is
resolved and its statement typed at it, and `lazySkipNote` records the skip. Reading the type of an
unannotated function no check has reached yet (`compiler/check_scopes.vl`, the settling read)
demands it and checks it on the spot. A fact read alone (`fnBodySettleNow`) checks the body without
keeping it (`lazyDemandFact`) until a kept site promotes it. After pass 2, the drain
(`lazyDrainNext`) checks each demanded body pass 2 skipped; a drained body may demand more.

**Demand by union instance.** A dependency function a union member's instance may specialise
(`compiler/check_union_inst.vl:unionHoldsBody`) holds its body's references to functions: the
starting set's reach does not follow them, and the checker records them without demanding until the
instances settle (`lazyHeldSettleFn`), then demands those of the arms reached (`lazyRelease`).

**The place sets.** A declaration whose body is still pruned is one no checked body reaches, so the
place sets, the fn-tag walk and the global reach skip it (`declBodyPruned`, `nodePruned`).

**The live view.** From the elaboration on (`liveFreeze`), the passes that walk the arena walk the
nodes outside every pruned body (`liveNodeNext`). A list read by node number has an entry for every
node, pruned ones included, so a live walk fills only maps and lists of what it met (the self-lint
rule `live-walk-index`). A body demanded after that point would be missed
by them, so the driver reports the first such demand as an internal error. The build guard
(`prunedKeptNames`) refuses a function the emitter keeps whose pruned body no check read.

## Cost model

- The spelled names cost one pass over the project's tokens and one over the import rows, and the
  parse filter a fixed number of passes over the dependencies' tokens. The
  starting set walks the parsed dependency statements once.
- In a dependency `depFixed` proves, a function nothing reached names costs its lexing and nothing after it. A compile with a
  near-name diagnostic a dropped function could answer pays its check twice.
- Pruning fills the mask once and walks each pruned body once.
- A demand walks the one body it unprunes, plus its recorded references.
- `siteDeclRecord`, `declBodyPruned` and `liveNodeNext` answer a node outside every pruned body from
  its own mask entry; only a node minted after the mask follows its copy chain, once per unprune.

## Interface

- **Producers:** `compiler/today_build.vl:lazyReach` (the spelled names and the parse filter, from
  `compiler/dep_reach.vl:depSpelledIn` and `depUnreached`), `depOpenDrop` (the dependencies read
  whole, from `dep_reach.vl:depFixed`), `lazyStartSet` (the starting set),
  `compiler/symbols.vl:nodesPrune`, `nodesHold` and `nodeUnprune` (the mask),
  `compiler/lazy_check.vl:lazyDemand` (demand).
- **Readers:** `vcLoadToksMod` (the parse filter), `modCompileNear` (`DEP_RERUN`), `siteDeclRecord`
  (the demand gate), `nodePruned`, `nodePrunedOwner`, `declBodyPruned`, `prunedDecls` (the checker's
  skips and the place sets), `liveNodeNext` (the elaboration's walks), `prunedKeptNames` (the build
  guard).

## How it is checked

- `tests/cases/std/lazy-pruned-signature-union-arm-row.vl` pins a pruned std function typed at its
  signature, and every corpus case that imports std builds with its std bodies pruned.
- `tests/cases/std/lazy-near-name-of-unreached-function.vl` pins a suggestion that names a std
  function the program does not reach.
- `tests/cases/modules/unreached-dependency-function.vl` pins a library outside std: its unreached
  functions' errors are not reported, whatever its layout, and its statements run.
- `tests/cases/modules/unreached-dependency-function-named-elsewhere.vl` pins the same where other
  modules spell those functions' names, and `err-library-function-reached.vl` that a function
  reached through a renamed re-export, a method, a template or a stored value is still checked.
- `tests/cases/modules/library-function-reached-by-a-bound-or-a-list.vl` pins the functions a bound
  or a home module's renamed re-export reaches with no body naming them.
- `tests/cases/modules/unreached-dependency-function-types-binding.vl` pins library bindings an
  unreached function types, through an accessor, a shared row, a call and a project module.
- `tests/cases/modules/unreached-library-arm-beside-*.vl` pin generic function values returned,
  stored and handed on beside a library's pruned body.
- `tests/node/parse_replay.ts` holds the modules of an instance with the parse bank on and one with
  it off identical, over programs that reach different std functions, and holds a std binding typed
  by an unreached function to the type it has with std whole.
- `VL_CHECK_COST=1` prints, per std file, the bodies kept, still pruned, and demanded late
  (`compiler/check_stats.vl:csBodyRows`).
- The build guard and the late-demand error turn a missed demand into an internal error, not a
  miscompile.

## Prevents by construction

In a dependency `depFixed` proves, an unreached body costing the check its work or refusing the
program because an unrelated module spells its name other than as a member, or has a template where
it is `toString`; a reached body going unchecked because no pass happened to read it; a
declaration's type depending on which bodies the importer reaches.

## Status

Partial: a dependency module nothing reaches is still read (D4.7's planned part), and a dependency
with a binding `depFixed` does not prove is read and checked whole, with every module that imports
it.
