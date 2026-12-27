# Core chapter 1: the design study's review

PR 13939 at 18272d05, read against the reuse rules of step 19. Probes: `chapter-1-probes/study/`
(copy them to `probe/` in a checkout of the branch; run `broken`, `reps`, `order`, `miss`, `j`, `time`).

**Verdict: the types half holds. Two changes to `brokenBy` before the walk uses it (1 and 2), and one
to `repOf` before output can be reused (3). None changes a type.**

## What held

- 120,000 questions (`deliver`, `join`, chains of three tests) on random types, each asked in a table
  that had already answered others and again in a fresh one: no answer differs. So one shared table
  leaks no verdict between modules.
- Types from 7 of the 18 programs step 19 lost, asked by hand (probe `miss`). The core gives the answer
  the test needs for recursive-nullable-alias-mutual, list-covariant-nested-container,
  readonly-view-same-element-runs, record-fn-field-two-results-any-depth and
  width-param-declared-return-instance. nested-width-nullable-existing-record leads to 1 below,
  error-record-join-nested-value to the contract. Record joins follow T4.10 (probe `j`).
- 800 wider records in one slot: 42 ms to close the logs.

## 1. `brokenBy` refuses a write that is fine (probe `miss`)

It takes the field, not the value written, and judges the slot's written type. With
`{pet: {legs, purr} | null}` held in a list of `{pet: {legs} | null}`, `us[0].pet = null` is refused,
though `null` fits the real field. `structs/nested-width-nullable-existing-record.vl` is this write
through a variable, and must run. Give `brokenBy` the type of the value: it stands in for the last
part's type (a map's key keeps its own). Tried in a scratch copy: `null` passes, a `{legs}` is
still refused. The laws were not re-run with it.

## 2. An unrelated module can cause the refusal (probe `broken`)

`a.vl` writes `cages[0].pet`. `b.vl`, which neither imports `a.vl` nor is imported by it, puts a record
with a wider `pet` into its own list of the same shape. `a.vl` alone is fine; with `b.vl` its write is
refused. It clashes with M7.1's purpose, and a reused module's verdict could change.

Proposed rule: **a module is asked `brokenBy` with its own log and those of what it imports, at any
depth.** This misses nothing in a program, since the entry module reaches every log: a pair that only
an importer brings together is reported at that importer. Cheap order: ask once with all logs, and
only if something is broken ask per module, to find the lowest module that sees both.
What remains is a false refusal at that importer when the two lists never meet. Slots known by shape
can't tell. It also exists inside one module. Count those once the walk runs; if they matter, key the
values (not the layouts) by module too, and join two modules' keys where a value crosses between them.

For the reuse demo either way: writes have to be logged beside puts, because `brokenBy` is asked
again on every build, also for modules that are not walked again.

## 3. The order of a rep's arms depends on what was met first (probe `reps`)

`repOf` sorts by handle. `i32 | i32[] | string[]` is a box in that order, and once an unrelated module
has met `string[]` first, the box is `i32, string[], i32[]`: the tags change, and with them the code of
every module that uses the union. The layouts in `RLayouts` come out in an order that follows
handles too. Sort both by `compareShapes`.

## 4. Smaller

- `Put.place` is a bare number, and `layoutsOf` mixes modules' logs. Two modules' places clash, so
  a place needs its module.
- Which put `brokenBy` names depends on the order of the logs (probe `broken`: 9 or 7). Pick the
  first by module and place.
- 600 of the 120,000 answers print another name for an equal type, since `ts.joins` keeps the
  names of whoever asked first. A message can then name a type of a module the reader doesn't import.
- A log holds handles, so a log kept between builds has to be written by content. `typeKey` has no
  reader back. That is chapter 2's module log to solve.

## The contract in "What the walk owes"

I accept it for chapter 2, with two additions:

- **`knownFits` has to be final at the first question, not only set.** `solve` keeps every answer, and
  a recursive function can ask about itself while its body is still being walked. A provisional
  answer must not reach `stands` or `tests`.
- **`fresh` covers a literal and everything in it.** `{h: a}`, with `a` an existing `{f: i32}`, asked as
  one fresh `{h: {f: i32}}` is built at `{h: {f: i32 | string}}` (probe `miss`), but `a` can't be rebuilt:
  types/error-record-join-nested-value.vl has to be refused. So the walk delivers a literal part by
  part, and each part that isn't a literal goes with `fresh` false. The page should say so.

# Second look, at 9328b099

All four fixes do what they say, and the two contract points and the per-module rule are on the page. The
probes in `chapter-1-probes/study/` are updated to the new calls. `broken` names one place whatever
the log order, `reps` gives one order of arms, `miss` passes `null`, and 57,600 more questions gave
no answer that differs between a used table and a fresh one. `storage.test.vl` and `laws.test.vl` pass.

**Approve, with one small change to `brokenBy`** (probe `hole`). It trusts its caller to pass the type
the value has *once delivered*. A caller that passes the type before delivery gets a silent wrong
write: with `v: {a: 1 | 2, b, z}` in a `{a: i32, b, z}[]`, that element written into a slot of
`{f: {b}}` that holds an `o: {f: {a: i32, b}}` is allowed, and so is `o.f.a = 5`, which `v.a` then reads
as a `1 | 2`. With the delivered type the first write is refused. The new test "a write is judged by the
value it writes" makes this mistake itself: it passes `purr`, not `purr` delivered to the slot, and
expects the write to be fine.

Let `brokenBy` deliver the value to the slot's part itself: `deliver(ts, value, last.ty, false).at`. Tried in
a scratch copy: the hole closes, `null` still passes, delivering twice changed nothing in the probes or
the laws, and only that one expectation has to turn round.
