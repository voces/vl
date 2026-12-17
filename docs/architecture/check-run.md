# Speculative check runs (`check-run`)

[Architecture](README.md) › `check-run`

**Status:** partial

**Invariant.** Every table a check walk appends to and a quiet probe can leave behind is a column
of one rollback family, and each family's walk lists each of its columns once. A mark records the
walk's key columns, a rollback cuts every column of the site's families back to its key's mark,
and the rollback assertion reads every column the walk lists. So a column cannot be marked without
being cut, nor cut without being checked.

## Prevents by construction

- A column truncated with its family but never checked: one walk serves the mark, the cut and the
  assertion, so a column added to the cut is checked by the same line.
- A misnamed length: each entry names its columns in walk order, and an armed assertion traps when
  a walk visits other than its names.
- A family no site set mentions: the families are one list, and each rollback walks all of them.

## How it works

**One registry.** `RB_FAMILIES` in `compiler/check_rollback.vl` lists the families once, in
rollback order. An entry is its site-set bit (`RB_*`), the names of its columns in walk order, and
its walk. A walk visits each column through one helper: a key column (`rbKeyI`, `rbKeyS`), which
the mark records and the cut pops to its own mark, or a column kept beside the key before it
(`rbColI`, `rbColS`, `rbColB`), which the cut pops to that key's mark. A family whose cut is not a
pop (the type-parameter environment, the join log, the inferred returns, the diagnostics and their
number-literal notes, the per-node banks) records its keys with `rbLen` and its other columns with
`rbSee`, and calls its owning module's cut on the marked lengths. A constraint log is an entry by
kind (`rbBnd`).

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
family's rows; under a drop set it is kept by default, and the assertion names every site that
leaves it behind.

**The quiet run.** `quietRunOpen` marks every family and turns off symbol recording and
reporting; `quietRunEnd` restores the flags; `quietRunDrop` rolls the site's set back to the mark.

**The assertion.** Armed (`probeRollbackArm`), each quiet run records every column's length on
entry (`prbEnter`) and, on leaving, counts a row for each column whose length moved (`prbLeave`).
The check cursors are an entry of their own with no bit: no site drops them, so only the
assertion reads them.

## Gaps

- The cursors (`inferQuiet`, `symEnabled`, `curFnDeclIx`, `cstrOwnerStack`, `njFnStack`) are
  module globals, written by the elaboration around a re-check (`elabOneAt`) as well as by the
  checker. A child run that owns them is planned
  ([phase products §2.2](../internals/refactor-notes/2026-11-14-phase-products-design.md)).
- Tables outside the registry: the elaboration's pin notes (`RB_ELAB_PIN`, rolled back by their
  own mark) and the keyed maps the undo log replays (`check_map_undo`).
- A family whose cut is its module's own function lists its kept columns for the assertion only;
  that function still decides which of them it pops.

## Interface

- Producer: `compiler/check_rollback.vl:checkMark` and `compiler/check_rollback.vl:checkRollback`
  over `RB_FAMILIES`; the quiet run is `compiler/check_rollback.vl:quietRunOpen`,
  `compiler/check_rollback.vl:quietRunEnd` and `compiler/check_rollback.vl:quietRunDrop`.
- Sites: `compiler/check_top_level.vl:inferReturnsPrePass`,
  `compiler/check_top_level.vl:globalInitPrePass`, `compiler/check_assignable.vl:monoRecheckBegin`,
  `compiler/check_calls.vl:checkCallOnFuncTy` and `compiler/emit_elab.vl:elabOneAt`.
- The assertion: `compiler/check_rollback.vl:probeRollbackArm`,
  `compiler/check_rollback.vl:prbEnter` and `compiler/check_rollback.vl:prbLeave`.

## How it is checked

`tests/vl-instruments/probe_rollback.test.vl` arms the assertion over programs that reach each
site and pins which tables each probe leaves behind; its control skips one rollback and expects the
assertion to fire.
