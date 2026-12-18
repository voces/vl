# Testing strategy — what earns a place in the merge gate

This is the rule going forward for adding, keeping and deleting checks in the merge gate
(`scripts/gate.sh` and `.github/workflows/ci.yml`). It builds on
[test-timing-2026-09.md](test-timing-2026-09.md), the measured survey of where test time goes:
that document's §1–§3 are still how a cost is measured, and its findings are dated readings.
Where the two disagree about what to keep, this one is the rule.

## 1 · The rule

**A check earns its place by catching a breakage nothing else catches.** A check is
*redundant* when every breakage it catches also breaks at least one other surviving check.
A redundant check is deleted. If it states an intent no
survivor states (a language rule, a regression's named case, a defect id), that intent is
folded into the survivor that catches the same breakages: a case, an assertion, or a
one-line comment naming the rule or row. The whole test is not kept for it.

The margin is one: a deletion needs every breakage to stay caught by at least one surviving
check (owner's definition, 2026-10-31). No second catcher is required.

**Two tiers: a check that is not redundant still need not run on every pull request.** The
owner's direction (2026-12-15): "I don't have a super strong opinion on what the sum of checks
should be, just that we spend too much time waiting on CI. I'm fine with whatever you decide so
long as we can maintain velocity. Presumably, there is a trade-off in undetected breakages making
it into master vs extensive testing. You can even change the process if you want a dev branch or
merge queue. I just want velocity". So:

* **Fast tier**: a pull request's push runs the rows that catch what breaks on pull requests,
  chosen from CI history, which is the record of real breakages. A row is fast-tier when its
  failures are often the only red on a run, or when it is cheap. ci.yml's seed job decides the
  tier.
* **Full tier**: everything, on master's hourly grade and master-fast, the nightly run, and a pull
  request labelled `full`: a lane adds the label when it is about to send READY, beside `sweep`, and
  the coordinator may add it any time. An integration branch grades its lanes by the full suite's
  failure set, which the labelled run gives once per PR rather than on every push (coordinator
  ruling, 2026-12-15: integration-branch PRs ran the full tier on every push and took about 78% of
  CI's runner time, so every pull request queued behind them). A red master is bisected (`ci-bisect`) and the
  culprit reverted; the cost of a full-tier-only row is that its breakage lands and is reverted
  within the hour.
* A row moves between tiers on its CI-history numbers. A full-tier-only row stays graded on every
  master grade, and one that is red on master without a revert is fixed at once: an ungraded row
  rots (`bench fuel` was red on master for days, 2026-12-14).

Measured over 553 failed pull-request runs (2026-12-08 to 12-14), by whether a tier held at least
one of a run's red rows: lint and ratchets alone caught 73%; with the `vl test` suites, the typed
generator, oracle cases, rep-fuzz and the probes, 87%; with the corpus-level rows, 95%. The L2
fuel, allocation and heap tripwire was the only red row on 22 runs, each a real rise, so it stays
in the fast tier for any change that reaches it.

**[R4 batches](r4-batches.md)** use the long-lived `r4/integration` branch.
Before work, the coordinator assigns and pushes a disjoint inventory ID block
for each filing lane. The first pushed reservation wins. Lanes run the affected
witness and a nearby control or focused test. The integrator opens one PR to
master per cut with `full` and `sweep`, verifies the full run and handles READY.
Only the coordinator squash-merges the checked batch head.

**Records are not just tests.** Inventory witnesses (`docs/internals/inventory*/D*.md`,
graded by `check-filed-witnesses.vl`) and corpus cells (`scripts/silent-sweep/`) are the
record of a defect. Deleting one needs the measurement shown to the owner first.

## 2 · How redundancy is measured: the kill matrix

Redundancy is not argued from reading tests, which looks like coverage and is not. It is
measured against broken compilers:

```sh
scripts/kill-matrix/run.sh [--out DIR] [MUTANT...]   # ~5 min per mutant on 4 cores
vl run scripts/kill-matrix/report.vl -- [DIR]
```

`run.sh` takes each mutant in turn and does four things:

1. applies it to `compiler/`;
2. builds the seed off the pristine one with `refresh-compiler.sh`;
3. runs every `gate.sh` row and keeps its log;
4. restores `compiler/` and the pristine seed.

It first runs `pristine`, the unmutated tree, which gives every check's cost. It refuses
to start without `wasm-tools`, `/usr/bin/time` and binaryen. A suite whose tool is absent
registers as ignored and passes, so every mutant only that suite can see would read
`SURVIVED`. The first matrix run lost the release-shape suites this way, and the weakened
escape-inlining mutant graded as surviving. `report.vl`
prints three things: the checks that caught each mutant, the catches no other check made,
and a greedy list of checks that can be dropped, most expensive first, while every caught
mutant keeps a catcher. A `vl test` row is split into its test files, so a suite is weighed
file by file.

The mutants live in `scripts/kill-matrix/mutants/`, and they are of two kinds:

* **Reverted fixes** (`reverts.txt`): the `compiler/*.vl` half of a fix commit, applied in
  reverse. These are breakages the repo has actually had. A revert that no longer
  type-checks against the tree grades `seed-build-failed`, and only the seed build sees it.
* **Hand mutations** (`*.diff`): small edits in `check_*`, `emit_*`, the lexer, lint, fmt
  and the optimizer. They are weighted toward the breakages the EXPENSIVE checks exist to
  see, because that is where deletion pays:
  * a superlinear emit pass, for `scaling shape` and the self-compile fuel;
  * weakened escape inlining, for the release-shape suites;
  * a wrong union box tag, for `rep-fuzz`.
  * a record boxed past `__box_new__` (`boxdirect`), for `scripts/box-direct-check.vl`. The
    corpus oracle and the distilled corpus both catch it, so the instrument is not a gate row
    (coordinator ruling, 2026-11-29).

  A cheap fixture that catches everything a 26 s test catches makes the 26 s test the
  deletion, even though each fixture is unique. A hand mutant is written `vl fmt`-clean,
  or `lint-self + fmt` catches its formatting rather than its behaviour.

**What the matrix can and cannot show.** A droppable check is a candidate, not a proof. A
few dozen mutants can only show that the check was never the sole catcher among them. The
standard a deletion is held to is the distilled corpus's, from
`scripts/silent-sweep/distilled/README.md`: a deletion is safe when a breakage held out of
the matrix that chose it is still caught. So a deletion PR carries three things:

* the matrix rows of everything the deleted check caught, with their surviving catchers;
* at least one mutant written for the deleted check's own intent, caught by a survivor;
* the cost saved, measured as §3 says.

**Expected outcome, and fine:** a reverted fix is usually caught only by the artifact that
fix added: its inventory row, its `tests/cases` fixture, or its named corpus cell. Reverting
#5120 moved only D3821. Those artifacts are not redundant, and they stay. The three program
corpora are not substitutes for each other either. Verbatim overlap after normalising
comments and whitespace (2026-10-31):

* 195 of 3,527 inventory witnesses are also `tests/cases` fixtures;
* 19 inventory witnesses are also distilled cells;
* 14 `tests/cases` fixtures are also distilled cells.

Redundancy is expected between expensive whole-suite checks and the fixtures, not between
fixtures.

### First reading, 2026-10-31

Measured at `e015395f2` on a 4-core container, about 4 minutes per mutant. Of 52 mutants,
one revert no longer type-checks against the tree, and 51 were graded.

* **22 survive every gate row.** 2 are hand mutants:
  * `escinline`, the escape-inline threshold cut from 320 to 60 bytes;
  * `escv`, a wrong `\v` escape.

  The other 20 are reverts:
  * 13 shipped no test of their own;
  * 4 touched docs or `CHANGELOG.md` only;
  * 3 filed a "must keep running" row whose witness runs either way.

  These are behaviour-neutral refactors or untested fixes. They are not evidence about
  redundancy. The 13 are test gaps, though: a fix whose revert no gate row notices can be
  undone by the next change without a red.
* **29 are caught, 15 of them by exactly one check:**

  | check | sole catches |
  | --- | ---: |
  | corpus oracle | 9 |
  | filed witnesses | 2 |
  | `scaling shape` (`quadfn`) | 1 |
  | `lint-self + fmt` (`fmtw`) | 1 |
  | a release-shape inline test (`escrecord`) | 1 |
  | `vl_diag_span_test.ts` (`whilecond`) | 1 |

* **The expensive checks against mutants aimed at them:**
  * `scaling shape` and the release-shape suites each caught their mutant alone, so they
    earn their place.
  * `rep-fuzz` caught its mutant (`repnulbool`), and so did the corpus oracle. One mutant
    is not enough to delete it.
  * `self-compile pair` caught 3 broad mutants and `distilled corpus` caught 2, every one
    also caught elsewhere. Neither had a mutant aimed at it.
* **The costliest single tests caught nothing here, and their intent lies outside
  `compiler/`:**
  * `tests/vl-opt/seed_gc_headroom.test.vl` (44 s) guards the host's GC policy;
  * `node/lsp_undisplayable_type.ts` (31 s) guards the editor's filter.

  A compiler mutant cannot judge either one. Deciding them needs mutants of the host and
  `lsp/src`.

What this reading supports is that no expensive compiler-facing check is yet shown
redundant. The cheap wins it found were tooling and plain waste (§4).

### The first fold: the editor's corpus sweep, 2026-10-31

`node/lsp_undisplayable_type.ts` asserted, in one serial test, that the editor drops no inlay
hint from a program the checker accepts. It did that by walking all of `tests/cases` and
running a `check` and an `inlayHintsAt` on every file. The `check` half was the corpus
oracle's own walk done again: 10.7 s of the sweep's 24.5 s, measured over 6,417 files. The
assertion now lives in the oracle's walk (the inlay probe in `tests/vl-oracle/support/shard.vl`):

* every case the checker accepts gets a symbol check of a fresh staging;
* its entry-module hints are held to the editor's own `isDisplayableType`;
* each shard ends with a test that it saw hints, so the check cannot pass vacuously.

The sweep is deleted. The file's 8 targeted tests stay.

The intent's own mutant is `mutants/inlaynullerr.diff`, in which a nullable inlay type
renders `<error>` in hints only:

| check | before the fold | after the fold |
| --- | --- | --- |
| corpus oracle | 6,600 pass | 1,488 cases fail |
| `node/lsp_undisplayable_type.ts` | the sweep fails | 8 pass |
| the other 37 editor suites | 430 pass | 430 pass |

Before the fold the sweep was the only catcher; after it, the oracle is. Two broader
mutants, an absent element rendering `<error>` and a hole rendering `<?>`, were caught
before and after by the oracle's diagnostic text and by a targeted test.

What it cost and saved, minimum of two runs each, 4 cores:

| | before | after |
| --- | ---: | ---: |
| `gate.sh`'s `lsp suites` row | 17.3 s wall, 33.7 CPU-s | 5.8 s wall, 20.0 CPU-s |
| the corpus oracle | 15.2 s wall, ~51 CPU-s | 17.7 s wall, ~60 CPU-s |

The symbol check per accepted case costs nearly what the sweep's own inlay call did, so the
CPU saved is about 5 s. The wall is what moved: one 24 s serial test became about 2.5 s
spread over the oracle's four shards.

### The host and the optimizer, 2026-10-31

The two places a compiler mutant cannot reach got mutant sets of their own, each run through
every gate row on master `fff449d59`.

**Host GC policy** (`mutants/host/`, applied to `scripts/vl-host/src/main.rs`). These are
outside `run.sh`'s loop, because each needs the host rebuilt into an isolated
`--target-dir` and copied over the worktree's own `target/release/vl` (CLAUDE.md, the
shared cargo target).

| mutant | what it breaks | caught by |
| --- | --- | --- |
| `nogrow` | `SeedGcHeadroom` never grows the heap | `tests/vl-opt/seed_gc_headroom.test.vl`; filed witnesses only by timing out D12131 twice at 120 s |
| `pct99` | the grow threshold 75% → 99% | `tests/vl-opt/seed_gc_headroom.test.vl` alone |
| `offignored` | `VL_COMPILE_GC_GROW=off` is ignored | `tests/vl-opt/seed_gc_headroom.test.vl` alone |
| `statsdead` | the GC stats line is renamed | `tests/vl-opt/seed_gc_headroom.test.vl` alone |

The headroom test is the only guard of the policy, so it stays, made cheaper instead. Its pinned
144 MiB first heap was an engine configuration of its own, so every new seed re-JITted the
compiler (about 13 s) before the test's two checks. It now checks `compiler/emit_base.vl` on
the default heap, whose `.cwasm` is already warm: 4 and 24–26 collections, about 6 s, and all
four mutants above still red it. `ci-native` alone on 4 cores went from 88–94 s to 71 s, and
the whole gate (`GATE_MAX_PAR=3`) from 306 s to 262 s.

**The release link's glibc floor** (2026-12-02, coordinator ruling): `ci-embed-seed`'s
"Release link keeps the glibc 2.17 floor" step builds the x86_64 release binary through
`build-binary.sh`'s `cargo zigbuild` and starts it in `ubuntu:20.04`. It is the only check that
sees a release binary needing a newer glibc than the oldest supported LTS (#11491), which no
other row builds. It runs on a pull request only when the build script, `release.yml` or the
host's manifest or lock changes.

**The `-O` inline-record step** (`mutants/opt-*.diff`):

| mutant | what it breaks | caught by |
| --- | --- | --- |
| `opt-noinline` | the step never runs | `tests/vl-opt/release_inline.test.vl` (27 tests), `tests/vl-opt/release_bounds.test.vl` (18), one release-shape bench row |
| `opt-compwrite` | a write elsewhere in a record's subtyping component no longer refuses it | nothing |
| `opt-ident` | an observable identity (`ref.eq`) no longer refuses a record | nothing |

Turning the whole step off is seen three times. A single eligibility rule broken alone is
seen by nothing; so is `escinline` above. These are coverage gaps or rules a later check
makes unreachable. They are not redundancy, so no release-shape file is deletable on this
evidence.

### The four gaps, resolved

Four mutants survived every row: `escinline`, `opt-ident`, `escv` and `opt-compwrite`. Each
was taken to a fixture or shown to change no behaviour.

| mutant | resolution | sole catcher now |
| --- | --- | --- |
| `escinline` | `tests/fixtures/opt-escape/medium-helper.vl`, a helper body between 60 and 320 bytes | `tests/vl-opt/release_escape.test.vl`, `medium-helper` (7 of 8 pass under the mutant, 8 of 8 on master) |
| `opt-ident` | `tests/fixtures/opt-inline/kept-identity.vl`. A closure's `==` is VL's one `ref.eq`, and its environment holds the record. | `tests/vl-opt/release_inline.test.vl`, `kept-identity` (29 of 30 under the mutant, 30 of 30 on master) |
| `escv` | equivalent: the lexer reads `decodeSimpleEscape` only for "is it a known escape", and the decoded value is discarded (the emitter's `decodeStr` makes the bytes, pinned by `escapes.vl`) | none possible |
| `opt-compwrite` | equivalent from VL source: a record with a width subtype is never a leaf candidate (the census skips `kept-subtype`), so the component branch of the write rule is never reached | none possible |

### Second reading and the row classes, 2026-11-30

Two runs, 57 graded mutants in all.

* **First run**, seed `76ce88089`: 48 mutants. 41 were graded and every one was caught.
  7 reverts no longer applied.
* **Second run**, a fixpoint seed at `078d249f8`: 16 graded. They are:
  * the 7 stale reverts re-derived against the tree (`mutants/revert-<sha>.diff`);
  * one mutant aimed at each shape ratchet;
  * interner and function-value mutants aimed at `rep-fuzz` and the `fnval generator`.

`report.vl` credits a failure registered through a `tests/support/` helper to the test
file its stack names (`tests/vl-scripts/kill_matrix_report.test.vl`).

Across both runs, these checks were the sole catcher of some mutant:

| check | sole catches |
| --- | --- |
| corpus oracle | 10 (7 hand mutants; reverts `aad57b562`, `ab4ee66ea`, `f30842b84`) |
| `tests/vl-opt/release_escape.test.vl` | 2 (`escinline`, `escrecord`) |
| `tests/vl-opt/release_inline.test.vl` | 2 (`opt-compwrite`, `opt-ident`) |
| filed witnesses | 1 (revert `0f1fa52d8`) |
| `lint-self + fmt` | 1 (`fmtw`) |
| `arch ratchets` | 1 (`arch-holefn`) |
| `kind-ladder sets` | 1 (`ladder-newset`) |

In the second run the filed-witnesses row was blind. Its pristine run was red on D18114,
which was fixed upstream at `1dc78d18a`/`e544e537c`. So that column alone was graded again
on master `777269747`:

* pristine: 6,181 rows graded, all as filed;
* revert `0f1fa52d8` (re-derived): D17977 and D18089 moved `runs` → emit reject.

The coordinator ruled on what this reading supports (2026-11-30). Each row now sits in one
of three classes.

**A — non-compiler guards, outside the matrix's verdicts.** A compiler mutant cannot reach
what these rows guard, so the matrix neither keeps nor drops them. They stand.

| row | guards |
| --- | --- |
| `tsc` | types in the repo's TypeScript and `lsp/`, which Node and esbuild strip unchecked |
| `no-python` | no tracked `.py` file and no python invocation in a script |
| `conflict markers` | no merge-conflict marker left in a tracked file |
| `splice scan` | no inventory row spliced into another row's text |
| `inventory refs` | every cited `D<id>` still has a row |

**deno lint removed (coordinator ruling 2026-12-16).** With the last Deno test file ported, the
`deno lint` row and CI step were deleted with Deno itself (J6). The evidence was each recommended
rule injected into a scratch file under `tsconfig.json`:
* tsc already errors on 23 of them (`constructor-super`, `getter-return`, `no-const-assign`,
  `no-dupe-args`, `no-dupe-class-members`, `no-dupe-keys`, `no-func-assign`, `no-obj-calls`,
  `no-redeclare`, `no-setter-return`, `no-this-before-super`, `valid-typeof`, `use-isnan`,
  `no-unsafe-negation`, `no-new-symbol`, `no-await-in-sync-fn`, `no-octal`, `no-with`,
  `no-delete-var`, `no-invalid-regexp`, `no-import-assign`, `no-class-assign`, `no-global-assign`);
* `noUnusedLocals`/`noUnusedParameters`, `noFallthroughCasesInSwitch` and `erasableSyntaxOnly`
  cover `no-unused-vars`, `no-fallthrough`, `no-namespace` and `prefer-namespace-keyword`;
* two flags set in that PR, `allowUnreachableCode: false` and `allowUnusedLabels: false` (both
  configs), take over `no-unreachable` and `no-unused-labels`;
* `no-import-prefix` and `no-unversioned-import` guard `npm:`/`jsr:`/`https:` specifiers, none of
  which exists in the tree, and tsc refuses one (TS2307); the Deno-API, `deno-lint-ignore` and jsx
  rules are dead off Deno.

No tsc flag covers these rules: `no-ex-assign`, `for-direction`, `no-duplicate-case`,
`no-self-assign`, `no-compare-neg-zero`, `no-unsafe-finally`, `no-cond-assign`, `no-dupe-else-if`,
`no-empty-character-class`, `no-misused-new`, `no-async-promise-executor` and `require-yield`. The
stylistic rest (`no-explicit-any`, `prefer-const`, `no-empty`, `ban-ts-comment` and the like) go
too. `no-control-regex` is stylistic: both of its firings (`lsp/src/utf16Columns.ts`, an ASCII-range
class, and a `"\u0000"` placeholder in `tests/node/meta/tests_readme.ts`) were deliberate visible
escapes, and the real class, an invisible raw control byte, has no instance in any tracked `.ts`
or `.js`.

Why (coordinator's reasoning): (1) the kill-matrix test is "catches a breakage nothing else catches"
on this tree; none of the uncovered rules fires today, and each guards a bug class (self-assign,
duplicate case, wrong loop direction) that the TS tests and behaviour pins would catch on any path
they exercise. (2) The `.ts` surface is shrinking under "all code that can be VL is VL", so the
cost/benefit only worsens. (3) Keeping a lint on Node adds a dependency and a lint config to keep
alive, against velocity ("no new gate"), for rules with no recorded hit.

**B — shape and size ratchets.** These stand. Each has its own mutant, which it must
catch:

| row | mutant | result |
| --- | --- | --- |
| `seed size` | `seedsize-pad`: a 240 KB table | caught |
| `ir debt` | `irdebt-miss`: one new `irBMiss` site | caught, after the baseline was lowered |
| `kind-ladder sets` | `ladder-newset`: a new three-member closed set | caught, sole |
| `dead-export budget` | `dead-export`: an unused export | caught, after `dead-exports.vl` stopped counting `.diff` files |
| `arch ratchets` | `arch-holefn`: a new `hole*` function | caught, sole |

Two of these rows had defects that their own mutants exposed:

* `ir debt` missed its mutant. Its baseline had not been lowered as the counts fell, so a
  one-site rise still passed.
* `dead-export budget` counted the mutant's own patch file as a reference to the export.

**C — never the sole catcher on this set of 57.** No row is removed. These rows caught
mutants, but always alongside another check: `self-compile pair` (5), `distilled corpus` (9),
`late demands` (3), `bench fuel` (4), `capability probes` (3), `plumb-shape cost` (2),
`inst generator` (2), `phase state`, `render-parse budget`, `row fit`. `fnval generator` (1)
caught its aimed mutant, `fnval-d18081` (the compiler half of #11127 reverted), alongside the
distilled corpus. `scaling shape` caught `quadfn`, as did `phase state` and `self-compile pair`; in the
first reading it was that mutant's sole catcher. `rep-fuzz` and `oracle adoptions` caught
none of these 57.

Three findings came from aiming mutants at the class-C rows:

* **`rep-fuzz` passed when it never ran** (#11226). The script discarded each fuzz run's
  status, so a run that exited 2 left an empty failure set. That set equalled the empty
  baseline and printed `exact`. The trigger could be no seed, a seed that cannot build the
  generator, or a dead batch runner.
* **The interner key.** Each `rep-key-*` mutant drops one field from `rtKeyOf`'s key.
  Dropping `rrVariant`, `rcVoid` or the record's field names is caught by the corpus oracle,
  among others. Dropping `rpPacked` survived every row, yet the field is not redundant: an
  `i8[] | null` beside a `u16[] | null`, each read through `?? []`, builds an invalid module.
  `tests/cases/arrays/sub-word-nullable-coalesce-widths.vl` now catches it. Writing it found
  D18119.
* **`gen_fnval.ts` had a coverage gap.** It never stored a function into a holder handed to
  another function. The handed-holder deliveries (`hpush`, `hset`, `hfield`, `hcall`) and the
  direct-set delivery (`hsetd`) now do. `fnval-mapset-any` stays green even so, for a reason
  the matrix cannot see past. Its map arm is reached only by a direct `.set` on a sibling
  parameter, and on that shape the clean compiler is wrong too (D18122). The mutant and the
  clean compiler agree because both build the same invalid module; `known/D18122.txt` tracks
  those cells.

Behaviour grading has a blind spot of its own. `revert-b38069286` (D17988's `lpRecvLast`) is
behaviour-equivalent but not codegen-equivalent:
* every output is unchanged on master;
* the arm still fires;
* removing it spills on D17988's two fixtures (+36 and +92 bytes);
* no other push case changes.

A mutant graded by behaviour cannot see an arm whose only effect is the code it emits. The
coordinator ruled to keep the arm, 2026-12-01.

### Third reading, 2026-12-07: the four rows no mutant had been aimed at

`run.sh --rows 'late demands|oracle adoptions|bench fuel|row fit'` ran those four gate rows (pristine
CPU-s per run: late demands 130–195, oracle adoptions 104–137, bench fuel 34–55, row fit 48–64)
against 47 mutants on three checkouts. 18 of the 47 did not run (a patch that no longer applied, or
a seed that did not build). Of the 29 that ran, the rows caught five, and no row was ever the sole
catcher:

| row | mutants it caught | every one also caught by |
| --- | --- | --- |
| `bench fuel` | `rep-key-names`, `i64rem`, `dce-off`, `i32shru` | the corpus oracle, `filed witnesses`, `vl tests`, and 10 to 49 more |
| `late demands` | `i64rem` | the corpus oracle, `filed witnesses`, `distilled corpus` and 46 more |
| `row fit` | `rep-key-names` | 14 other rows |
| `oracle adoptions` | none | n/a |

The mutants were broad wrong-code ones, so they say little about a row whose intent is narrow. The
aimed one is `adopt-undone-lost` (an undone adoption stops recording its verdict, so
`adoptions.txt` goes stale): `oracle adoptions` caught it, and so did the corpus oracle,
`distilled corpus`, `filed witnesses`, `node tests` and `scaling shape`. So for a verdict flip that
changes behaviour the row is redundant; for a flip that changes none it is the only check that reads
the fact, and no mutant yet separates the two. No row is deleted on this reading.

* **Stale mutants** are the finding that matters: 17 of the 55 patches applied to no tree, among
  them the class-B rows' own (`arch ratchets`, `dead-export budget`, `ir debt`, `seed size`), so
  their evidence had lapsed unseen. Eight were re-derived on the current tree. Five more were
  reformatted: a mutant that `vl fmt` would change is "caught" by `lint-self + fmt` alone, which
  inflated that row's count. Nine whose edited code is gone, `frstep`, `tildeint`,
  `stage-retry-off`, `fnval-d18081` and five old reverts, are deleted. `reverts.txt` is regenerated
  from the last day's fixes, 14 of them.
* **To delete a row** the rule stands: a mutant aimed at its intent, caught by a survivor. Next:
  `late demands` needs one that mints late keys with no behaviour change; `bench fuel` one that
  costs generated code with none.
* **The first fold from this reading: `oracle adoptions`.** The row compiled all 8,995 `@run` cases
  a second time to hold `adoptions.txt` and `fntys.txt` against the compiler, 130 CPU-s (70 s wall).
  The corpus oracle's shards already check every case under `--codegen`; they now run that batch
  with `$VL_CHECK_COST=1` and hold each case's facts against the committed files
  (`scripts/oracle/facts.ts`, adoptions both ways for a case that binds a literal, function types on
  the committed side). The row is now `oracle cases`, the interpreter against each case's pin: 39
  CPU-s (28 s wall); the shards cost the same within noise (441 against 447 CPU-s). Aimed mutant
  `adopt-report-flip` reports a kept adoption as undone and changes no compiled output: the old row
  caught it, the folded shards do (145 cases red), and only they. `adopt-undone-lost` is caught
  by the shards' own assertions (49 cases), as before. Not held any more: a function-type row the
  oracle asks for and `fntys.txt` lacks; the interpreter reads it as unknown.

### Fourth reading, 2026-12-15: the rows the CI tiers rest on

Master `25ebaa8d20`, five shards of the hand mutants and reverts, plus one mutant aimed at each
expensive candidate's own intent. 47 mutants graded, every one caught; 13 more did not grade (a
patch no longer applies, or the mutant seed cannot run a VL script). `bench fuel` was red on the
pristine run (a stale `value-call` baseline) and is left out of every catcher list.

| check | sole catches |
| --- | --- |
| corpus oracle (`tests/vl-oracle`) | 6: `adopt-report-flip`, `f64nearest`, `inlaynullerr`, `shleq`, `rep-key-void`, revert `212b3359a1` |
| `vl opt tests` | 4: `escinline`, `escrecord`, `opt-compwrite`, `opt-ident` |
| `vl tests` | 2: `emitanchor-cursor`, `whilecond` |
| `arch ratchets`, `kind-ladder sets` | 1 each: `arch-holefn`, `ladder-newset` |
| `late demands`, `distilled corpus` | each the sole catcher of its aimed mutant (a late key with no behaviour change; D18688's `typeof` sole-read class) |
| L2 tripwire (`self-compile pair` in the gate) | its aimed mutant (+1.40% fuel, constant factor) was caught elsewhere only by `plumb-shape cost`'s stale baseline |

Never a sole catcher, with an aimed mutant caught by a survivor: rep-fuzz (corpus oracle, filed
witnesses), the typed generator (corpus oracle; partial run), `plumb-shape cost` (scaling shape,
arch ratchets), the probes' live-sites half (`vl scripts tests`), engine parity (`node tests`,
`vl tests`). None is deleted (coordinator ruling, 2026-12-15): together they are about 2 to 3% of
a run, none is on the fast tier's path, and each holds an intent a rule names (CLAUDE.md's rep-fuzz
row, the fast tier's behavioural sample, plumb's D2335/D2336 rung facts, the probes as the
instrument, the owner's engine-parity set).

Because the corpus oracle was the strongest catcher and ran only on the full tier, it joins the
fast tier for a change to `compiler/` or `std/`, as two shards (ci.yml `checks-suites`).

A log the report cannot read as one string stops the report and names the file, rather than
grading its mutant SURVIVED.

### Per-compile state on a shared instance

The LSP, the playground and the case suite compile many programs on one instance, so compiler
state one program leaves is a clause-1 defect for the next. The shared-instance differential
(`tests/vl-instruments/shared_instance_diff.test.vl`, the whole corpus on the sweep) catches it by behaviour.
Two ratchets in `tests/vl-scripts/checker_state_ratchet.test.vl` catch it by shape:

* **checker state:** a `compiler/check_*.vl` global that no function on the per-compile reset
  surface resets is named in `scripts/checker-state-baseline.txt`, or opted out in
  `scripts/checker-state-optout.txt` with one of three reasons (D18108).
* **keyed state:** a written table keyed by node or type index (`Map<i32, …>`, `{[i32]: …}`), in
  any `compiler/*.vl`, must be cleared by that surface. A reassignment off it, whether at a pass
  start or behind a check such as an arena-length test, is no reset, and "content-keyed cache"
  is no opt-out for it. `scripts/keyed-state-baseline.txt` holds the tables that predate the rule
  (D18242; coordinator ruling, 2026-12-01).

Both baselines only fall. There is no burn-down lane: a change that touches a listed table
clears it in passing (coordinator ruling, 2026-12-01).

## 3 · Measuring cost

* **CPU seconds, not wall.** A test's wall under `--parallel` is the schedule
  (test-timing-2026-09.md §1). `gate.sh` prints each row's own CPU beside its WALL.
* **One pass is not a reading** (ibid. §2). Quote a minimum of several runs, and name the
  load each number was taken at.
* **Measure `vl` spawns with `RUST_BACKTRACE=0`**, as `scripts/vl-test.sh` does: set to 1, every
  erroring spawn captures a backtrace, and a port of a spawn-heavy suite reads about 2× too high.

## 4 · Plain waste comes before redundancy

Some cost needs no matrix: a suite run twice, a seed built twice, serial steps that could run
on separate runners, a stale shard table. Fix these first, because they cost no coverage.

* #5252 re-derived the native shard weights from CI logs. A 26 s test was weighed at 2 on
  the critical path. The slowest native suite step went from 42–45 s to 26 s.
* #5253 put `checks-suites`' editor and oracle steps on two runners: one 54 s job became
  25 s and 34 s.

## 5 · The budget

* **`gate.sh`: about 1,100 CPU-s on the 4-core queue box, budgeted in CPU, not wall** (CLAUDE.md,
  "Gates"; it was ~90 s wall on the owner's 24-thread box). Measured
  2026-10-12 at 173 s; 2026-10-31 on a 4-core container, 4 m 58 s wall and ~970 CPU-s, with
  `ci-native` 328, `filed witnesses` 205 and `distilled corpus` 96 CPU-s at the top.
* **CI: the critical path behind `seed`.** After #5253 that is about 78 s, on the native
  shard that holds the GC headroom test.
* **A `vl test` root splits past its line (coordinator ruling, 2026-12-04).** The `tests/vl` 81 and
  `tests/vl-opt` 70 CPU-s lines are split triggers, not caps: past one (or a standalone wall past
  ~60 s on the 4-core box) the root splits by subject into another root and `checks` step, in a PR
  of its own. The `tests/vl` line is 81 (coordinator ruling, 2026-12-16): its 55 was read on local
  runs that compiled the seed cold, which CI never pays, and #13255 measures CI's cost.
* **The repo's own scripts and ratchets are `tests/vl-scripts` (coordinator ruled, 2026-12-04).**
  `tests/vl` passed its 55 CPU-s line on a quiet reading, so it split by subject: the suites of
  `scripts/` tools and ratchets (the Python ports, the lint and phase-state ratchets, the queue,
  land-check and seed tooling, `vl build`/`check` argument parsing) are a root, a `checks` step
  and a `gate.sh` row of their own; language, std and compiler behaviour stay in `tests/vl`.
* **The instruments' suites are a root of their own (coordinator ruled, 2026-12-04).**
  `tests/vl-instruments` holds the suites that re-run an instrument over the tree
  (`check_filed_witnesses`, `emitter_state_audit`), a `checks` step and a `gate.sh` row of its
  own, split at the 70 CPU-s / ~60 s wall line. The emitter-state suite keeps its must-red
  controls only: `--check` holding on the tree is CI's own `checks` step, and a frame root
  declared nowhere exits the audit 2, so the suite holds just the floor of two roots.
* **The seed group runs on its surface (coordinator ruled, 2026-12-04).** `tests/vl-seed` holds the
  seed-cache and recovery files. It runs per PR only when `scripts/seed-surface.sh` finds a change
  to what they execute or read (the host, the seed scripts and what they source, `hostAbi()`'s
  two entries, the suite, its harness and std, the workflow), under the `sweep` label, and
  nightly on master, red on failure; a PR off that surface cannot change their outcome.
  `vl_seed_recovery` (123 CPU-s, two self-compiles) is trimmed on the way: both bad seeds are
  checked for the remedy line and the restore runs once, from the corrupt seed.
  `seed_sidecar_dir` and `seed_compile_lock` join it as `tests/vl-seed/seed_cache.test.vl`: the
  four concurrent cold runs are the test's own `bash -c '… & … & wait'`, each child's output in
  files of its own inside the scratch dir, and every directory either test makes is in that
  scratch dir (coordinator ruled).

A gate that pushes either past budget is what needs rethinking, not the budget.

### What sets `gate.sh`'s wall, 2026-10-31

Each heavy row was measured alone on a quiet 4-core box with a cold cache. The heavy rows cap
their own parallelism at 4, so these approximate their floors on the 24-thread box:

| phase or row | alone | what bounds it |
| --- | ---: | --- |
| the seed build, before any row | 45–75 s | one self-compile (~27 s), the sidecar warm (~14 s) and the seed's JIT, all serial |
| `ci-native` | 84 s (276 CPU-s) | measured on the Deno suite; now `vl test` over `tests/vl-align` |
| `filed witnesses` | 65 s (hints kept, outcomes cold) | two chunks: a trap row compiled twice, and five `@@repeat` rows side by side |
| `self-compile pair` | 60 s | two self-compiles in series |
| `scaling shape` | 37 s | |
| `distilled corpus` | 16.5 s | |

The wall is the build plus the slowest row, about 130–160 s here. The owner's box measured 173 s.

* **`filed witnesses`, done.** It did not scale with `JOBS` (87, 86 and 90 s at 4, 8 and 16)
  and kept the box at load ~2. Three changes:
  * a row the codegen batch already failed, or one graded alone by its hint, is no longer
    checked a second time;
  * rows go to chunks round-robin;
  * the known-slow rows are dealt into the first chunks `xargs` starts.

  The result is 65 → 45 s, with verdicts identical over both inventories (4,083 of 4,083) and
  details identical apart from the temp-directory path.
* **B, done.** The gate's build phase is now the self-compile pair, built from the seed on
  disk. When `stage4` equals `names`' plain bytes, `stage4` ships as the seed and the
  `self-compile pair` row grades that pair (`SELF_COMPILE_PAIR`) rather than building its own.
  That is two self-compiles in series where there were three. Anything else falls back to
  `refresh-compiler.sh`. On the 4-core box at `GATE_MAX_PAR=3` the row went from 114.9 s to
  30–33 s and the gate from 279 s to 236 s; `ci-native` still sets the wall.

### Gate-only rows moved into CI, 2026-11-01

Merges are direct squashes, so a row that runs only in `gate.sh` checks nothing before a merge.
Four regressions landed that way on 2026-10-31.

| row | where it runs now | what it catches that nothing else in CI does |
| --- | --- | --- |
| `rep-fuzz`, `splice scan` | `checks` (#5446) | rep-composition failures outside the baseline; spliced inventory rows |
| the L2 fuel and heap tripwire (`self-compile-time.sh`, part of `self-compile pair`) | `ci-cost` shard 2, heavy runs (#5528) | a pass that scales with the program, which shows up only one bootstrap step late (D1090's quadratic collect pass); the seed job's fixpoint proves the bytes, not the cost |

The tripwire's baseline was re-written at efc86b3b4 to 58,086,244,007 fuel, after the day's claw-backs:
#5510, #5518 and #5520. It trips at 1.5×, 87.13 G. Before that, the baseline was 61.83 G, and the
one before that was 101.98 G from 2026-10-18, which tripped only past 2.4× of the real cost.

Three local-only rows stay local:

* **The survey rows of `self-compile pair`.** They are informational. `gate.sh` also builds its seed
  from the pair.
* **`plumb-shape cost` under binaryen.** CI grades its fuel and RSS. The binaryen half adds two rung
  facts (D2335, D2336) and CPU rows that read "not graded" on CI runners. No mutant has been aimed
  at those facts.

A new check is held to §1 from the day it lands: say which breakage it catches that nothing else does.

## 6 · Matrix templates

Every capability-matrix template (`scripts/capability-probes/matrix/*.matrix.vl`) is graded in CI:
all of them nightly on master and on a `workflow_dispatch` of the sweep, and on a pull request the
ones it touches plus a rotating eighth. A template is written once to grade one capability across
every delivery position, so a template no gate runs catches nothing. The map and set cells in
D18260–D18262 were clause-1 cells of templates that no gate ran.

Coordinator ruling, 2026-12-02, owner-approved, reversing the ruling of 2026-12-01 that graded every
template on every swept PR: GitHub job concurrency, not runner CPU, is the scarce resource. The eight
shards were about 36 of a compiler PR's 126 runner-minutes, and PRs queued behind each other. A
cell a PR breaks outside its touched templates and its eighth reds the next nightly run instead,
which names the PR by its merge range.

**Design.**
* `matrix` in `sweep.yml` runs `scripts/capability-matrix-shard.vl` on the head seed. Templates are
  split into eight shards by a stable hash of their path, and each shard grades four at a time. No
  shard runs on the shared 4-core box.
* **Nightly** (`schedule`) **and on a dispatch:** all eight shards on master's head, and nothing
  else of the sweep.
* **Hourly on master** (`master-gates.yml`; coordinator ruling, 2026-12-05): all eight shards,
  two a job, and the registration census on the then-current master sha, on a fixed schedule with
  no push trigger, never cancelled, so two PRs green apart that meet red on master show within
  about an hour and a run length. A run whose changes since the last green one are docs only
  (inventory rows excepted) grades nothing. `ci-bisect.yml` bisects a red run as it does a red CI
  push (`master-gates/bisect`).
* **The nightly backstop:** GitHub created no `schedule` run of the sweep after its cron landed,
  and fired the other nightly crons 9 to 20 hours late or not at all. The first master-gates
  scheduled run of each UTC day that finds no nightly sweep started since 00:00 UTC dispatches one
  (`nightly: true`, titled `Sweep nightly`); the cron stays as a second trigger.
* **On a pull request:** one shard, `(UTC day of year mod 8) + 1`, with `--also` naming every
  template whose `.matrix.vl` or holdout directory the PR changes. A PR that changes the grader
  (`capability-matrix.vl`, `capability-matrix-shard.vl`, `lib/probe-grade.vl`) runs all eight.
* A full grade costs about 2.6 CPU-s a template. With 1,833 templates that is about 4,750 CPU-s,
  about 600 CPU-s a shard.
* `matrix-gate` passes only when every shard `plan` named reported a summary, graded every template
  it was assigned, and did not fail. With all eight, their template counts must sum to the head's
  template count. It feeds `sweep-gate`.

**The holdouts.** A red cell is a graded cell that is neither RUNS nor OWED. Every red cell must be
held in `scripts/capability-probes/matrix-holdouts/<template>/<position>.<face>`, one file per cell,
holding its verdict. Once that directory exists, a shard fails on any of these:
* a red cell it does not hold;
* a held cell that is no longer red: delete its file, so the list only shrinks;
* a holdout whose template or cell is gone;
* a template that did not grade;
* a clause-1 holdout (SILENT, TRAP, WRONG, COMPILER FAULT or COMPILER TRAP) whose file names no filed
  row on a `row: D<id>` line.

A clause-1 cell is held, so the sweep stays green for other lanes, but it is held as an owned row:
file the rows before its holdouts commit, one row per mechanism, found by ablation, not one per
cell (coordinator ruling, 2026-12-01). A refusal the design owes is not a holdout: it takes an
`// owed:` mark in its template, and only when the refusal names a contract (check-reject audit).

Before the directory exists, a shard reports and passes. Every shard uploads its red cells as
`matrix-holdouts-<shard>`, so a nightly or dispatched run's artifacts reseed the directory as they
are. No one seeds them on the shared box, where a full grade costs about 80 CPU-min alone.
