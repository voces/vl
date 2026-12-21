# Capability probes — the gaps the corpus cannot see

`scripts/goal-scoreboard.vl` measures the standing goal against the distilled corpus. The
corpus is generated over a fixed set of axes, so **it can only score a gap it has a program
for**, and `runs` can climb to 100% while a capability refusal stands untouched.

This directory is the answer to that. One `.vl` per gap, each a program the type system accepts
and codegen refuses. Every probe here **must eventually run**; until it does it is a standing
clause-2 violation with a name.

    scripts/vl-host/target/release/vl run scripts/capability-probes.vl \
        --compiler build/vl-compiler.wasm --        # the gate rows run this

Its report is pinned as goldens in `tests/vl-scripts/capability_probes_port.test.vl`.

Exit 0 when every probe runs and prints what its header says. Non-zero names the ones that
still refuse — which today is the point of the directory, so **it is not a merge gate.** It is
the thing you re-run to find out whether a fix moved anything the corpus was blind to.

## The position matrix — `capability-matrix.vl`, one template, every position, both faces

A capability is enforced in ONE place and served in MANY, so a fix is graded at every
delivery position in the ANNOTATED and UN-ANNOTATED face. Hand-writing those ~40 programs is
where the misses come from — D965 lost global assignment, D1193 was silent at seven of nine,
D1197 is red at exactly one. Write the template instead, and run from the checkout root:

    vl run scripts/capability-matrix.vl -- scripts/capability-probes/matrix/orerr-generic-pin.matrix.vl
    vl run scripts/capability-matrix.vl -- <t> --before old.wasm --after new.wasm
    vl run scripts/capability-matrix.vl -- <t> --only array_push,global_assign --keep

The script lives beside this directory rather than in it because every flat `.vl` here is
a probe. `--list-positions` prints the positions and what each face annotates.

### Template format

A `matrix/*.matrix.vl` is sections, each opened by a `// @@NAME@@` line. Text before the
first marker is a free header.

    @@PRELUDE@@   type/function declarations the value needs (module scope)
    @@VALUE@@     the expression under test, e.g. `orErr(5, false)`          [required]
    @@TYPE@@      its type spelling for the annotated face, e.g. `i32 | "err"`  [required]
    @@WANT@@      what the proof must print (the `Should print` contract)    [required]
                  — the WHOLE output, each line compared exactly: `X` is one line, `X twice`
                  two, `X then Y` the lines in order; a line the PRELUDE or SETUP prints belongs
                  in it too
    @@WANT_UNANNOTATED@@  what the un-annotated face prints instead, when the design gives that
                  face another answer (an open value, D16047); every other face, and the
                  positions whose un-annotated face still delivers into TYPE, read WANT
    @@OPEN_POSITIONS@@  positions, one per line, whose ANNOTATED face leaves the value open too
                  (`return_inferred` computes inside a function with no declared result), so
                  both of their faces read WANT_UNANNOTATED
    @@TYPED_POSITIONS@@  positions, one per line, whose UN-ANNOTATED face still reads WANT (and
                  WANT2): the template's answer there does not depend on the missing annotation
    @@OWED_ANNOTATED@@  a check refusal the design owes in the annotated face at every built-in
                  position, and in the un-annotated face of the positions that still deliver
                  into TYPE, one spelling per line, any of which grades the cell OWED (a cell's
                  own `// owed-annotated:` is the per-cell form)
    @@OWED@@      the same in BOTH faces, for a template whose program the design refuses
                  (`// owed:` is the per-cell form); a template every graded cell of which
                  refuses at check without one is a BLIND TEMPLATE, and exits non-zero. A
                  spelling is matched against the refusal's first ~70 characters, so name
                  its opening words
    @@PROOF@@     statements over the bound name `v`, printing WANT
    @@TEST@@ @@HIT@@ @@MISS@@   a boolean over `v` plus its two branches; PROOF defaults to
                  `if TEST { HIT } else { MISS }`, and these UNLOCK the six discrimination
                  positions AND the three `*_place` ones, which re-read the delivery place
                  instead of `v` (a template with no TEST skips them, with the reason printed)
    @@SETUP@@     statements emitted in the delivery's own scope before it
    @@GUARD@@     a boolean; the delivery nests inside `if GUARD { ... }` (a NARROWED value)
    @@FALLBACK@@  an expression of TYPE for the paths a GUARD leaves un-taken
    @@SKIP@@      `position: reason` lines
    @@REFUSES@@   the cells this template is held at, read by `capability-matrix-shard.vl`, not
                  the grader: `check: a b` or `emit ann: a b`, the stage that refuses, the face
                  (`ann` or `unann`, both when absent), then the positions
    @@VALUE2@@ @@TYPE2@@ @@PROOF2@@ @@WANT2@@   a second instance, for `two_instances`
    @@WANT2_UNANNOTATED@@  WANT2's stand-in where WANT_UNANNOTATED stands in for WANT
    @@CELL_<name>@@   a position of the template's own, graded in both faces after the built-in
                  ones: a whole program (after PRELUDE) with `__V__` the value, `__TY__` its type,
                  and `__A__` / `__LA__` the annotation `: TYPE` / `: TYPE[]` in the annotated face
                  and nothing in the other; a leading `// want: X` overrides WANT for it (one line
                  per cell: a second is an error, so write `// want: A then B`),
                  `// want-unannotated: X` overrides it in the un-annotated face, and
                  `// owed-annotated: X` grades a check refusal holding X in the annotated face
                  as OWED, a refusal the design owes, outside the graded count; `// owed: X`
                  does so in both faces

**The `block_*` six were added for D1244**, whose shape — a closure capturing a ref local
declared in a MODULE-SCOPE block — none of the original twenty could reach, so
`closure_capture` graded that capability green while the row was live. They deliver inside a
module-scope `if true`, a one-iteration `while`, and a bare `{ }`, each with a capture and a
plain-read variant. Every template is now red at `block_bare` (D1253's floor: a bare block is
`unsupported statement in body` at every scope) and at `block_*_capture` for any ref rep, so
those cells are D1244/D1253 speaking, not the template's own capability — read them as the
harness reporting two standing rows rather than as a finding about the value under test.

Grading is `scripts/lib/probe-grade.vl`'s, the same vocabulary as the probe runner: RUNS /
WRONG / check refuses / emit refuses / SILENT / COMPILER TRAP / TRAP (program) / TIMEOUT. A
trap is COMPILER TRAP only when the host says the compiler module trapped (exit 70, or its
`the compiler itself trapped` banner); a check-clean program that traps when run is TRAP
(program), clause 1. It exits non-zero on `runs -> not-runs` between two seeds or any `SILENT`
or `TRAP (program)` cell after, so **a brief runs it before the
fix and after it** and pastes both tables. `--keep` leaves the cells, which is how a red one
becomes a probe here. A template is a fragment collection, not a program: `lint-self.sh`
prunes `matrix/` from its fmt sweep, and the probe runner's count is untouched because it
never descends into it.

## Adding one

A probe earns its place by being reached by NO corpus cell. Check before adding:

    vl run scripts/goal-scoreboard.vl -- --sites | grep ZERO

Write the smallest program that reaches the refusal, put the expected output in a header
comment, and name the file after the capability rather than after a row id — rows close, and
the gap outlives the row that happened to name it.

## Why not just add these to the census

Because the census is a DISCOVERY instrument at ~35 minutes and re-distilling after it is a
separate step. A gap found today should be measurable today. If a probe's family turns out to
be large enough to deserve an axis, that is a good reason to add the axis and re-distil — but
the probe stays either way, because a distilled representative can be collapsed away and a
named file cannot.

## `live-sites.json` — the witness-backed count, beside the wording one

`goal-scoreboard.vl` counts the refusal literals whose SENTENCE concedes the refused program
was legal. **A refusal is not obliged to concede**: most emit-side refusal sites say nothing
about legality, so a refusal can fire on a `vl check`-clean program and match no phrase. The
wording count is a floor and nothing more.

`live-sites.json` is the other count: refusal literals a WITNESS reaches. One row per
literal, each naming a probe in this directory that reaches it, and the scoreboard prints
both numbers with the wording one labelled as the lower bound it is.

    vl run scripts/capability-probes.vl -- --live-sites # re-grade every row
    bash scripts/vl-test.sh "" "" tests/vl-scripts   # the structural half is tests/vl-scripts/live_sites.test.vl

**It is a ratchet in one direction.** A row may only be ADDED with a probe that reaches its
literal — the test refuses a row whose probe does not exist or whose header does not quote
the literal. A row comes OFF when its witness starts RUNNING, in the PR that closed the gap;
`--live-sites` reds until it does, and also on a witness that drifted onto another message or
a literal that has left `compiler/*.vl`.

**An empty list needs an `empty` note, and the note is not "clause 2 met".** `sites` may be `[]`
only beside an `empty` object giving the date, the commit, the probe runner's passed/total and
every probe still refusing, each with the stage it refuses at (`check` or `parse`). The test
refuses a note whose GAP count disagrees with passed/total, names a missing probe, or names a
GAP at `emit`: that is a live site, and its row goes back in `sites`. Delete the note when a row
returns.

`vl run scripts/emit-refusal-sites.vl` re-derives the population the list is a subset of:
sites, templates, and which ones the wording predicate misses, grouped by the verb they reach
for.
