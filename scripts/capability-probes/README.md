# Capability probes — the gaps the corpus cannot see

`scripts/goal-scoreboard.vl` measures the standing goal against the distilled corpus. The
corpus is generated over a fixed set of axes, so **it can only score a gap it has a program
for**, and `runs` can climb to 100% while a capability refusal stands untouched. Measured
2026-08-30: **9 of the compiler's 14 capability message literals are reached by no corpus cell
at all.**

This directory is the answer to that. One `.vl` per gap, each a program the type system accepts
and codegen refuses. Every probe here **must eventually run**; until it does it is a standing
clause-2 violation with a name.

    scripts/vl-host/target/release/vl run scripts/capability-probes.vl \
        --compiler build/vl-compiler.wasm --        # the gate rows run this

It replaced `run.py` and prints its report byte for byte; the beside-run is pinned as
goldens in `tests/vl-scripts/capability_probes_port.test.vl`.

Exit 0 when every probe runs and prints what its header says. Non-zero names the ones that
still refuse — which today is the point of the directory, so **it is not a merge gate.** It is
the thing you re-run to find out whether a fix moved anything the corpus was blind to.

## THE 2026-09-02 AUDIT: most of the remaining literals are FLOORS, not gaps

`--sites` reported **22** capability literals, every one reached by no corpus cell, and the
temptation is to read that as 22 open gaps. It is not: D964's own note says the true site count
sits in `[23, 405]` and **only a WITNESS settles which are reachable**. So fourteen were
witnessed, one plainest-program each.

**Thirteen of the fourteen already RUN** — the literal is live in the source and no
`vl check`-clean program reaches it:

| site | witness | verdict |
| --- | --- | --- |
| `typecheck.vl:18061` structural width subtyping | `Wide` into `Narrow` | RUNS |
| `typecheck.vl:18028` element-converting copy | `i32[]` into `f64[]` | RUNS |
| `typecheck.vl:25622` inferred union return | an `if`/tail union body | RUNS |
| `typecheck.vl:27854` `print` of a union value | `print(v)` over `i32 \| string` | RUNS |
| `typecheck.vl:16151` `==` with no lowering | struct `==` struct | RUNS |
| `wasmEmit.vl:23671/23753/23896` `??` over `string \| null` | union, call result, field | RUNS |
| `wasmEmit.vl:5699` `==` over a struct union | `mk() == mk()` | RUNS |
| `wasmEmit.vl:5959` union `==`, non-binding operand | same | RUNS |
| `wasmEmit.vl:6111` literal `is`, non-binding operand | `mk() is A` | RUNS |
| `wasmEmit.vl:22385` struct equality | two-field struct `==` | RUNS |
| `wasmEmit.vl:23088` `__array_new__` fill | `__array_new__(2, 1.5)` | RUNS |

**One was live**, and it is the one this directory now has a probe for:
`inferred-union-return-hole-param.vl` — `typecheck.vl:20084`, an inferred union return passed
to an un-annotated parameter, which refused while the annotated twin ran. Fixed the same day.

**What to take from the shape of that table.** A `--sites` count is a lower bound on SITES and
says nothing about reachability, so a falling count is not progress and a flat one is not
stagnation — the number stayed at 22 across the fix, because the literal is still in the source
and still correct as a floor. Six of the twenty-two live in `typecheck.vl`, the direction
CLAUDE.md warns hides, and five of those six turned out to be floors: the warning is right
that a gap can hide there, and wrong as a presumption that one does. **Probe before
scheduling.**

## The 2026-12-01 audit: the 21 ZERO rows, witnessed

`goal-scoreboard.vl -- --sites` listed 21 literals that no corpus cell reaches. Each got the
plainest program its sentence forbids, on master `c62b6adbe` (lane COV-START). Witness programs
are in the PR that added this section; rows and probes are named below.

| site | witness | verdict |
| --- | --- | --- |
| `check_relate_core.vl:905` join read before the fill | `if c { {a: 1} } else { p }`, `p` filled wider later | **LIVE**: D18210 (a loop carries the fill back), probe `if-join-with-null-binding-filled-wider.vl`; D18127, the straight-line spelling, closed |
| `check_leaf_steps.vl:1947` nested view not built | D16950's repro | LIVE, already filed (D16950). Its read face is new: D18125, probe `nested-readonly-converting-view-element-read.vl` |
| `emit_sections.vl:8342` "cannot yet lower" + reason | the `ir-*` probes | LIVE, already in `live-sites.json` |
| `wasmEmit.vl:2411` numeric intrinsic as a capture | `sqrt` read, passed and captured in a lambda | RUNS |
| `check_leaf_steps.vl:2774` `print` of a union | every in-domain scalar union | RUNS. Out-of-domain arms get the design's `print expects one scalar` |
| `check_fit_rules.vl:8796` width-subtyping drop | `{a, b}` into `{a}`: local, list, param, map, nested field, return | RUNS |
| `wasmEmit.vl:31757` `__array_new__` fill | struct, string and list fills | RUNS |
| `check_ty_relate.vl:807` `==` across storages | `L[]`/`string[]`, `i64[]`/`i32[]`, `(i32 \| null)[]`/`i32[]`, records | RUNS |
| `check_bind_adopt.vl:1051` fresh call record into a list | `[mk()]` at a wider row | RUNS |
| `check_store_rep.vl:701`, `:591` `??` defaults | D15318's and D15316's repros (closed) | RUNS |
| `check_fit_rules.vl:2456` converting copy, nested field | D15247's repro (closed) | RUNS |
| `check_demands.vl:2377` inferred union return, hole parameter | `show(pick(1))` | RUNS |
| `wasmEmit.vl:2075` function-value signature | union, nullable-record and readonly-list parameters taken as values | RUNS |
| `ir_build.vl:2841` record field holding a fresh `Map()` of functions | `{ m: Map() }` at a row of function values | RUNS |
| `check_ty_relate.vl:779` `==` with no lowering | `==` over a record holding a function, a `Set`, a union list | the design's own refusals fire first |
| `wasmEmit.vl:22061` SIMD operand shape | — | unreachable by construction: `ir_lower.vl` sends LOAD/STORE to `simdMemTail`, and `simdTail` handles every other signature |
| `wasmEmit.vl:3918` internal null-test arm | — | unreachable by construction: all 12 arms `nulTestArmOf` returns are handled first |
| `check_fit_rules.vl:5768` a container's built row handed on | two spellings tried, both RUN | not reached; open |
| `emit_sections.vl:8339` "cannot yet lower this code" | — | not reached: needs a decline with no reason; open |

The same session found the `let x = null` filled-after-read family: **D18126**, clause 1 (an
alias read before the fill traps), and **D18128**, an emit refusal (`ref if arm recordCopy`).
D18126's trap is graded by its row's witness, since a probe may refuse but must not break clause 1. Its record face and D18128 have probes, `alias-of-null-binding-filled-later-record.vl` and
`if-join-with-null-binding-filled-narrower-number.vl`. D18126, D18127 and D18128 are closed; closing them
filed the loop faces D18210 and D18213, D18211 (a null read at a wider number) and D18212 (a
nullable record into a narrower nullable record, since closed). As in 2026-09, most ZERO rows are floors:
a ZERO count says no corpus cell reaches the literal, not that the literal is live.

## The 2026-12-04 audit: the 19 ZERO rows, each with a committed probe

`goal-scoreboard.vl -- --sites` listed 19 ZERO literals on master `2533cc933` (lane ISSUES-8). Each
got the plainest program its sentence forbids, one row per member of any list the sentence names.
This time every covered site keeps its witness as a running probe, so the next audit re-grades
it instead of re-deriving it.

| site | probe | verdict |
| --- | --- | --- |
| `check_ty_relate.vl:778` `==` … has no lowering | `eq-list-of-records-non-flat-field.vl` | **LIVE**: D18415, a list of records with a nullable, list-of-lists or no field; the bare record compares |
| `check_ty_relate.vl:806` `==` across element stores | `eq-nested-nullable-string-lists.vl` | **LIVE**: D18416, `(string \| null)[][]` against `string[][]`; one level down runs |
| `check_leaf_steps.vl:2722` `print` of a union | `zero-print-boxed-scalar-union.vl` | RUNS |
| `check_fit_rules.vl:9255` width-subtyping drop | `zero-record-width-subtyping-drop.vl` | RUNS |
| `check_store_rep.vl:591`, `:701` `??` defaults in a literal | `zero-coalesce-default-in-literal-slot.vl` | RUNS |
| `check_fit_rules.vl:2469` converting copy, nested field | `zero-converting-copy-nested-width.vl` | RUNS |
| `check_fit_rules.vl:5804` a container's built row handed on | `zero-container-built-row-handed-on.vl` | RUNS |
| `check_bind_adopt.vl:1051` fresh call record into a list | `zero-fresh-maker-record-in-list-literal.vl` | RUNS |
| `check_relate_core.vl:7977` a choice whose results differ | `zero-hole-choice-results-differ.vl` | RUNS |
| `check_relate_core.vl:1015` join read before the fill | `zero-if-join-filled-after.vl` | RUNS |
| `wasmEmit.vl:23232` SIMD operand shape | `zero-simd-lane-ops.vl` | RUNS (a drift guard) |
| `wasmEmit.vl:2456` numeric intrinsic as a capture | `zero-numeric-intrinsic-in-lambda.vl` | RUNS |
| `wasmEmit.vl:2120` function-value signature | `zero-function-value-signatures.vl` | RUNS |
| `ir_build.vl:3112` record field holding a fresh `Map()` of functions | `zero-record-field-fresh-map-of-functions.vl` | RUNS |
| `wasmEmit.vl:33238` `__array_new__` fill | `zero-array-new-fill-kinds.vl` | RUNS |
| `wasmEmit.vl:3963` internal null-test arm | `zero-null-test-kinds.vl` | RUNS (a drift guard) |
| `emit_sections.vl:9154` "cannot yet lower" + reason | the `ir-*` probes | LIVE, already in `live-sites.json` |
| `emit_sections.vl:9151` "cannot yet lower this code" | — | not reached by any plain program found: it needs an IR decline with an empty reason |

Two neighbours refused at sites the audit did not list, both function storage (FNREP): `[inc,
str]` read and called by index (`convert i32 -> str`), and a choice of a record field and a
function (`no one signature`).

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

`goal-scoreboard.vl` has always counted the refusal literals whose SENTENCE concedes the
refused program was legal. **A refusal is not obliged to concede.** `emitProgram:
fromCodePoints argument must be a named i32[] binding` fired on a `vl check`-clean program
the whole time and matched no phrase, and #2665 closed it without the count moving by one in
either direction. Re-derived 2026-09-05: **517 of the compiler's 533 emit-side refusal sites
(97%) say nothing about legality**, so the wording count is a floor and nothing more.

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
for. `docs/internals/emit-refusal-wording-2026-09.md` is the measurement that built the list.
