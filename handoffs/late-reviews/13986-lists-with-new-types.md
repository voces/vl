# Second review of #13986 (C150), 2026-12-24, head f4e87d55 merged with master 0ef4414a
Verdict: OK to merge once CI is green. No program master gets right goes wrong.

- Both programs of the brief answer right, also through a parameter, a result and a record field.
- 4,700 fresh programs with the answer worked out from the value: unions of 2 to 4 lists and maps with near members (`new` types, `| null`, literals, either field order, records in records, lists in records), `is` chains and `match`, half of them reading the narrowed value. 1,508 compile on master: 1,261 right on both, 0 from right to wrong, 93 from wrong to right, 153 wrong on both, 1 refused now. 2 that master refuses run right.
- One goes from right to refused by name, the kind the PR body discloses (seed 607 of the generator):
```vl
type Id = new i32
type Num = new i32
type U = Map<string, i32> | Map<string, Id | boolean> | Map<string, Id | null> | null | i32
```
  a value of the second member tested at `Map<string, Num | null>` and `Map<string, Id>`.
- Still wrong on both, so not from this PR (the 153; some of the first 65 are empty lists, where my model asks content alone). With elements: `i32[]` in `i32[] | (Id | null)[]` tested at `(Id | null)[]` says no (D21142's kind); `{ b: string, a: Num }[]` at `{ b: string, a: i32 | "a" }[]` says no; two `Map`s whose record values differ only in field order.
Generator: tools/late-reviews/list-tests.vl.
CI on this head: `census` and `ci-cost (2)` are red. `census` is an anchor for `emitProgram` that no longer matches the compiler; I didn't look into `ci-cost`.

## Second look, head 577cfeb6 (after f4e87d55)

Verdict: OK to merge once CI is green. Nothing found.

- `ci-cost` at f4e87d55 was `c.icTs.some((t) => ...)` in `ir_eq.vl:isTagAnswer` (measured: 185.85e9 fuel with the closure, 180.33e9 with a loop). The new head has the loop.
- The same 4,700 random programs against the PR's base (1bfd308c): 1,261 right on both, 93 wrong to right, 153 wrong on both, 1 right to refused (the disclosed kind, seed 607), 2 refused to right, none right to wrong. No program that ran at f4e87d55 prints anything else now.
- 12 programs written for the three changes (lists and maps of literals beside `null` in parameters, record fields, list elements, nested lists, with `match`, `is` and `as?`; maps and lists of a `new` type beside their base): all right at the new head. Five of them are wrong at the base (it answers "A" for every list) and one is refused there.
