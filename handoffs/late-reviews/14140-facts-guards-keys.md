# #14140 at 0f0eb0b3: two faults (sent to the author and the integrator)
1. A guard that may be one of several functions (`const g = if c { some } else { none }`, `if g(x) { x ?? -1 }`) traps on null; master runs it. `sawCallee` keeps the last callee's guard.
2. A lambda in `map` or `filter` that writes what the test around it looked at is refused, "not built yet: what a test showed of a part, past this code"; master runs it (`callAgain`, `standingFor`).
What held: 900 programs of facts.py and 400 of ring.py (functions that call one another), no wrong answer, about 1 in 40 refused by (2); 400 of keys.py; 33 programs of the other reviewer; 303 earlier programs.

# Repair f23b44af14, read inside batch 27 at 266ae71c
Both faults are gone. 500 programs of 14141/turns.py (guards in variables that may be several functions, nested `map`, `filter` and `some` whose functions test and write the same places), 530 earlier ones, `l1.vl`: all right. `-O` agrees on 65.
