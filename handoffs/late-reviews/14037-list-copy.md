# #14037, new core: a list from a parameter, field or shared variable is copied in one step: second review

Head 5eec9c05 against master 4110a952. Reviewer on Fable 5.2. Programs: `tools/late-reviews/14037/`.

**Verdict: OK to merge once CI is green. No copy shares its source, and no element is read as another.**

- `c1.vl`, `c2.vl`: 62 prints, the same on the core before, the core after and today's compiler. Each copy is
  written to afterwards and the source printed: `[...ps]`, `ps + qs`, `ps.slice(…)` of a parameter, a field and a
  shared `let`; the same list on both sides of `+`; an empty list; `ps.push(...ps)` and `ps.push(...ps, ...ps)`
  (a list pushed into itself, records and numbers, with single values around the spreads); a `readonly P[]`
  parameter given a list of wider records and one of exact ones, spread and sliced; two readonly lists of
  different records spread into one; a generic copy at three types; `i32[]` read as `readonly f64[]`;
  `(i32 | null)[]`; strings; lists of lists (the copy is one level deep, as before).
- The author's `listcopy.vl` with seed 424242, 300 programs through `copycmp.sh`: 220 build, and plain and `-O`
  after the change print what the core before it prints; 80 are refused by both.
- The repo's 302 single-file programs with a spread, `slice` or `concat`: same answer before and after for each,
  69 of them running.
- `mayBeLike` read: the slot of the list's own type has to be the same type as the target's and not open, so
  equal storage never stands beside an element that needs converting. Not run: the kept-code digest beyond the
  PR's own test.
