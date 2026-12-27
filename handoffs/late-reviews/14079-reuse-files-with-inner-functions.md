# #14079 at 49c1fca0 (C152: the new core reuses files that have functions inside others)

Verdict: **OK to merge**. No kept build gave another answer than a fresh one, and nothing in the
repo's programs changed. Base: batch 12 at c9acfdea. Reviewer on Fable 5.2, first round.

The author's message named e2fc4731; the PR's head when I fetched it was 49c1fca0, and that is what
was built and run.

## What was tried

- Ten folders of edits, 81 steps (`scn/g1` to `g10`). Each step is one changed file; the kept build's
  check, run and output are compared with a build from nothing, and each number was worked out by
  hand. The folders go at the places the author named:
  - guests: a generic function with an inner function, whose instances the importer holds, while the
    module below changes a constant, a helper, a type's field order, a `const` that becomes a `let`
    with a setter, and a helper that is taken away and comes back (`g7`, 11 steps; `g1`, `g2`);
  - a function called as one of a written type from two importers that each hold the same instance,
    with the callee's body, its written types and the generic's depth changing below (`g9`, 9 steps);
  - shared variables that lambdas change, in the module that owns them and in the importer, through
    a callback that runs once or twice (`g10`, 9 steps; `g8`);
  - makers: functions that return an inner function or a closure over a counter, with the maker's
    body, the inner function and the caller changing in turn (`g4`, `g6`, `g3`, `g5`).
- The repo's 286 folders of several files, each cold, warm, after a comment is put in front of each
  module and after it is taken out again (`dirs79.sh`): all 286 the same as fresh (130 run, 156 are
  refused the same way).
- All 14,406 single-file repo programs with the head and with the base: every output identical.

## Notes

- Nothing here tested damage to the cache files or two commands at once; the author's own rounds
  cover those and I did not repeat them.
- Two of my first folders had programs the core refuses on a fresh build too ("not built yet: a
  function inside one with an open type parameter", a function list taking a function of another
  written type). They were rewritten; the refusals are by name and older than this PR.

Folders and runners: tools/late-reviews/14079/ (`V=1 HOST=<host> CW=<wasm>
seq79.sh scn/<k>`).
