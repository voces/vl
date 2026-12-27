# PR 14151 (CORE-7c, `toString` of a whole number writes its digits into the text around it) at a14bff19: OK to merge

Second review, Fable 5.2, 2026-12-26. Both heads built (17a0df27 and a14bff19), base 0c102c4d built for the byte comparison. Programs: tools/late-reviews/14151/.

No fault found.

## What I tried

- `std_calls.vl:isWholeText`: a renamed import beside the plain one (`toString as ts`), the method form (`n.toString()`, `(n + 1).toString()`, `5.toString()`), the program's own `toString(self: i32)` with and without std:fmt imported (a4, kept build k1 steps 4 to 6: "mine"), a named number type (`new i32`, refused by both compilers alike), `i32 | i64`, literal types, `u8` elements, f64 and boolean arguments (a1 to a7): all print what today's compiler prints.
- The number is read when the call is walked: a variable, a field, a list element and a module variable changed by a later part of the same join, by the argument of a later `toString`, inside a loop, a closure, a recursive function, a map key, a list literal, a record literal, a value kept in a `const` and used after the variable changed, an early `return` inside a join, 32 parts in one join (a1, a2, a3, a6, a7): the same as today's.
- 300 random programs (gen.py, seed 51: two to four i32 and i64 variables with edge values, functions that change them and return text, joins of up to five parts with `ts`, `toString`, holes, choices, method form; stores, loops, map keys, comparisons): 281 run and print the same as today's compiler on both heads, plain; the same 281 at `-O` on the first head. The other 19 are refused by both (a spelling of mine).
- Second commit (`ended.names = []`): where the argument itself writes, what a test showed still ends. `toString(wipe(p))`, `toString(n) + clrS(p)`, `clrS(p) + toString(n)`, a hole with a writing call beside it, `toString(p.me + wipe(p))`, `toString(xs[wipe(p)])`, a choice as the argument, `wipe(p).toString()`, a lambda that writes, `toString(p.me += wipe(p))`, in a loop, a module variable (b1e to b15e): all refused. The valid ones run with today's answers (b9, b16), where the first head refused b9.
- `ir_helper.vl:probeBackEdge`: today's compiler built from the head writes the same bytes as built from the base for all 9,665 repo programs it builds (byt51.sh); the other 4,741 fail alike, 15 of them compiler traps whose text differs only in addresses.
- Repo, 14,406 flat programs on the second head: no answer differs from the build of #14147's branch (batch 28's content), apart from that PR's own 4. `_aux` programs and folders: 381 the same, two rewordings of batch 28.
- Kept builds (scn/k1, 6 steps: the imported variable from i32 to i64 to f64 and back, the imported module gaining its own `toString`, both imported): cached equal to fresh, check, run, bytes and `-O` bytes.

## Not run

- `-O` on the second head (its change is in what a call ends, not in the code written).
