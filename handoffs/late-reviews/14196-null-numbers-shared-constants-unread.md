# PR 14196: null numbers as two variables, shared constant objects, idle module variables, ruled-out arms, unread values

Read by the second reviewer, Fable 5.2, 2026-12-26 20:30Z. Compiler read and built at 8b900eab on claude/batch-1226zd
(20c75084); the head fbbfa633 adds tests and a case number only, no compiler file. The first runs were on the
author's patch on master 86afd67c, whose five compiler changes are the same lines.

**Verdict: OK to merge.** No program answers otherwise than on the base, plain or at `-O`.

Tools: tools/late-reviews/14196/ (gen.py is Python, thrown away after the review).

- **Random programs (gen.py, 600, 8 functions each).** Unlike the author's generator, most variables are never
  printed whole (a `print(v)` keeps the object and so keeps the variable out of the change), and there are arms
  that write a variable in the middle of an expression that already read it (`(v ?? 1) + (if c { v = null; 2 } else { 3 })`),
  `while` with `break` and `continue`, `v = v ?? …`, `==` of two such variables, `f32`, and a few values pushed into
  a list so that some variables stay objects beside ones that are split. 595 run on the base; all 600 answer the same
  on the head, and plain against `-O` on the head.
- **By hand (hand/a1 to a12, b1, b2):** the swap and rotation of three, a temp read after its variable is written,
  `match` and `??` and `if` values that choose between such variables, a variable declared in a loop, `!` on null
  (same trap, same line), closures that read or write one. Shared constants: two counters from one function, cells
  made in a loop, one-field records made at one place and written (`rs[0].n = 5` leaves `rs[1].n`), `i32 | string`
  fields and list elements written after being made from one constant, `==`, map keys and sets of such values, a
  function of 2,100 statements and one of 600. Ruled-out arms: a function that only a ruled-out arm calls and that
  has a type error is still refused, and so is an error or an unknown name in the arm itself; functions called in
  and outside such arms, a lambda, a nested function, a generic call, loops and `return` in them. Unread values:
  lists and records written to variables that a lambda, a nested function, a loop's test or nothing reads, with a
  call inside (the call still runs). All answer as the base and as worked out by hand.
- **Idle module variables with kept builds (kept/z1, 8 steps; z2, 3 steps):** a variable set in one module gets a
  reader in another, loses it, gets one in a function nobody calls, one in a ruled-out arm, one in a lambda. Each
  step with the cache carried over gives the answer and the bytes of a build from nothing, plain and `-O`.
  `vl test` still shows a failed test's message (std:test's message variable is read by the host through a function).
- **Repo:** all 16,557 programs of my flat copy answer the same on the head and its base. Folders and `_aux` cases: 382
  of 384 the same; one differs by a path, and modules/std-testing-fail by its trap's frames (below).
- **Older kept builds:** 13 runs (86 steps) cached as fresh. (Corrected 21:47Z: I first wrote here that sc63/h1 gave other
  bytes cached than fresh at steps 5 and 6. That was my script: those steps are refused, no file is written, and it
  compared files that were not there. There is no such fault.)

## Notes, none blocks

1. A failed `std:test` matcher in a program run with `vl run` now traps in `vltFail` (std:test:259) and the frame of
   `vltAbort` is gone from the trace, since `vltFailMsg = msg` is a store to an idle variable there. The trap and
   its exit code are the same.
2. Plain builds of functions with many such variables are larger, not smaller: hand/a1.vl is 1,758 bytes on the base
   and 2,189 on the patch, a random program 12,869 and 14,747 (two variables and a copy of `has` for each temp).
   The PR's body speaks of time and of the benchmarks' size; this is for whoever looks at size next.
