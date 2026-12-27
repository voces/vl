# PR 14010 (CORE-5c) at 649b05eb: not yet
Reader: Opus 5.6. The first verdict (OK at 7449cbf1) was for an earlier head.
1. Accepts what S3.2 refuses: a lower module's host call reaches an export above it that writes a `let` before its initializer; the write is lost (starts/found/p). 3 of 1,900 random starts and 7 of 1,500 of the earlier generator.
2. Builds an invalid module: a variable of a nominal type that a function shares (`let x: N = 5`, read or written in a function). Already so at 7449cbf1; the first review missed it.
3. Refuses what S3.6 allows (starts/found/t): 35 of 1,900 random starts. Can follow.
Agrees with today's core: 582 random starts of up to three modules whose host calls exports back, 333 of the earlier generator, 516 with `-O` against plain; 137 older nominal programs apart from one refused shift.
Programs: tools/late-reviews/14010/ (starts/, nominal.py).

# Third read, at c54b7870: OK to merge
All three points above are fixed.
- Random starts whose host calls exports back: 617 of 1,900 build (582 before), 505 of 1,500 of the earlier generator; same output and same verdict as today's core in every program.
- 1,800 new ones where the host also assigns exported numbers and `extern let`s (gen6.vl, run6.mjs): 684 build, no verdict differs, 676 give the same output. In 7 the host assigns a variable before its initializer, which the new core then runs; in 1 it assigns an `export const` (next point). The same 684 agree with `-O`.
- Can follow: `const a: i32 = 6`, `export const c: i32 = a + a` is a mutable global here and an immutable one today, so an `extern const` import of it would not link.
- Rebuilds (reuse.test.vl): 3,969 pairs of two-module programs, there and back, 1,890 refused: errors and bytes as in a fresh build.
