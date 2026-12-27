# PR #14102, a warning for a call whose result nothing uses, at c408b9ef: OK to merge
Read whole (the same commit as the patch on 30b2b219). Reviewer: Opus 5.6.

- 420 random programs with six bare calls each (tools/late-reviews/unused-result/ug.py): helpers that write a parameter, a shared list, a captured or module variable, or only what they made themselves; called by name, through a parameter, a lambda, `map`, `id`, a record. 1,157 calls were warned. Each was taken out alone and all together: the output stayed the same every time.
- By hand (h1 to h4.vl): std:buffer, std:atomic, std:random, `!`, `as!`, panic, a host function, recursion, a write through `match`, a loop, a returned parameter, a captured variable. No call that does something is warned.
- 729 rebuilds over 27 texts in which a library's function gains and loses an effect while its caller stays (reuse-unused.test.vl): warnings and bytes equal a fresh build's, none refused.
- The run over the repository's programs is the author's on this head (10,473 right, none lost); not repeated.

Notes, neither blocking:
- A call that may stop at an index, a division, or never ends is warned (the page says so): taking out `ix([1])` that stops at index 9 lets the program go on.
- A call can give a variable its type: taking out `big(n)`, with `big(n: i64)`, turns `let n = 1` back into an `i32`. Rare, and nothing to do about it.
