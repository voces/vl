# Proof latency: why a compiler change takes 1.5 to 2.5 hours to land

A measured reading of where the time goes between the start of a compiler change's proof and its
merge. It ends with a ranked plan. The targets are a local pre-READY check of 10 minutes or less on
4 cores, and PR CI of 10 minutes or less. The readings are dated 2026-12-09. The rules they inform
are `testing-strategy.md` (what earns a gate place) and `lane-brief.md` (what a lane runs). This
page changes neither of them; the plan's items are proposals for the coordinator.

## 1 · Method

* **Local:** a clean master checkout at `98113001c0`, on a 4-core, 15 GB container, with
  `JOBS=6 DENO_JOBS=4`. The base is `HEAD~1`, built in a worktree, so the vs-base arms pay a real
  second seed build. Each step was timed with `/usr/bin/time` (wall time, plus user and sys CPU).
  `gate.sh --fast` is read from its own table. Every step exited 0.
* **CI:** job and step timings, from `actions/runs/<id>/jobs`, of the 20 most recent green `CI`
  runs on pull requests. 13 of them were full runs; 7 were docs-only runs of about 1 minute. The
  outcome counts cover all 400 `CI` pull-request runs from 2026-12-08 01:31 to 2026-12-09 18:19.
  The seed ladder's rungs are read from the `seed` job logs.
* **Per change:** PRs #12542 to #12561 (13 of them touch `compiler/*.vl`): commits, CI runs and
  their failed jobs, and the PR bodies. Also the #11060 lane handoffs since 2026-12-08. Local
  proof counts are read from prose, so they are lower bounds.

## 2 · What one proof costs locally

| step | wall s | CPU s | cores used | CI job that already runs it |
|---|---:|---:|---:|---|
| (a) `refresh-compiler.sh`, head seed | 108 | 200 | 1.9 | `seed` |
| (a') base seed build (`HEAD~1` worktree) | 97 | 179 | 1.8 | none needed (see §4) |
| corpus oracle, head (`cases_wasm_*`, 10,640 cases) | 139 | 431 | 3.1 | `checks-suites` |
| corpus oracle, base | 106 | 346 | 3.3 | none; the cases are pinned |
| `regress.vl --json`, head (17,572 cells, cold module cache) | 74 | 204 | 2.8 | `ci-distilled` |
| `regress.vl --json`, base | 58 | 144 | 2.5 | none; `baseline.d` is master's grade (`--verify-fresh`) |
| `regress.vl`, head again (warm cache) | 31 | 113 | 3.7 | (shows what the cache buys) |
| `check-filed-witnesses --strict`, head | 99 | 233 | 2.3 | `ci-witnesses` (2 shards) |
| `check-filed-witnesses --strict`, base | 63 | 200 | 3.2 | none; rows are graded as filed |
| `arch-ratchets-check.sh` | 21 | 18 | 0.9 | `checks` (step "Architecture ratchets") |
| native-align suite | 56 | 123 | 2.2 | `ci-native` |
| `self-compile-time.sh` (fuel, peak, allocations) | 74 | 127 | 1.7 | `ci-cost (2)` (vs base master) |
| `gate.sh --fast` | 706 | 2,187 | 3.1 | `ci`, `checks`, `checks-suites`, `vl-seed`, `ci-release-shape` |
| **one proof, (a) + (b)** | **1,601 (26.7 min)** | **4,392** | 2.7 | |

The tree was its own base, so the fuel and arch-ratchet readings here are their cheapest form. A
real change adds the base's L2 when that is not cached (`ci-cost (2)` reaches 368 s in that case).

Inside `gate.sh --fast` (wall s / CPU s): `deno task test` 459/536, `oracle cases` 207/184, `vl
tests` 197/214, `node meta tests` 172/64, `node tests` 160/209, `vl scripts tests` 135/163, `vl
opt tests` 133/162, `late demands` 116/194, `lint-self + fmt` 99/83, `row fit` 95/57, and 13
small rows. **`deno task test` runs the corpus oracle again** (`GATE_V8_CORPUS` defaults to 1).
The proof's own oracle step ran it a minute earlier, and the row cache misses on any change that
moves the seed. That is about 430 of the row's 536 CPU-s.

## 3 · What PR CI costs

Medians over the 13 full green runs, in seconds from run creation:

| job | starts | ends | longest steps (median s) |
|---|---:|---:|---|
| `seed` | 2 | 204 | refresh and fixpoint ladder 183 (max 324) |
| `checks` | 233 | **932** | oracle cases 165, late demands 104, vl-scripts 90, vl 61, vl-opt 61, vl-instruments 45, warm sidecars 25, typed generator 19, arch ratchets 18 |
| `ci-engine` | 219 | 502 | engine parity 248 |
| `checks-suites` | 231 | 474 | corpus oracle 200 |
| `ci-cost (2)` | 243 | 420 (max 814) | self-compile fuel 110 (max 368) |
| `ci-distilled` | 219 | 309 | |
| `ci-witnesses (1)` | 234 | 324 | |

The run's wall time is 15.5 min median, from 12.6 to 20.3 min. The critical path is `seed`, then
`checks`, and `checks` runs about 11 minutes of steps **one after another** on a 4-core runner.
Every other job ends by about minute 8.5 (minute 13.5 at worst, when the base's fuel is not cached).
The runner minutes summed over all jobs are about 36 per run.

**The seed ladder on a compiler change.** The ladder climbs 2 or 3 rungs. A rung is about 60–80 s
when the optimized seed compiles, and 87–115 s when an unoptimized rung compiles. Then wasm-opt
takes 15–20 s, and the optimized seed's back-compile to the fixpoint takes 53–69 s. The whole job
is 5–6 min, against 3.4 min when the seed is the fixpoint.

**Outcomes:** of 400 pull-request CI runs, 96 were green, 150 red and 153 cancelled (a newer push
superseded the run). Today's 13 compiler PRs merged on 0 green runs out of 31. All of them targeted
`claude/integ-subst`, which is red on every run, so each merged by listing its reds against the
base's reds.

## 4 · Which local steps CI already proves

Every step in (b) has a CI job that runs it on the PR's head (the table's last column). What CI
does **not** do is grade the head against the base:

* **Corpus oracle:** each case carries its own pins, so on a green base, head-vs-pins is
  head-vs-base. CI needs no base arm.
* **regress.vl:** `baseline.d` is master's grade, kept exact by `--verify-fresh` on master, so CI's
  diff against the baseline is the diff against the base. Its non-loss movements are already
  printed; CI could also publish them as a job summary, at no extra cost.
* **Witnesses:** rows are graded as filed. On a green base this equals the diff against the base.
* **Fuel, peak and allocations:** CI already grades them against the base master (`ci-cost (2)`).
  The base's L2 is cached per master commit.
* **Arch ratchets:** CI measures them against the merge-base (`checks`).

So **on a green base, the local vs-base arms detect nothing that CI does not**. They exist because
the base was red (`integ-subst`), so the only way to name a change's own reds was to diff against
the base. CI could do that diff itself: grade the base once per base commit, cache the grade
(`ci-distilled` already caches modules, and `ci-witnesses` caches outcomes), and diff the head
against it. That holds for the oracle, regress and the witnesses alike.

## 5 · Where the time goes inside the two biggest steps

**The corpus oracle** (431 CPU-s). On all 10,397 top-level cases, timed alone, one
`vl check --batch --codegen` took 123 CPU-s (about 12 ms of guest compile per case, on one
thread). The inlay batch (`VL_INLAY_PROBE=1 vl check --batch`) took 46 CPU-s, and it **re-checks
the same accepted cases**. So compiling is about 40% of the oracle, and about 60% is Deno and V8:
worker startup, instantiating each module in V8, and the test harness. Each shard runs its batches
one after another before its first test runs, which gives a serial head of about 40 s per shard.

**`gate.sh --fast`** (2,187 CPU-s). The step is CPU-bound: 3.1 of the 4 cores are busy. No single
row dominates once the duplicate oracle is gone. Its rows are the `checks` job's steps plus the
node and deno suites.

**Are programs compiled more than once?** The oracle and `regress.vl` compile disjoint program
sets: 10,397 cases against 17,572 cells, with no shared file. So merging them saves nothing. But
each `@run` case in `tests/cases` is compiled about 4 to 5 times per CI run, by these graders:

1. the oracle's codegen batch;
2. the oracle's inlay batch;
3. `selfhost_native_align` (`ci-native`);
4. `oracle cases` (`vl run --batch`);
5. engine parity (`ci-engine`).

Caching cannot remove these compiles across a compiler change. The whole-compile cache
(`compile_cache.rs`) keys every action on the seed's SHA-256, so a new seed misses everything, and
it is off under `$CI`. The Cranelift module cache that `regress.vl` uses is keyed on the emitted
bytes. It saves module compilation only (74 s cold, 31 s warm), and every cell is still compiled by
the guest.

**`regress.vl`'s size.** The corpus holds 1,477 derived cells and 16,095 curated `named/` cells:
the curated set is 11 times the derived set it was distilled to replace. Even so, regress costs
only 1.2 min cold. Incremental regress (skipping cells the diff cannot reach) could save at most
about 1 minute per proof.

## 6 · What one change pays, end to end

Each count is from the #12542 to #12561 fleet; the minutes are from §2 and §3.

| part | how often per change | minutes | class |
|---|---|---:|---|
| (a) + (b) one local proof | 1 | 27 | PROCESS 25 (duplicated by CI or a base arm); PERF 2 (the head seed build) |
| (c) a regression found, fixed, proved again | ≥2 proof sets in 5 of 12 PRs: about 0.5 per change | 13 | CAPABILITY (the fix hit a neighbour); the re-proof itself is PROCESS |
| (d) `gate.sh --fast` after merging the base | 1 | 12 | PROCESS (CI gates the merged tree) |
| (e) CI on the PR | 1 round | 16 | PERF: 11 min of serial steps in `checks`, plus a 3.4 to 6 min seed |
| (f) a CI round lost to bookkeeping | caused by the PR's own change in 8 of 12 PRs | 11 (0.67 × 16) | PROCESS |
| (g) the integration owner's re-measure | 1 per integration | up to 27 | PROCESS |
| **total** | | **about 106** | PROCESS about 75, PERF about 18, CAPABILITY about 13 |

That matches the 1.5 to 2.5 hours observed. The lane's editing and review time comes on top of it
(median 11.5 commits per PR, and 1 to 5 review rounds). The bookkeeping reds that cost a round were:

* lint-self or fmt;
* a ratchet-ledger delta;
* the dead-export budget;
* a repo-meta citation;
* a row grade;
* undeclared warnings in a new case;
* the emitter-state invariant.

Each of these checks is cheap, and none of them needs the head seed's corpus.

## 7 · Plan, ranked by minutes saved per change

None of these items deletes a check. Each one moves where a check runs, or stops the same check
from running twice on the same input. So the rule of `testing-strategy.md` §1 holds by
construction: every breakage is caught by the same surviving check as before. The kill matrix is
needed only where an item says so.

1. **CI is the single proof; the local pre-READY becomes a preflight of 10 minutes or less**
   (PROCESS, saves about 40 min). The preflight runs:
   * `refresh-compiler.sh` (1.8 min);
   * the corpus oracle (2.3 min), the grader that most often caught neighbour losses (the JOIN
     and FNREP handoffs);
   * `regress.vl` against the committed baseline (1.2 min);
   * witnesses (1.7 min);
   * the bookkeeping rows of item 3 (2 min).

   That is about 9 minutes on 4 cores. It drops these local steps:
   * the base arms (5.4 min);
   * the head runs that CI repeats (native-align, fuel and arch ratchets, 2.5 min);
   * `gate.sh --fast` as a pre-READY step (11.8 min), and its re-run after a mechanical base
     merge, (d) (12 min).

   A re-proof after a fix costs the 9-minute preflight, not 27 minutes. Needs:
   * a coordinator ruling that changes `lane-brief.md`'s "Before READY" and `ready-check.sh`;
   * a green base: integration branches are kept green, or CI does item 6.
2. **The integration owner trusts CI on the integration PR** (PROCESS, saves up to 27 min per
   integration). Re-measure only a reading the owner disputes, as `CLAUDE.md` already says for
   reviewers ("each proof runs once").
3. **A bookkeeping preflight, and a ledger line printed in full** (PROCESS, saves about 11 min:
   one lost CI round in two of three PRs). `arch-ratchets.vl` already says "ROSE from N: name it
   in ...". It should print the whole tab-separated line: the row and the exact `+delta` filled
   in, and the plan step, `+A/-D` and mechanism left as placeholders. The preflight is the rows
   that cost rounds today, none of which needs the corpus:
   * lint-self and fmt;
   * arch ratchets;
   * dead-export;
   * repo-meta;
   * the inventory-rows test;
   * the emitter-state audit.

   It takes about 2 minutes, and runs again after every reviewer-fix commit.
4. **Split the `checks` job into three parallel jobs** (PERF in the harness: the CI critical path
   drops from 15.5 to about 9.5 min, saving about 6 min per round, or about 10 min per change):
   * vl, vl-scripts, vl-opt and vl-instruments suites (257 s);
   * oracle cases, typed generator, rep-fuzz and probes (207 s);
   * late demands, arch ratchets, self-lint and the small rows (about 150 s).

   Each job pays about 90 s of restore and sidecar warm-up. No step changes.
5. **Take the seed's back-compile off the critical path, and climb the ladder with optimized
   rungs** (PERF, saves 1 to 2 min per compiler-change CI round).
   * The back-compile proves that `compile(optimized, src) == fixpoint`. It can run in a parallel
     job, which reds the run if it fails.
   * Each rung can run `wasm-opt` before compiling: about 60 s against 90–115 s per rung.
   * The back-compile proves optimization preserves output, so the rungs' bytes are unchanged.
6. **CI computes the vs-base diff when the base branch is not master** (PROCESS, enables item 1
   on stacked and integration branches). CI grades the base's oracle, regress and witnesses once
   per base commit, caches the grade under the base sha, and reports the head's new reds against
   it. This replaces the hand-listing of reds against base reds. It costs a cached base grade per
   base commit, not one per PR.
7. **Fetch the base seed instead of building it**, wherever a local base arm stays (saves 1.6
   min). The `seed` job uploads `proven-<key>` for master, so a lane can fetch it by key.
8. **Fold the oracle's inlay batch into its codegen batch** (PERF, saves about 46 CPU-s per
   oracle run, about 11%). It needs a host change so that one `--codegen` check also prints the
   inlay record. The checks are the same, run once instead of twice.
9. **One compile per program per seed, shared by every grader of `tests/cases`** (PERF, CPU only:
   about 3 to 4 of the 5 compiles per `@run` case). These graders run in parallel jobs, so the CI
   wall time saved is small. Worth it only after items 4 and 5.

**Evaluated and not recommended:**

* **Merging the oracle and regress into one compile per program:** the two compile disjoint
  program sets (§5).
* **Incremental regress:** it saves at most about 1 min, and it needs a reachability analysis it
  could get wrong.
* **A seed-build cache keyed on `compiler/` content:** CI already has one (`ci-proven-seed.sh`,
  "Reuse a seed a pull request proved"). On a compiler change every edit is new content, so it
  cannot hit.
* **An affected-cell preflight from `alloc-grid.vl` or the typed generator:** `regress.vl` is
  already that preflight, at 1.2 min against the grid's 2 min. The typed generator (0.6 min) is
  worth adding to the preflight only for a change in its mechanism.

**After the plan:**

| part | today (min) | after (min) |
|---|---:|---:|
| local proof | 27 | 9 |
| re-proof after a regression | 13 | 4.5 |
| gate after merging the base | 12 | 0 |
| CI round | 16 | 9.5 |
| bookkeeping CI round | 11 | about 2 (local preflight) |
| integration re-measure | 27 | 0 |
| **total** | **about 106** | **about 25** |
