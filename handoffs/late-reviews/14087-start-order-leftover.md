# PR 14087 at e3dfb4ad: OK to merge, one small fault in a message
Reviewer: "Review new core PRs before merge" (Opus 5.6). First round.

`isSound`: `reachedFrom` follows `calls`, the list that `placeFaults` starts from too, so a fault that is reported still counts for functions the start or `m.asked` reaches. Functions nobody calls are walked later and only add their own error. I found no function that runs in the start and is missed.

Run: 17 hand-written programs. `a4`, `a9` and `b5` trapped on batch 14's build and are refused or right now. For 101 single-file programs of tests/cases/start-order and modules I added a function with such a leftover walk, below and above the program: 194 of 206 answers stay the same, and the other 12 come from my test (an import below code, a missing helper folder, frame addresses). (meta.py)
Not run: all repo programs (the author's run: nothing lost).

## Small fault, does not block
`order.vl:shownName` cuts at the last `/`, so the operator `/` itself has no name left (`b5.vl`):
"running a function value here reaches it". Before, and with `+`, it names the operator (`+@V`).
