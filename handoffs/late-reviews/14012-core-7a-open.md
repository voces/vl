# #14012 (CORE-7a, steps 4 and 5), head 454b1ab3: OK to merge once CI is green
Reviewer: Opus 5.6. Read: `gen_open.vl`, `rep_table.vl`, `emit_rep.vl`, `ir_unit.vl`, the lowering, helper and verifier changes, and 454b1ab3.
- One instance, new core only: 4,919 files compiled one after another, forwards and backwards (at fdf84ecc; 866 build): the same bytes in both orders for all but one. That one (`parser/foreign-statement-words.vl`) has syntax errors, which my runner doesn't stop at and the real driver does, so it says nothing about this change.
- `cases/known/D20997…` overflows the compiler's stack or heap in every build I have, today's core too; left out.
- New core at 454b1ab3 against #14009's: 2,500 repo files and 400 random programs with nested records: same bytes or the same first error for all.
- Today's compiler, plain and `-O`, 2,100 programs (500 from progen, 400 with nested records, 1,200 repo files): 1,559 build to the same bytes, 540 are refused by both, one differs: D20646, which this fixes.
Not tried: units and checked programs mixed in one instance. The author did that over all 14,431.
