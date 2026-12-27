# #14227 any fitting function into an export's list, at 7b4b9c1617
Opus 5.6, 2026-12-27. **Not yet: two faults.** Merged on master bee98e0af (batch 43) and compared with it.
1. `const g: (i32) => i32 = pages[0]` from another module: right on master and today's, refused now, with nothing put in the list.
2. `q!`, `m["a"]!` and `[q].pop()!` in a function put in: null passes.
Held: 2,514 programs (gen.py) and 39 more uses (gen2.py), 24 rebuild series (ser.py). gen4.py: the export's own function in 47 forms with nobody putting one in.
