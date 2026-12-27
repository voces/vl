# #14207 Core: build large programs in half the time

Second review, 2026-12-26 23:16Z, Fable 5.2.

**Verdict at e4c9044c82 (batch 38 merged in): OK to merge. Nothing found.** Compared with a build of its base, master a9d5bc44.

The newer head e044f8ef54 (batch 39 merged in) has the same change: the PR's own diff of `compiler/` against master 37a0926a is line for line the diff of e4c9044c against a9d5bc44. A build of it is checked below, under "Newer head".

## What I ran at e4c9044c

- **What every repo program builds.** `vl build` with the new core on all 16,557 programs of the flat copy, head and base: 16,557 of 16,557 give the same module bytes, or the same first line of the refusal (11,962 build). Five that came out empty while three jobs started at once were run again alone and are the same.
- **Kept builds** (`table.vl:begin`/`keep`/`keptAt`, `ir_unit_store.vl:underStill`, bodies packed after each module): cached against fresh at every step, for check, run, plain bytes and `-O` bytes. z1 (8 steps), z2 (3), z3 (14: a library with functions in a record, a list and a map, four programs in turn, a refused one, two edits of the library), kept-c1 of #14213 (6), sc68/k1 (9), sc70/n1 (6). All the same.
- **One checker asked again and again** (the editor's route, where kept answers outlive a walk): tools/late-reviews/14207/turn.ts, one checker asked about five modules ten times in turn against a new checker each time: 10 of 10 the same. keys2.ts, 525 edits inside functions of 70 repo programs, each answer after the edit against a full check of the edited text: the counts are the same on head and base in every row (k.r07b.out, k.b38.out).
- With the first head 37b9f510 against its base 508a56f8, earlier today: 16 kept-build scenarios the same, 3,183 of 3,183 programs the same bytes.

## Notes, not this PR's

- My starting compiler of 12-25 runs out of GC heap when it builds master from batch 38 on, with or without this PR ("GC heap out of memory: no capacity for allocation of 96 bytes" after 18 minutes). A compiler built today builds it in 5 minutes. Only matters to someone who boots from an old build.
- keys2.ts on master a9d5bc44 itself: after an edit the editor's names differ from a full check in 26 of 525 edits (hints in 130, colours in 15, fields in 3). Example: tests/cases/maps/i32-keyed-scratch-frame-reservation.vl, a use at lines 121 to 125 with no declaration after "parameter added"; closures/capture-module-walk-rewrite-in-first-statement.vl, the use at 16:12 loses its declaration. On batch 37 the names were all the same over another list of files, so either the list or batch 38 makes the difference; I have not looked further. List and both outputs: tools/late-reviews/14207/.

## Not checked

Times (the PR's claim), and the author's tools/core-compile-speed/edits.py.

## Newer head e044f8ef54 (batch 39 merged in), 23:35Z

Build of the head against a build of master 37a0926a's tree: 3,122 of 3,122 sampled repo programs (every third of 9,368) build the same bytes or the same refusal; kept builds z1, z2, z3, kept-c1, sc68/k1, sc70/n1 cached as fresh (46 steps). OK.

## Batch 40 (#14220 at 52da371c), the hand join in `stmts.vl:walkInstance` (0f3a9357), 23:44Z

Read: `workAt` (#14215) and `leaned` (#14207) are two separate save-and-restore pairs around the same walk, both put back before `run.now`. A build of 52da371c: kept builds z1, z2, z3, kept-c1, kept-e1, kept-e2, sc68/k1, sc70/n1 cached as fresh (64 steps); one checker asked ten times in turn the same as new checkers; the 525 editor edits give the same counts as on master a9d5bc44. Nothing found.

# Second part: make less short-lived data in a build (7a7d6d35, read at 14ee0180)

Second review, 2026-12-27 00:06Z, Fable 5.2. A build of 14ee018046 against a build of e044f8ef54, the first part. The newest head 168e5b43 (master with batch 40 merged in) has line for line the same diff of `compiler/` against master 891002ab.

**Verdict: OK to merge. Nothing found.**

## What I ran

- **What every repo program builds**: 16,557 of 16,557 give the same module bytes, or the same first line of the refusal, as on the first part (11,973 build). Four that came out empty while the run started were built again alone and are the same. With `-O`: 1,075 of 1,075 sampled programs the same.
- **Kept builds**, cached against fresh for check, run, plain and `-O` bytes: z1, z2, z3, kept-c1, kept-e1, sc68/k1, sc70/n1, sc63/h1: 64 steps the same.
- **A checker that is asked again** (`free_names.vl:isAssigned` keeps its answer by node; `ts.askedBy` and the stamped marks live in the table of types): tools/late-reviews/14207/assign.ts. Seven programs whose answer turns on whether a variable is assigned (a `let` lambda, a captured variable under a null test, a module variable, a loop's own variable, a variable read later, an assignment in an inner function, a generic), each asked with and without the assignment, in turn and again, and then the same two texts under two other paths: 56 answers of one checker (errors and hints) against a new checker's, none differs, and both builds answer alike. turn.ts: 10 of 10 the same. keys2.ts on 999 edits of 130 repo programs: the counts are the same on both builds in every row.

## Read, not run apart

- `shapes.vl:absorbed` and `asNamed` now mark members in `ts.marks` under a stamp in place of a set of their own. Nothing between the marking and the reading makes a union (`contained` reads `literalBase` and `kids` only), so no second use can raise the stamp in between; the 16,557 builds agree.
- `storage.vl:putsIn` now takes each put once, from the earliest place; `closed` then skips a put that is not earlier in any part, which is what `sameTrace(earlier(…))` said before.

## Not checked

Times and memory (the PR's claim).

## Newest head 168e5b43 (master with batch 40 merged in), 00:14Z

A build of it against the build of batch 40 (52da371c): 3,122 of 3,122 sampled repo programs build the same bytes or the same refusal; kept builds z1, z3, kept-e1, sc68/k1 cached as fresh (41 steps). OK.

# Third part: `fromJson` and `fromJsonValue` take `strict: boolean = false` (30013138)

Second review, 2026-12-27 00:29Z, Fable 5.2. `git diff 168e5b43 30013138`: std/json.vl, its two embedded copies, docs/spec/std.md, docs/internals/std-api-review.md, case D21171. Run with the new core of 168e5b43 and this tree's std, plain and `-O`.

**Verdict: OK. Nothing found.** It changes docs/spec/std.md, which is owner-locked.

- tools/late-reviews/14207/strict/ s1 to s7: `strict: true`, `strict: false`, no second argument, positional `true` and `false`, a boolean worked out at run time, the dotted forms `text.fromJson<T>(strict: true)` and `parseJson(t).fromJsonValue<T>(strict: true)`, an unknown member in a nested record and in a list's record. Every answer is right by hand, and the same with `-O`.
- The old spellings are refused with plain words: `"strict"` gives "argument 2: expected boolean, got "strict"", `mode: "strict"` gives "no parameter named 'mode'", `strict: 1` gives "expected boolean, got 1".
- D21171 prints its 33 wanted lines, plain and `-O`.
- std/embedded.ts holds std/json.vl byte for byte. No test, guide or spec example in the tree still passes `"strict"` or `"lenient"` to these functions.
