# #14007 (CORE-5b, std's plain modules and which function a name means), head 6d97968c: one small fix, then OK to merge
Reviewer: Opus 5.6. Read: the core's whole diff.
**1. To fix here: a method that a bound asks for is taken from the body's module.**
```vl
// h.vl
function show(self: i32): string { return "body" }
export function describe<T: { show(): string }>(x: T): string { return x.show() }
// main.vl
import { describe } from "./h"
function show(self: i32): string { return "caller" }
print(describe(3))          // prints body; settled as caller (core-tests/lookup/open.md, 1)
```
`methodOf` refuses it by name ("a method that a bound asks for") only once nothing else took the receiver. Asking `asksFor` before the candidates makes this "not built yet" too. A built-in of the name does the same: `T: { indexOf(v: i32): i32 }` on a list calls the list's. Today's compiler also prints `body`, but the answer is settled and this is the new core.
**2. Can follow: a named list, map or string loses its type's name in a function without a written type.**
```vl
// m.vl:  export type Bo = i32[]
//        export function lastIndexOf(self: i32[], v: i32): i32 { return -9 }
// main:  import { Bo } from "./m"
function loc(x) { print(x.lastIndexOf(5)) }
const a: Bo = [5, 6]
print(a.lastIndexOf(5))     // -9, right
loc(a)                      // 0, std's; E11.6 looks it up as if x were written Bo
```
The same through a generic. Today's prints 0 in both places. A line in known.txt is enough for now.
Checked:
- core-tests/lookup, 2,400 draws of chapter 5 and 3,600 of chapter 3: 53 wrong answers, every one I opened (5) is one of the two above by its tags (`bound`, `bare`, `gen`). The other refusals are "not built yet".
- Edits of who declares which method (tools/late-reviews/14007/lf.vl: three modules, two exporting, a build that takes from the one before against a fresh one): 36,480 builds, none differ, 8,660 of them accepted programs. So the reuse of a name with several functions holds.
- `as!`: 157 programs, each source type to i32, i64 and u8 at the edges (halves, ±2^31, ±2^63, 2^53, NaN, ±Infinity, -0): same values and messages as today's.
- Numbers in strings, up to 36 in one, with side effects between them, in functions and joined to themselves; `fromCodePoints`; std:str: same as today's.
Seen, older than this: `(1e300) as f32` is accepted and gives Infinity; today's refuses the constant.

**Head a4c5940d: fixed, OK to merge.** 3,600 more lookup draws: 2 wrong, both finding 2.
