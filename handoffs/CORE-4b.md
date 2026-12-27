# CORE-4b, function values, lambdas and closures

Page: docs/architecture/core/functions.md. Tools: tools/core4b/.

## Start here (2026-12-27, handed over because Robert moves the work elsewhere)

**Done, on master:** everything up to #14227 (batch 45, ef9dca63ab). #14227 is the first part of T9.14a: another module
may add a function to an export's list of functions with no parameter types. Nothing of this thread is open on GitHub.

**#14232 (thread C162/C163) needs a join with #14227.** Alone, each is right; together two `modules/` programs and one linked
test are lost. The repair is tools/core4b/wip/join-14232.patch, on top of the integrator's joins in 5f09bb7891. It keeps
"a type that is written" (`writtenAs`) apart from "takes any value" (`anyAt`), and leaves lists that an exported function
captured to their own functions (`isCaptured`). On the
joined tree the core tests pass (547 and 417); both-cores, the self-build and a reader are still owed.

Known gaps of #14227, all refusals or wording, none a wrong answer:
- A message can show the inner type as `v128 | v128[]` where it should say `T` ("push: expected v128 | v128[], got i32").
  Cause: the instance that `stands.vl:calledAs` makes (`/at ...` in its key) walks the slot's own function at the body of
  `T`, and `program.vl:said` prints its result. Either keep `T` there or leave such instances out of `said`.
- A function of another module that is in the list and also goes to a written type is refused: "a function that goes to
  a function type both at once and through another" (`routes.vl`, `twoWays`).
- A list whose own functions read a field, compute, or give `[q]` keeps to its own functions.

**Not started, or stopped, in the order I would take them:**
1. Results that hold themselves (9 repository programs). `tools/core4b/wip/own-results.patch` applies on 7b4b9c1617 and
   gets D20764 and lazy lists right. Not right yet:
   - `chain` (`null | { n, next: chain }`): the type ties in round 4, but the rounds go on, although the type is the
     same. Something beside the type keeps the loop going in `stmts.vl:walkRounds` (`w.given` or `w.again`); most likely
     the literal is still made at the type before the knot.
   - `tree` (a record with a list of itself) never ties, as the open part of the list keeps the type of the round before.
   - D20761 (`{ n: 0, next: null } | { n, next: chain }`): the literal is expected at the old record type.
   `own-dbg.patch` prints each round's type; `or.sh` runs the 12 programs; small ones are in `wip/own/`.
2. Functions written through their type (`wip/written-slots.patch`), with CORE-3's map in a map (last section here).
3. N5.1a is too strict for a record that no other module reaches but its own module puts in a list or passes on.
   Programs: tools/core4b/ov5.vl with zv.sh.
4. Owed tests: about 10,000 start-order programs (done: seeds 21-24, 61-64, 71-75, 81-86), a second 5,000 random
   programs of rows D to F, and the speed rows c4-closure-argument, c4-stored-function and 20 functions at one type.
5. Refused by name: slots of several function types or with defaults; type arguments of a value that captures or of one
   of several functions; rest functions at a written type; `call<void>`; an optional function parameter in a record
   (`{ f: () => T } | null`); "a value whose functions are of other types than its place says" (start-order o23_53,
   o23_349, o61_227, o64_219).

**How to build and check** (scripts in tools/core4b/scripts, written for paths under /tmp/c2, change those first):
- `w1.sh NAME` builds the core with a compiler of today, about 3 minutes. `half.sh NAME REV` runs both halves of the linked
  tests and lint, about 8 minutes. `VL_CORE=new` has to be set, and the compiler has to come from compiler/entry_tooling.vl.
- Before a stricter rule goes up: `scripts/new-core-fixpoint.vl -- --entry --new W --today T` (8 minutes) and
  `scripts/both-cores.vl -- --check --accept --new W` (6 minutes); compare right.txt with master's.
- T9.14a: `tools/core4b/any/gen.vl` and `run.sh` (random), `any/hand/*/main.vl` (by hand), `any/twin.py` with the
  reader's gen4.py (each program against the same one in a single module).
- Design notes for T9.14a: tools/core4b/wip/t9-14a-design.md.

## Tools
- `fv.vl`, `sv.vl`, `sv2.vl`, `bv.vl` write random programs: `vl run bv.vl -- DIR FROM COUNT`.
- `or.sh FILE` (set `VLC` to a compiler built from compiler/entry_tooling.vl) compares the new core with the
  interpreter in scripts/oracle. Use it before today's compiler: today's loses writes made three functions deep
  (D21164).
- `fz9.vl` edits programs at random and compares a build that reuses the one before with a fresh one. Copy it into
  tools/zz/ of the repository and build it there (4 minutes).
- `xv.vl` with `two.sh`, `zv.vl` with `zv.sh`: programs of two and three modules (`VLC` names the compiler).
- `pair.vl` replays one edit from files a1 b1 c1 (before) and a2 b2 c2 (after), and prints what was walked, each
  instance and each shared variable's type.

## Lessons
- What raises a type is not done again for an instance that a build takes from the one before. So whoever
  walks a function has to look at `run.stale` afterwards, also outside the rounds of its module.
- A step (`x++`) as a value is what the place held, read once. Undoing the step rounds.
- Run a new compiler build once without a time limit before comparing programs with it.
- A round in which a type is still open must not give more types than before: reading a map's entry early made 14
  programs refused, until it was limited to entries that hold functions. Only the whole both-cores run showed it.
- Build with a compiler of today (/tmp/c2/builder19.wasm here): 2 to 3 minutes instead of 8.

## From CORE-3, 2026-12-27 01:05Z
- `tests/vl/fnrep_flip_verify.test.vl`, "adding a nested map shares its function slot through either handle": third of eight ways refused, "a function written through its type where others know the functions by name". Part of wip/written-slots.patch, next after results that hold themselves. `===` between lists of functions is CORE-3's.
