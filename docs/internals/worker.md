# Worker procedure

A worker owns one chapter: one work order, on the files and functions its brief names, delivered as 1 to 3 PRs. Read [`AGENTS.md`](../../AGENTS.md) once for the repository rules, then this page, then the brief. The integrator's side is [`integrator.md`](integrator.md).

## Chapter lifecycle

1. **One chapter per session.** 2 to 3 PRs on frontier models, 1 to 2 on lighter ones. The session ends when the chapter's PRs are `READY` or merged.
2. **Bounded context.** Stop at the chapter's end, or when the session nears its budget (about 120k to 150k tokens on frontier models, 80k to 100k on lighter ones), and write the handoff card. A fresh session reading a card works better than a long one compacting its history.
3. **Keep noisy output out of context.**
   - Send any command that prints more than about 40 lines (gates, corpus runs, large `git diff` or `git log`) to a file under `$TMPDIR`, then read its exit code and the lines that matter.
   - Where the platform has subagents (Claude Code's `Explore`, for example), give broad read-only searches to one that returns at most 20 lines of `path:function` pointers.
4. **Handoff card.** At the end of the session, put this block (at most 30 lines) in the last PR's description and in the final message:
   ```markdown
   ### Chapter handoff — <work order>
   - **Base / head**: <base sha> -> <head sha or PR #>
   - **Owned paths**: <exact paths, with function names in a shared file>
   - **Ready or merged**: <PRs, +A/-D lines and files>
   - **Health caps**: <summary of `vl run scripts/check-health-caps.vl`>
   - **Key symbols and invariants**: <up to 5 `file:function` facts the next session needs>
   - **Next step**: <what to delete or change next, and the exact verification command>
   - **Owner questions**: <none, or one plain-English question>
   ```

## Setup

Fresh clones fetch shallow history only. Deno is not used. On Claude Code the cloud environment's setup script runs this block before the session starts, so a worker there checks only that `vl` answers `42`.

From a fresh main clone (Node 22+, npm, Git, `curl`, `jq`; Rust at the `rust-version` in `scripts/vl-host/Cargo.toml`, used only when the published host is stale):

```sh
git fetch origin master
[ -d node_modules ] || npm ci
scripts/fetch-host.sh
scripts/fetch-seed.sh
export PATH="$PWD/scripts/vl-host/target/release:$PWD/node_modules/.bin:$PATH"
scripts/refresh-compiler.sh --quick
git config merge.vlcells.driver 'scripts/vl-host/target/release/vl run scripts/merge-cells.vl -- %O %A %B %P'
vl run -e 'print(6 * 7)' --compiler build/vl-compiler.wasm   # expect 42
```

In a secondary `git worktree` that shares a warm main checkout:

```sh
scripts/agent-setup.sh
export PATH="$PWD/scripts/vl-host/target/release:$PWD/node_modules/.bin:$PATH"
export VL_STD="$PWD/std"
```

After **every** edit to `compiler/*.vl`, run `scripts/refresh-compiler.sh --quick` before any test or witness check, so `build/vl-compiler.wasm` is current.

## Ownership and the Deletion Gate

- **Edit only what the brief names.** In a file shared with another chapter, that is the functions listed as yours, plus the import, dispatch and type lines they need. If the fix needs anything else, stop and ask the integrator to assign it or sequence the edit.
- **Second to merge**: when a chapter that shares a file with yours lands first, merge master, rebuild, and rerun your checks before `READY`.
- **Owner-locked surfaces** (`AGENTS.md`) stay untouched unless the brief carries the owner's approval.
- **Check the caps early**: `vl run scripts/check-health-caps.vl`. It reports compiler lines, which have no cap; code that supersedes other code still deletes it.
- **Repairs stay small**: ideally a repair adds few lines, in the compiler and in tests. Look for the cause that several faults share before adding code for one.
- **Testing a repair**: one random-program check for the rule, and one or two readable examples in `tests/cases/`. Extend the rule's generator if it has one, so that it makes programs like the one that failed; the programs for the first review come from it too. A later fault of the same rule widens that check and gets no pile of cases of its own.
- **No vacuous tests or silent-to-loud dodges**: every new `@run` test asserts `@log` or `@trap`, and turning a miscompile into *"not yet supported by codegen"* does not close a bug.

## Performance measurements

- **Routine PRs**: deterministic counters (`VL_FUEL=1`, guest allocation counts, `tests/vl-scaling/scaling_shape.test.vl`). Wall-clock times from different cloud VMs are not compared.
- **Performance PRs**: compare `master`'s seed and the candidate's in **one idle session** with 5 to 7 interleaved rounds ([`profiling-the-compiler.md`](profiling-the-compiler.md)).

## Verification and READY

1. **In the edit loop**, after each commit:
   ```sh
   vl run scripts/bookkeeping-preflight.vl
   ```
   It runs `scripts/lint-self.sh`, `scripts/check-health-caps.vl`, `scripts/tool-index.vl -- --check` (each tool under `scripts/` has a purpose, a `Kind:` and a caller), `scripts/arch-ratchets-check.vl`, the dead-export budget, `std` freshness, new-case lints, and the fast `// Preflight: yes` suites in about 2.5 minutes.
2. **Second-pass reviewers**, before the PR is final (`AGENTS.md`, "Mandatory second-pass reviews"). On Claude Code each is a subagent of the same name; elsewhere, run its `.claude/agents/<name>.md` file as the prompt of a fresh session with the diff. Before the first review of a change to compiler behavior, generate at least 2,000 fresh programs aimed at the change and compare their output, refusals and traps with current master's. The corpus alone misses regressions. Work out each program's expected output from the program itself, because a comparison misses a wrong answer both compilers give.
   - New compiler producer, mechanism, or arm, or a `docs/architecture/proposals/` edit: `architecture-reviewer`. `PER-ROW` means redesign.
   - `docs/spec/` semantics: `spec-reviewer`. `UNSOUND` blocks.
   - `std/*.vl` exports: `std-api-reviewer`. `INCONSISTENT` blocks.

   Put each grade in the PR body in the reviewer's exact words, with the commit it read. After a failing grade, have the reviewer read the new form. After a passing one, list what you changed since, and the integrator decides who reads it.
3. **Once, on the head to submit**:
   ```sh
   vl run scripts/ready-check.vl
   ```
   When touching checker or codegen soundness, also run `node scripts/oracle/oracle.ts cases`.
4. **Submit**:
   - The PR body is at most 25 lines: summary, `Spec:`, `Architecture:`, net `+A/-D` lines and files, required verdicts, and one proof line. A split or move says so and is not called a deletion.
   - `READY` means that the fast tier is green on the head and, for a change to `compiler/` or `std/`, that the corpus oracle (`tests/vl-oracle`), `scripts/other-builds.vl`, the linked tests (`tests/vl/core`) and `scripts/refresh-compiler.sh --prove-fixpoint` passed locally. Send `READY #<pr> <sha>` to the integrator, who runs CI's full tier once for a batch of PRs.
   - Only a PR that lands alone takes the `full` label: once, on the head to submit, after its reviews pass. It starts the full tier, about an hour of machine time. A push runs the fast tier only, so a later head needs `full` taken off and put on again. Then `vl run scripts/land-check.vl -- <pr>` prints `LAND-OK <sha>`.
   - Push nothing to the branch after `READY` unless the integrator asks.
