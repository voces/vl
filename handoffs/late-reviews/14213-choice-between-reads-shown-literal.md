# #14213 core: a choice between reads shown to be a literal, and a cast of one, are typed as the read is

Second review, 2026-12-26 23:00Z, Fable 5.2. Head d69cf7503a on master 4db9a12d (batch 37). Build of the head against a build of that master.

**Verdict: OK to merge. Nothing found.**

## What I ran

- 13 hand programs on the places the author named (tools/late-reviews/14213/): a choice whose arms have other widths (`i32` beside `i64`, a literal beside a read, `5 | null`, `string | 5`), an arm that returns, nested choices, `match`, `??`, `?.`, casts through `type A = i64` and a `new i32`, `(if c { n } else { 0xFF }) as i64`, `as%`, `as?`, `as!` to `u8`, and places with a written type that must still take the literal. All 13 answer as today's compiler does; one traps the same way on both.
- Every repo program, flat copy: 16,557 of 16,557 answer the same on the head and on its base.
- Programs with `_aux` imports and folder cases: 93 of 93 and 290 of 291 the same; the one difference is the path of my std folder in a message.
- Kept builds, cached against fresh at every step (check, run, plain bytes, `-O` bytes): a new scenario for this change (tools/late-reviews/14213/kept-c1/: a library whose functions return a choice between widths, edited five times, read from another module, also through a function value), 6 steps; z1, 8 steps; z3, 14 steps. All the same. The six answers of kept-c1 are right by hand.

## Not checked

`const ys = []; ys.push(n)` taking the literal, which the author lists as a known gap.

# Next part on the same branch: loop indexes (a5699ffdc) and element kinds (2a887c780)

Second review, 2026-12-26 23:45Z, Fable 5.2. Head 2a887c7801 against a build of its base, claude/batch-1226zi at 06a11aed73.

**Verdict: OK to merge. Nothing found.**

## What I ran

208 hand programs in tools/late-reviews/14213/part2/, each on today's compiler, the base and the head.

- **One empty list under two names** (kinds/ k1 to k21, the architecture reviewer's fault through other routes): the store through a name that a `match` arm, an `as!` cast, an early return, `&&`, a `while` test, a map entry, a field, a parameter, a callee or a closure types `string[]`, then `v[0] + 1` under `v is i32[]`. All 21 are refused; maps the same.
- **Stores that must end the fact and stores that need not** (kinds/ g1 to g40, views-kinds/): under `ints is K[]`, a store into a `string[]`, `f64[]`, `i64[]`, `boolean[]`, a `Map<string, string>`, through a callee, a closure and a generic function at `string` keeps the fact and the program prints what today's compiler prints. A store into the same list through another name, a callee, a closure, a generic or an unannotated function, a field that holds it, an inner list, `fill`, `insert`, `sort`, `reverse`, `+=` ends it. Stores into another `i32[]`, a `K[]`, an `(i32 | null)[]`, a `u8[]` or a list of records still end it (as on the base; today's compiler runs those).
- **Loops** (loops/, callees/, 117 programs): a loop that stores at `a[1]` keeps `a[0] != null`, also through another name, a callee, a call's result, a map entry, `while`, and with two indexes known. It is ended by a store at `a[0]` spelled `a[0 + 0]`, `a[0x0]`, `a[00]`, `a[z]`, `a[i]`, through a callee with the index as a parameter, a closure, a function value, a `self` method, recursion, a nested loop, a later loop, and by `reverse`, `sort`, `insert`, `clear`. Map keys `"\u{61}"` and `"\x61"` end `m["a"]`; on a `Map<f64, …>` a store at `2.5` keeps `m[1.0]` and stores at `1`, `1.00`, `1e0` end it. With a list of lists, a store at `g[0][1]` ends `g[0] is K[]` and keeps `g[0][0] == 1`. Every program that runs prints the right value.
- **Every repo program**: 16,552 of 16,557 as the base. The five: soundness/list-union-element-narrowing-survives-unrelated-write.vl now runs and prints 1 as today's compiler does; three `retired-by-closure` cases are refused in today's words instead of "not built yet", and today's compiler refuses them too; unions/flow-join-write-after-retire.vl gets past its loop (`otherCell` now gives 6) to an older refusal below it.
- **Folders and `_aux` programs**: 383 of 384 the same, the other is a path.
- **Kept builds**, cached against fresh: kept-e1 (a library whose function stores into a `string[]`, then into the tested `i32[]`, then at another index, through a closure, through a generic at each type; 10 steps: refused exactly at the steps where the tested list is stored into), z1, z3, kept-c1. All the same.

## Older, same on the base

unions/flow-join-write-after-retire.vl, `loopAlias`: `a.v = 1`, then a loop with `bs[0].v = 4`, then `a.v + 1` is refused as "`a.v` may be `null` here" with no "not built yet"; today's compiler runs it and prints 5 (part2/la.vl).
