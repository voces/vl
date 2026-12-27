# #14038 (divide-by-zero, fraction-exact-cast, deep-record-compare), at 369776c2: one fault, then OK
Reviewer: Opus 5.6.
- Fault: a quotient of constants inside a cast's float counts as a quotient. `function f(x: f64): i32 { return (x + 6 / 2) as! i32 }` is warned, today's says nothing; the same for `x * half` with `const half = 1.0 / 2.0`, and an arm `8.0 / 2.0`. D3.1: "A constant quotient is decided exactly instead". Program: tools/late-reviews/14038/constant-quotients.vl (nine warnings that today's doesn't give).
- Missed, can follow: a cast of an imported `let` whose initializer divides (most of the 20 "only old" in 300 random programs); `(0.0 / 0.0) as! i32`; `a == b` in a function with one un-annotated parameter.
- Random programs (gen.py), 300, 222 of which today's accepts: 818 casts and zero divisions warned by both; 5 only by the new core (all the fault above), 20 only by today's (the misses above).
- 900 rebuilds there and back (reuse.test.vl): findings and bytes as in a fresh build.
- both-cores: right 2,543, wrong 3, not compared with the batch's own numbers.

# Second read, at 89d8e4b1: OK to merge
The false warnings are gone: constant-quotients.vl has none, 300 random programs have none only from the new core (817 from both), 900 rebuilds match.
Can follow:
- Missed: a quotient of a constant that an `if` picks (`const a = if k { 1.0 } else { 3.0 }`, `(a / 2.0) as! i32`), which today's warns; isConstant doesn't look at the condition. Also `(e / 2.0) as! i32` with `const e: f32 = 3.0` (constants-2.vl).
- Both cores: the walk through variables that are written from each other tries every way. Ten variables, each the sum of the others in a loop, and a cast of each: 9.5 s new, 6.6 s today's; twelve: over 40 s in both (slow.vl). Each from two neighbours: 30 variables take 1.3 s and 1.1 s (slow-sparse.vl). Without the casts 0.03 s.
