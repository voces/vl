# #14164 at 8c566d0b: OK to merge (Opus 5.6)
Checked: 48 folders with names exported by files beside the program (re-exports, renamed exports, two candidates, broken files, several rounds, own `toString` of many kinds), `check --fix` twice, then run. Today's compiler gives the same as on master in all 48. The four repairs of #14158 hold (d1, d7, d8 of 14158, p8, u18).
Left for later, not blocking: `check --fix` in the new core adds `import { toString } from "std:fmt"` to a file that already has
- `type toString = i32` (then: Duplicate binding), or
- `extern function toString(a: i32): i32` (then: declared `extern`).
Program: `type S = { toString(): string }`, `function show<T: S>(x: T): string { return x.toString() }`, one of the two lines, `print(show(7))`. Today's compiler adds nothing in either. No round of edits repeats.
Tools: tools/late-reviews/14164/ (mk.py, fixr.sh).
