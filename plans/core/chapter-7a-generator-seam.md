# CORE-7a: what the code generator takes from today's checker

Measured 2026-12-24 on #13987 with C153. Tools: `tools/core7a/` (`seam3.py`, `cov.ts`, `cls3.py`, `mv.py`).

**How it was measured.** `seam.py` counts imports. To see which of them the new core needs, the tooling compiler was built with a mark in every function, and the 1,361 test programs the core takes were compiled with it, plain and `-O`. A name is
- **used**: a function that ran, or a value in a function that ran;
- **beside**: called only in a branch no core program took, inside a function that ran;
- **only today's**: in kept functions no core program reached. These are kind (d) of the brief, but for what chapter 4 still adds (closures, union boxes, type tests): measure again after CORE-4.

| | Takings | Names | Used by the core |
|---|---:|---:|---:|
| Start, on #13987 (29 kept files) | 1,381 | 855 | 308 |
| The same count on master a83a349f | 1,177 | 782 | |
| Steps 1 to 3, #14006: `gen_state`, `gen_slots`, `gen_ops`, `gen_helpers`, `rep_table` | 686 | 539 | 52 |
| Steps 4 and 5, #14012: kinds from the rep table, `gen_open`, `gen_types` | 667 | 523 | 32 |

Step 4 (#14012): a rep's storage kind and null discipline are read from the table (`rep_table.vl:repKindOf`, `repNulOf`) instead of through `repOfTy(repTyOf(r))`; the kind of a variable no longer comes from its type at all, with the same output. `mapKeyIsStr` is noted beside the key code. A question about a syntax node is asked only where the operation names one (`mlAt`, `scRecv`, `mfRecv` at least 0), so it is of kind (d).

**A check that was changed:** `scripts/arch-ratchets.vl` passes a per-file row of a file the base has no row for when the row's total did not rise. Ledger entries are capped at 0, so no state could move to a new file otherwise.

Seven files counted as today's import nothing of the checker and are counted as kept: `rep_node`, `ir_rep_store`, `value_kinds`, `emit_lazy_plans`, `emit_bignum`, `type_cycle`, `inst_src`, `ir_lift`.

**What is left after step 5 (32 used by the core).** 17 are functions of `emit_str_parts` and `ir_reps`, which ask nothing of the checker for a unit and can count as kept once their last checker imports go. The rest: `tyAt`, `mkArrayTy`, `tyScalarBasePrim`, `memLowFoldFits`, `tyOpenHeldAsIds`, `repNodeOfTy`, `heapStashSlot`, `unwrapParen`, `irPrebuildReset`, `irRefInstall` (both today's builder), and three constants.

**What was left after step 2 (77)**
- About 55 ask no type and no syntax tree, or ask through one helper that can move: string buffers (`emit_str_parts`), stash slots (`emit_union_casts`), rep questions (`ir_reps`), the helper functions' code (`emit_sections`).
- About 15 are asked with a syntax node that a unit doesn't have (-1): `nulRecvNeedsRecover`, `svSyncRecv`, `refViewRecvSlot`, `exprNullableRefArray`, `arrLitMarkOf`, `nodeTyAt`. The answer goes on the operation when today's builder makes it (kind b).
- Three go from a rep to its type and back: `repOfTy`, `repNodeOfTy`, `repTyOf`. A rep's content answers them.
- Two are today's start of a module: `emitProgramReset`, `repScalarsOpen`. The generator needs a reset of its own.

**Order:** steps 1 and 2 (moves, one pull request); step 3, the rest of the moves; step 4, facts on the operations; step 5, the reset; then count again.
