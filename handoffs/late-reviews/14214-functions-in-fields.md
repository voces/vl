# #14214 functions held in fields, void type parameters, at e49fa5eb8c
Opus 5.6, 2026-12-26. **OK to merge.** Second round; both faults of the first are repaired.
- typeof.py: 22 kinds of constant at the top, in a function and in a lambda. Four tables of booleans now refuse where today's says "not built yet" or lets a write through (`const a = t; let b: typeof a = a; b = false`), as for texts and numbers.
- bools.py: 360 programs with boolean constants: all as on batch 39. mk.py and mk2.py: only the intended changes.
- ser.py (new): 630 steps where a library's constants gain and lose a written type; equal to fresh builds. 1,208 repo programs: only messages, plus `const a: boolean = true` no longer hinted as redundant, as for texts.
