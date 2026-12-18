# Kind-scoped side tables (`kind-columns`)

[Architecture](../README.md) › [Proposals](README.md) › `kind-columns`

**Status:** not built: measured, cost ≈ prize (steps 1 and 2; see Measured)

**Invariant.** A side table written for one node kind is indexed by a per-kind ordinal type that
only that kind's producer can mint, so its length is that kind's population; indexing it with a bare
node ix, or with another kind's ordinal, is a compile error. A table with no single kind is one
keyed `Col`, which no bare ix reaches either.

**List invariant.** A kind has one list of its nodes, `identNodes: i32[]`: ascending node ix, no
ix twice, and `identNodes` holds ix exactly when the node there is an `Ident`. Iterating it visits
each `Ident` once in node order. It is read through one accessor, `identNodeNext(k): i32` (the
next entry at or after position `k` outside the pruned bodies, by `liveNodeNext`'s predicate); no
pass applies the live view itself. A debug check in the oracle tier compares the list with a
full-arena scan, so a writer that drifts is caught.

**Ordering.** The list lands first and carries the walks. The ordinal type, the `Col` and the
column shrink below land after L5 step 5c, which removes the in-place `Ident` rewrites
(`arenaSetNode`'s match hoists, the rename's writes) and the copy (`arenaReplaceNode`): then
`addNode` is the only producer, and the ordinal is minted there.

## Prevents by construction

A compile that holds a node-arena-sized `i32[]` for a fact only `Ident`s (or only declarations)
carry, and a reader that indexes such a table with the wrong kind of key and reads `-1` as "no fact".
A pass that walks the whole arena testing each node's kind to find the few of one kind.

## How it would be built

Measured (the table-size instrument, at the payload entry): 20 node-arena-sized tables hold about
150 MiB and are written for one to three node variants. The first group, `identDeclIx` and
`lcSrcDecl`, is written for `Ident` only (765,672 of the arena) and is about 18.6 MiB dense.
`narrowedFromTyIx` and `narrowedArmTyIx` are written by path reads (`Member`/`Index`) and by
`narrowedFromTyCopy` onto any destination kind, so they are in the keyed group below.

1. **The list (first).** `identNodes` is appended by `addNode` when the node is an `Ident`. The
   two writers that make a slot an `Ident` later, `arenaSetNode` and `arenaReplaceNode`, insert the
   ix at its sorted position (binary search; nothing when the slot already holds an `Ident`), and
   are the only code removed by L5 step 5c; they run once per edit, not per program node. A slot an `Ident` leaves is dropped by the same
   writers. The list resets with the arena (`P.nodes = []`) and is rebuilt by the parse bank's
   replay on both its branches, the shared and the copied push (`parse_bank.vl`, which pushes
   banked nodes without `addNode`), so a banked parse never holds a list an edit can change;
   `driver.vl:vcEpReplay`
   pops `P.nodes` back to `vcEpNodeN`, so it also cuts the list to the entries below that ix.
2. **Walks.** A pass gated on a feature that walks the arena once testing a node's kind
   (`emit_collect.vl:collectCloSigs`' callee and identifier census, `elab_reads.vl:mfrLitsRun`'s
   declaration walk, and the other `liveNodeNext(0)` loops) iterates the lists of the kinds it
   reads. Each kind a walk reads needs its own list, so a group lands one kind at a time and a
   walk moves when every kind it reads has its list.
3. **The type (after L5 step 5c).** `type IdentOrd = new i32` (`ast.vl`). VL's nominal newtype
   refuses a bare `i32` where an `IdentOrd` is expected and refuses indexing an `i32[]` with an
   `IdentOrd`; the one unwrap, `o as i32`, is inside the column's accessor. A table is
   `Col<IdentOrd>`: a private `i32[]` plus `colGet(o: IdentOrd)` / `colSet(o: IdentOrd, v)`; its
   length is the ordinal count.
4. **The one producer (after L5 step 5c).** An `Ident` carries `identOrd: i32`, minted in
   `addNode` and nowhere else; the list becomes `identNodes[ord] = ix`. The only ix→ordinal
   conversion is `identOrdAt(ix): IdentOrd?`, which reads the node and returns nothing for a
   non-`Ident`; a caller holding an ix cannot reach a column without it.
5. **Staleness, reset, readers (after L5 step 5c).** The ordinal is stored in the node, so appended
   nodes need no table resize and a slot replaced by another kind has no `IdentOrd`. The ordinal
   counter and every ordinal-keyed table reset with the arena and cut to the ordinal count banked
   with `vcEpNodeN` in `vcEpReplay`. The page does not claim stale rows are prevented; only
   wrong-kind and bare-ix keys are. Readers: `identDeclOf`, the move loop at `symbols.vl:593`,
   `srcDeclOf`. Producers: `identDeclSet`, `lcSrcNote`.
6. **Later groups.** `lckHead` (7k rows over `LetDecl`) is the same keyed `Col`, read and written
   through its own accessor as before. The tables with 150k or more rows stay dense, because a
   keyed `Col` that full costs about what the arena-sized column does: `cwIxDHead` (159k) and
   `cwIxObj` (170k), whose keyed forms were measured and gained next to nothing in peak for more
   fuel, `declNameTok` (200k rows over eight kinds, owned by the parser and rolled back
   by the `vcEp` pop), and the byte tables `cwDeclFiled` and `mfrLitState`. `envDeclTop` (34k
   rows) is the hot name-resolution read, unlinked on frame pop, and stays dense. A dense
   `DeclOrd` would be the way to shrink the full ones and is not taken here: a performance
   choice, not a soundness one. The no-usable-kind tables (`astPruned`, `cwIxUpAux`,
   `nodeBoxTyIx`, `nodeRepTyIx`, `narrowedFromTyIx`, `narrowedArmTyIx`) are `SparseTable`s
   (`sparse_table.vl`: a map and a default, one writer `sparseSet`, an absent key reads the
   default), since each has at most 37k entries. `astPruned` is read only through `maskOrigin`,
   which follows a copy to an index below `astPrunedLen`, so a node minted after the mask never
   reads the default. The string ones (`ufcsSiteTo`, `arrLitCommitName`, `optCallRetName`) are
   `{[i32]: string}` maps whose rollback is one `(id, key, old)` undo row, `undoSetStrMap`; an
   absent key reads `""`.

Expected effect (estimates, not part of the invariant): the Ident group goes from about 18.6 MiB
to about 6 MiB, plus its 3 MiB list; the decl group saves about 37 MiB; the keyed group is done.

## Measured

Self-compile of `compiler/entry.vl`, L2 guest fuel against base (184.875G), peak live after a
collection 1,379,168 KiB:

* The `Ident` list with the writers marking it stale and one scan rebuilding it: +57M (+0.03%),
  peak live +4.1 MiB. Moving the one `Ident`-only walk (`fvaMakerCallRows`' handed-on loop) onto it
  saved 0.7M.
* The sorted insert and shift that step 1 describes in `arenaSetNode`: +78.8G. The checker
  rewrites `Ident` slots constantly, so an O(list) write per rewrite is not "once per edit".
* `collectCloSigs`' census needs the `Call` list as well (its callees are `Call.callFn`), and
  `mfrLitsRun` walks `FuncDecl` and `Param`, not `Ident`. The whole prize of the walks is about 1G,
  so the lists net at most about 0.9G for about 0.05G of upkeep each, and a further kind does not
  change the answer.

The ordinal column shrink (steps 3 to 5) is a memory change, not a fuel one, and is unaffected.

## Open questions

* Whether step-5 lowering (`proposals/lower.md`, PC) clones an `Ident` struct by value (a clone
  would share an ordinal); asked of PC. The list is unaffected: it holds ix, not ordinals.
* `Ident` gains one `i32` per node (about 3 MiB); measured against the saving in the PR.
