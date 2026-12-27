# #14236: Core, hold a third less at the end of a build (head 449318ce; compiler read and built at 3f331e0c, the same compiler files)

Second review, 2026-12-27 02:22Z, Fable 5.2. Base: master ad2b378e, built too.

**Verdict: OK to merge. No output changed.**

- **Plain modules, whole repo:** 16,557 of 16,557 the same as master's: 11,991 modules byte for byte and 4,566 refusals with the same first line.
- **`-O` modules:** 1,316 programs (all of strings, templates and tostring for the text copies, and every twelfth of the rest): 915 modules byte for byte, 401 refusals the same.
- **Builds with kept records:** 12 edit sequences, 123 steps, each with check, run, module bytes and `-O` (tools/late-reviews/14230/v1 to v3, 14224/kept-t1, 14212/part3/kept-u1 and the older z1, z3, k1, n1, h1, e1, e2): cached as fresh at every step.
- **By reading:** `lengthsTo` with `sumsOf` gives the old sums as long as the places rise, which the old loop's early return needed too. `answered` forgets only the instances a type question made after all modules are walked and while nothing walks. `letNotesGo` runs after `withEquals` and not for an editor's asks.

**For the integrator's join:** #14230 changes the same lines of `program.vl:compiled` (its `dropWalks` stands where this PR's `letNotesGo` does) and empties an overlapping set of lists. `dropWalks` also empties `calls`, `writes`, `stores` and `copies`; `letNotesGo` also empties `relied`, `turns` and `trusts`. Each set was tested alone. The join should keep one function that empties both sets, and the batch's byte comparison should run on that join.
