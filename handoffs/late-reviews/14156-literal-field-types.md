# #14156 (a field of a new record reads as its literal gave it) at c440dbad — NOT YET, one cause with wrong programs

Final review, Opus 5.6, 2026-12-26. Tools: tools/late-reviews/14156/ (began.py FIRST COUNT DIR writes programs with answers from a run in Python; judge.sh FILE BUILD...; red.py reduces). wrong/ has the small programs.

## Blocking: a value that already has a name is taken for a new one
`v.made` also comes with the value of a variable, so a second name, a literal's field or a list's element that holds an older record gets the facts of that record's literal, dated after the writes to it.
- wrong/s7, s8 and u9 are valid: master's core and today's print `null null`, `5 5` and `9 9`; the PR stops with "null reference".
- wrong/s1, s2, s3, s9, s10: master refuses `b.f + 1`; the PR accepts it and stops.
s7: `const a = { f: 7, g: 1 }; clear(a); const b = a; if b.f == null …`. s2: `const b = { in: a, k: 3 }`. s3: `[a]`. s10: `id(a)`.
u9: `{ in: a, g: pick([a]) }`, where `pick` writes `a.f` while the literal is being made: the count is taken after the whole literal.
The sure rule: facts only for parts written as literals in the initializer itself (or a call that made the record), and none where the part is a name, or a call that was handed the record.

## What held
3,000 random programs with 0 to 2 writes each: 1,340 right, 1,651 refused (none of which master's core runs), and the 9 wrong ones all come down to the above. Loops, closures, maps, `reverse`, element writes, writes inside a condition and `match` hold by hand programs. `[].concat(xs)` was not read yet.

# Second look, at 1d634a4d — OK

Tools: tools/late-reviews/14156/second/ (makers.py DIR: 40 functions that give a new record, an older one or either, each used in 8 ways; z/: kept builds).
- makers.py's 1,920 programs: none wrong (the first head had 72 wrong), none that master runs is refused.
- 3,500 new programs of began.py: 1,522 right, 1,978 refused, none wrong. s1 to s10 and u9 as they should be.
- Kept builds where `mk` changes between a new, an older and a cleared record, one and two modules away: as fresh over 33 steps. (In w, steps whose record is new are refused, on master too.)
- `-O` equals plain on 745 programs.
- `[].concat(xs)` between arms runs: #14143's t3/1, 3, 6, 10 and t4/7. looks.py, 600 programs: none wrong, one more runs than on master.
