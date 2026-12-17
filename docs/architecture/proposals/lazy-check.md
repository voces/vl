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

**Invariant.** No check fact and no emitted function or global is derived from a pruned body or
initialiser, and a body
stays pruned only while no kept site's reference, in any table that maps a site to a declaration,
names its declaration.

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
  the settle steps, elaboration or the monomorphiser, is an internal error.
- **Which scans skip the mask:** a syntax-only scan that runs before the check (the binder, the
  mention graph, the type-parameter split scan, the default-value scan, the shape refusals) reads
  every body, so a body unpruned by the drain is checked with the same facts as when it is eager.
  A scan that reads check facts skips a pruned node (`reachFirstDeadAt` answers true for one). A
  lint, beside `arena-scan-outside-pass` in `compiler/lint.vl`, refuses a loop bounded by
  `P.nodes.length`, a parser side table or a declaration list (`getDecls`, `topUnannotFns`,
  `fnDeclIx`, the operator lists) that neither reads `nodePruned` nor is on its list of
  syntax-only scans.
- **The interface bank:** `compiler/driver.vl:wiBankWhole` banks a module only when none of its
  bodies is pruned at bank time. Keying the bank by the mask would serve a module checked for one
  importer to another whose reach differs; a module that is never banked is always re-checked, and
  lazily, so not banking it is the simpler rule.
- **The guards:** under every build, a function the emitter's reach keeps (`dfeByRef`), followed
  through copies to its declaration, that the driver pruned and no check has read since
  (`pruneBodyRead`) is an internal error naming it (`compiler/driver.vl`, after `emitProgram`).
  Under `vl check`, the same test runs over every site table after the drain. Both assert the
  invariant; the one writer and its closure make it hold.

## Proposed: demand by union instance

**Family.** A call that hands a union parameter one exact member checks, demands and emits the
arms that member cannot reach: `toString(n)` with `n: i32` checks and emits `std:fmt`'s float
renderers (check 142.3M, build 265.9M guest fuel, against 89.3M and 97.0M for a string hole).
The same holds for every non-generic function with such a parameter, not only `toString`.

**What exists.** `compiler/check_union_inst.vl` already copies such a callee per member
([inst](../inst/README.md), the `$rep.<i>` key). The judgement covers a parameter that is annotated,
tag-tested and never written; a callee of at most `UNION_INST_CAP` nodes; and a prim union whose arms
store their members. A member copy's re-check folds the tests it decides (`inst_live.vl`), and
`elabShapeDeadAt` skips the dead arm's calls. Two gaps keep the arms alive:

1. The judgement runs only at emit. Pass 2 checks the template body with every arm open, and the
   one writer demands each arm's callees.
2. `dfeScan` (`emit_sections.vl`) and the reach walk a kept slot's whole subtree, dead arms
   included, so the member copy keeps `renderF64` by name.

**Mechanism: one bank, two readers.** The judgement and the dead set are produced once, by
[inst](../inst/README.md#union-member-bank), and the lazy demand and the emit's reach only read them.

0. **Every call form is a candidate.** The call half reads the callee the one writer resolved
   (`identDeclOf`, or `memberDeclOf` for `n.toString()` and `fmt.toString(n)`), not a bare
   identifier, so the method form is instanced like a direct call.
1. **The judgement is banked at the check.** The callee half is decided when the callee's check
   ends, since it reads the callee's checked facts. A callee ruled out releases every held site at
   that point. The call half is decided as each call is checked, by the same predicates as today.
   They are restricted to a union of value primitives: there `unionArmsStoreMembers` asks only
   primitive reps, which may be asked early, and `recArgRepOf` holds no note. `unionInstNote`
   (and `unionInstRenote` on each re-check) reads the bank and never re-decides.
2. **The dead set comes from the liveness mechanism.** `inst_live.vl:liveDeadOf` gets a verdict
   rule `LIVE_AT_MEMBER` beside `LIVE_AT_PIN`: `isVerdictAt` with the parameter pinned to the
   member. So a block's statements after an exiting chain, a narrowed `else`, and the arms of a
   `match` once the mechanism folds one, are dead exactly when emit finds them dead. The set is
   banked per (callee, member).
3. **Demand.** `lazyDemandAt` holds a site that lies in the dead set of every member the callee is
   instanced at so far. A checked call releases what it needs: an instanced call releases the
   sites live at its member. Any other use releases every held site: a non-member argument, a
   function value, a call the bank declines, or a callee ruled out.
   Before any member is banked, every site in the callee is held. Every hold is settled when the
   callee's check ends or before the drain empties: released, or kept dead by a member's bank.
4. **Emit.** `dfeScan` and the reach skip a node in the slot's banked dead set. A candidate whose
   every call is instanced has no template slot.

A template hole keeps its `toString` call and is instanced like any other call. The chain's
in-place integer arm (`tplIntHoleArg`) stays, because it reaches `toStringI64Into`, the in-place writer, not
`toString`.

**Chosen limits.**
- A recursive or nested call under a held arm is checked in the template, so it releases its
  callee in full. This over-demands but stays sound.
- A union-parameter callee that passes its own union on to `toString` releases every arm, so
  instancing is not transitive.
- A named argument is not a candidate, as today.

**Invariant kept.** Emit reaches only sites the check released, because both read one banked dead
set. A divergence is the existing internal error on a pruned body's read.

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
