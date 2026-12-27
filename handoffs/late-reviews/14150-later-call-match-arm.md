# #14150 at 2fb783df4d: OK (Opus 5.6)
- The three notes from #14142 are repaired (a01, a02, n1, n2, n5).
- `laterNote`: 18 programs got the advice; the call was moved as told and run. All run, or name the next declaration that is needed (k/l05), or say that the initializer reads itself (k/q2). One (p5) was cut wrongly by my script, as its call spans two lines.
- 210 rebuilds after edits (zw.test.vl): 0 differ from a fresh build.
- Small, not blocking: the arm's text offers "a literal, a `const` with a literal value" also where the value is a union such as `i32 | string`; both are then refused ("match pattern `5` is not a member of i32 | string").
## Older, on master 7322ee9c3 too
- `start-order-written-function-type/` in tools: a list changed by a call through a written function type isn't counted, so a later `const` that reads the list moves above the call.
- `14143/reuse-redundant-type.test.vl`: `redundant-type string[]` is missing or stale after a library edit (12 ran, 8 differ).
