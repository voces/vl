# The unwritten-list element fact (`list-elem-fact`)

[Architecture](../README.md) › [Proposals](README.md) › `list-elem-fact`

**Status:** planned. Today an empty list literal is open or fixed by static producers: the join and
solo rows (the tag-node reader in `compiler/check_open_join.vl`) and the statement-return walk
(`compiler/check_operators.vl:listTestReturnOpen` with the emit-side open-proof walk),
combined with the annotation test (`compiler/wasmEmit.vl:listLitIsFixed`). Each asks whether a write
reaches the literal before a test, which is flow and alias reasoning over every holder and callee,
and each has gaps (a binding asked rather than each value, a compound store not seen as a write, a
callee's narrowing read at the joined element). Step 1 replaces them with the representation below
and the value test; the per-instance list `is` pins go with them.

**Invariant.** A list allocation's element representation is its own and its first write fixes it;
`xs is K[]` reads that allocation; a list's static element type reads only declared types and
writes. Three questions, three owners, none reading another's answer.

1. **Representation (emit).** Every unannotated empty list literal is built open: its allocation
   carries an open mark (`compiler/wasmEmit.vl:arrLitMarkOf`) that the first write replaces with the
   written element's representation. A literal whose element type its context fixes (a binding annotation, a typed parameter, a typed
   field, a declared return) is built fixed to that type; `listLitIsFixed`'s annotation and context
   test stays as this one arm. The mark
   lives in the allocation, so it is per value, and neither flow- nor context-sensitive: no
   analysis decides it and none can disagree with the program's run. A non-empty literal or a fill
   fixes the element representation of its own allocation at run time; it is not a write to any
   other allocation.
2. **The answer of `xs is K[]` (value test).** The test is `open || (len == 0 ? shares(fixed
   element, K) : fits(element representation of this allocation, K))` (spec: `docs/spec/narrowing.md`,
   over a list: an empty list keeps its declared element, and an unwritten one fits every list type).
   An open mark means unwritten, hence true; an empty fixed list, one emptied after a write included,
   is true only where its element type shares a value with K. [`is-width`](is-width.md)
   owns the emitter (its list-stored-apart invariant); the fold of a statically known `T[]` operand is its. It never asks whether a write reaches the test.
3. **The type of an unwritten list (check).** A write pins the element type of an unwritten list
   statically, executed or not (spec: `docs/spec/records.md` §T6.1). At the check, `xs is K[]` types
   the then-branch as `K[]` and the else-branch as the non-fitting members by declared types only;
   it consults no write, no emit fact, and warns no never-branch; the test pins no hole element.

Why (2) is not a static "written before the test" fact: it needs alias and escape reasoning over
every callee and holder that may push before the test, a second flow analysis that is unsound
wherever it loses sight of a write. The value test needs none and is the per-member test a union's
`is` uses.

## Prevents by construction

An `is K[]` answer or a list's emitted representation that depends on a write an analysis cannot
see (a binding asked rather than each value, a compound store, a callee's narrowing).

## Interface

- **Producer of the representation:** the literal's own emission. The open mark is the single
  producer; a write site clears it (reallocating at the written element's representation). There
  is no class analysis feeding the answer.
- **Reader of the mark:** the write sites and the value test. The `LIST_OPEN_TEST` flag is deleted
  and its every-empty-literal behaviour is unconditional; the capacity encoding stays as the mark.
- **Producer of the type (invariant 3):** today the check's element solve (`compiler/check_types.vl`
  list element typing); "none yet" as a real element type is unwritten, and the check's list
  typing module owns it when it lands.
- **Readers of the type (invariant 3):** `for` binding, hole joins, captures, operands. None reads
  the mark.

## How it would be built

Step 1 (one change): `arrLitMarkOf` marks every empty literal open unless its context or a write
through its binding fixes the element (`compiler/wasmEmit.vl:listLitIsFixed`), and the value test
(owned by [`is-width`](is-width.md)) answers `is K[]` for open lists and, by the element-shares-a-value rule, for empty fixed ones. Deleted in the same change:
the join rows' tag-node reader, the emit-side open-proof walk and the `LIST_OPEN_TEST` flag.
`compiler/check_operators.vl:listTestReturnOpen` stays until the type half.

Step 1b, the type half (after step 1, whose open allocation is what lets a row stay open at emit): an
unwritten literal's element type is one open row, "none yet", shown `never`, minted by the check's
list element solve and pinned by the first write, delivery or
demand through any holder of the row. A holder that only reads, or copies the list to a binding that
only reads, leaves the row open to the program's close, where the rows still open take the default
once; `compiler/check_narrow_flow.vl:defaultReadOnlyContainer`'s eager default is deleted, so a later
write through the original is checked against an open row and is not refused. Only the solve names
the type; no reader asks a flow question.

Step 2 (after step 1b names "none yet" as a real element type): the check-side answers move
to invariant 3 and `compiler/check_operators.vl:settleListIsPins`, `compiler/check_types.vl:tyMintElem`
with its minted-open table, `compiler/symbols.vl:listIsOpenOnly`,
`compiler/check_open_join.vl:openSoloNote`, `compiler/check_narrow_flow.vl:defaultReadOnlyContainer`'s
eager settle and the read and escape whitelists are deleted. Step 2 never lands before the type
exists, so no answer is left without a producer.

## Open questions

- Whether a map's value and key classes join this pass or wait.
