# #14063 (CORE-3): records that get their fields one by one, `finish`; functions that nothing calls (8d98895d on batch 10 f43b66dc; asked for at d652e1ae)

**Verdict (15:35Z, 12-25): OK to merge.** Read by the second reviewer on Fable 5.2, at the branch's head 8d98895d (d652e1ae plus the merge of the batch).

Built 8d98895d (r63) and compared with batch 10 (b10) and today's compiler. Programs: tools/late-reviews/14063/ (b1 to b54, uncalled/u1 to u49, scn/k1 to k3).

## What was run
- **54 programs on records under construction,** on the new core plain and `-O` and on today's compiler: a record made in one arm of an `if` and filled field by field in the other, then written after the join while another name holds the made one (b2, b33, b35, b40); loops that fill, hold and replace it (b3, b4, b30, b36, b37, b47, b48); `finish` after loops with `break` and `continue`, on a record another name already holds, twice, inside a loop, and followed by a use (b5, b6, b25, b38, b39, b52 to b54); fields of union, nullable, list and wider record types (b7 to b10); a generic record (b51); lambdas made before and after it is whole (b19 to b21); a record at module level that a function reads or writes (b41 to b43); two records under construction swapped (b50).
  Result: 30 run and print what today's compiler prints, the same at `-O`; 20 are refused by both with the same words. Three more run rightly where today's compiler can't (b40, b51: it refuses; b54: it prints 5 where `finish` must give the record, the core prints 50). b20 is refused by name where today's compiler traps.
- **49 programs with a function that nothing calls** (the second part): a mistake that doesn't depend on the parameter's type is refused exactly as on the base (30 kinds: a wrong annotation, an undeclared name, a wrong number of arguments, a missing field on a known record, a `break` outside a loop, …); 19 more on functions with a bound, a record literal with more fields than its place, lists joined at an open type, and arms of an `if`. No mistake is accepted that the base refused; three valid functions with a bound now pass.
- **Kept builds,** three sequences, 15 steps through the cache folder: the record's type in another module gains a field, changes a field's type, swaps the fields' order; a module-level record's function is run before and after the last field; a callee that gives a field's value changes its result type. Cached equals fresh at every step.
- **Repo programs,** 14,406 against batch 10: none lost, 18 newly right (17 by their `@log` lines, one by today's output). 15 changed words only: 13 are the `rec-cons-*-error` cases, which now give their real error.

## Notes (not blocking)
- `generics/error-held-record-join-forms-at-pin.vl` must be refused and still is, but now by a name ("not built yet: a value of several types") where the base gave the type error.
- Today's compiler gives a wrong answer on b54 (`finish` in a later pass of a `while` gives null though both fields were assigned); the core is right.
