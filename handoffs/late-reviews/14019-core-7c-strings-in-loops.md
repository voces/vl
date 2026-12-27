# PR 14019 (CORE-7c: strings read by index in a loop) at 7090792d: OK to merge
Reader: Opus 5.6. Compared: this head, its base 9472360b, today's core; plain and `-O`.
- 700 random programs of tools/core7c/strs.vl (seeds from 50000), on wasmtime: output and exit code equal in this head plain, this head `-O`, and today's core plain. 142 of them stop with a trap in all three. stderr was not compared.
- Hand-written: strings grown, cut, swapped, held in a global or a record field, list elements, nested loops; index past the end and below 0. Same answers. Plain trap places are the same as at the base.
- Not tested: a string changed by a function inside another one or by a lambda. The core at this head says "not built yet"; CORE-4b (#14016) adds them.
- Speed: a loop that indexes a string and calls a function that is not inlined loses its held header (`irWritesOnly`). Best of 8, ms, today / before / after: call.vl wasmtime 624 / 571 / 633, node 723 / 645 / 716; `-O` 701 / 654 / 685 and 524 / 472 / 491. big.vl (a scanner with a state record): wasmtime 321 / 290 / 307, the rest level. No slower than today's core beyond noise. Five loops without calls: level.
Programs: tools/late-reviews/14019/
