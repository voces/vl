# PR 14163 (C152): files that use functions made inside another file's function are taken from the cache

Second reviewer, Fable 5.2, 2026-12-26 17:16Z. **No verdict: stopped at the author's word** (the head 4802cf9fa9
conflicts with batch 33 and will move, with more added). What was run on 4802cf9fa9 until then, for whoever reads
the next head. Every step is `check`, `run`, build bytes and `-O` bytes, a build with the cache carried over against
one from nothing.

- **Nothing differed.**
- Hand-written edit sequences, tools/late-reviews/14163/scn/ (seq63.sh runs one): h1 a shared variable whose type
  comes from main's uses; h2 an inner function under tests that differ, three modules, edits in the lowest; h3 inner
  in inner, generic makers, two inner functions that call each other; h4 eight messages that name a function made in
  a kept module; h5 a generic function that calls itself through another (the page's gap for `remadeOf`: no
  difference shown); h6 functions in a list and a loop, edits two modules below; h7 one maker used by two modules
  beside each other. 56 steps.
- Earlier scenarios of #14149, #14157, #14159, #14161 and the element rule: 110 steps equal. k5 and k6 of #14149,
  where master's cached refusal names a function type `function`, are equal here: the PR ends that difference.
- Random edit sequences: review2/gen5.py at seeds 71000 on, and gen6.py (the same without the variants that the core
  refuses by name, so more steps run) at seeds 72000 on: 133 sequences, 796 steps, 397 of them run, none differs.
  judge.py counts them; a byte difference counts only at a step that runs.
- Not done: the repo run, the folder cases, the other 147 sequences. A runner with a time limit under load gave
  four false timeouts before I ran fewer jobs at once; the caches of 150 sequences took 24 GB.

## The head 67fbaad4 (f0aa4687 and one line in a test list)
**OK.** 2,450 rebuilds equal to fresh builds: 840 with six files full of warnings, hints, twin unions, externs and long texts (`check --json --severity hint`), the rest run and compared by bytes. ser4.py writes the new series.
