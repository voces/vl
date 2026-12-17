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
- **Which scans skip the mask:** every one; see [the live view](#the-live-view).
- **The interface bank:** `compiler/driver.vl:wiBankWhole` banks a module only when none of its
  bodies is pruned at bank time. Keying the bank by the mask would serve a module checked for one
  importer to another whose reach differs; a module that is never banked is always re-checked, and
  lazily, so not banking it is the simpler rule.
- **The guards:** under every build, a function the emitter's reach keeps (`dfeByRef`), followed
  through copies to its declaration, that the driver pruned and no check has read since
  (`pruneBodyRead`) is an internal error naming it (`compiler/driver.vl`, after `emitProgram`).
  Under `vl check`, the same test runs over every site table after the drain. Both assert the
  invariant; the one writer and its closure make it hold.

## The live view

**Status:** proposed (coordinator ruling, 2026-12-17: one demand registry for the scans before
the check).

**Family.** A pass that walks the arena, or every statement, costs every loaded line whether or
not anything demands it. `import { PI } from "std:math"` costs 80.2M fuel to check against 1.8M
without the import, and almost none of it is demanded code: the scans after the drain take about
35% of it, the scans before the check about 37%, and indexes built during the check about 11%.

**Mechanism.** The mask is a live view, and every walk goes through it. `compiler/symbols.vl`
gives the one iterator: `liveNodeNext(ix)` steps a linear scan over a pruned body, and
`liveKidsPush(ix, out)` pushes no children for one. `arena-scan-outside-pass` (`compiler/lint.vl`)
refuses a loop bounded by `P.nodes.length`, a parser side table or a declaration list that does
not step through the iterator; the list of syntax-only scans is deleted. A pass then takes one of
two forms:
1. **After the drain** (elaboration and its scans, the place-signature pins, the function tag,
   the record pending runs): it skips pruned bodies and keeps nothing else. A body still pruned
   after the drain is never read again, which the pruned-body guard already asserts.
2. **Before or during the check** (the rewrite, `lowerResolved`, the shape scans, the binder, the
   match hoist, the unconsumed scan, the write-scan index, the destination binds): its
   whole-arena run skips pruned bodies, and its per-body work is one entry in the demand
   registry, `lazyOnDemand(fn)` in `compiler/lazy_check.vl`. `lazyDemand` runs every entry on
   the body it releases, before the body is queued. The registry is the only place a pass
   states per-body work: no pass keeps its own pruned branch.

**Invariant.** A demanded body is checked with the facts an eager one has: each form-2 pass has
run over it before its check, and each form-1 pass reads only bodies the check demanded.

**Chosen limits.**
- The iterator costs a program that demands everything one mask test per node; that cost is
  measured on the L2 self-compile at each step.
- A form-2 pass whose result is whole-program, not per-body, re-runs from the registry entry over
  what the released body adds.

**Steps.** S1: form 1 and the lint. S2: the registry and form 2. S3: measure the `PI` probe, a
`std:io` batch and the L2 self-compile; the capability probes do not move.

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
