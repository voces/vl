# #14086 at 768757c8 (a store in an unrolled loop whose value is an `if`; a copied leaf after a branch argument)

Verdict: **OK to merge**. Every program I could make that master gets wrong or cannot build is
right with the PR, and nothing that was right changed, down to the bytes.
Base: master d465e8f9. Reviewer on Fable 5.2, first round. Today's compiler only (the code is the
part both cores share).

## What was tried

- **1,300 loops, each written twice in one program:** once so that the compiler writes the loop
  out in copies (`for c in order`, `0 until 8`, a list literal, backwards, four picked indexes) and
  once counted at run time, which is never copied. Both must print the same. The body is one to
  four statements from 33 kinds: stores to a list, a list of lists, a record field, a record in a
  list, a map, a string list, a nullable list and an `i64`, whose value, index or target is an `if`,
  a `match`, `??`, `&&`/`||`, a copied leaf call or a lambda; nested copied loops; `break` and
  `continue`; a store in each arm of an `if` and a `match`. Every function also has the second loop
  of the PR's test, and half of them store to module-level lists.
  - master: 21 programs print a wrong answer without any error, 15 fail to build (invalid module
    with an uninitialized local, or "non-stack temp: out of order") and the rest agree;
  - the PR: all agree, plain and `-O` (5 of the 1,300 stop at a negative index of their own in
    both forms);
  - of the 1,253 that master had right, none prints anything else with the PR.
- **400 calls of small functions, each written twice:** in place, and with every argument first put
  in a `const` from left to right. Arguments are variables, `if`s and `match`es that store to those
  variables, other copied calls, list reads; the leaves read their parameters in order, in reverse,
  twice or not at all, with two and three parameters. Master cannot build 46 of them ("unmapped
  slot"); with the PR all 399 that can run agree, plain and `-O`, for six argument sets each.
- **All 14,445 files under tests/cases,** bytes before binaryen, plain and `-O`, master's compiler
  against the PR's: every program that builds gives the same bytes (11,791 plain, 11,795 `-O`) and
  every failure the same text (the 14 known compiler traps differ only in function numbers). The
  only three that differ are the PR's two new cases, which master cannot build.
- **Read:** `tempMarksRestore` now also forgets the local of each temp it un-defines. The other
  tables kept by temp (`lwTempTagOf`, `lwTempVtOf`, `lwTempDepth`) are written again whenever the
  temp takes a slot (`tempSlotFor`, `tempSlotSet`), so a copy cannot read the one before; at worst a
  tag is not handed back and the function has a local more. `lastWrite` only ever moves a copy
  later or refuses the inlining, never earlier.

## Not tried

The author's own generator in tools/loop-copies/, and the new core's output for
these programs (it uses the same lowering, so the fault and the repair are the same there).

Generators: tools/late-reviews/14086/ (`python3 loops-gen.py 0 600` writes
`u<N>.vl`; `run.sh <wasm> <std> <tag> [-O] files`; `cmp.py <tag>` counts programs whose two lines
differ). `u222.vl` and `u1024.vl` are two that master answers wrongly.
