# The unwritten-list element fact (`list-elem-fact`)

[Architecture](../README.md) › [Proposals](README.md) › `list-elem-fact`

**Status:** planned. Today two producers answer whether an empty literal is still open: the join
and solo rows (`compiler/check_open_join.vl:openJoinTagNode`) and the statement-return walk
(`compiler/check_operators.vl:listTestReturnOpen` with `compiler/wasmEmit.vl:listLitIsOpen`), which
marks every empty literal it can follow to reads only, in a program with a test left to the open
mark, and so also answers the lone literals the solo rows answer; the two agree and are combined.
It answers the literal a function returns from a statement, which the rows cannot: the return's
replay joins pin the joined member before the rows settle. Both producers are deleted
by step 2 below, the emit-side fact. A join member's element is solved when its row is minted
(`compiler/check_types.vl:tyMintElem`) and reads open to a pin guard until the settle, which closes
every mint; the state is the checker's only. Known gaps: the rows' write test asks a binding rather
than each value it held, reads a binary operand or a callee's narrowing at the joined element, and
does not see a compound store (`+=`) as a write. A narrowing `is` on a joined binding answers from the checker's never/apart path
(`compiler/check_narrow_flow.vl:collectThenNarrowsRaw`) and never reads the join rows. An unwritten settle
reads a member another unwritten row already tagged as tagged (`compiler/check_open_join.vl:openJoinSettle`),
so a value joined twice answers alike through each row.

**Invariant.** Two questions, two owners.

1. **Representation.** Every class of list allocations joined by moves has one element fact,
   "none yet" or the join of its writes, decided once at emit over whole-program IR by FNREP's
   class analysis. It decides how an empty literal is built (its capacity mark and backing). It is
   context-insensitive and flow-insensitive: a write anywhere in the class makes the class written.
2. **The answer of `x is K[]`.** It is the test of the value in hand (owner D3885, spec N2.2): an
   empty list fits every `K[]`; a non-empty one answers from its element representation. It never
   reads the class fact and never asks whether a write reaches the test.

Why (2) is not a static "written before the test" fact (coordinator ruling, 2026-12-17): such a
fact needs alias and escape reasoning over every callee and holder that may push before the test,
which is a second flow analysis that is unsound wherever it loses sight of a write. The value test
needs none, and it is the same per-member value test a union's `is` uses.

## Prevents by construction

Two readers of one list disagreeing on whether it has been written.

## Interface

- **Producer:** FNREP's class analysis over the shared union-find of
  [`place-sig`](place-sig.md) (`compiler/ir_fnrep.vl:irFnrepUnit`,
  [`fnrep`](../fnrep/README.md)) over its existing places and moves. Its members are list
  allocations and list writes (push, set, pop, clear, index store, a copy into a list); a literal's
  own elements and a fill construct a list and are not writes. A write
  with no place counts as written for every class. The decision is
  `compiler/ir_fnrep.vl:listElemDecide`, run once after FNREP's own; it adds no join, so FNREP's
  classes do not move. An allocation the walk did not record (a module-level initialiser) has no
  decision, and a reader takes that as written. A list held inside a record, map or list is
  keyed by rep first (coarser and sound), refined by its holder allocation only where a program
  would otherwise lose `runs`.
- **The check does not decide vacuity:** an `is K[]` over an unpinned list is "maybe" at check (no
  dead typing, no never-warning); the test answers from the value at run time.
- **Readers of the class fact:** the capacity mark an empty literal is built with
  (`compiler/wasmEmit.vl:arrLitMarkOf`), `for` binding, hole joins and capture typing. `is K[]` is
  not a reader: it tests the value (invariant 2).

## How it would be built

The flow half lands first: step 1, the members and the decision in `ir_fnrep.vl`; step 2, its
readers, the emit-side fact, and the value test that replaces the check-side `is K[]` pins and
default-element answers.
Until every reader is built, the walk runs for a program only where the check typed an `is` test of
a list type (`compiler/symbols.vl:listIsTestSeen`); that gate goes when the walk is gated on the
readers themselves. "None yet" as a real type (INST's empty-list element) is the type half and
lands later.

Step 2 deletes `compiler/check_types.vl:tyMintElem` and its minted-open table,
`compiler/wasmEmit.vl:listLitIsFixed`, `compiler/wasmEmit.vl:listLitIsOpen`,
`compiler/check_open_join.vl:openJoinTagNode`, `compiler/check_operators.vl:listTestReturnOpen`,
`compiler/wasmEmit.vl:neverOpenPlanOf`, `compiler/wasmEmit.vl:emitListOpenTest`,
`compiler/ir.vl:LE_FIT_OPEN`, `compiler/symbols.vl:listIsOpenOnly`,
`compiler/check_open_join.vl:openSoloNote` (the join and solo rows), the per-instance list `is` settle
(`compiler/check_operators.vl:settleListIsPins`), the runtime open mark and its capacity encoding,
`compiler/check_narrow_flow.vl:defaultReadOnlyContainer`'s eager settle, and the read and escape
whitelists for holders, aliases, contexts, reassignments and `for`.

## Open questions

- Whether a map's value and key classes join this pass or wait.
