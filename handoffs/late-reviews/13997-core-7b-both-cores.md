# Final review of #13997 (CORE-7b part 1), head 5117fd54, 2026-12-24 (Opus 5.6)
**Verdict: OK to merge once 1 to 3 are in and CI is green. All are a few lines; no second look needed.** I ran it on master's tooling compiler: the counts match the pull request's table.

1. **An accepted mistake comes out as "open".** In `gradeOf`, `if a.end == "no host" { return OPEN }` stands above the `reject` check. "No host" means that it compiled. `gradeOf` on `// @error-at 0:1 cannot redefine` with the answer "extern function `f` is declared but ..." gives `open`; it should be `accepted`. Nothing hits it today (28 of the 36 known ones are accepted by other ways), but CORE-5c's `extern` tests will. Move the line below the `reject` line.
2. **"compiler bug: the types of 'f' do not settle" counts as "refused"**, which `--check` allows. It is the core's own fault, like `rule 2 at node 1`, and belongs in `invalid`. No repo program gives it today, but small correct ones do (see 13994-core-2-modules-and-reuse.md, point 4).
3. **A kept answer outlives a change: std's test files.** `sourceKey` gives "with the compiler" for a suite, and the folder's key holds the compiler, host and std, not tests/vl. I replaced tests/vl/std_args.test.vl by `print(1)` and got the old answer, "not built: an import; a type test". Use the file's hash, and that of tests/vl/support if it imports from there. The modules under "compiles" have the same key: with `--new W` an edited compiler/ast.vl keeps its answer.

**Worth doing, not needed for the merge**
4. "no end" and "crash" are kept too, so one slow moment of a busy machine stays until something changes. Don't write those two into the index.
5. `gradeOf` calls "no end" on both cores right, for a program with a `@log` or an `@error` too. Only a program that states nothing should get that.
6. `--if-touched` skips a change of tests/cases alone. A new or edited case that the new core gets wrong then fails the next core pull request, not its own. Also, a program of right.txt that was renamed or deleted isn't noticed: `broken` goes over the programs, not over the list.
7. When programs become right and right.txt doesn't have them yet, `--check` could print how many. Otherwise a chapter that forgets `--accept` leaves its gains unguarded.
8. Two programs that both trap for different reasons are right under `@check`.

**What held:** output, traps and their reasons, internal faults with a rule number, "not built" beside other errors, `known.txt` against `right.txt`.
