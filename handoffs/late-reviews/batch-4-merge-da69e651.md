# Batch 4, merge da69e651 (#14029 into the batch that holds #14022): second review of the hand resolution

Reviewer on Fable 5.2. Programs: `tools/late-reviews/batch-4/`.

**Verdict: OK. Nothing of either side is lost in the three files.**

Read `git show --cc da69e651`, then built three compilers: the batch before it (88e9b95e, with #14022), #14029's
head (4eb6c972) and the merge. Seven programs that mix both PRs' ground (null tests, `??`, `?.` and `!` that do
nothing beside wrong names, constants out of range, wrong argument counts and types, and each operator on a wrong
or possibly null operand) through `vl check` and `vl run` on all three:

- Every error of the merge is word for word that of the batch before it (18 errors).
- Every warning of the merge is word for word #14029's (12 warnings), also in programs that have errors.
- `words.vl:ofPair`, "operator": the merge names one side where the other is unknown, and #14022's three additions
  (`~`, the integer-only operators, the hint for `+` on a string and a number) each test `isNumber` or `STR` on a
  side, which an unknown side fails, so none of them fires on half a pair. `-true`, `!3`, `-"s"`, `~1.5`, `~n` and
  `n & 1` with `n: i32 | null` read as before the merge.
- `program.vl`: #14029's own filter of faults beside wrong names went, and #14022's `besides` does the same and
  more (it kept `unbuilt` and the told nodes). All five `noFile` calls and the answer carry `findings`.
- `module.vl`: imports only.
