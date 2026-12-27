# #14169 at b23b943e: OK to merge, repairs to follow (Opus 5.6)
298 folders: `check --fix .` twice on a copy, then run; the new core beside today's compiler. No second run changes anything. Every named-argument repair (41 calls), every `===` and every returned chain, across modules too, gives the right program. In eight folders the new core is right where today's writes something broken or useless.
Repairs that leave a program worse, new core (master's core makes none of these edits):
1. g15: `let k: function = f1`, which doesn't parse. Program: `type S = { toString(): string }`, `function f1<T: S>(x: T): string { return "t" }`, `function r(x: i32): string { return "s" }`, `let k = f1`, `k = r`, `print(k(3))`. The first round adds the import of toString, and the second writes the type. With the import there from the start (g40) the type is right. Likely cause: in a kept build, a function of a module that wasn't walked again has no written type; #14171 repairs that in program.vl:said.
2. h08, g10: the annotation names a type that this file lacks and can't import (not exported), or that means another type here (`type P = i64` beside `(P) => P` of ./lib).
3. z03, z07: `zeroBytes` is imported although the file has `type zeroBytes` or `extern function zeroBytes`; `isFreeIn` looks at neither.
Repairs that today's makes and this one doesn't (said nothing wrong, only not repaired):
4. A `return` before a last statement `r.x`, `l[0]`, `l.length`, `[1]`, `{ q: 1 }`, `match …`, `r.x as i32`, `r.x is i32`, `(a: i32) => a`, `k = 5`: the new core says "not all code paths return a value" there, or that the last statement has no value (t01 to t33).
5. A `return` in a function reached as `x.w()`, in a lambda in a const, in a string's hole, under `as`, in an `if` arm, or that ends in `n.p2()` or `mk()(n)` (r18, r25, r26, q08, q13, q14, q18).
6. j3: `(l[0] as P as P).a` keeps both casts.
Tools: tools/late-reviews/14169/ (mk.py, mk2.py, fix.sh).
