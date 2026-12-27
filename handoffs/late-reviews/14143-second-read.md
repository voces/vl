# #14143 at 314cf1d41d (Opus 5.6), second read
- About 730 programs (tools/late-reviews/14143/second: looks.py, p/, t2 to t4; arms.py and choice.py with new seeds): no wrong answer. The three faults of the first read are gone.
- Both new known.txt entries are right by T6.1 (its last example: a later outside use decides, the arm never runs).
- 252 rebuilds after edits over three modules: 0 differ.
- Newly refused, to repair with the merge: `[].concat(xs)` or `xs.concat(xs)` between two arms (t3/1, t4). Not holding the merge: `m.has("a")` alone before `for k in m.keys() { print(k.length) }`, `xs.includes(1)` alone before `.filter`.
