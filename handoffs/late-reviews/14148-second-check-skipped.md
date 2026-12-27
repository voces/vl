# #14148 at 910ca422bc: OK (Opus 5.6)
Compared today's compiler at the PR with master 7322ee9c3, bytes and messages of each program.
- 3,200 random programs (sets.py, mods.py, typed.py, plain.py) and 700 earlier ones: no difference.
- 700 programs close to the case that skips the second check (near.py): no difference. In a sample of 120, 29 made one pass fewer than on master, so the skip was exercised.
- Read: `setPinMoves` answers as `setPinApply` acts.
