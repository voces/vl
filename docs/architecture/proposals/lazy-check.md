# Lazy dependency check (`lazy-check`)

[Architecture](../README.md) › [Proposals](README.md) › `lazy-check`

**Status:** built for `std:` modules: the settling read, the mask, the starting set, the demand
(`compiler/lazy_check.vl`), the drain, the build guard and the bank rule; the one writer
(`compiler/symbols.vl:siteDeclRecord`) in part. Not built: the scan lint (its own step); the
check-mode guard over the site tables; the internal error for a read or a demand after pass 2
(such a read does not settle, and the build guard names a body it leaves unread); a hole-receiver
overload site recording its whole row (only `ovInstNote`'s pick is recorded); the settle steps'
candidate picks; an integer template hole whose type closes after pass 2; the summary readers other than
`fnWriteShapes` (`fnWriteEffects`, the escape and capture summaries) do not settle yet. `getSiteBank`'s one
caller records beside it, since `check_places.vl` imports only `ast.vl`. `setMemberInfer`
(`check_relate_core.vl`) keeps its check of a set member's pre-pass hole result: a set member is
always a recorded reference, so the demand has unpruned it. The owner ruled the feature in (open-rulings.md "lazy-dependency-check"); the coordinator
set its scope and ruled on-demand checking the design.

**Spec it would change:** [diagnostics.md D4.2](../../spec/diagnostics.md#d4-2) and
[D4.7](../../spec/diagnostics.md#d4-7): a check reports its project's errors and the errors of the
dependency code it reads. [D2.4](../../spec/diagnostics.md#d2-4) is unchanged: what the check
accepts builds and runs.

**Invariant.** No check fact is derived from a pruned body or initialiser, and no emitted function
or global from one no kept site demanded (`lazyUnkept`). A body stays pruned only while no site's
reference, in any table that maps a site to a declaration, names its declaration, and fact-only
while no kept site's does.

## Prevents by construction

A body the program can run, or a signature the program reads, that was never checked. Every way a
site comes to refer to a declaration, spelled in the source or picked by the checker (a call by
name, a UFCS call, an overload or operator pick, a getter for `.prop`, a template hole's renderer,
a bound's witness, an instantiation), is recorded through one writer; recording a reference from a
kept site to a pruned declaration checks that body, and everything already recorded inside it,
first. So a skipped body cannot be called, copied, or have its inferred return read, whatever the
reach before the check found. As a consequence, a compile stops paying to check dependency code it
never reaches.

## Scope

- **Eager:** the project, every module whose root ([modules.md M3.7](../../spec/modules.md#m3-7):
  the nearest `vl.json` or `.git`) is the entry's. A module with no root belongs to the project of
  an entry with no root. Every project body is checked, so an author sees every error in the code
  they edit. VL has no package concept; the root is the boundary it already has.
- **Lazy:** a `std:` module, and a module under another root.
- **An editor checks std whole.** Completion and hover read every std declaration's checked
  facts, and a banked module holds no pruned body, so the LSP host turns the lazy check off
  (`setLazyCheck`), and a compile with the check-skip or interface bank armed keeps every body.
- **A `std:` entry is eager whole.** `scripts/lint-self.sh` checks every `std/` file as its own
  entry, so every std body is checked in CI.

## Interface

- **The mask:** `nodesPrune` in `compiler/symbols.vl` marks every node of a function's body or a
  global's initialiser (`prunableOf`); `nodePruned(ix)`
  answers it, following a minted node to the node it was copied from, and `nodeUnprune(body)`
  clears one body. Pass 2 still resolves a pruned function's signature (`fnDeclResolveSig`), so every fact a
  signature carries, such as the union rows the emitter mints from a parameter or return
  annotation, is the eager one's whatever is pruned.
- **The starting set (an optimisation):** before the check, `compiler/driver.vl:modCompile` runs
  `compiler/emit_reach_first.vl:reachFirstCompute` over the merged program, reading only the parse
  tree. Its roots are every statement of an eager module and every top-level statement of a lazy
  one but a function declaration and a literal global: one whose initialiser holds only literals,
  at a scalar or a list of scalars (`global_reach.vl:rfDroppableGlobal`, asked before the check).
  Running such an initialiser is unobservable, so leaving it to its readers keeps
  [modules.md M6.1](../../spec/modules.md#m6-1); an initialiser with an operator stays a root,
  since a declared operator may run code. A lazy body or literal initialiser it does not reach is
  pruned, and a pruned global is never built. It has
  no arm for a reference the checker picks; a miss costs time, never correctness. It does not
  follow a template's renderer name: the renderer is a reference only a hole that keeps its call
  makes ([lexical.md L7.3a](../../spec/lexical.md#l7-3a)), so the hole site records it. After the
  check, the same reach drops each declaration whose body is still pruned, so a spelled name
  reaches only code the check saw.
- **One writer of site references:** every table that maps a site to a declaration is written
  through `siteDeclRecord(site, decl)`: the binder's and the checker's `identSet`, `identFromDecl`
  and `identFrom`; `memberDeclSet` (UFCS calls, overload and type-bound picks); `opSiteBank`
  (operator picks); `getSiteBank` (getters, resolved when the read is checked); and the template
  hole's renderer, recorded at the hole site once the hole is typed, unless the hole rewrites the
  call away (a `string` hole); the binder's binding of the renderer demands nothing until then. A per-instance pick records its candidates when the check records the pin:
  a hole-receiver overload site records every declaration in its overload row, and a hole-typed
  template hole records the renderer of each pinned type as the pin is noted; the per-instance
  pick tables (`ovInstPickDecl`, the UFCS instance picks) are written through the same writer. A
  hole-typed pick site also records, in pass 2, the candidates for every type a settle step may
  close that hole to: the numeric defaults, the `null` and empty-collection defaults, and each type
  the hole was pinned to in pass 2. A type a settle step makes by joining them renders and picks
  by its members, each already recorded, so no settle step demands.
- **The keep predicate:** `lazy_check.vl:lazyUnkept(d)`, pruned or fact-only, is what the reach
  after the check (`rfPushLive`) and emit's capture scan read; a fact read (`lazyDemandFact`) checks
  a body without keeping it.
- **The demand:** when `siteDeclRecord`'s site is not pruned and its declaration's body is, it
  clears the body's mask and queues the declaration; a record made by the binder, before the
  check, can do no more. From pass 1.5, reading the type of an unannotated function declaration
  whose return is pending through the binding field `layerTyOf` and `slotTyAt` share
  (`compiler/check_scopes.vl`, under `declTyOf`, `moduleNameTyOf` and `narTyAtDepth`) settles it
  through `compiler/check_calls.vl:fnSettle` (unprunes and checks it first), unless it is on the
  inference stack or its own check is in progress. A read that only plans the check order reads
  through `layerTyPeek`, which settles nothing. A call holds the settle while it reads its callee and
  settles after staging its argument holes, where a pre-pass hole result settles too. A function
  read as a value settles its own instance copy through the same `fnSettle`. `checkHandedFns`
  stays: it checks a handed-over body whose return is already known, which the demand covers
  under the lazy check. A pending return settles under a quiet read too, at the reader's quietness. A read of a body's check facts settles a demanded body pass 2 skipped, whatever its return (`check_scopes.vl:fnBodySettle`): a summary walks the calls the check resolves, so an unchecked body's summary would be opaque.
  Dropping the quiet run may drop the body's facts and, for a nested function, its return; the
  body's facts come from a loud check, its statement in pass 2 for an eager body. The settle's
  unprune and queue entry survive a dropped quiet run, and the drain checks every queued body
  loudly, whatever record a quiet settle left. A read after pass 2 that finds a function still
  unchecked (the bank's interface hash included) is an internal error.
  Recording a reference to a top-level binding demands every body that can decide it: for a
  `let`, whose type comes from its uses ([statements.md S2.2](../../spec/statements.md#s2-2)),
  every body that refers to it; for a `const`, every body that writes a path under it, which can
  widen a field or set its function tag. The bodies come from one index of the pruned bodies,
  built on the first such read (`lazy_check.vl:lazyWritersBuild`), so a binding's type never
  depends on what its importer reaches. Unpruning a body also demands every reference
  already recorded inside it, so the demand is a closure over the recorded tables, not over write
  events: a reference the binder recorded while its body was still pruned is replayed when that
  body is kept. The replay reads the tables written before the check (`identDeclOf`, `memberDeclOf`);
  the checker writes the others only at sites it checks, and it checks no pruned site.
- **The drain:** pass 2 skips a top-level function whose body is pruned (`lazySkipNote`); each
  queued body pass 2 skipped is checked as its statement, through pass 2's own
  `progCheckCalleeFirst`, until the queue is empty. The drain ends pass 2,
  before the settle steps (open-hole defaults, the inferred-return record, the getter walk), so a
  drained body is settled as an eager one is. No step after pass 2 records a reference to a pruned
  body (the getter rewrite re-records what `getSiteBank` demanded), and a demand after pass 2, by
  the settle steps, elaboration or the monomorphiser, is an internal error. Where the check runs
  per root ([`mod-check`](mod-check.md)), the drain runs per root and the union settle waits for
  the last root's drain, since a later root's instances decide which arms are reached; a served
  set's body that the rest's run demands is drained in that run's pass 2 and goes through its
  settle steps; it decides no type the set declares.
- **Which scans skip the mask:** those [the live view](#the-live-view) puts on it; its eager
  passes read every body.
- **The interface bank:** `compiler/driver.vl:wiBankWhole` banks a module only when none of its
  bodies is pruned at bank time. Keying the bank by the mask would serve a module checked for one
  importer to another whose reach differs; a module that is never banked is always re-checked, and
  lazily, so not banking it is the simpler rule.
- **The guards:** under every build, a function the emitter's reach keeps (`dfeByRef`), followed
  through copies to its declaration, that the driver pruned and no check has read since
  (`pruneBodyRead`) is an internal error naming it (`compiler/driver.vl`, after `emitProgram`).
  Under `vl check`, the same test runs over every site table after the drain. Both assert the
  invariant; the one writer and its closure make it hold.

## Demand by union instance

**Family.** A call that hands a union parameter one exact member checks, demands and emits the
arms that member cannot reach: `toString(n)` with `n: i32` checked and emitted `std:fmt`'s float
renderers. The same holds for every non-generic function with such a parameter, not only `toString`.

**Mechanism: hold, then settle by the member's liveness.**

1. **Hold.** A std function whose annotated parameter is an `is` operand in its body, of at most
   `UNION_INST_CAP` nodes (`check_union_inst.vl:unionHoldsBody`, by name so it runs before bind),
   holds its body's references. The driver marks every such function (`nodesHold`); a kept one
   holds from each pass's start, a pruned one when demanded. The start set's reach (`emit_reach_first.vl`) does not reach a
   function by a name under a held body, and the callee-first order (`weFnRefs`) skips held nodes.
   `lazyDemandAt` records a held site's declaration instead of demanding it.
2. **Settle.** When the drain empties, `unionBankSettle` judges each held function over its kept
   uses. Each must be a positional call whose argument pins the parameter to one value-primitive
   member (`check_union_inst.vl:pinMemberOf`, which `noteCall` also asks). The dead set is
   `inst_live.vl:liveDeadOf` under `LIVE_AT_PIN`, with the `is` verdict taken at the pinned type.
   That is the cut rule a member copy's key uses. The sites dead for every use stay held; every other site
   is released and demands what it recorded, and the drain runs again. A use that is not such a
   call releases the whole body.
3. **Emit** still decides by `unionInstNote`. A body never released stays pruned, so an emit that
   reaches it is the existing loud internal error on a pruned body's read.

**Chosen limits.**
- Only `std:*` bodies are held; user code is checked whole, so its diagnostics do not depend on
  which members a program uses.
- A use is an `Ident` callee resolving to the held function. An import names it and calls
  nothing, so it is not a use. Any other use releases the whole body: the method form
  `n.toString()`, a re-export, a function value, a named argument. That is sound, but the
  member is not instanced there (an open gap).
- A union-parameter callee that passes its own union on to `toString` releases every arm, so
  instancing is not transitive.
- The member a call pins has one producer, `pinMemberOf`, which emit's `noteCall` and the bank
  both ask, with emit's arms-store test (`unionArmsStoreMembers`, installed by the driver, `unionBankArmsSet`).
  The bank cuts arms at that pin with `liveDeadOf` at `LIVE_AT_PIN` (the `is` join's verdict at
  the member); the copy folds its own tests at the same member, and the pruned-body read stays
  as the assert that the two cuts agree. The bank leaves a parameter whose union has a non-value
  member unpinned (it then releases every arm that parameter's tests guard).
- A use recorded after the last settle (a post-drain rebind, a site minted at emit) is not
  settled, and neither is an input that moves after it (the argument's type, or a read minted
  after the settle that rules the parameter out at emit): the callee stays pruned and the build
  fails loudly.
- The callee-first order (`weFnRefs`) skips held nodes; a body-fact read demands its callee
  directly. Emit's capture scan (`capRecord`) takes a pruned top-level function as module
  scope, since a kept body may now name one in a held arm.

**Invariant kept.** Emit reaches only bodies the check demanded and checked: a held site that was
never released keeps its callee pruned, and reading a pruned body is a loud internal error.

## Demand by a fact read

**Family.** A summary read that checks a pruned body to answer a fact about it (`fnWriteShapes`
settling a callee through `fnBodySettle`) made that body, and everything it names, part of the
program, although no kept site calls it.

**Mechanism: check without keeping.** `lazyDemandFact` checks the body the read needs, as a demand
does, and marks it fact-only: each of its sites records the declarations it refers to
(`lazyFactDecls`) instead of demanding them. A later demand of the same declaration from a kept
site promotes the body (`lazyPromote`): its sites become ordinary and demand what they recorded.
`lazyUnkept(d)` (pruned, or fact-only) is the one predicate the post-check reach
(`global_reach.vl:rfPushLive`) and emit's capture scan read, so a fact-only body is neither
emitted nor taken for a local capture.

**Invariant kept.** Every fact the read derives comes from a checked body, and only a body a kept
site demands is emitted; the bodies a fact-only body names stay pruned until such a demand. A
path that kept a fact-only body without a recorded reference would emit a checked body, and any
pruned body it names trips the build guard (`prunedKeptNames`), so it cannot run unchecked code.

**Chosen limits.** Only `fnBodySettle` reads fact-only; the inferred-return read (`fnSettleFt`)
still demands in full, so a call inside a fact-only body to an unannotated-return function keeps
that callee. A promotion after `unionBankSettle` releases a held body's every arm.

## The live view

**Status:** built for the passes after the last re-check. The passes before it are eager or
re-run (Chosen limits). `liveNodeNext` is called directly by every elaboration pass that scans the
arena (`emit_elab.vl`, `elab_reads.vl`, `elab_stub.vl`), by `anyLitUnionUsed` and by
`fvaMakerCallRows`, and `elabRun` sizes `elabGenTy` over the whole arena.

**Family.** A pass that walks the arena, or every statement, costs every loaded line whether or
not anything demands it, and almost none of a std importer's loaded lines are demanded code.

**Mechanism.** The live view: the live iterator (`liveNodeNext` in `compiler/symbols.vl`) walks
only nodes outside pruned bodies, and a pass that runs after the last re-check
(`checkProgramAgain`, `checkProgramResumed`) and the drop reads only bodies the check demanded, so
it walks the live view. A demand after pass 2 is an internal error: the driver calls `liveFreeze`
before `elabPrepare` and reports the demand. A pass that runs before the last re-check is either
eager or, like the place sets, reads no pruned body and is re-run.

**Invariant.** Every per-body fact a pass after the last re-check derives exists for a body exactly
when the check reads that body.

**Chosen limits: eager passes.**
- No demand registry runs the passes before the last re-check per demanded body: its ceiling is a
  few percent of a typical `std:io` build, less than it costs ([perf notes
  §15](../../internals/arch-perf-2026-12.md)).
- The binder's site references are written for every body: the demand and its writer closure
  (`lazyWritersBuild`) read them inside pruned bodies. Only its per-body type work is lazy.
- `modRewriteAll` runs before the mask exists (the reach reads what it produces); its cost goes
  with not loading a module (Open questions).
- `lowerResolved` and `shapeDeclsDetach` mint nodes and run before any table is sized, so
  lowering stays eager.
- Pass 2 runs again at each re-check, each with its own drain, so a pass that runs between re-checks
  (`fnTagDecide`, the A20 return walk, whose `defaultInferredRet` settles types) reads pruned
  bodies unless it keeps nothing across a re-check. The place sets (`check_place_sig.vl:psBuild`)
  keep nothing: each build starts empty and reads no pruned body (a pruned function reached by a
  call edge is opaque, as at a module boundary). The mask only shrinks, and only while a pass runs
  (its walk or its drain); the set pins only grow, and `judge` runs again after every re-check, so
  a pin built before a demand is widened by the next round.

What remains of a typical std importer's build is demanded code, which is
[`std-syntax-cache`](std-syntax-cache.md)'s and [`std-body-reuse`](std-body-reuse.md)'s.

## Open questions

- **Not loading a module** whose exports only unreached bodies use is a second step. It applies
  only to a module whose top level declares only functions and types and whose imports are only
  of modules it also leaves unread, since
  [modules.md M6.1](../../spec/modules.md#m6-1) runs every imported module's top-level code first.

## How it would be built

1. The one writer of site references (moving the getter's resolution from after the check to the
   read, and the renderer pick from emit to the hole site), the one settling read of a pending
   return, then the mask, the parse-tree starting set, the demand with
   its closure, the drain, the bank rule and the guards, with std lazy and
   everything else eager; the prototype's reach arms for getters, renderers and bounds are deleted. The full oracle, `regress.vl` and the LSP
   suites stay result-identical.
2. The scan lint.
3. The project boundary: a module under another root is lazy.
4. Measured on a `std:io` batch, the L2 self-compile, and a cold `vl check` of a hello-world that
   imports `std:fs`; the numbers go in the PR body.
5. Not loading an unreached declaration-only module.
