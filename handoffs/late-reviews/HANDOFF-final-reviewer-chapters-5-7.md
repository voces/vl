# Handoff: final reviewer of the new core's PRs (chapters 5 to 7, and what other threads send)
Written 2026-12-27 by the reviewer on Opus 5.6. Everything here lives in the project folder; the builds in the old machine's /tmp are gone.

## The job
Read a PR's final version, above all what changed after its last review, and try to break it with programs that today's compiler or master's new core gets right.
Tell the integrator and the author "OK to merge at <commit>", or the faults with a program for each. The reviewer never merges and never pushes to another's branch.
What blocks a merge is in briefs/CORE-RULES.md: a wrong answer, or something right on master that becomes wrong or refused.
"Not built yet" by name is fine. An internal error of the core that is still off by default is reported and does not block by itself.

## How I test a PR
1. Fetch `pull/N/head`. Read only the PR's own commits when it stands on a batch branch.
2. Build the PR's compiler and the base's with the new core: `vl build compiler/entry_tooling.vl --compiler build/vl-compiler.wasm -o X.wasm`,
   8 to 12 minutes each, at most two at once in 16 GB. The seed in `build/` must be recent (a batch compiler), or the build runs out of memory.
   Start it before reading the diff, with `setsid nohup`.
3. Run with `VL_CORE=new VL_STD=<that tree>/std vl run F --compiler X.wasm`. Run the first program alone, so that the compiled compiler is cached.
4. Three kinds of program, in this order of what they found:
   - hand programs aimed at each changed function, with the container, the null and the union kind varied;
   - random programs with a JavaScript twin that says the right answer;
   - series of edits over two to four modules, where each kept build must equal a fresh one in output, bytes and messages.
5. Always run the base too. Most "the new core refuses this" is old; a fault of the PR is what the base gets right.
6. `VL_CHECK_COST=1 vl build compiler/entry_tooling.vl` must say `passes 1`. CI's `ci-cost (2)` allows 1% more fuel.

## Tools (in tools/late-reviews/, one folder per PR)
- 14149/fourth/lane.sh and 14163/lane-j.sh: run series of edits, comparing output and bytes, or messages with hints.
- 14211/gen.py with one.sh, 14170/fn.py: random programs with JavaScript twins. 14232/gen.py: stores whose functions fill empty lists.
- 14186/ser.py, 14163/ser4.py, 14227/ser.py, 14232/ser.py: write series of edits.
- 14223/fuel.sh: the fuel of compiling a tree with one fixed compiler, for a red `ci-cost`.
- 14227/gen4.py: functions put, or not put, into a list that a module exports.
- 14014/reuse3.vl, core-tests/: lookup and chapter 2's edits.
- `scripts/both-cores.vl -- --check --new W --today W` (4 minutes) runs every repo program; `-- --repeats` (#14226) shows work done twice.

## What was learned
Project memory has it by date: late-reviews-core-5-7.md, then -5-7b to -5-7e. Read 5-7e first.
The verdict of each PR is in this folder, and scores-chapters-5-7.md has one row per PR.

## Where things stand
OK and waiting for the merge: #14226 at 62e468018e, #14227 at 5fd9d87990, #14234 at 755a4a1b81, #14235 at 85cfc0857a. Their CI had not finished green when I wrote this, except #14226's.
A head later than these needs a reading of what changed.
The last three conflict in the import lists of compiler/core/exprs.vl (take the union) and in `isSaid` of compiler/core/shapes.vl (#14234's line, with #14235's `at` loop).
NOT OK: #14232 at 40aad39f23, see 14232-functions-fill-empty-lists.md. Its repair is unread.
Nothing else that was sent to me is unread.

## Traps of the test setup
- The host must be as new as the PR: an old one makes `both-cores --check` complain about `VL_CORE=today`.
- Compare fuel only from folders whose names are equally long.
- When several PRs wait, merge them on their base and build once; it saves builds and shows the conflicts.
