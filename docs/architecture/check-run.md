# Speculative check runs (`check-run`)

[Architecture](README.md) › `check-run`

**Status:** partial

**Invariant.** Every table a quiet probe can leave behind is a column of one rollback family,
marked, cut and checked by one walk, and the return type, the declaration and the join's function
a body replaces are put back by one leave. The opt-in families (join-tail, narrowing) hold the same
for the columns they name; the narrowing family names its stacks by position, not by registry column,
and the gaps below are the in-place columns it does not yet name.

## Prevents by construction

- A column a pop cuts but the assertion never reads: a family's walk is the one list of its
  columns, so the mark, the cut and the assertion visit the same columns.
- A misnamed length: each column is named where the walk visits it, and the registry reads the
  names from the walk, so the names cannot drift from the columns.
- A column cut to the wrong key: a kept column cuts to the key before it, and one listed before
  its family's first key traps when the registry loads.
- A family no site set mentions: the families are one list, and each rollback walks all of them (the node types, the join-tail tables and the narrowing stacks are the families a site names itself, beside what it opens).
- A body check that returns with an enclosing body's frame cursors half-restored: the three are
  saved in one `CheckFrame` and put back by one leave.

## How it works

**One registry.** `RB_FAMILIES` in `compiler/check_rollback.vl` lists the families once, in
rollback order. An entry is its site-set bit (`RB_*`), the names of its columns in walk order, and
its walk. A walk visits each column, by name, through one helper: a key column (`rbKeyI`, `rbKeyS`),
which the mark records and the cut pops to its own mark, or a column kept beside the key before it
(`rbColI`, `rbColS`, `rbColB`), which the cut pops to that key's mark. A family whose cut is its
owning module's function records its keys with `rbLen` and its other columns with `rbSee`, and
calls that function on the marked lengths: the join log, the inferred returns, the diagnostics and
their number-literal notes, and the per-node banks, whose cuts are not pops, and the type-parameter
environment, whose pop the checker also calls outside a rollback. A constraint log is an entry by
kind (`rbBnd`). The registry reads each entry's names and key count from one naming walk.

**Four modes, one walk.** A walk's mode (`RbWalk`) says what a visit does: a mark (`checkMark`)
writes each key's length, a cut (`checkRollback`) pops each column of a family in the site's
set, the assertion (`rbLens`) writes every column's length, and a skip only counts. The widths of
a mark and of the assertion's lengths are the counting walk's, taken once at load. A rollback
steps over a family outside its set by the entry's key count, so a site pays only for what it
drops.

**Site sets name what a site drops.** A site rolls back a union of family bits (`RB_RETURNS`,
`RB_GLOBAL_INIT`, `RB_MONO`, `RB_CALL_REJOIN`, `RB_ALL`); a family outside the set keeps what the
probe wrote. The design's `KEEP_*` lists, each a complement naming what a site keeps, are not
used. Why (coordinator ruling): under a complement a new family is dropped by default, and at the
sites that keep most families (lint notes, pinned rows) that drop would silently lose the new
family's rows; under a drop set it is kept by default, and the armed assertion names every site
that leaves it behind, over the programs its test reaches.

**The node-type column.** `nodeTyIx` is a family of its own (`RB_NODE_TYS`, `nodeTysWalk`), put
back from the undo log. Its one write path is `nodeTyColPut`, which logs the entry it replaces
only while a client holds the journal open (`nodeTyJournalSet`, cleared with the column), so a
check no site rolls back pays one test per write. The client opens the journal before the mark;
a rollback naming the family on a mark taken with it closed traps. The restore writes the column
directly, below the write hook, so it writes nothing else and needs no log of its own; a node made
after the mark keeps what was written on it, and the column is never shortened. The family is not
in `RB_ALL`: a site that needs it adds the bit beside the journal it opens.

**The join-tail tables.** `RB_JOIN_TAIL` (`joinTailWalk`) puts back the tables `check_jt_state`
holds. Every write goes through a setter there (`jtParentSet`, `jtTermHeadSet`, `jtCandsSet`, ...)
that logs the entry it replaces while a mark naming the family is open: an in-place column (`jtParent`) and the
integer and boolean maps by their key, the array-valued maps (`jtCands`, `jtReach`, `jtOwed`) by a
copy of the old array. The append-only columns (`jtLinked`, `jtTermTy`, `jtTermPrev`) and the seq
counter are cut by length. A cut bumps `jtVer`, which drops every memo keyed by it. A reset
(`jtReset`, `jtStateReset`) between the mark and the cut leaves no tables to put back and traps.

**The narrowing stacks.** `RB_NARROW` (`narrowWalk`) cuts by length the narrowing store
(`npMarksInto`/`npCutFrom`, popping each row as `popScope` does), the flow's ledgers, clobber rows, loop-exit
stacks and re-check bases (`narPathsMarksInto`/`narPathsCutFrom`; the top loop's three place lists by their
own length) and the capture rows' stacks (`crRowsMarksInto`/`crRowsCutFrom`; the by-name index of retired
rows is dropped when it read past the cut). Both families sit outside `RB_ALL`, and the
rollback assertion does not count their marks.

**The quiet run.** `quietRunOpen` marks every family and turns off symbol recording and
reporting; `quietRunEnd` restores the flags; `quietRunDrop` rolls the site's set back to the mark.

**The assertion.** Armed (`probeRollbackArm`), each quiet run records every column's length on
entry (`prbEnter`) and, on leaving, counts a row for each column whose length moved (`prbLeave`).
The check cursors are an entry of their own with no bit: no site drops them, so only the
assertion reads them.

**The body frame.** A body is checked inside one frame: `checkFrameEnter` (or
`checkFrameEnterOwned`, which also pushes the constraints' owner) saves the return type, the
declaration and the join's function as one value, and `checkFrameLeave` puts every one back. A
declaration's body, an instance's re-check and a deferred argument group all enter through it, so
no entry restores one cursor and misses another. It also sets all three on entry, the join's
function being the declaration itself, so no entry sets one by hand.

## Gaps

- Nothing enforces that an appended table is in the registry: the assertion sees only the
  columns a walk lists.
- A module-owned cut may pop columns its walk does not list: the elaboration facts beside
  `efFactScope`, and the record-construction operations' keyed maps.
- The inferred returns' log columns (`inferRetLog*`) are read by the assertion but kept by the
  inferred-returns cut.
- A write into a row below the mark is neither undone nor seen by the assertion; a length mark
  sees only appends.
- The cursors (`inferQuiet`, `symEnabled`, `curFnDeclIx`, `cstrOwnerStack`, `njFnIx`) are still
  module globals: the body frame holds their saved values, not the values themselves. The
  declaration body and `adoptRetLitsAt` push the constraints' owner outside any frame. A child run
  that owns them is planned
  ([phase products §2.2](../internals/refactor-notes/2026-11-14-phase-products-design.md)).
- The declaration body saves `inRetArg`, `curFnEscName`, `curFnOwner` and `curFnBareRetVoid` in
  its own `FnBodyFrame`, outside the `CheckFrame`; an instance re-check and a deferred group leave
  them at the encloser's values. The same child run removes them.
- The node-type family leaves out the per-frame types (`nodeTyInst`, `nodeTyInstOrig`), written
  by the elaboration's decisions and the monomorphizer's emit, after the check.
- The narrowing family cuts by length, so a write into a row below the mark is not undone: the
  store's in-place columns (`npTys`, `npInvBy`, `npSettle`, `npCapBy`, `npKind`), the widened and
  sole-writer slots, the capture rows' keyed maps and the clobber arrays a join replaces whole
  stay as written. The join-tail restore does not undo what a settle wrote into node facts
  elsewhere; those tables roll back through their own families.
- The armed assertion cannot see the node-type family: the column is never shortened, so only its
  own probe (`probeNodeTyRollback`) checks the rollback.
- Tables outside the registry: the elaboration's pin notes (`RB_ELAB_PIN`, rolled back by their
  own mark) and the keyed maps the undo log replays (`check_map_undo`).

## Interface

- Producer: `compiler/check_rollback.vl:checkMark` and `compiler/check_rollback.vl:checkRollback`
  over `RB_FAMILIES`; the quiet run is `compiler/check_rollback.vl:quietRunOpen`,
  `compiler/check_rollback.vl:quietRunEnd` and `compiler/check_rollback.vl:quietRunDrop`.
- Sites: `compiler/check_top_level.vl:inferReturnsPrePass`,
  `compiler/check_top_level.vl:globalInitPrePass`, `compiler/check_assignable.vl:monoRecheckBegin`,
  `compiler/check_calls.vl:checkCallOnFuncTy` and `compiler/emit_elab.vl:elabOneAt`.
- The body frame: `compiler/check_cursor.vl:checkFrameEnter`,
  `compiler/check_cursor.vl:checkFrameEnterOwned` and `compiler/check_cursor.vl:checkFrameLeave`;
  its entries are `compiler/check_fn_decl.vl:fnDeclEnterBodyFrame`,
  `compiler/emit_elab.vl:elabOneAt` and `compiler/check_assignable.vl:instGroupChecked`.
- The assertion: `compiler/check_rollback.vl:probeRollbackArm`,
  `compiler/check_rollback.vl:prbEnter` and `compiler/check_rollback.vl:prbLeave`.

## How it is checked

`tests/vl-instruments/probe_rollback.test.vl` arms the assertion over programs that reach each
site and pins which tables each probe leaves behind; its control skips one rollback and expects the
assertion to fire.
