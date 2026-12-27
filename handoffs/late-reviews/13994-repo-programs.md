# PR 13994 (CORE-2 steps 4 to 6): the repo's programs before and after

Head read: 24f9005e, against its base 1bfd308c. This adds to the other reviewer's 13994-core-2-modules-and-reuse.md (head bfd8ad30, edits and lists); it doesn't repeat it. Programs: tools/late-reviews/13994-repo/.

How: every single-file program of tests/cases (14,406) on the core built from the base and from this head (`VL_CORE=new`, tools/late-reviews/core2.sh and cmp3.py), then each program that newly runs against today's compiler.

**Verdict: two wrong outputs to fix before merging (1 and 2); 3 is a trap where a refusal is owed; 4 is older.** Otherwise good: 158 programs newly run, 139 print what today's compiler prints, 12 more are known cases that today's compiler refuses or breaks on and the core now answers as their file wants, one wrong output of the base's core is now right (literals/f32-width-through-assignment-value.vl). No new internal error in 14,406 programs, none that ran stops running.

1. **A NaN has its sign bit set (wrong output).** T: `9221120237041090560` twice. Core: `-2251799813685248` twice. At f32 `f32bits` gives -4194304 for 2143289344. The spec wants the canonical quiet NaN at each width (E9.1). Repo case: tests/cases/math/infinity-nan-at-f32.vl.
   ```vl
   import { f64bits } from "std:math"
   const z = 0.0
   print(f64bits(z / z))
   print(f64bits(0.0 / 0.0))
   ```
2. **An intrinsic's operand widens a `let` (wrong output).** Today: `true`, `-2147483648`. Core: `false`, `2147483648`. `d` is met by `ltU` only as an operand and must stay `i32` (the case's own words: "a `let` met only as an operand stays `i32`, as it does beside `<`"); with `a < d` in place of `ltU(a, d)` the core agrees with today's. Repo case: tests/cases/numerics/literal-binding-intrinsic-operand.vl.
   ```vl
   import { ltU } from "std:math"
   function get() { return 5000000000 }
   let a = 0
   a = get()
   let d = 0
   d = 2147483647
   d = d + 1
   print(ltU(a, d))
   print(d)
   ```
3. **A shared variable read before its initializer traps at run time.** Today's compiler refuses ("`b` may be read before its initializer runs"); the base's core said "not built yet: a variable that functions share". Now it prints 0 and traps. Until chapter 5 has start order, a refusal by name is what the rule asks. Repo cases: tests/cases/start-order/read-own-global-before-init.vl, default-argument-reads-a-const-too-early-refused.vl.
   ```vl
   type Box = { v: i32 }
   function peek(): Box { return { v: b.v + 1 } }
   print(0)
   const b = peek()
   print(b.v)
   ```
4. **Older, on master's core too: a constant quotient that overflows doesn't trap.** Today's compiler traps (E2.3); the core prints -2147483648. With the cast of this head, tests/cases/traps/radix-min-over-minus-one-under-float-cast.vl newly runs and prints -2147483600. Through a function's parameters the core traps as it should.
   ```vl
   const a = 0x80000000
   print(a / -1)
   ```
