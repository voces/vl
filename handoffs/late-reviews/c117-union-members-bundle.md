# CORE-7c's bundle c117-union-members at 48673a8c (a record or a text in a union is stored as itself; loops over strings; tests between fixed texts)

Verdict: **OK to merge**. Nothing prints another answer than on the batch, and nothing is lost.
Base: batch 1225q at 06263322. Reviewer on Fable 5.2, first round. Built from the bundle
(handoffs/bundles/c117-union-members.bundle, branch `bare-r`); the first head
d7f2dd8d was built too and gives the same on every program below.

## What was tried

- **17 new programs** (tools/late-reviews/c117-union-members/), each on today's
  compiler, the batch's core and the head's:
  - one union of two records, a text, `i32`, `f64`, a boolean, null, a list and a map, read from a
    list, a record field stored four times and a map (`x1`); records told only by a literal field
    beside text members and an `i64` in a `match` (`x3`, `y4`); unions made by generic functions
    (`x4`); the same record through two names, written through the union and read back (`x5`);
    two record types of one layout and a wider one held as the narrower (`y2`); a text beside a list
    of texts, a number beside a list of numbers, an empty text and an empty list (`y3`); five number
    and boolean members (`y5`); recursive types whose fields are unions (`x9`);
  - records that only function types tell apart, beside plain functions and a text (`x8`: null s
    F2 G! RF4 RGx?, the place the author named in `heapsAt`);
  - a slot given records of several layouts and read through a `readonly` view (`x2`, `y1`): both
    are refused on this batch for a reason older than the bundle, and both run right on #14083's
    merged head, so this place is only tested once the two are in one tree;
  - loops over strings with one, two, three and four byte characters at every boundary (U+7F/80,
    7FF/800, FFFF/10000, 10FFFF), counted, summed, compared and collected (`x6`); tests between
    fixed texts of one length that differ in one byte, a text and its prefix, the empty text, a
    two-byte character against its base letter, a text built at run time (`x7`).
  All print what today's compiler prints, or the batch's answer where today's cannot build; 12 of
  them at `-O` print the same.
- **134 programs of my earlier reviews of #14078, #14083 and #14082** (unions of functions, of
  records, results that may be null): 133 identical to the batch; one that trapped on the batch
  with a cast failure (`14083/a4.vl`) now prints the right numbers.
- **Kept builds, 33 steps in four folders** (union members reordered and changed in the module
  below, known functions of another module, a found record written from both modules): each step
  equals a fresh build, which is what `unit.vl:boxOf` and `memberKey` have to get right.
- **Repo programs:** the 14,406 in the old spelling: 2 newly right, the rest identical. The 2,241
  files of the batch that write `Map<`: all identical.

## Notes

- Not from the bundle, same on master: in `const ns: (i32 | f64 | i64 | boolean | null)[] = [1, 2.5,
  big, true, false, null, 0, 0.0]` with `big` an `i64`, the core makes the literals `1` and `0`
  `i64` and today's compiler `i32` (`y5.vl`: L1 against I1). With only `[1, big]` both say `i64`
  (`z3.vl`), so T3.6 is read the same way there; it is today's compiler that changes its mind in
  the longer list.
- Not tried: the speed numbers, and both engines (wasmtime only).

## PR #14091 at its merged head 048edbde (the bundle with batch 16, e7fae49b, merged in): OK to merge

Compared with batch 16 alone (new core on both), and with today's compiler:

- **277 programs**: the 194 of this bundle's first review and of #14083 and #14082, and the 83 of
  #14078 (unions of functions beside written types, where the member's box had `unit.vl:tagOf` and
  now has `memberKey`): every one gives the same on batch 16 and on this head. The 13 of #14078's
  that matter most (`f3`, `d5`, `f4`, `f5`, `t27`, `c2`, `e7`, `m1` to `m6`) print today's answers,
  or are refused by name (`m4`, `m6`: "not built yet: a function at another function type").
- **Kept builds, 33 steps in four folders** (the bundle's own, with union members reordered and
  changed in the module below): each equals a fresh build.
- **`-O`**: 14 programs of the bundle's (`x1` to `x9`, `y1` to `y5`) print the same as plain.
- **Repo programs**: the 14,406 in the old spelling: 2 newly right, nothing lost, no valid program
  renamed to a type error. The 2,242 `Map<` files of batch 16's tree: all identical.

No new finding. `y5`'s note above stands.
