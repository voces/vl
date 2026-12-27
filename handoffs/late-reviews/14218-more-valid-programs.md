# #14218 at 3c607a6177
Opus 5.6, 2026-12-26. **OK to merge.** Second round; the wrong `has`, the misleading refusal and CI's find are repaired.
- mk.py (154 programs) and views.py (486: nested lists as seven kinds of view, keys of sets of literals at 12 types): nothing that ran on batch 39 is lost or changed; `has` is right everywhere.
- To list for the switch: `if c { [] } else { w }` with `w: L | i32[]` is refused by T3.1a; today's runs it (tests/cases/narrowing/narrowed-union-handed-on-by-the-members-tested.vl, line 101). It was "not built yet" before.
- Found on master, not of this PR: `const h: { q: readonly { a: readonly f64[] }[] } = { q: s }` with `s: { a: i32[] }[]` traps when `h.q[0].a` is read.
