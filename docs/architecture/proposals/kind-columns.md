# Kind-scoped side tables (`kind-columns`)

[Architecture](../README.md) › [Proposals](README.md) › `kind-columns`

**Status:** planned

**Invariant.** A side table written for one node kind is indexed by a per-kind ordinal type that
only that kind's producer can mint, so its length is that kind's population; indexing it with a bare
node ix, or with another kind's ordinal, is a compile error. A table with no single kind is one
keyed `Col`, which no bare ix reaches either.

## Prevents by construction

A compile that holds a node-arena-sized `i32[]` for a fact only `Ident`s (or only declarations)
carry, and a reader that indexes such a table with the wrong kind of key and reads `-1` as "no fact".

## How it would be built

Measured (the table-size instrument, at the payload entry): 20 node-arena-sized tables hold about
150 MiB and are written for one to three node variants. The first group, `identDeclIx` and
`lcSrcDecl`, is written for `Ident` only (765,672 of the arena) and is about 18.6 MiB dense.
`narrowedFromTyIx` and `narrowedArmTyIx` are written by path reads (`Member`/`Index`) and by
`narrowedFromTyCopy` onto any destination kind, so they are in the keyed group below.

1. **The type.** `type IdentOrd = new i32` (`ast.vl`). VL's nominal newtype refuses a bare `i32`
   where an `IdentOrd` is expected and refuses indexing an `i32[]` with an `IdentOrd`; the one
   unwrap, `o as i32`, is inside the column's accessor. A table is `Col<IdentOrd>`: a private
   `i32[]` plus `colGet(o: IdentOrd)` / `colSet(o: IdentOrd, v)`; its length is the ordinal count.
2. **The one producer.** An `Ident` carries `identOrd: i32`, minted by `identOrdNew()` in
   `mkIdent`; the node-literal sites that build an `Ident` (13) go through one `mkIdentAt(ix, …)` that
   keeps the slot's ordinal when the slot already holds an `Ident`, else mints. The only
   ix→ordinal conversion is `identOrdAt(ix): IdentOrd?`, which reads the node and returns nothing
   for a non-`Ident`; a caller holding an ix cannot reach a column without it.
3. **Staleness.** The ordinal is stored in the node, so appended nodes need no table resize and
   a slot replaced by another kind simply has no `IdentOrd`. An in-place `Ident`→`Ident` rewrite
   (`check_intrinsic_values.vl:291`, `check_shape_decl.vl:993`, `emit_rewrite.vl:6324`) keeps the
   ordinal and so its row, as the ix-keyed table does today; `lcSrcDecl` needs exactly that (its
   reader wants the pre-rewrite declaration). The page does not claim stale rows are prevented;
   only wrong-kind and bare-ix keys are.
4. **Reset and readers.** The ordinal counter resets with the table (`identDeclIx = []`,
   `symbols.vl:183`) and with the arena. Growth is on set, to the ordinal. Readers: `identDeclOf`
   and the move loop at `symbols.vl:593`, which iterates ordinals and so needs an ordinal→ix
   inverse (one `i32[]` over `Ident`s, 3 MiB) or a node-order loop; `srcDeclOf`. Producers:
   `identDeclSet`, `lcSrcNote`.
5. **Later groups.** `lckHead` (7k rows over `LetDecl`) is the same keyed `Col`, read and written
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
to about 6 MiB; the decl group saves about 37 MiB; the keyed group is done.

## Open questions

* Whether step-5 lowering (`proposals/lower.md`, PC) clones an `Ident` struct by value (a clone
  would share an ordinal); asked of PC.
* `Ident` gains one `i32` per node (about 3 MiB); measured against the saving in the PR.
