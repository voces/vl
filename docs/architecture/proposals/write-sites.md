# One enumeration of writes (`write-sites`)

[Architecture](../README.md) › [Proposals](README.md) › `write-sites`

**Status:** planned. The intrinsic table and the scan's carrier list are built; the method and
assignment write sites and the co-producers listed under "How it would be built" are not folded.

**Invariant.** Whether a write may reach a value is decided only from one enumeration of write
sites (each written operand of a node) and one enumeration of the expressions that carry the
value; no reader keeps its own list of either.

## Prevents by construction

An analysis answering "no write" for a write another analysis sees, because it recognises a
different set of writing nodes or follows a different set of value-carrying forms. A form the
carrier list does not model is still safe: the claim pass
(`compiler/check_write_scan.vl:cwClaimed`) is a whitelist over the same list, so a carrier whose
consumer it does not account for answers "unknown", never "no write".

## Interface

- **Producer, write sites:** each written operand of a node.
  - An intrinsic: `compiler/check_intrinsics.vl:intrinsicWrittenArg`, the argument whose list
    cells it stores into.
  - A built-in method's effect on its receiver: `compiler/check_write_scan.vl:collMethodKind`.
  - An assignment: its index or field target (`compiler/check_write_effects.vl:weTargetShape`,
    `compiler/check_write_scan.vl:cwWriteNodeOf`).
- **Producer, carriers:** `compiler/check_write_scan.vl:cwCarriers`, the expressions that carry
  the value an alias set names:
  - each use of a name in the set;
  - each read back out of a container the set escaped into;
  - each assignment whose right side is a carrier, since an assignment yields its right side
    (`compiler/check_write_scan.vl:cwCarrierClimb`). `compiler/check_write_scan.vl:cwPeelValue`
    is the same fact read downward, from an assignment to the value it yields.
- **Readers:**
  - The effect summaries behind the narrowing kill ([`effects`](../effects.md)): an
    intrinsic's write is `compiler/check_write_effects.vl:weIntrinsicShape`.
  - The getter contract: `compiler/check_getter_effects.vl`.
  - The covariant scan's write index: `compiler/check_write_scan.vl:cwIxNoteCallWrite` files an
    intrinsic's write with no receiver, which the write pass reads as "unknown".
  - The covariant write scan, over the one carrier list: closure growth
    (`compiler/check_covar_write.vl:cwGrow`); container escapes
    (`compiler/check_covar_write.vl:cwEscapedFields`, to a fixpoint, since a carrier read out of
    one container can be stored into another); writes (`compiler/check_write_scan.vl:cwWrites`);
    returns (`compiler/check_write_scan.vl:cwRetFrames`); claims (`cwClaimed`); stores at another
    row (`compiler/check_covar_write.vl:cwSetStored`, `cwHolderRetyped`); element reads
    (`compiler/check_write_scan.vl:cwElemRead`); and the per-row consumers
    (`compiler/check_covar_write.vl:covarRowBinding`).

## How it would be built

The write-site producer still has more than one spelling:

- `compiler/check_callee.vl:builtinMethodEffect` and `collMethodKind` answer the same method
  question, and `pop`, `get` and `push` are also named by spelling in
  `compiler/check_write_scan.vl:cwElemRead`, `compiler/check_narrow_flow.vl:pushKeepsElemOnly`
  and `compiler/check_write_effects.vl:builtinMethodShape`.
- `compiler/check_write_scan.vl:cwIxNoteCallWrite` and `cwIxNoteIdxWrite` file method and index
  write sites by spelling, and file an intrinsic's write program-wide instead of at its written
  argument.
- `compiler/check_write_effects.vl:weScanShapes` walks assignments by itself.
- The intrinsic table gives the written operand only; the shape (an index write of any cell) is
  fixed by each reader.

These fold into one `writeSites(node)`: each written operand of a node, with its shape. Every
reader asks it. The IR's per-op class (`compiler/ir_effect.vl:irRhsEffect`) treats every call as
a write. That is sound and stays coarser.

The carrier producer has co-producers that fold into it:

- `compiler/check_write_scan.vl:cwAliasUse`, the container-alias closure, keeps its own
  "an assignment yields its right side" step; it walks the carriers of the container's set.
- `compiler/check_write_scan.vl:cwHandleUpChain` and `cwChainSealed` climb projections only; they
  climb carriers.
- A call result is a carrier kept outside the list: `compiler/check_covar_write.vl:cwGrow` reads
  `compiler/check_write_scan.vl:cwCallResultNodes` separately, guarded by `cwReturnConsumed`. It
  joins `cwCarriers`.

## How it is checked

- The named corpus set `write-reach` (`scripts/silent-sweep/distilled/named/write_reach_*`): each
  cell writes through one carrier form or one writing intrinsic, then prints what the write left.
- Target: a lint that no `compiler/check_*.vl` file outside the producers names a writing
  intrinsic or method by its spelling, or reads `cwSetOccs(…, CW_OCC_USE, …)` for a carrier.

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
