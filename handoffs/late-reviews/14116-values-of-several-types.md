# PR #14116 at 828db5f9 (C163): OK to merge
Reviewer: Opus 5.6. Read: all of the diff in compiler/core/. Base for "master": 42b6cf6e. Programs and tools: tools/late-reviews/14116/.

Ran on the PR's core, master's core and today's compiler: about 110 programs by hand, 200 random ones whose names share a list, map or record (alias.vl), 150 of the author's any.vl from new seeds (90000 on). Nothing that master's core runs is refused or answers otherwise. The hand-written ones (all but the last batch, s5 to w3) answer the same with `-O`. 540 rebuilds (297 of programs that build) give the messages and bytes of a fresh build. Not repeated: the author's run over the repository, the linked tests; no speed measured.

## Notes, none blocks
1. Internal error: `type T = new (1 | 2)`, `const u: i32 | T = 5`, `print(u == 5)` stops with "rule 4 at node 1: reads v-1, which does not exist" (o3, q2). Master says "not built yet", today's prints true. With a `string` member beside them it works (q3).
2. A literal beside a union with a nominal member: `const u: A | string = 1` is taken as an `A` now, but `u == 1` is "cannot compare A | string with 1" (N3, q4, q5). E3.1 says that the literal takes the member that a delivery lands it in. Today's refuses too.
3. Answers that differ from today's, for the list of changes at the switch; master's core refused them. The new answers follow E3.1, by which a nominal type shares no value with another:
   - `A | string` == `B | string` or `i32 | string`, both 1: false, today true (e6, N4).
   - `{ x: A } == { x: B }`: refused, today true (N6).
   - `1` into `A | B` (new i32, new f64) is an `A`, today a `B` (n1, n5).
4. `const y: A | string = if c { 5 } else { "n" }` is refused; today's runs it (n11). On master too.
5. `f<T>(x: T | u8[])` called with `[1, 2]`: `x is u8[]` is false, today true (s5). On master too.
6. `m.has("a")` on `Map<string, i32> | Set<string>`: "no field 'has' on M", though both have it (m3).
