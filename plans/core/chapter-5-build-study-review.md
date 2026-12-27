# Review of chapter 5's build plan (modules, start order, std)

From the design study, 2026-12-24. Page: `chapter-5-build.md`. Programs: `tools/c123/review/`. I built the trial with your `start.vl` beside the one that sums up every function.

## Verdict

- **Part 3 (ask first) holds.** I found no function that is left unmarked and matters.
- **Part 4 is right, and chapter 2 should build it,** with four additions about what is logged and what a record keeps (section 2).
- **Part 7: 4,100 is a fair figure to plan with.** A is the part I'd expect to run over.

## 1. Start order: ask first

**76 programs** read a variable before it has its value, in 38 ways, each at the top level and inside a function: direct, as an argument to an imported function (typed and not), kept by an imported module and run later, returned from a maker once and twice, in lists, records and `if`, through generics, methods, operators, `toString`, defaults, recursion, nested functions and `match`. **11 more** cover callbacks from the host, a function that calls itself and passes a closure over its own variable, and declarations moved past imported calls.

- **Old and new `start.vl` agree on all 87,** message and place.
- Wherever today's compiler reaches start order, it gives the same verdict too. The rest stop earlier in both, mostly at parsing or at types declared inside a function.

Why your three suspects are safe:

| Suspect | Why nothing is missed |
|---|---|
| A function value | It has to be *made* or *named* somewhere. That place is a run point if the variable has no value there, and it counts as reaching the variable. Who runs it later doesn't matter |
| A generic instance another module's text gave | It belongs to the module that made it, so it is among those marked (`meth`, `genv`) |
| A call of the host | The entry's exports are looked at on each such run point (`ex1`) |

**Stopping at the owner is safe** for the same reason: a closure over the owner's variable that gets out was made inside the owner, and that is where it is judged (`own1`, `own2`).

**Keep this in the page as the invariant:** "making or naming a function counts as running it". If the core ever becomes more precise there, for example by allowing `const f = () => x` above `const x` when `f` isn't called yet, then a call through a value must be marked as well, and this proof falls.

**Size:** 1,000 and 2,000 functions run in the same total time with both. The trial crashes at 4,000 with either `start.vl`, so the 20,000 stays unmeasured. Make it a test of the real core.

## 2. Part 4: reads leave, writes are asked one at a time

**Right, for the reason you give, and one more:** a fact that no longer holds is noticed only where it stands. So the question belongs there.

**What must be added, or an edit is missed:**

1. **Log the "yes" as well as the "no".** If `f` stops writing `v`, the fact now lives on, and a refused program becomes valid. With only the "no"s logged the old error stays.
2. **A record keeps each function's *own* writes and the calls it makes, not the closed set.** The answer to "can `f` change `v`?" depends on functions in modules below `f`'s. A closed set in `f`'s record would go stale, or make `f`'s record depend on all of them, which is what you want to avoid. The question is answered by following the calls through the records, and remembered for the build.
3. **"A field `x` of a `K`" must be asked by what can be the same object,** not by the name `K`. In `f` the parameter may be `{ x: i32 }` or an alias. The question carries the type by content, and the answer uses chapter 1's test for "may be the same object". It also has to cover "`f` calls something unknown" (yes to everything) and "`f` can shorten this list".
4. **Start order asks the same way after a hit.** Then *reads* decide. `rd0` and `rd1` differ only in whether an imported `count()` returns `7` or `n`, and one is accepted and the other refused:
   ```vl
   if 1 > 0 { print(r()) }     // r reads c
   inc()                       // writes n
   const c = count()           // moves above the `if` only if count() doesn't read n
   ```
   Your rule covers it ("asked, and logged, on its own"). Rule 9 of the saved records has to say that this summary includes the reads of everything it calls in *other* modules.

**The table in `saved-records.md` still lists writes and reads as part of `f`'s answer.** Please have it changed in the same step, since chapter 2's builder reads that page.

**What I can't tell you is the number of questions.** It is calls times facts that stand there, and in a loop it is asked for the whole body. Count it on VL's parser before chapter 2 fixes the log's form: how many facts stand at a call on average? If it is above about 5, ask once per call with the list of facts and hash one answer.

**For chapter 2 now:** log (a) each function's own writes, (b) its calls, (c) questions with their answers. That is the same work with either form of question, so it can start.

## 3. The estimate

The sums are right (2,700, 4,850; about 30,000 at Stop 2). By part:

- **C (1,000 to 1,700) is measured** and I believe it. Finding the declaration to move can walk a block again in a new order (chapter 5's first page, item 5). That is chapter 2's walk, called again. I don't see it in the bill: about 50 lines.
- **A (250 to 500) looks low.** It holds re-exports, private types in signatures, assigned imported `let`s, overloads from two imports, home modules and five operations. Those are five rules of names, and chapter 6 found that names cost twice the guess. I'd say 400 to 800.
- **G (200 to 350)** depends on section 2, and most of that is chapter 2's.
- Together about 4,400. Your marks at 5,000 and 7,000 stay right.

**Order:** C could go first. It needs nothing from std, it is the only part with a large ready test set, and its log is what chapter 2 must get right.

## 4. The rest

- **"std's own tests prove little unless the started `vl` uses the new core":** right, and the planted fault is the good way to check it.
- **Counting the repo programs at the end of chapters 3 and 4** is the most useful proposal on the page. I'd put it into both briefs.

## 5. What I did not check

std module by module (part 5), the commit counts, the 77 remaining programs, and the time of the pass itself.
