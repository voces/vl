# The unwritten-list element fact (`list-elem-fact`)

[Architecture](../README.md) › [Proposals](README.md) › `list-elem-fact`

**Status:** planned

**Invariant.** Every class of list allocations joined by moves has one element fact, "none yet"
or the join of its writes, decided once at emit over whole-program IR by FNREP's class analysis.

## Prevents by construction

Two readers of one list disagreeing on whether it has been written.

## Interface

- **Producer:** FNREP's class analysis over the shared union-find of
  [`place-sig`](place-sig.md) (`compiler/ir_fnrep.vl:irFnrepUnit`,
  [`fnrep`](../fnrep/README.md)) over its existing places and moves. Its members are list
  allocations and list writes (push, set, pop, clear, index store, a copy into a list). A write
  with no place counts as written for every class. The decision is
  `compiler/ir_fnrep.vl:listElemDecide`, run once after FNREP's own; it adds no join, so FNREP's
  classes do not move. An allocation the walk did not record (a module-level initialiser) has no
  decision, and a reader takes that as written. A list held inside a record, map or list is
  keyed by rep first (coarser and sound), refined by its holder allocation only where a program
  would otherwise lose `runs`.
- **The check does not decide vacuity:** an `is K[]` over an unpinned list is "maybe" at check (no
  dead typing, no never-warning); emit decides it per operand class.
- **Readers:** `is K[]` at emit, defaulting, `for` binding, hole joins and capture typing, each
  asking the class of the list in front of it.

## How it would be built

The flow half lands first: the members and the decision in `ir_fnrep.vl`, then its readers.
Until every reader is built, the walk runs for a program only where the check typed an `is` test of
a list type (`compiler/symbols.vl:listIsTestSeen`); that gate goes when the walk is gated on the
readers themselves. "None
yet" as a real type (INST's empty-list element) is the type half and lands later. It deletes
`compiler/wasmEmit.vl:listLitIsFixed`, `compiler/check_open_join.vl:openJoinTagNode`,
`compiler/wasmEmit.vl:neverOpenPlanOf`, `compiler/wasmEmit.vl:emitListOpenTest`,
`compiler/ir.vl:LE_FIT_OPEN`, `compiler/symbols.vl:listIsOpenOnly`,
`compiler/check_open_join.vl:openSoloNote` (the join and solo rows), the per-instance list `is` settle
(`compiler/check_operators.vl:settleListIsPins`), the runtime open mark and its capacity encoding,
`compiler/check_narrow_flow.vl:defaultReadOnlyContainer`'s eager settle, and the read and escape
whitelists for holders, aliases, contexts, reassignments and `for`.

## Open questions

- Whether a map's value and key classes join this pass or wait.
