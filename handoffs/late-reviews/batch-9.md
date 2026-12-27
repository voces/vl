# Batch 9 (#14057, claude/batch-1225k at 685b8ba3): second reviewer's verdict

**Verdict (13:15Z, 12-25): OK to merge from here.** Nothing wrong, nothing lost, no trap. Read on Fable 5.2. Built 685b8ba3 with its own host; also #14027's branch at b815c736 and 86416d14, #14052's at 8fbcefa5, and that tree with ir_lower.vl of the commit before 75121bac.

## #14056 (one line, `nulls.vl:looksBetween`): OK
- The seven programs of the fourth read that stopped with a cast failure (fourth/k16, k17, k21, k29, k30, k31, k34) are refused at the read ("no field 'v' on A").
- 24 new ones for a tested name without a written type (tools/late-reviews/14056/l1 to l24): handed on as an `N` (to a `const`, a list, a result, a typed and an untyped callee), the write in a callee, a lambda, through `{ v: i32 | string }`, one record or list further down, in a loop, read by a lambda, copied into a list or record, `null` in place of `string`, a field's value. All refused; the valid forms run (k35, k36, l22: the test is made again after the write and says no).
- None of about 400 earlier attack programs (14043/second, third, fourth, 14049/elements, 14055, 14052/last) traps on the batch.

## #14027's repairs (4c259cfb to 86416d14): OK
- 10 new edit sequences through the cache folder (tools/late-reviews/14027/scn-repairs/): types that grow by who calls (g1 to g4: the growing call comes and goes in a low module, in a module between, through a function handed down from main, and with only the caller above changing), rings (r1 to r6: a function, a method, a type and a record of functions handed to a module below; edits on each side; a handed writer of a null-tested field). 51 steps, each equal to a build from nothing in errors, output and exit code.
- The 52 older sequences (14027/scn, batch-8/scn8, 14049/elements/scn, 14043/fourth/scn) on b815c736, 38 of them again on 86416d14, 28 on the batch: all equal.
- The author's own programs (tools/core2b/review, 254 steps): all SAME. The repo's 285 case folders of several files, cold, warm, after a comment in each other module and after taking it out: all the same.
- Seen on the way, in a fresh build too, so not this PR's: g3 step 2 (`function k(x, n) { return f([x], n, k) }` handed to `f(x, n, k)` in another module) ends in "the compiler itself trapped while compiling a.vl" where a refusal for growing types is due. Reported, not blocking.

## #14052's 75121bac (null in slots of several layouts, the order a record's parts are made, ir_lower.vl): OK
- **Today's compiler:** 14,406 repo programs built plain and `-O` (binaryen left out) by the head's compiler and by the same tree with the old ir_lower.vl: all 23,078 builds that succeed are byte for byte the same; the rest fail with the same text (16 known crash cases differ in the addresses of their backtrace). `aboveLive` changes no program of the repo on today's compiler.
- **New core:** 17 programs (tools/late-reviews/14052/last/) that print from inside each part: record fields written in another order than declared, into places of several types, nested three deep, list literals with literals between calls, arguments, index and key expressions of a store, `??` operands, string holes; `null` put into variables, fields, list elements and map entries that hold records of two layouts; lists that start empty and are returned; `f64[] + i32[]` both ways and unchanged by a later push. Each prints what today's prints. Two are refused as not built (a print of a list, a union in a string).

## The batch as a whole
- Repo run, 14,406 programs against batch 8: none lost; 79 newly right (37 equal today's output, 42 their `@log` lines); `types/fn-value-struct-field-invariant.vl`, a must-error case that ran before, is refused now; three others are rows of known.txt.
- The integrator's own resolutions (an import list in generics.vl, scripts/late-demands.vl): read, nothing to say.

## Also read, not in this batch
- #14055 (variables that a lambda changes) at 02c7d01c: OK, 14055-shared-variables.md.
