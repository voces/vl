# #14004 (CORE-5a, start order), head 0771f311: OK to merge once #13994 is in and CI is green
Read: all of order.vl and effects.vl, the rest of the core's diff, and both merges with master. Reviewer: Opus 5.6.
No program gave a wrong answer, and none was accepted that should be refused.
- 51 programs by hand: values reached through aliases, fields, parameters, results, maps, sets, loops and other modules. Every one the core builds has today's verdict and output, except where today's is the one off (below).
- genp.vl: 2,804 programs right at 02c818ae, 900 of them again at 0771f311. core-tests `order`: 944 of 1,600 right, the other 656 stop at "not built yet" or at a construct of a later chapter.
- Edits, with a new generator (tools/late-reviews/14004/of.vl: three modules, a build that takes from the one before against a fresh one): 15,000 builds, none differ, 8,700 of them with a moved declaration. `Module.calm` holds.
- 1,400 of its three-module programs against today's core: 22 run that today's refuses. The 9 I read hand a list made on the spot to a function that changes it, or change a list the initializer never reads. S3.6 allows both.
- The repo's 154 start-order programs and all of tests/cases for refusals: nothing new that is wrong, but for the note below.
Notes, not blocking:
- `extern let` counts as a variable with no value, so `tests/cases/extern/global-two-modules/regs.vl` is refused with "no top-level code assigns it" (before: "not built yet"). The host gives it one. For CORE-5c.
- Exports that read a `let` nobody assigns are refused now, as D20995 asks; today's compiler still takes them.
