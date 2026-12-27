# #14013, new core: `==` on lists, records, maps and sets, records and lists as keys: second review

Head ac37b90c against master 8a29a5ee. Reviewer on Fable 5.2. Programs: `tools/late-reviews/14013/`.

**Verdict: OK to merge once CI is green. Nothing wrong found; two notes.**

## What was run

- The repo's 14,406 single-file programs on the core before and after: none that ran is lost or changed.
  38 newly run. 30 print what today's compiler prints. The other 8 were read one by one: four known cases
  now give their `@want` (D18650, D20421, D20545, D20546), two are maps and sets that today's compiler doesn't
  compare (D18495, `distilled_error-d423c000`), and two are refusals of today's compiler that the core's
  rules don't have (`inference_error-record-field-from-an-undecided-element`,
  `objects_error-width-record-param-rewrite-declined`, values right by hand).
- Today's compiler, for the edits in `ir_eq.vl`, `ir_helper.vl` and `ir_unit.vl`: 620 programs about
  equality, maps, sets and unions build to the same bytes, plain and `-O`.
- `equals.vl`, sides of several layouts (`a5`, `a6`, `a8`, `c1` to `c3`): about 90 compares, by hand or against
  today's compiler where it runs. A wider record is never equal to a narrower one, two wider ones compare
  their hidden fields (`y: 2` against `y: "2"`, a hidden list that grows), through lists, record fields, map
  values, set members and function parameters, and after one side is written.
- Keys of several layouts (`c1`, `c2`, `c3`, `a7`): six records of four layouts in a `Map<P, i32>` and a
  `Set<P>` give five keys, the later equal key overwrites, the order of entries holds, a fresh `{ x: 1 }`
  finds its entry; lists of such records as keys; `[0.0]` finds `[-0.0]` and `[NaN]` finds `[NaN]` as on
  today's compiler.
- `withRest` (`a8` to `a12`): a named literal made at its place's numbers keeps its other fields, reads and
  writes agree on the number type everywhere, and a second place that wants another number type or an
  earlier `i32` read is refused.
- Maps and sets (`a4`): order of insertion doesn't matter, sizes, values, nested lists, both empty.
- Types with no value in common but the empty list (`c9`, `d6` to `d8`) compare, equal only when both are
  empty, as E3.1 says and D18650 asks; today's compiler refuses them.

## Notes

- A record literal that has a name takes the other side's number type at `==`, where a list is refused:
  `const a = { x: 1 }`, `const b = { x: 1.5 }`, `print(a == b)` prints false and makes `a.x` an f64 (a later
  `const c: i32 = a.x` is then refused at that line); `[1, 2] == [5000000000, 2]` with two names prints
  false; but `const a = [1, 2]`, `const b = [1.5]`, `print(a != b)` says "expected f64[], got i32[]"
  (`c5`, `d3`, `d9`, `d11`). Today's compiler refuses all of them with "`==` compares numbers of one type".
  No wrong value; the two forms don't answer alike.
- Read, not run: `unit.vl:rhsOf` writes the heap number into the walk's own `ref.test` / `ref.cast`
  operation (`w.rwHeap = repStoreHeap(rep)`). If the same code is ever translated twice (a kept function,
  a second build from one run), the number is read as a type the second time.
