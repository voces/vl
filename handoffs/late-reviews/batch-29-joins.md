# Batch 29 (claude/batch-1226p at 8adb1f4d), where #14135 meets #14154 and #14143 — joins OK, two valid kinds newly refused by #14135 itself

Final review, Opus 5.6, 2026-12-26. Programs: tools/late-reviews/batch-29/ (gen.py, gen2.py, ord.py write them; refused/ has the small ones).

## The joins: nothing gets through
- 5,004 three-module programs: a lambda handed on in 25 ways (generic, untyped, written function type, list, record, map, returned, wrapped, a union with null, another export's list), put into three kinds of slot, then called after a test in 14 ways (directly, through a helper, a ring of helpers, a loop, a lambda, `map`, a list). 2,502 write what was tested: all are refused, except 51 where the argument is read before the call, which answer right. No answer differs from today's or #14154's core.
- 600 start-order programs over the same 25 ways: no wrong answer.
- 1,300 programs of #14154's review: 1,299 right, one is the fault A below. #14135's c1 to c7: kept builds as fresh, but for c3 step 2's known wording.

## A. A function that reads a captured variable, called through a function type under `x == null` and again outside: "the types of '' do not settle"
refused/q1.vl. Master's core and today's print `n n`. The cause is e9eed2af ("Know in a lambda that a variable around it is null"): it took the null checks out of `nulls.vl:handedKnown` and `isKept`. The same error is older for `x != null` and `x is string` (q9, q11: on master too); e9eed2af brings it to `== null`.
Putting the two checks back is enough for the batch. The older error is worth a repair of its own.

## B. An element of an exported list of lambdas, taken into another list of the same module: "not built yet: a variable that holds one of several functions"
refused/a, d, g, o.vl and m2/ run on master's core and today's. `export const more = [...]`, then `for f in more { pages.push(f) }` where `pages` is not exported. `export_slots.vl:openSlots` gives the exported slot the written type after the walk, but the slot `pages` that took from it stays closed. Lists of named functions, `slice`, a record that holds the function, and another module as the taker all run.

# Recheck on master 5f84f4ab — OK
Fault A is gone (q1, q5, q6, q8, n1, n2). All 1,300 programs of #14154's review are right. 168 programs on the join with #14152 (a guest writes one list index or map key that `serve` tested, or another): none wrong. B is still open.
