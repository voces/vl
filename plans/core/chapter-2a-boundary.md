> Built: see `docs/architecture/ir-unit.md` and `handoffs/CORE-2a.md`. The rep table and the record types were not moved; `compiler/ir_unit.vl` hands out the ids. The rest of this page is the plan as measured before building.

# CORE-2a, step 0: what today's code generator still asks the old checker

Measured on master 3df68c40. Nothing in the repo is changed yet.

## Short answer

- **Everything after building can work without the old checker's types or the syntax tree, for a closed list of operations.** A throwaway copy with about 110 changed lines built functions by hand (a loop, a record, lists of numbers, a list of records, a checked element read and store), put them through the passes, the verifier and the lowering, and ran them with the right answers. No legacy row table was filled: each storage named its own heap type.
- **Not covered by that throwaway: strings, and appending to a list.** The append lowered, but its helper function was never written, so it was left out of the module that ran.
- **The passes are nearly clean already.** Inlining, record splitting, string views, division pairs, dead code and bounds checks reach 4,424 lines in 19 files in all. They ask for the syntax tree in two places, both in `ir_inline`, both for a field's name.
- **The lowering is not clean, and this chapter can't make it so.** `irLowerHelper` reaches 118,500 lines in 248 files. Even with every operation's own arm cut out, 92,000 are left. So the core can call it through one file and import nothing old itself, but the old checker's code stays linked in until the lowering is split. That is a later chapter, needed before the old checker can be deleted. Robert's standing rule keeps `ir_lower.vl` whole, so that chapter needs his word first.
- **Estimate:** about 810 changed lines plus about 360 moved ones. Net about +575, or about +725 with what the study thread asked for; the test is about 230. **That is over the brief's +150**, so I need an answer on it (last section).

## The table

Names each module imports from today's checker, emitter and syntax tree. (a) belongs to the IR's own data and sits in the wrong file; (b) a question about a type that storage can answer; (c) today's instancing, elaboration or syntax tree. Counted by the file a name comes from, with `emit_rep`, `emit_state` and `ast` split by hand, so read the counts as sizes, not as exact.

| Module | Lines | a | b | c | What it asks, and when |
|---|---|---|---|---|---|
| `ir` | 3,214 | 17 | 17 | 7 | (a) `RepNode` and its readers, five record types (`RefJoin`, `NulTestArm`, `ForInHoist`, `LitIsArm`, `VKind`). (b) a record rep's heap: `recHeapOf` goes rep, type, struct row, heap. (c) `retagSrcTy` reads a node's type; only the builder and verifier use it. |
| `ir_defuse`, `ir_dce`, `ir_divrem`, `ir_stackify`, `ir_unroll`, `ir_rec_sig` | 1,713 | 0 | 0 | 0 | Nothing. |
| `ir_effect`, `ir_bce`, `ir_loop_copy`, `ir_str_view` | 1,496 | 7 | 0 | 0 | Constants, `repNodeAt`. |
| `ir_rec_sroa` | 851 | 14 | 1 | 0 | Pass. (b) `repTyOf`, only to give a new variable a type. |
| `ir_inline` | 1,642 | 5 | 0 | 7 | Pass. (c) a field's name off its `Member` node, `bodyUnfolds`, `memLowFoldFits`, the callee list. |
| `ir_flat` | 602 | 13 | 4 | 2 | Whole program, after building. Field names off nodes. Held by C101. |
| `ir_rec_value`, `ir_rec_writes`, `ir_clo_copy` | 1,497 | 31 | 2 | 17 | Whole program, `-O`. (c) `fnHasEnvParam`, `fnSigIdxOfFn`, global facts, `sharedFieldStorePlan`. |
| `ir_verify`, `ir_verify_bounds` | 3,447 | 23 | 9 | 19 | After the passes. Compares each variable's type with its rep, and requires a type. |
| `ir_verify_facts` | 349 | 8 | 7 | 25 | Runs just before the verifier and copies checker facts onto the unit. With no nodes there is nothing to copy. |
| `ir_lower` | 8,881 | 310 | 33 | 325 | See the next table. |
| `ir_lower_ref` | 1,389 | 90 | 1 | 53 | The list and string half, the same way. |
| `ir_eq`, `ir_union` | 2,923 | 87 | 47 | 29 | Lowering. (b) `listRepHeaps`, `eqRepKind`, `eqRepSlot`: a list rep's heaps, through its type. |
| `ir_helper` | 4,820 | 84 | 16 | 8 | The runtime helpers. Built with no nodes and no types; mostly heap indexes. |
| `ir_flat_help`, `ir_flat_rows`, `ir_lazy_keyed`, `ir_val_key`, `ir_str_view_bytes`, `ir_lift` | 730 | 71 | 4 | 1 | Helper bodies and their indexes. |
| `emit_bytes` | 4,621 | 206 | 6 | 16 | Instruction writers. The names are heap indexes and frame state. |
| `opt_*`, `wasm_*` | 4,598 | 0 | 0 | 0 | Nothing. `wmWrite` can write a module from records with no other file. |
| `ir_build`, `ir_build_ref`, `ir_deliver`, `ir_fnrep`, `ir_rep`, `ir_lift_scan`, `ir_member_rung` | 36,252 | 180 | 171 | 964 | The building side. A new core replaces all of it. |

## Which operations still read the syntax tree when lowered

I blanked one operation's node reference at a time, just before lowering, and compared the bytes with a normal build. The sample is every 16th case, 727 programs that build; up to 40 programs per operation. "Same" means every one gave the same bytes. A rare operation (`RAsHit`, `RStashSet`) was seen in one program only.

| Result | Operations |
|---|---|
| Same: nothing reads the node | `RMakeRec`, `RNulTest`, `RNullOf`, `RRetNull`, `RDeadNever`, `REnvGet`, `RAfterEffects`, `RTagClo`, `RListSlice` |
| Same in 32 of 40: the rest read the old "this list is a stand-in" plan | `RMakeList`, `RListPush` |
| Carry no node at all | `RPrimOp`, `RCall`, `RCallRef`, `RCallHost`, `RTest`, `RCast`, `RGlobalGet`, `SGlobalSet`, `RDeliver`, `RListNew`, `RListElem`, `RListCount`, `RListCut`, `RListJoin`, `RListPushMany`, `RRecMember`, `RMapSet`, `RMapHelperOp`, `RMapEntryRead`, `RNumIntr`, `RSimd`, `RMemAccess`, `RAtomic`, `RPrint`, `RCopy`, `RStage`, `RRawOp`, and all control flow |
| Fail without it, and the passes work on them, so a producer needs them | `RGetField`, `RListGet`, `RListLen`, `SListSet`, `SSetField`, `RStrOp` |
| Fail without it, and need one more field | `OStr` (the text), `RMakeClo` (the environment's heap), `RMapNew` (the shape), `RValEq` and `RIdentityEq` (`==` or `!=`), `RMemOp` (which operation) |
| Fail without it, and only the old design writes them | `RSharedRead`, `RBoxField`, `RVariantChain`, `RVariantDiscrim`, `RLitArms`, `RNumIs`, `RListEmpty`, `RListFitIs`, `RListIsAcross`, `RAsUnion`, `RAsHit`, `RNumCast`, `RHoleOptBox`, `ROptRead`, `RRecover`, `RAtomEq`, `RMapFilter`, `RStashSet`, `RArmElem`, `SForIn`, `SArmSite`, every bundle pick, and a few rarer ones |

The second and third rows are from the run and from reading the types; `SListSet` and `SSetField` are from reading the code and from the throwaway, because their node is the statement's own.

A variable's type is a similar case. Blanked at lowering, 39 of 40 programs gave the same bytes. Blanked before the verifier, 38 of 40 were refused, all by the rule that a variable's type must match its rep.

## The boundary

**What a producer hands over**

1. **Reps**, minted by content: `repMint(node)` gives the id of a `RepNode`. Today's intern table already keys on content; only the record case also reads field names off the type.
2. **Where each rep is stored**: `repStoreNote(rep, heap, backing)`. This one table answers all of (b) after building.
3. **Units**: an `IrFn` marked as having no syntax tree, using only the operations in the rows a producer can use. Types are left out.
4. **Its own type section, imports and exports.** Nothing after this reads them.

**What comes back**: each function's bytes, and the runtime helpers its code called, each with its bytes and signature. Asking for the bytes is one call, which runs the passes in today's order, verifies and lowers.

**What a core file imports**: `ir.vl`, CORE-1's `rep_node.vl`, a new leaf for the rep table and the storage table, one new file with that one call, and `wasm_write.vl`. None of them is `check_*`, `emit_*`, `elab_*`, `inst_*` or `wasmEmit`. The one-call file itself does import them, as said above.

**What chapter 2 must supply, all of (c)**: closures' environments and which function a call reaches; global variables and their start order; `is` tests and casts, as tag tests and conversions instead of the node-reading operations; `for` as a loop with `RListElem` or `RListGet`; the four whole-program passes (`ir_flat`, `ir_rec_value`, `ir_rec_writes`, `ir_clo_copy`), which stay off for a core unit until their inputs are decided.

## Settled after the study thread's comments

**Tests and casts by rep.** `RTest` needs no node, but only compares the tag of a union box. `RCast` already names a target rep, but only strips a null. Both get a form that takes any target rep, uses its heap from the storage table and becomes `ref.test` or `ref.cast`, so passes see what is tested.

**Tail calls.** A returned `RCall` becomes `return_call` with no node, and so does a call in a forwarding adapter: both checked in the throwaway. Two exceptions need a fix. A unit marked as a runtime helper doesn't do it for its last statement, so a core unit gets its own mark. A last call that returns nothing asks for a declaration node (`irAt`), read from the code only. `RCallRef` has the same tail path, not run yet.

**Calls.** I said calls carry no node, which is true, but `RCall` looks its index up in the old function table. A core unit names the function by its own index instead.

**Globals.** `RGlobalGet` and `SGlobalSet` both accept a plain wasm global index already (`ggSym` and `gsSym` below -1). Reading before the start code has run is the producer's to guard.

**A reference to a function with no captures.** The IR has no `ref.func` and today's closures don't use `call_ref`: a closure is a struct holding a table slot, called with `call_indirect`. The core uses this form too (study thread, 2026-12-23): it builds the struct with `RRawOp` and a constant, and supplies the table. So `ref.func` and `call_ref` aren't needed. A returned call through a function value has to become `return_call_indirect`: `callRefBundleTail` writes that when the call is marked as a tail call, and the hand-built test has to cover it with no node. Where the set of functions is known, the core tests which function the value holds and calls it directly, with `RCall`.

**Same unit, same bytes.** Not true today: helper functions get their index in the order they are first asked for, so a unit's bytes depend on what was lowered before it. The test lowers two units in both orders and compares them once indexes are replaced by names.

**Finding indexes in the bytes.** `wasm_read.vl` already decodes every instruction, so the positions of type, function, global and helper indexes can be listed by reading the finished bytes. That touches none of today's writers, so it can't change today's output or fuel. Helpers are named by kind and heaps, not by index. A table slot is the exception: in the bytes it is an ordinary `i32.const`, so decoding can't tell it from a number. The constant that holds a slot needs its own mark in the IR, and the lowering notes where it writes one. That isn't in the estimate below; I expect 20 to 30 lines, not tried.

These add about 160 changed lines and 150 net (tests and casts 40, the core unit's mark and calls 30, the position list 80 with its part of the test). The new total is about 970 changed plus 360 moved, **net about +725**. If that is too much, the position list can move to chapter 2; it is then open for the first stop's demo.

## Settled after CORE-1's comments

**Who numbers reps.** `storageOf` needs no ids of its own, so the table here is the only source.

**Recursive types.** A record that contains itself needs its id before its parts exist, so `repMint(node)` can't make it. The table gets two more calls: `repReserve()` returns an id with no content, and `repSet(id, node)` fills it in once. `repSet` also enters the content in the lookup, so a later `repMint` of the same content returns that id. If the content already has another id, `repSet` fails (a record that holds itself is the exception: its content names its own id, so the producer keeps one reservation per type), because the verifier compares reps by id and one storage must have one. Lowering a unit that names a reserved id with no content fails too.

**`rrHeapKey`.** The core puts there the handle of the record's type without names, literal types, `new` and `readonly`. It is unique within one compile only, so it must not reach anything cached, including the names used for indexes in the finished bytes.

## Why not hand over plain wasm operations only

It works today with no change at all: a unit made of `RRawOp`, numbers and control flow went through and ran. It is a good fallback. But the passes only know the named record, list and string operations. I built the 75 benchmarks with every IR pass that needs them switched off, on Node, best of 3 runs, two at a time:

| Build | Average | Benchmarks over 10% slower | Worst |
|---|---|---|---|
| plain | 6.6% slower | 17 of 75 | 3.2 times (`struct-field`), 2.4 times (`vec3-loop`) |
| `-O` | 3.7% slower | 13 of 75 | 1.65 times (`struct-aos`) |

The times include starting Node, so the real gap is larger. The first stop allows 10%, so a core would need those passes. All outputs were equal.

## Line estimate

| Part | Changed | Net |
|---|---|---|
| Rep table and its readers out of `emit_rep.vl` into a leaf, on top of CORE-1's `rep_node.vl` | 300 moved | +20 |
| The five record types and `retagSrcTy` out of `ir.vl` | 60 moved | +5 |
| Storage by rep, read first in the six places that go through a type | 60 | +50 |
| Arms with no node for the six operations the passes need, and those that need one more field | 200 | +130 |
| Field reads carry the field's name, so no pass asks for it (not `ir_flat`, C101) | 60 | +10 |
| Verifier: a unit with no types is checked by reps alone | 50 | +40 |
| The one call, and writing the helpers it was asked for | 150 | +130 |
| Node fields nothing reads any more, removed | 60 | -40 |
| The test | 230 | +230 |
| **Total** | **about 810, plus 360 moved** | **about +575** |

The arms are the part I'm least sure of. Strings are untried, and the byte-equality bar could turn up a reader I missed.

## What I need

1. **Integrator: the net bar.** +150 doesn't fit. Without the test it is about +345. With the study thread's two conditions the total is about +725. Please raise it to +750, or say which part to leave for chapter 2. The part that can wait is the one-field group (closures, maps, `==`, memory), about 60 lines.
2. **CORE-1's builder:** I'd put `repMint` and the storage table in a second leaf beside your `rep_node.vl`, and your `storageOf` would mint through it. Does your `repAt(ls, r)` need its own ids, or can it hand out these?
3. **Study thread:** does the closed list miss an operation the walk needs? And are you content that the old code stays linked in behind the one call until the lowering is split?

Scripts, the throwaway's patch and raw results: `tools/core2a/`.
