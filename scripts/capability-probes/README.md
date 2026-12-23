# The capability matrix: one template, every position, both faces

Programs that must run live in `tests/cases/`, and programs that should run and do not live in
`tests/cases/known/`. This directory holds the templates that generate a program per delivery
position.

A capability is enforced in ONE place and served in MANY, so a fix is graded at every
delivery position in the ANNOTATED and UN-ANNOTATED face. Hand-written sets of ~40 programs
miss positions; write the template instead, and run from the checkout root:

    vl run scripts/capability-matrix.vl -- scripts/capability-probes/matrix/orerr-generic-pin.matrix.vl
    vl run scripts/capability-matrix.vl -- <t> --before old.wasm --after new.wasm
    vl run scripts/capability-matrix.vl -- <t> --only array_push,global_assign --keep

`--list-positions` prints the positions and what each face annotates.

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
                  face another answer (an open value); every other face, and the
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

**The `block_*` six** deliver inside a module-scope `if true`, a one-iteration `while`, and a
bare `{ }`, each with a capture and a plain-read variant, so a closure capturing a ref local
declared in a module-scope block is graded like every other position.

Grading is `scripts/lib/probe-grade.vl`'s, with these verdicts: RUNS /
WRONG / check refuses / emit refuses / SILENT / COMPILER TRAP / TRAP (program) / TIMEOUT. A
trap is COMPILER TRAP only when the host says the compiler module trapped (exit 70, or its
`the compiler itself trapped` banner); a check-clean program that traps when run is TRAP
(program), clause 1. It exits non-zero on `runs -> not-runs` between two seeds or any `SILENT`
or `TRAP (program)` cell after, so **a brief runs it before the
fix and after it** and pastes both tables. `--keep` leaves the cells, so a red one
can be filed as a known case. A template is a fragment collection, not a program: `lint-self.sh`
prunes `matrix/` from its fmt sweep.
