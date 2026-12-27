# #14011 (CORE-7c, `-O` in the new core), head 19b20bf3: OK to merge once CI is green
Reviewer: Opus 5.6. Read: the whole diff, and `unitsPlan` that it leans on.
- 4,300 random programs (tools/late-reviews/14011/rg.vl) whose functions take, return, share, change and store records in variables, lists and other records: the new core plain, at `-O`, and today's compiler print the same for all. wasm-opt was replaced by a copy (noopt.sh), so what differs could only come from the compiler's own `-O`; 60 more with the real wasm-opt, also the same.
- By hand: loops with number casts at lengths 0 to 20 (the unrolled loop and its rest), strings read by slices while they grow: same.
- Today's compiler at `-O` (`ir_lower.vl` and `ir_unroll.vl` are shared): 3,500 files, 2,848 build and give the same bytes as before; 652 are refused by both.
Not covered: null, function values and record `==`, since the new core doesn't build them yet. The random programs of CORE-4's pull request should run at `-O` too.
## Second read, head 456bd1a7 (kept code, `ir_rec_sroa.vl:handedOn`): OK to merge once CI is green
- 3,000 random programs (rh.vl) whose record literals hold records and write their fields in any order, in loops and branches: plain, `-O` and today's compiler print the same.
- By hand: one inner record used by a literal inside a loop (it must be the same record each turn), changed through both names, literals with side effects in another order than stored: same.
- `handedOn` acts for units only, so today's compiler can't change.
## Third read, head 0be8aaba (a loop that divides stays rolled): OK to merge once CI is green
2,300 random programs, 1,500 of them new. In a first run 3 of 800 differed; the same 800 again and the 1,500 new ones showed none. The three were the first runs of a compiler not yet cached, four at a time, where the host prints that it waits for another vl. I didn't keep their output, so that cause is likely, not seen.
