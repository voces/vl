# Second reviewer: handoff for a reviewer who starts fresh (2026-12-27 01:35Z)

The job: when a worker reports a PR ready, read its final version, above all what changed after its last review, and try to break it with programs. Report to the integrator: OK to merge, or the faults with the smallest program for each. You don't merge, push to workers' branches or touch owner-locked files.

## Rules the integrator set

- One verdict file per PR in handoffs/late-reviews/<PR>-<topic>.md, one line to the integrator, and a blocking finding straight to the author's thread with the file's path. Send each verdict as soon as it is ready.
- For the new core (`VL_CORE=new`): a refusal by name is fine; a wrong answer, an invalid module or an internal error is not. A wrong answer and an accepted mistake block. Where today's compiler runs a program and the spec keeps the fact, the refusal should say "not built yet: …".
- Keep one row per review in handoffs/late-reviews/scores-rest.md: rounds, what earlier reviews missed, model.
- docs/spec/ is owner-locked: say so in the verdict when a PR touches it.

## How a review goes (about 30 to 45 minutes)

1. Read the diff against the base the PR sits on, and the author's own tests: they show what the change is meant to do and where valid programs are now refused.
2. Build head and base as compilers (5 minutes each, at most three at once).
3. Hand probes, 50 to 300 small programs: each construct the change names, crossed with the objects it can apply to (parameter, alias, field, element, map entry, union member, generic, other module) and the ways a value can get there. Judge each answer by hand or against today's compiler.
4. The whole repo on head and base (16,557 programs, 7 minutes a run), the `_aux` programs and folder cases (384), and kept builds (edit sequences, cached against fresh, with bytes and `-O`).
5. Verdict file, score row, one line each to the author and the integrator.

## Tools (copies in tools/late-reviews/common/; they expect /tmp/w, which a new container must rebuild)

- bz.sh <tree> <name>: build a tree's compiler to /tmp/w/<name>.wasm. Needs a host binary (/tmp/w/tgt/release/vl, built from scripts/vl-host) and a recent starting compiler wasm; the 12-25 one runs out of heap, so start from a compiler built at batch 37 or later with `VL_COMPILE_GC_BUDGET=3584M`.
- tri.sh <dir>: today's compiler, base and head of the new core on each program of a folder, one line each.
- quad.sh <dir>: base and head on both cores, prints only where base and head differ. For PRs that change today's compiler or std.
- run2.sh / run2k.sh with coreJ.sh (new core) and coreK.sh (today's core): the flat repo copy on a build; cmpab.py <base ext> <head ext> compares the answers. The flat copy is tests/cases with `dir/name.vl` as `dir_name.vl`; rebuild it from the batch's tree once a day.
- auxg.sh with aux.lst and entries.lst: `_aux` programs and folder cases.
- seq95.sh <scenario>: kept builds. A scenario is a folder of `file.vl.N` (the file's text from step N on). Never run two of the same scenario name at once.
- Per PR: tools/late-reviews/<PR>/ holds the probes. Worth reusing: 14224/random/ (each program twice, once reading at the narrowed type and once as `(path ?? -100)`; an accepted first form must print what the second prints), 14201/ (rename every name and run again; answers after edits against a full check), 14212/part3/ (generic calls with unions, function type tests), 14229/ (method lookup on both cores, old std functions against new).

## What found faults (details in project memory: late-reviews.md and late-reviews-day-*.md)

- A rule keyed on a name: use the name twice on the path, and through a narrower type that shares the field.
- "A write between the test and the read": put the write in an argument of the reading call, not only in a statement between them.
- A rule that counts "every value that comes to a place": bring the value there out of a place of another, wider type (a call's result, an element, a field), and bind type parameters from a declaration or a lambda, not only from a typed variable.
- A new construct over text: try text outside ASCII at once.
- Listings (`vl type`, editor answers): compare every row of every repo file on both cores before writing programs by hand.
- A pass that changes code per function: kept builds need a caller that inlines the changed function, with the callee's file kept and the caller's rebuilt, and the reverse.
- Before sending a block, check that the answer is wrong by the spec's words, and grep scripts/both-cores/known.txt: today's compiler is not the oracle where that list says its answer is wrong.

## State at 02:33Z: everything sent to me has a verdict but one

- **#14212, third part (CORE-4c): OK at ad6b9b80 (second round, 02:40Z).** Both faults in `is` between function types are refused by name; handoffs/late-reviews/14212-a-cast-never-copies.md, last section; programs in tools/late-reviews/14212/part3/ (repair-routes/ for the second round). Nothing is open.
- OK, written and sent on 12-27: #14207 third part, #14224, #14229 (merged), #14231 (wasmtime fork; read from cargo's checkout under ~/.cargo/git, host built with `cargo build --release` in scripts/vl-host), #14236, #14230, the joins of batches 41 and 43. Earlier ones are in scores-rest.md.
- **A join to watch:** #14230 and #14236 change the same lines of `compiler/core/program.vl:compiled` (`dropWalks` and `letNotesGo`). The batch that holds both needs one function for both sets of lists and a byte comparison of the repo on the join (runB.sh with coreB.sh, then cmpab.py).
- The other reviewer (thread "…VB9AQA…") took chapters 5 to 7 and #14205, #14210, #14219.
- Older faults reported and not repaired, none a PR's: on master the editor's names after an edit differ from a full check in 26 of 525 edits (tools/late-reviews/14207/k.b38.out); `em is Map<string, K>` on a `Map<string, string>` is refused where the list case answers false; on today's core a free call with a named argument on a `Regex` is refused with words from inside std (tools/late-reviews/14229/regex-named/).
