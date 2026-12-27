# #14029 (warnings about code that does nothing), at a98885ad: one fault, then OK
Reviewer: Opus 5.6.
- Fault: `dead-coalesce-left` for a way of a chain that isn't the first. `function f(n: i32 | null) { const z: null = null; print(n ?? z ?? 7) }`, `f(2)` prints 2 and is warned "this `??` always takes its default: `z` is only ever `null` here". Today's core says nothing. exprs.vl:firstOf may say it only where every way before is null too, so for the first way.
- 1,660 random programs, each warning on a printed site held against what the site printed: 14 false, all of this one form (tools/late-reviews/14029: gen.vl, judge.vl, one.sh).
- 32 hand-written programs (generic callers, uncalled functions, loops that write, shared variables): no other false one.
- Rebuilds (reuse.test.vl): 1,764 pairs there and back, findings and bytes as in a fresh build.
- both-cores against claude/batch-1225e: no program's verdict moved.
- today's core's `vl check --json`: same text before and after on every file read (driver.vl).

# Second read, at 51e878a4: OK to merge
The fault is fixed. 2,147 random programs that run: none of 2,627 warnings held against the output is false; between the heads only 61 `dead-coalesce-left` went. Rebuilds: 1,764 pairs, no difference.
