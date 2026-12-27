# #14219 host values by type, at a4ff168317
Opus 5.6, 2026-12-26. **OK to merge.** Second round.
- Records and texts go into unions again (w.mjs). x2 with cmp2: 3,264 pairs, no wrong answer. unions.mjs: no wrong answer.
- Refused by name where today's answers: `i32 | null` into `i32 | string` (documented), and a union of literals with a number in it, `"a" | 1` into `i32 | string`. `{ x: 1 | 2 }` into `{ x: i32 }` is refused rightly, since the callee could write 5.
