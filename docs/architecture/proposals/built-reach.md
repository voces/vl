# Built reach (`built-reach`)

[Architecture](../README.md) › [Proposals](README.md) › `built-reach`

**Status:** partial (Stages A and C built)

**Invariant.** A function slot is built and lowered only when a root or a built unit names it.

Naming is the enumeration below: a call the IR builder writes, a function value it takes, or a
slot the unit's lowering reads, carried on the IR node that demands it. Whatever the IR builder
does not build, an arm an instance decides or an instance no live call enters, therefore names
nothing.

## Prevents by construction

A function no built unit or root names, by a call, a value or a lowering-read slot, being built,
lowered, typed or named in the module.

## How it works today

Three reaches decide what a program keeps.

1. `compiler/emit_reach_first.vl:reachFirstCompute` keeps top-level declarations by name, before
   the elaboration ([`global-reach`](../global-reach.md)).
2. `compiler/emit_sections.vl:dfeLiveSlots` runs in `emitModule` over the final `fnStmts`,
   instances included, by name and by `identDeclOf`, walking every child node, and roots every
   minted function. Its answer fixes every user function's index (`fnLiveSet`,
   `compiler/emit_state.vl`) before `prebuildFns` builds the IR of every slot it kept.
3. `dfeFlush` reads the calls in the lowered bytes at every optimisation level and replaces each
   unreached held entry (user slots, shared and tail helpers, thunks) by an `unreachable` stub
   that keeps its index, type entry and name.

The IR builder writes no body for an arm it decides, so (3) already honours decided arms: what
is kept is right. The cost is that (2) keeps those callees, so they are built and lowered in full,
then stubbed, and keep their type and name entries.

**A build-time constant decides its branch in the IR** (Stage C, built). The intrinsics whose
value is fixed per build and written as a constant are `__io_window__`, `__io_window_bytes__` and
`__memory_shared__`; `compiler/mem_layout.vl:buildTimeValue` is their one producer, which
lowering writes (`memOpTail`, `ioArmTail`) and the IR builder reads (`ir_build.vl:buildTimeImm`),
so a call of one builds to an immediate, and the box classifier (`boxSrcFree`) reads it as one.
`__memory_size__` is a run-time read and never folds. A `const` whose binding holds such a call's
own value reads as it where the read is not a capture. A comparison of two `i32` immediates
folds to a boolean immediate (`ir_inline.vl:immCmpFold`, beside `immFold`). Every position that
reads a decided condition reads one rule, `bareConstIs`, an immediate with nothing written before
it: an `if` in each of its forms, `&&`, `||`, `!` and a bundle choice, which builds only its
taken arm. In `std:io`, `ioWindow()`'s `Buffer` fallback is then built only where no window is
reserved.

## How it would be built

**Stage A: build only what is named.** `prebuildFns` becomes a worklist where it stands. Indices
still come from (2), and nothing moves in `emitModule`'s order.

1. The roots:
   - the export targets and the host-boundary helpers, as in (3);
   - every slot the start and init statements name, from (2)'s `dfeScan` over `startStmts` and
     `globalStmts`. This is a chosen superset: those bodies are built at their claims, after the
     worklist;
   - every function value the built IR takes (`RMakeClo`, `RFnId`, `RTagClo`) is named by its unit;
     the values lowering takes on its own are the carriers below;
   - until its carrier lands (below), each lowering-read slot the IR does not name.
2. A slot leaves the worklist built (`prebuildSlot`, as today). The slots its built IR names are
   queued.
3. A slot of (2)'s answer the worklist never reached is not built. At placement it is written as
   the same `unreachable` stub `dfeFlush` writes today, so its index stays valid.
   An unbuilt slot is marked as such beside `fnLiveRank`; `fnIdx` and `tableEntryFnIdx` note a
   read of it through `fnDeadNote`, so `raiseDeadAsk` fails the compile. An identity read
   (`fnTableSlot(cloDeclOf(fe))`, `cloDeclConstTail`) is exempt: it needs a table slot, not a body.
4. Builds run in index order, again until nothing new is named, so a slot first named by a later
   slot is built after it, and inlining (which reads only callees built so far) does not inline it
   there. Output is unchanged; bytes and fuel may move, and that is accepted as the cost of
   building only what is named.
5. The FNREP decision and rebuild run over the built set. A rebuild that names a slot outside it
   fails the compile (`irRebuildLost`'s channel); a later step feeds such edges back into the
   worklist if one ever appears.

**Stage B: index only what is built.** `fnLiveSet` moves after the worklist, so an unbuilt slot
gets no index, type entry or name. The dependencies that run between `fnLiveSet` and the build
today are listed and cleared first: the frame layout's `localStructIdx`, the type indices
(`mAssignTypeIndices`), `gInitMods` for the start bodies, the heap window (`setHeapWindow`),
and the global and export sections.
The presence scan that switches shared helpers and print imports on moves after the worklist,
over the built set. Then `dfeFlush` and (2) are deleted, with (2)'s per-spelling
`tplIntHoleArg` arm.

**One enumeration of the slots a unit names.** Lowering reads a slot through `fnIdx` or
`fnTableSlot` only if it is in its unit's enumeration. Carriers, one step each, each deleting an
explicit root:

- the interpolation renderer: `RStrOp` carries the renderer slot it calls (`tplIntoSlot`), where
  it carries only `soHoles` today;
- a minted equality core: the eq node carries its core slot (`eqgCoreFeOfSlot`);
- tag-set closure members: the converting creation carries its member set
  (`thunkMembersTaken`, `tagCloMemberFe`);
- an identity id (`fnTableSlot(cloDeclOf(fe))`): it needs a table slot, not a body, so it is
  reached as an id;
- a const global closure (`renderGlobalEntries`, `gSynthArg`): its initialiser is a root.
- a tag-set member lowering finds by its declaration (`tagClo`'s `fnStmtsPosOf(d)` for a member
  missing from `tcFes`): the member set `RTagClo` carries is the enumeration.

## Interface

- **Producer:** `compiler/emit_sections.vl:prebuildFns`, a worklist over built units.
- **Readers:** placement and lowering (`fnIdx`, `fnTableSlot`); after Stage B, `fnLiveSet` and
  `nameUserFns`.
- **Read:** a build-time intrinsic's value is `compiler/mem_layout.vl`'s, the same at build and
  at lowering (`ioArmTail`).
- **Read:** the built IR's named slots (`compiler/ir_build.vl`). The decided arms are the IR
  builder's: it reads the key's liveness ([`inst`](../inst/README.md)) once the shape-walk step
  lands, and this reach follows whatever the builder builds.

## How it would be checked

- The `show<T>` repro (a generic whose `string` instance decides its other arms): the dead
  callees are not built, and after Stage B not named.
- The dead-instance cells of the monomorphizer's call walk: not built.
- The corpus oracle, regress, the witnesses and the self-compile fixpoint unchanged in output,
  since this changes what is built, never what runs.

## Gaps

- A build-time constant decides only where it builds to an immediate: a `const` of it read
  inside a closure or at a wider rep (`const at: f64 = …`), a `const` bound to a comparison of it
  or to another `const`, and a `match` on it are built as written.

- The heap pair (`__heap_base__`, `__heap_limit__`) is fixed per build but lowers to its
  immutable globals, so it does not fold; it folds once `buildTimeValue` answers it and lowering
  writes the constant.
- A module `const` bound to a literal boolean decides its `if` through `constBoolOf`, a second
  arm beside the immediate cut, until such a `const` builds to an immediate.

- Stage A's fallbacks build every slot: a slot whose prebuild declines (its names are unknown;
  removed when every unit is claimed), `$VL_INST_SHADOW`, a non-function slot, and a compile whose
  reach was not computed. Each is named in `builtReachRoots` or `prebuildFns`.
- Stage A builds a superset of what the IR names, by name class: `compiler/ir_reach_names.vl` adds
  to `irNamedSlots` the class of every function value the IR takes (`classStem`, `memberOfSlot`),
  of every name a body reads other than as a callee (`valueReadSlots`) and of every name the start
  and global statements spell. These four are co-producers of "what a unit names" until the IR
  node carries the instance set (`RFnId`, `RMakeClo` and `RTagClo` already carry slots); that
  carrier step deletes them. `rhsEdges` also gives `RMapFilter` and `RResultPick` call edges,
  which the inliner and the SCC pass read too.
- **Next step (architecture-reviewer's smallest change, coordinator ruling 2026-12-17):** carry the
  instance set on the IR node: `RFnId`, `RMakeClo` and `RTagClo` already carry slots, so the
  carrier step lists the missing member sets and `irNamedSlots` names them. The name-class
  co-producers above are then deleted, and Stage A merges without them or a `legacy-emit-lines` rise.
- Stage A's explicit roots: functions minted with no source (`reachFirstOrigin` below 0), the
  interpolation renderer, and the members a converting thunk of a built slot would take. A FNREP
  conversion entry decided after the worklist names members the worklist never saw; a miss fails
  the compile loudly.

- A compound guard (`is` with `&&`, `||` or `!`) that the key's liveness decides is built by the
  IR builder, whose cut reads only a bare test, and its callees stay named. It closes when the
  builder reads the key's liveness.
- Minting is `inst`'s: an instance no live call enters is still minted and checked; this reach
  only stops its build.
- Until each carrier lands, its slots are explicit roots, and a lowering-read slot missed by both
  fails the compile loudly (`raiseDeadAsk`), in Stage A through the unbuilt mark and in Stage B
  through the removed index.

## Open questions

None.
