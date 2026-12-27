# #14139 (rings walked again only where a late write matters; tokens packed after parsing), read in batch 27 at bd1047a0 — OK

Second review, Fable 5.2, 2026-12-26. Base for comparison: batch 26 (83c20cc9). Programs: tools/late-reviews/14139/.

Read: `solve.vl:spread`, `nulls.vl:bumpCall`, `catchUp`, `endedAt`, the leans in `calls.vl`, `getters.vl`, `driver.vl:packParsed`. Readers of `Walk.ended`: all go through `endedAt` but `getters.vl`, which saves and restores `"()"` and calls `catchUp` before both; `lapsedAt` reads `Walk.parted` and notes `ANY`.

- rings/ (16 programs, 8 shapes, each with a late write and with a harmless twin): the reader is walked before the function whose write ends its fact; the write is direct, two calls deeper, of a module variable, of a list element, in a generic ring, behind a loop, behind a value read after the call, and in a second ring member. Every one answers as on batch 26: the eight with the write refused, the twins run.
- random/gen.py, seeds 31 and 77, 400 programs of 2 to 5 functions with tests of a field, a module variable, an element and a type, calls before and after the use, and one writer before, between or after its calls: 274 run and 126 are refused, each with the same output and messages as batch 26.
- scn/k1, k2 (10 steps): only the module of a callee outside the ring changes what it writes, directly and one call deeper. Refused exactly in the steps where the write can reach the fact; every step equals a fresh build in check, run and bytes.
- tokens/: warnings with source lines, errors with source lines, a parse error, three files in one check, and `check --fix` on two files give the same output and the same fixed files as batch 26, with both cores.
- Repo on batch 27 against batch 26: answers of 14,406 programs: 73 newly right, the rest of what changed is listed in known.txt by the other PRs of the batch. `vl check` diagnostics of all 14,406 files: 146 differ, all in programs the batch newly builds or refuses; no message lost its source or position.

For the next merge: #14135 adds a step to `bumpCall` (notes the facts standing at a call that writes `LENT`). It has to run at every call, also where this PR only moves the tick of a function called before.
