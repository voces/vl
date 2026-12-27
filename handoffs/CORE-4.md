# CORE-4 handoff (chapter 4 of the new core: unions, facts, function values)

## Part 1, PR #13998 (head 25080906, on master 0ef4414a, merges cleanly with #13987)
- One storage for every function value; a known function at a written type in place; arms for union members that only function types tell apart; `fits.vl:inPlace`; shared `meet` code; `shapes.vl:writtenMembers`.
- Page: docs/architecture/core/README.md, "Function values", "Read where it is stored", Gaps.
- Checks: 150 core tests; 11,929 required rows as on master (compilers from `compiler/entry_tooling.vl`); preflight clean; CI green.
- Four architecture reviews. Reports are in this thread; probes in /tmp/w8/arch*wt/tests/vl/core/ on the thread's machine (not kept).
- Decided here by Robert's rule (most consistent, then cheapest): reading in place is judged by types alone, so some sound deliveries are refused (page, Gaps). The closed logs could allow them later.

## Owed by later parts
- Part B (`is`): `tests`/`split` ask `inPlace`; a random law for reading in place with a `knownFits` that is not always true; hidden function fields under `checked`.
- Part D/E: captures (a function object's subtype), `known` at `F | G` where it is exactly one.
- Errors go through CORE-6a's `fault(w, node, {q})` (PR #13999). A new operation kind with a table number is translated in unit.vl:rhsOf (C153, PR #13993).

## How to run
- Core tests: `bash scripts/vl-test.sh scripts/vl-host/target/release/vl build/vl-compiler.wasm tests/vl/core`.
- Required rows: build `compiler/entry_tooling.vl` for master and for the head, then `tools/core-tests/required.vl` with `env VL_CORE=new VL_COMPILER_WASM=<that> vl run`. The default seed has no core. Run on a quiet machine; the first rows of a cold run read "refused".

## Part A, `T | null` and facts on variables (2026-12-25, second PR on claude/project-thread-dsq9kq)
- Scope since 2026-12-24 23:35Z: this thread keeps `null` and facts (parts A and C). Function values are CORE-4b, unions and `is` CORE-4c; CORE-4c builds on this branch.
- Code: `compiler/core/nulls.vl` (tests, facts, `orNull`), `values.vl:heldAs`/`delivered`/`placed`, `unit.vl:restored`/`mintedNullable`, `tops.vl:isBuilt`. Page: docs/architecture/core/walk.md, "Null". Decisions: plans/core/chapter-4-build.md, part 11.
- Counts, all programs on both cores against master a99a7001: should run 1,378 right before, 2,131 after; none that was right is lost. New in known.txt, with reasons: 6 accepted (4 run by T4.5/T4.6 as planned), 1 invalid (`is` on a parameter), 1 no end (a result that holds itself beside an open list), 1 wrong that is master's own (a literal in a record beside a type parameter at f32, told to the integrator).
- 1,501 random programs of tools/core-tests (seed 1): 577 ok, no wrong answer, no mistake let through.
- Where a hook is: a test's facts come from `nulls.vl:shownBy`; add a producer as an arm of `show`. `ifStatement` joins arms with `heldNow` and `knowBoth`.
- Traps met: an operand of -1 after a fault must not index `code.vars` (`values.vl:isTemp`); compare types with `same`, not ids, in anything that decides whether a round changed; a fact computed before an arm is stale after the other arm writes (`knowAll` rewrites the count).
- Owed by part C: facts on fields and elements; facts on a `let` that functions share (ended by calls that write it); a constant read from another module; facts after a loop's end and `break`; `==` of nullable records; null as a set element or map key; a view under null.
- Throwaway scripts were python and shell heredocs (edits of source by exact text, a line reducer): vl has no in-place text edit of files with an assertion on match count that is as short.

## Part A after its reviews (PR #14018, head a6b6bea0, 2026-12-25 03:30Z)
- Reader's verdicts: handoffs/late-reviews/14018-null-values.md. OK at a6b6bea0, CI green.
- Open for part C, found by the reader: `function f(v: null): i32 { return if v == null { 1 } else { 2 } }` stops with
  "rule 5 at node 1: an arm leaves v1 unwritten" (tools/late-reviews/14018/g19c.vl). A value `if` whose test is
  always true or false by type leaves one arm unwalked without writing the join variable.
- Open, not this part's: string loops end at a code point of several bytes; `if c { wide whole number } else { 2.5 }`
  prints the whole number unwrapped. Both have rows in scripts/both-cores/known.txt.
- The batch's `isGone` takes NEVER and UNKNOWN alike. A NEVER that means "never written" must be refused or handled
  on purpose: passed through `goneBy` it leaves the rest of a block unwalked and the program prints nothing.

## Part C, first pull request (2026-12-25): facts on fields and shared variables
- `nulls.vl`: `Fact` has `path`, `steps`, `ends`, `at`. `Walk.tick` counts calls and field writes (`bump`), `Walk.ended` holds
  the count at the last write of each field name and at the last call ("()"). `stands` is the one test of a fact that
  `ends`. `spotOf` names the part a test or a read is about; `asKnown` narrows the read. A shared variable is found by
  `Walk.cells` (set in `tops.vl:cellBinding`), its writes of this walk are in `Walk.cellWrites`.
- Deliberately coarse: every call but `print` ends every such fact; a write to field `f` ends every fact with `f` on its
  way, whatever the object. tools/c112 `facts.vl`, the 1,200 null programs that must be refused: 288 refused, 912 not
  built, none runs. Of 2,300 valid ones 28 run (all as today), 524 are refused: precision is the next step (rule 7 by
  type, and what the called function writes).
- For CORE-4b: a local that an inner function or lambda assigns needs `ends: true` on its facts, as a shared variable has.
- Known fault, in known.txt: `const o = { v: x }` with `x: i32 | null`, later widened to `{ v: f64 | null }`, gives
  invalid code (objects/record-literal-widened-nullable-box-read.vl). It is in part A's code on master.
- Tools here are throwaway shell and python (runners, edits); vl lacks running a program with a time limit from a script.
- After the architecture review of 61784185 (three ways a fact outlived its end): `Walk.cells` is gone, a name is resolved
  by `tops.vl:sharedNamed` as a read resolves it; a call counts in `calls.vl:callTo`, not by the callee's spelling;
  `forgetWritten` removes nothing and counts the loop's writes and calls ahead (`writes`, `bump`), so a mark of
  `Walk.known` is never undercut. Rule for later work: end a fact only by a count, never by taking it off the list.
- A number that may be null into a wider one that may be null: `values.vl:widerOrNull`; the known.txt row is gone.
- The reviewer's programs: /tmp/w9/ar (copies of /tmp/arp); the reader's: tools/late-reviews/14033/.
- Before pushing run `bash scripts/lint-self.sh` after `scripts/refresh-compiler.sh --quick`: the preflight row is red
  on a stale seed without saying what it found.

## Part C, second pull request (2026-12-25): `let x = null` that is filled later, numbers at a type over one
- `exprs.vl:fills` raises a `let` whose type is `null` alone at its first store of something else; `stmts.vl:cellBody`
  reads the raise for a `let` of the module. The store's own round still refuses the value on purpose: a first
  version returned early and dropped the store silently when the round was not walked again (wrong answers).
- `values.vl:otherOrNull` (asked in `heldAs`): a record that may be null is read as another only where the other's
  field names lead its own. The retag that the code's checker refused came from `heldAs` at a held place.
- `exprs.vl:choice`: an arm that every path leaves, ending in a choice of its own, gets a stop nothing reaches.
- Still refused of both-cores/refused.md's "expected null" group: a second store of another type
  (inference/null-let-read-takes-its-most-recent-write.vl), a store through a container holding the `let`
  (null/null-let-shared-by-a-container-filled-by-a-later-write.vl), `i32[] | null` and `string | null` stored
  (closures/null-local-stores-assignment-of-null.vl), a record of more fields at the join.
- Pitfall: a tooling build's log must end `rc=0` before its wasm is copied; twice a failed build left the older
  wasm in place and I measured the wrong compiler. The work disk fills at about 45 kept tooling builds.

## Part C, third and fourth steps (2026-12-25, local branch `fw-local`, to follow #14046)
- A write to a field starts a fact (`nulls.vl:partHolds`, asked in `exprs.vl` around `records.vl:writeField`). It starts none where the value written wrote the variable, a field on the way, or "()" since `beforePart`.
- A call ends only what its function writes: `Walk.wrote` (real writes only; what `forgetWritten` announces ahead of a loop is not in it), `Instance.ends` (`endsOf` in `stmts.vl:walkRounds`), handed back by `calls.vl:run` through its `ended` argument, counted by `bumpCall`. Every callee is settled before its call is counted, so stores run in call order.
- Architecture review of the first version (probes in /tmp/w9/arch2, copied to tools/core4/arch2/): a slot on `Walk` for what a call ends went stale behind a list callback (a host call counted the callback's names); `ends` taken from the fact clock depended on whether the callee itself knew a fact; settling a callee only when the caller knew a fact made the type of a `let g = null` depend on an unrelated test.
- More permissive than today's, and sound: `a.v = wipeRet(a); a.v + 1` runs (the store comes after the call).
- Still "()" (everything): a call through a value, list callbacks (`xs.map(...)`), a callee that writes a shared variable, any call in a loop for facts from before the loop.

## Part C, fifth step (2026-12-25, local branch `el-local`, to follow #14049): elements and entries
- `xs[0]` and `m["k"]` (a written number or string) are parts (`nulls.vl:spotOf`); the last step is named "[]". "[]" is counted lazily: `code.vl:stmt` counts statements that may write into a list or a map (`changing`: a storing statement, or a right-hand side with `irRhsEffect(r).rxWrite`), and `nulls.vl:taken` turns a changed count into one `bump(w, "[]")` wherever the count is read or a fact is stamped. Calls are not counted there (`RCall` has no `rxWrite`): they count as `Instance.ends`, which holds "[]" where the callee wrote.
- A map read that may find nothing carries its entry type (`Maybe.ty`), so `m["k"] != null` shows a fact.
- Architecture review: no wrong answer in 57 probes (tools/core4/el/, el2/; the reviewer's in /tmp/w9/arch3). Open notes: `rxWrite` is wider than "writes into what was there" (a `print` or a new list ends an element fact; a class in `compiler/ir_effect.vl` would fix it, and that file is not the core's); `changing` names the storing statement kinds by hand (`SListSet`, `SRawOp`, `SArmWrite`), so a new storing statement kind must be added there.
- Whoever emits a direct call without `callTo` (std_calls.vl:hole, the host print in calls.vl) must `bump(w, "()")` if the callee can write a list.
- Not built: an index that is a variable or a `const`, a write to an element starting a fact, element facts inside loops.

## Part C, steps 5 and 6 (2026-12-25): element facts and named refusals
- Element facts (in batch 9, master 051221b0): a null test of `xs[0]` or `m["k"]` (written index) starts a fact with steps "[]" and "[at]". "[]" is CORE-4c's name for an element or entry write; "[at]" is this thread's count of storing statements (`Builder.changes`, `code.vl:changing`, `nulls.vl:taken`). The two must stay apart: when both were "[]", 27 programs with `is` tests of lists were lost on batch 8.
- A variable index (`xs[i]`) is refused by today's compiler too, so it is not built (probes tools/core4/el3 were not copied; all ten are refused by today's).
- Named refusals (commits 4aa745ae, c3926e42, merge c09e5d15 on batch 10): every end says the type of the parts it may reach (`bump`/`ahead` into `Walk.parted`, any type by default). Only three ends say none (`NO_PART`): the statement count, a call whose function is read later (`Ended.unread`), a function made under the test (`shownInside`, `Run.shown`). `asKnown`/`atSpot` notes a lapsed read in `Walk.lapsed`; `values.vl:fault` renames a fault at that read or one step around it to "not built yet: what a test showed of a part, past this code".
- The first version (a hand-placed list of writers) failed its architecture review: p1 to p9 in tools/core4/nm/. Rule kept: the ender carries the reason; a new ender is "may reach anything" unless it says otherwise.
- Second reader's pages: handoffs/late-reviews/14049-what-a-call-ends.md, 14049-element-facts.md.
- On a batch branch that changed the host or today's compiler: scripts/fetch-host.sh, scripts/refresh-compiler.sh --quick, then the tooling build (else "GC heap out of memory"). A tooling build takes 6 to 10 minutes now; background jobs die when the session's turn ends, so poll inside the turn.
- Not vl: runners and edits were shell and python, as before.

## Part C, PR #14069 second half and PR #14082 (2026-12-25)
- #14069 (merged with batches 12 and 13): an element write starts a fact (`exprs.vl` put, `lists.vl:writeElement` hands back what it stored), `+=` on an element or field reads what a test showed (`asKnown`), a call ends element facts of the lists handed to it (`calls.vl` `Ended.handed`), and `lapsedAt` names a refusal "not built yet" only where the fact showed more than the type.
- #14082: an arm that a fact rules out is walked for its mistakes with nothing reached (`nulls.vl:ruledOut`, `Fact.byKnown`, `Walk.raw`); the part that rules it out has no type there. A call of a value that names one function ends what that function writes (`callValue`, `callEnded`). A body with no `return` gives null where the written result may be null for any type parameters (`stmts.vl:namesNull`).
- Gaps on the page (docs/architecture/core/nulls.md): mistakes in a read of the tested part, in a `match` arm, under a narrowed holder. Not on the page yet: a result of a record type that may be null still says "not all code paths return a value".
- Found by the review and not from this work (same on the base): a function of result `never` that falls through traps (k/k23); writes and returns in a dead arm count differently by position; false errors a/a15, g/h01, g/h09, p/p03, p/p06 in tools/core4/arch-dead/.
- Probes and a three-way comparer (today, base, new): tools/core4/arch-dead/ (`tri.sh`, `tricmp.py`), tools/core4/arch-el4/.
- Throwaway tooling in shell and python: vl lacks running a program with a time limit from a script.

## Part C, elements at written keys and three small repairs (2026-12-25, branch head e378da09 on batch 15)
- Ruling (integrator, 19:40Z): a store at another written key and a push keep what is known of `xs[0]`; pop, a computed index, a moving method and a call that may write a list end it. Built in `nulls.vl` (`keyAt` names a key by its value at f32, `storedAt`), `code.vl:changing` (a push is no change), `endsOf` (a callee's keyed store is "[at]" to its caller).
- A function whose written result is `never` and whose end is reached is refused (`stmts.vl`, fault "ends", `saysNever`).
- A module `const` with a written type is compared at that type inside functions (`tests.vl:constantSaid`; own module only).
- Known case D21165 (today's compiler: one element spelled two ways).
- Reviews: architecture review (523 probes, /tmp/arch-ix/p/), second reader's page handoffs/late-reviews/core-4-element-rule-466180af.md with programs in tools/late-reviews/element-rule/.
- Open: dead returns do not join an inferred result (tools/core4/arch-dead/ g/h01, p/p06); no fact after a loop's end (a/a15); a callee that writes its own list at a computed index ends the caller's element facts (14069/elements/a28); `constantSaid` for a const of another module.

## Part C, 2026-12-25/26: dead returns, `never` rings, short circuits
- A `return` in an arm that a fact rules out counts toward a result that is not written (`Walk.ruled`, set in `nulls.vl:ruledOut`); one that a call's types rule out says nothing (known/D18998).
- A call of a function whose result is written `never` ends the caller's path whatever is wrong in that function (`calls.vl`, `over`). Only a function whose result its body gives may come back. Two `never` functions calling each other switched each other's error off round after round before this.
- Past `a || b`, `a && b`, `a ?? b` two paths meet as after an `if` (`nulls.vl:knowPast`; callers `exprs.vl:shortcut`, `firstOf`). A right side that never comes back leaves what the left side shows (`x != null || panic("x")`). Where a test needs both sides to have run, `show` adds what the right side knew at its end (`Walk.ranAt`).
- A value whose type is only string literals takes the string methods and std:str's functions (`calls.vl`, `overloads.vl:homeOf`).
- Probes: tools/core4/short-circuit/ (e*, p* must be refused; k1, k2, q1, q2, a1 run; k3 is refused by today's compiler too).
- Not done: `[7 as u8]` into `boolean[] | u8[]` (late-reviews/older-faults-1225/v2.vl): the list literal takes `i32[]` before a member of the union is picked (`lists.vl:builtAt` gives -1 for two list members; `string[] | i64[]` works by another route). A `return` after a fact-ruled `if`, another `return` or `panic` does not count toward an unwritten result.
- This container's disk is nearly full (about 500 MB); `fetch-host.sh --build` fails here, the published host works. Old tooling builds in /tmp/w8 take 540 MB.

## Part C, 2026-12-26: unwalked tests, still variables, dead returns, field tests
- On master with batch 23: `nulls.vl:unwalkedTests` (null tests of a right side that a generic call's types leave unwalked); `overloads.vl:admits` (a receiver of only string literals takes std:str); module variables that no function assigns keep their facts past any call (`Module.set`, `tops.vl:isStill`, `Binding.still`, saved as `Facts.set` in texts.vl and put back in `module.vl:holdValues`).
- In #14082, not on master yet: f62f3feb, a `return` that nothing reaches counts toward an unwritten result unless the call's types leave it out (`nulls.vl:typedOut`, `again` keeps `byKnown`); d1fddb16, `tests.vl:mayBe` takes a field's declared type from its whole (`saidOfPart`).
- `linked/nulls.vl` runs in tests/vl/core/linked_values.test.vl (about 12 minutes).
- Probes: tools/core4/still/, tools/core4/dead-returns/, tools/core4/field-tests/.
- Still open: no fact after a loop's end; fall-through for a record-or-null result in an open instance; `constantSaid` for another module's const; a callee writing its own list at a computed index ends the caller's element facts; `a ?? b ?? c` whose middle way writes; a write in a tested condition (`if (x = f()) != null`, CORE-4c may take it with guard functions and `x?.y`).
- b6367bc2 (on claude/batch-1226h, 2026-12-26): `exprs.vl:ifValue` joins what the arms of an `if` value know; `nulls.vl:storedSoFar`/`storedNone` leave the code of `==` out of the "[at]" count; a body's end gives null for a bound result that may be null (`boundValue` in stmts.vl). Probes tools/core4/if-value-equal/. `tests.vl:mayBe` uses #14117's `placeAt`; my `saidOfPart` is gone.
- 2026-12-26, on claude/batch-1226h at 320744ac: `nulls.vl:amongst` counts a literal as a value of its base type and compares members with `same` (two names of one record type); `calls.vl:run` gives a host function that calls nothing back (`hostMayCallBack`) no written names (50cf1ffd). Probes tools/core4/one-text/, host-clock/, is-after-is/.
- Not mine, seen while sorting the refused programs: `const r = { f: 7 }; show(r)` with `show(j: { f: i32 | null })` then `r.f + 1` (five programs): today's keeps `r` at `{ f: i32 }` and copies at the call, the core raises `r`'s type. That is delivery (C162), not a fact.
- Not built: a fresh `const` record that nothing else holds keeping its part facts past writes through other names (soundness/getter-name-field-keeps-sole-reference.vl, alias-write-shadowing-root-keeps-outer-narrowing.vl). It needs a scan for whole uses of the name; three programs.

## Part C (2026-12-26): a record that its name alone reaches, PR #14147
- Head 57833af39 (code) and 6121cfffb (right.txt) on claude/project-thread-dsq9kq, based on claude/batch-1226o.
- Rule, code and lessons: project memory core-4-alone-records.md; page docs/architecture/core/nulls.md.
- Probes: tools/core4/alone-record/ (k1 to k9 run, r1 to r16 stay refused).
- Checks on that head: both-cores over 14,239 programs rc=0 (nothing lost, nothing wrong, built twice 3,046 of 3,046, 4 newly right), self-lint clean.
- Architecture review of the first version (319f263ee): no unsound program; failed on the end name read as a field name and on the token count. Both rebuilt. Kept: mentions by spelling, not binder.
- Tooling in shell and python (edits, runners); vl lacks nothing new here.

## Part C (2026-12-26): what a callee's keyed store ends, elements in loops (PRs #14152, #14159, merged)
- #14152: `nulls.vl:endsOf` hands a callee's keyed store (`AT` + key) to the caller as it is. `Instance.ends` then holds
  program text, so `reuse.vl:endsText` writes each name with its length (`resultText`, `givesAlike`).
- #14159: `forgetWritten` ends "[at]" at a loop's entry only where the loop's text assigns to an index; otherwise `turned`
  records what a turn ended and the function is walked again. Probes: tools/core4/keyed-callee/, element-in-loop/.

## Part C (2026-12-26): typed field writes, map walks, a list that its name alone reaches
- `wroteField` notes the written type of the value in `Walk.gave`; `gaveWithin` (read by `stands`) lets a fact about that
  field stand where every end of the name since its test was such a write of a type the fact says. A fact whose type a
  test looked inside (`ownOf(ty) != ty`) ends at every write: the architecture review showed two programs that trapped
  when `allAmong` compared through `plainOf` (tools/core4/typed-write-own-list/is-then-write/ a.vl, b.vl; now tests).
  c.vl there is valid (`p.f is B`, then a write of a `B`) and still refused: a gap.
- `stmts.vl:mapLoop` leaves its own statements out of the count of stores (`storedSoFar`, `storedNone`).
- `notesAlone` takes a `const` begun by a list literal that is only indexed or asked its `length`; `Spot.keyed` is the
  name that `storedAt` counts a store at its key under. An unknown call still ends its elements (`Fact.own` is false).
- The review also asks for: one end log in place of `Walk.ended`, `Walk.parted` and `Walk.gave`; the store count of
  walk-made code decided in `code.vl:changing`, not by brackets; "alone" read from `Value.made` with an escape mark
  in place of the syntax scan. None is built.
- Probes: tools/core4/typed-write-own-list/ (gv: typed writes, ls: lists, k2*.vl: map walks; k* run, r* stay refused).
  gv/r9.vl is valid and refused (a write inside the value written).

## Part C, PR #14172 (merged 2026-12-26 17:22Z): a field name twice on the way, `Fact.hops`, map methods, `length`
- `gaveWithin` answers only where the written name stands exactly once among the fact's steps (`p.next.next` with `q.next = t` trapped in #14168).
- `Fact.hops` says how many steps are the place's own; 0 where the maker does not say, and then every write ends the fact.
- `allAmong` matches only members that are no view (`ownOf(x) == x`).
- A map's method reaches its own entry type (`calls.vl`), not everything.
- `spotOf` gives `length` a part only where the object's type is known and holds no list, map or set.
- Probes: tools/core4/map-method-reach/.

## Part C, PR #14182 (READY 2026-12-26 18:40Z, head cb4d78511): one log of ends
- `values.vl:End` and `Walk.log` hold every end (tick, name, reach, gave, prev). `nulls.vl:ahead` logs a row and returns it; `wroteField` catches up first, then sets `gave` on its row; `gaveWithin` follows `prev`; `lapsedAt` reads the rows' reach.
- The six `WALK_*` steps and `isWalkStep` live in `code.vl`; `changing` counts a walk step as a read, so `stmts.vl:mapLoop` needs no brackets. The bracket around `==` stays.
- Changes no answer. Probes: tools/core4/end-log/ (w1 to w6).
- Not built: "alone" from `Value.made` (listed under Gaps on docs/architecture/core/nulls.md).
- Open in part C: `gv/r9.vl` (a write inside the value written), a `readonly` view at a wider type gets the core's words, statements `changing` still counts as stores (`zs.slice(1)`, `[...zs]`, a pure `map`), `effects.vl:618` has no lower bound.
- Today's compiler traps on tools/core4/map-method-reach/ `r3` (`clear()` through an alias, then a read of the tested entry); not reported as a known case yet.
- The machine restarted several times on 12-26 and killed local check chains; GitHub's `full` run stood in.

## Part C, 2026-12-26 evening
- #14198 (literal compared, map `set` at a key) is on master in batch 37. PR #14213 (choice and cast of such a read) is open, reader asked, checks pass (both-cores, fixpoint, lint, linked 382, GitHub 17 of 17).
- Next PR, local branch `sc-next` in the thread's checkout, not pushed: (1) a loop that stores at written indexes keeps what is known at the others (`nulls.vl:written`, `forgetWritten`); (2) stores into lists and maps counted by the kind of their elements (`elementNames`, `stepsOf`, `bumpElement` takes the container's type). Architecture review: (1) clean; (2) first version trapped on one empty list tested under two names, repaired by taking both sides from the container's own type (`ownOf`), second review clean. both-cores on it: nothing lost, nothing wrong. Probes: tools/core4/loop-other-index/, tools/core4/element-kinds/.
- Open list of part C: memory `/core-4-element-kinds.md`, last section.
- Tooling: throwaway shell and python as before.

## Part C at the wind-down (2026-12-27 01:40Z), for whoever starts fresh
### Done and on master
- #14213, both parts (batches 40 and 41): the choice and the cast of a read that a comparison with a literal typed (`unions.vl:typedAmong`, `casts.vl:castOf`); a loop that stores at written indexes keeps the other indexes (`nulls.vl:written`, `forgetWritten`); element kinds (`bumpElement` takes the container's type and bumps one name per kind of `elementOf(ownOf(of))`; `stepsOf`).
- #14224 (merged 01:17Z): `written` records no field write; `turned` adds a name only where it ended and `gaveWithin` does not excuse it.
- Rules and lessons of each: project memory `/core-4-*.md`.

### Unfinished: PR #14233 (head 778cd2681 on master f83eaa809, "Not ready", do not merge)
- Rule: a fact about a field, an element or an entry that only typed writes ended reads as the join of what it said and what was written, where that join is narrower than what the place could hold at the test.
- Code: `values.vl:Fact.said` (what the place could hold when the fact began; -1 for a variable), `nulls.vl:saidOf` (as `typeOf`, and through elements and entries; an entry of a map adds null), `widened` (called by `standing` after `stands` fails), `storedUnder` and `gives` (a keyed store notes the written type on its `End` row), `storedAt` and `storedKey` take the container's type and the value's.
- `widened` gives up where: the fact is a variable's; `hops` is 0 or not all steps are the place's; a "()" end came since and the place is not own; a member of the fact's type is a view; an ended step is not the last (or the one before "[at]") or stands twice on the path; an end row since the fact has no `gave`; the join is not within `said` or equals it.
- Checked: only 12 hand programs (tools/core4/widened-write/: k1 to k4 run and print as today's compiler, r1 to r8 stay refused; r3 is valid and still refused, it stores into a list of another element type). soundness/narrowed-write-join-keeps-numeric-members.vl prints as today.
- Missing, all of it before READY: the architecture reviewer (every earlier change of this kind had a trap that only it found; ask it for a store of null, a callee's store, a recursive type with the name twice, an empty container under two names, a store at the same key of another container, a fact made inside a loop), tests in tests/vl/core/linked/nulls.vl, the page docs/architecture/core/nulls.md (How it works, Interface, Gaps), both-cores `--check`, `vl run scripts/new-core-fixpoint.vl`, lint (a comment block over 4 lines fails: look at `saidOf` and `widened`), the label `full`, the second reader.
- Doubts I had not settled: `allAmong`'s argument order in `widened`; `turned` still asks `gaveWithin`, so a widened fact in a loop walks the function again (slow, not wrong); `saidOf` trusts `knownAt` of a prefix, which may itself be a fact that has ended.

### Open list of part C (valid programs still refused, or other words than wanted)
- What a test showed of the elements of a part (`r.xs is K[]`) past a store of another kind: a part keeps the step "[]", only variables go by kind.
- A generic function that nothing calls, with `y.v = n` in a loop and the record imported from another module, is refused with "may be `null` again" (handoffs/late-reviews/14224-field-followed-into-a-loop.md, line 16).
- Not looked at: maps/narrowed-map-arm-reread-through-index-path.vl, unions/deep-is-json-*.vl, unions/narrowed-element-array-copy-refused.vl.
- `const ys = []; ys.push(n)` after `n == 0` takes the literal's type; `x == 2.5` shows nothing.
- A write inside the value written (tools/core4/typed-write-own-list/gv/r9.vl); "alone" from `Value.made` (Gaps on the page).
- Not part C's: calls of function values under a test (CORE-4b, about 20 files); a module `const cw = cv` read in a function (start order).
- Today's compiler traps on tools/core4/map-method-reach/r3; not filed as a known case.

### How to work on it
- Build a trial compiler from the working tree and run with `VL_CORE=new VL_COMPILER_WASM=<wasm> vl run file.vl`; the check chain is: refresh-compiler, `scripts/both-cores.vl -- --new <wasm> --check`, `scripts/new-core-fixpoint.vl` (about 25 minutes), lint-self, tests/vl/core/linked. My scripts for it were in the container (/tmp/w8, /tmp/w9) and are gone with it.
- The machine restarted every 10 to 25 minutes and killed local chains; GitHub's run with the label `full` and the reader's run stood in.
- Tooling was throwaway shell and python; vl lacks running a program with a time limit from a script.
- 01:50Z: CI's one failure on 778cd2681 was the linked test that pinned the old "not built yet" refusal for `m2["k"] = 5`; it now expects 6 (head 1a6d9a310).
- 02:05Z: head 150435252 (a comment reworded for lint); see GitHub for its checks. The run has no `full` label, so the corpus was not compared.
