**Resolved.** Every fault below is fixed in the chapter, with a test for each.

# New core, chapter 1: second design review (2026-12-24)

Verdict: blocks merge. Reviewed at f9e863fe (local, not pushed). The probes are in
`chapter-1-probes/`; they run from a `probe/` folder beside `compiler/`. K is `{b: i32}`.

## Stored alike or not

**S1. A test makes a refused delivery pass, unguarded.** (`t5.vl`, last three lines) A value
`{a: i32, b: i32}` goes into `K | {a: i32 | null, b: i32}` and lands at K. After
`is {a: i32 | null, b: i32}` it goes to `{a: i32 | null}` as it is, with no guard, and `heldAlike`
says true. The same record sent there directly is refused, because the field is a plain `i32`.
Writing `null` through the new name would break it. Today's compiler refuses the program (`s7.vl`).
Cause: `split` gives a narrowed record as an ordinary type, where a narrowed list keeps the mark
that only a test showed it.

**S2. `slotKind` says "one reference" where the rep is a box.** (`t3.vl`) A slot of K is a record
with an empty table and a box of two layouts once `{a: string, b: i32}` is put in it. `slotKind`
says "ref" for both. A written `K | {a: string, b: i32}` has the same rep and `slotKind` says "box".

No answer about types changed with the table in either case. A value delivered `asIs` from its
written type kept its rep in every run (225,875 view checks and 133,728 `heldAlike` checks).

## Other faults that block

- **The member a record is filed under shows.** For `{a, b, c}` in `{a, b} | {a, c}`, `is` answers
  yes for both, but the test for the second one is called illegal, `y.b` reads before any test, and
  a guard is lost when only the other member needs one (`t1.vl`, `t2.vl`, `s4.vl`).
- **A part read after a passed test can be `never`**, such as `.f` of `{f: (string | K)[]}` after
  `is {f: K[]}` (`t5.vl`, `s8.vl`).

## Should fix

- `string | u8[]` tested for `readonly u8[]` gives `never` (`s3.vl`).
- `twinsIn` misses twins below the top, such as `M[] | i32[]` with `M = new i32` (`t4.vl`).
- `i32[]` read through `readonly f64[]` answers `is i32[]` differently before and after a slot.
- A join of a join can differ from the join of all arms (`t4.vl`).
- Four claims on the page say more than the code does.

## Clean

3,600 generated programs and 756,900 pairs: `typeKey`, `same`, the order of joins, logs and
declarations, storage that doesn't depend on the program, and termination.
