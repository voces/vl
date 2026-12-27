# #14128 at 4a8a6bdf (base batch 23, f98eb725): OK

Built e80c4489; 4a8a6bdf differs from it in compiler/ only by `addReaders` written out in
`fixedLists` and three unused imports, which I read. Base core: b12ba71a (batch 23 on master).

- The repo on the new core, plain: all 14,406 answers and refusals are the same text as the base's
  (one digest over every output). `-O`: every fifth case, 1,007 programs, the same (523 of them run).
- Bodies that are still bytes (kept builds): 10 scenarios, 58 steps, check, run, bytes and `-O` equal
  a build from nothing at each step: the eight of #14111, #14117, #14118 and CORE-4's reviews, and two
  new ones for what `glance.vl` collects (scn/b1: a module's fixed list that another module starts to
  write, to rename, to replace in a function, a map delete and a list comparison coming and going;
  scn/b2: type tests and record comparisons of a union from another module, edited on either side).
  The 288 folders of several modules: cold, warm and after a comment in each module, all equal fresh.
- Read: `glance` walks instances and statements in the order the eight passes did, and its maps are
  keyed for first sight only (`touched` by type number, which is used for nothing but that). The slots
  of stored functions are now numbered before those of function objects in variables; every user goes
  through `slots`, and the answers above are unchanged. `noteAsk`'s shared `Ask` is replaced, never
  written, in `savedWalks`.
- p61_653-reduced.vl (the null-reference trap I reported under #14111) prints `a`.

## Second look: the merge with batch 25 at 8c89f0d6 (in batch 26, 83c20cc9) — OK

Read `git diff 320744ac 8c89f0d6` of glance.vl, equals.vl, unit.vl: comparisons and map uses are noted once in the glance with their mode, `withEquals` works from those two lists and glances at each function it makes.

- tools/late-reviews/batch-26/map-keys/ k1 to k8: maps and sets keyed by records, lists, records with NaN, -0.0, null and nested lists, held in a field, a parameter, a captured variable and a generic function. Seven answer as today's compiler, plain and `-O`; union keys and maps as keys are refused by name (k2, k5).
- Kept builds, tools/late-reviews/batch-26/scn/ m1, m2, m3 (15 steps): only the module with the map or the key type changes (record key, NaN field, list of records, a set in a module variable, generic key by an imported type, compare modes one after another). Every step equals a fresh build in check, run, plain bytes and `-O` bytes.
- Repo: see the run of batch 26 against batch 25 in 14096's file; nothing wrong.
