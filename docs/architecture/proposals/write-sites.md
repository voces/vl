# One enumeration of writes (`write-sites`)

[Architecture](../README.md) › [Proposals](README.md) › `write-sites`

**Status:** planned

**Invariant.** Every write to a place reaches every analysis that reads writes. A reader finds
writes by asking two producers: what each node writes, and through which operand; and which
expressions carry a value to that operand. No reader keeps its own list of writers or of the forms
that pass a value on.

## Prevents by construction

A reader missing a write another reader sees. Two cases:

- A narrowing kept past an intrinsic that stores into the narrowed list.
- A converting copy chosen for a value that is written later through a handle the covariant scan
  never joined: an assignment used as a value, or a read back out of a container the value was
  stored, pushed or put into a field of.

## Interface

- **Producer, write sites:** what a node writes, and through which operand.
  - An intrinsic: `compiler/check_intrinsics.vl:intrinsicWrittenArg`, the argument whose list
    cells it stores into.
  - A built-in method's effect on its receiver: `compiler/check_write_scan.vl:collMethodKind`.
  - An assignment: its index or field target (`compiler/check_write_effects.vl:weTargetShape`,
    `compiler/check_write_scan.vl:cwWriteNodeOf`).
- **Producer, carriers:** `compiler/check_write_scan.vl:cwCarriers`, the expressions that carry
  the value an alias set names:
  - each use of a name in the set;
  - each read back out of a container the set escaped into;
  - each assignment whose right side is a carrier, since an assignment yields its right side.
- **Readers:**
  - The effect summaries behind the narrowing kill ([`effects`](../effects.md)): an
    intrinsic's write is `compiler/check_write_effects.vl:weIntrinsicShape`.
  - The getter contract: `compiler/check_getter_effects.vl`.
  - The covariant scan's write index: `compiler/check_write_scan.vl:cwIxNoteCallWrite` files an
    intrinsic's write with no receiver, which the write pass reads as "unknown".
  - The covariant write scan, all over the one carrier list: closure growth
    (`compiler/check_covar_write.vl:cwGrow`), container escapes
    (`compiler/check_covar_write.vl:cwEscapedFields`, to a fixpoint, since a carrier read out of
    one container can be stored into another), writes (`compiler/check_write_scan.vl:cwWrites`),
    returns (`compiler/check_write_scan.vl:cwRetFrames`) and claims
    (`compiler/check_write_scan.vl:cwClaimed`).

## How it would be built

Built so far:

- The intrinsic table, read by the effect summaries, the getter contract and the scan's write
  index.
- The carrier list, read by all five scan readers. It replaces the per-reader "an assignment
  yields its right side" step that only closure growth had.

Still to build: the write-site producer has more than one spelling.

- `compiler/check_callee.vl:builtinMethodEffect` and `collMethodKind` answer the same method
  question.
- `compiler/check_write_scan.vl:cwIxNoteCallWrite` and `cwIxNoteIdxWrite` file method and index
  write sites by spelling, and file an intrinsic's write program-wide instead of at its written
  argument.
- `compiler/check_write_effects.vl:weScanShapes` walks assignments by itself.

These fold into one `writeSites(node)`: each written operand of a node, with its shape. Every
reader asks it. The IR's per-op class (`compiler/ir_effect.vl:irRhsEffect`) treats every call as
a write. That is sound and stays coarser.

## How it is checked

- The named corpus set `write-reach` (`scripts/silent-sweep/distilled/named/write_reach_*`): each
  cell writes through one carrier form or one writing intrinsic, then prints what the write left.
- Target: a lint that no `compiler/check_*.vl` file outside the producers names a writing
  intrinsic or method by its spelling.

## Spec rules it owns

None. It serves soundness clause 1 for two rules owned elsewhere:

- [N5.1](../../spec/narrowing.md#n5-1) and the list paragraph of
  [N2.2](../../spec/narrowing.md#n2-2): a narrowing ends at a write that may store outside it,
  a call that may write the place included.
- [T6.2](../../spec/types.md#t6-2): a list is a shared reference, so a `readonly` view of it sees
  every later write. A converting copy may stand in for the view only when no write reaches the
  list.

## Open questions

- Whether the effect summaries and the covariant scan become one fact. Summaries are keyed by
  shape, per function; the scan works per alias set over the whole program.
  [`reach-writes`](reach-writes.md) and [`assign`](assign.md)'s write obligation would both read
  the merged fact.
