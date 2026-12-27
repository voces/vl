# New core, chapter 5: start order, effects and std (design)

Status: tested in a throwaway version and reviewed by the study thread (`chapter-5-study-review.md`): the design holds. The gaps it found are fixed here and everything was run again. From C113, 2026-12-24. Read-only study: nothing in the repo changed. Tools, generator and the throwaway code: `tools/c113/`.

## Answer

- **The design holds, and nothing in it has to change.** Start order is one pass after the walk. It reads what the walk recorded and never changes a type.
- **All 13,391 repo tests: 43 answers better than step 19, none worse.** Of the 237 start-order tests that state an answer, step 19 got 52 wrong; now 9 differ, none because of this rule (part 3).
- **6,500 new random programs, no wrong answer** on the final version: 4,259 run and 2,241 are refused, as the model says. The model works out the answer without reading the program's text. It found two faults in my rule, and the review two more; all are fixed (part 3).
- **Size: about 500 lines measured in the throwaway; I would plan for 700 to 900.** Today's rule is 1,523 lines in two files, and C111's reviewer guessed 300.
- **One item of the first list was wrong.** Keeping the code per statement is not enough: some blocks must be walked again in the new order (part 4, item 5).
- **std: 404 of the 578 std test programs that should run do.** Memory and SIMD are 80 of the 174 others. No missing part needs a new idea in this design (part 5).

## 1. The rule

**What the walk records.** Each instance (a function at one set of argument types) keeps a list of events, in order. So does the start code of each module.

| Event | Says |
|---|---|
| read, assign | which variable |
| change, look | an object is changed, or its content is read; and where the object comes from. A look says how deep it goes: `==` and `!=` read everything inside both sides |
| put | an object goes into a part of another; both origins and the part's name |
| call | the instance called and the origin of each argument |
| run | a function value of a written function type is called; where the value comes from. If the function is known, all it does counts here, also what it stores and what functions it hands on may write later |
| escape | a function is used as a value, other than to call, compare or bind it |
| print | the host is called |
| return | where the result comes from |

Calls and escapes also keep **which bindings have no value yet** in this block and the blocks around it, and which statement of each block is running.

**Where an object comes from** is a small text on every value: made at this node, held by this variable, parameter i, the result of that call, or elsewhere, and then the parts taken (`.items`, an element). A function value has an origin too, namely which function it is. That is why a call of a parameter of a written function type is still a known call when the caller passes a known function.

**What an instance does as a whole** is worked out after the walk, from its events and the summaries of what it calls. **The pass must go in call order**, callees first: a summary is made again only when one it read has grown, so work repeats only among functions that call each other. It names only things outside the instance: variables read and assigned, objects changed or looked at (by parameter, by captured variable, or elsewhere), whether it prints or calls an unknown function, where its result comes from, and what it puts where. An instance's own variables and the objects it made drop out. One stretch of statements is summed up by the same code, so an initialiser and a statement get the same answer as a function.

**Grading.** At each call or escape, take the bindings without a value that the function reads or assigns.
1. It assigns one that has an initialiser, or changes the object it holds: refused.
2. It reads one: its declaration moves to just before the statement that holds this call, if
   - the initialiser prints nothing, calls no unknown function, assigns nothing and changes no object it didn't make;
   - what the initialiser needs has a value there, or can move there by the same rule;
   - no statement on the way assigns the binding, changes its object, or assigns a variable the initialiser reads; and, if the initialiser looks into an object it didn't make, none changes an object it didn't make itself.
3. Otherwise: refused, at that call.

After a move, the block is walked again in its new order, and graded again. If an order comes back a second time, the program is refused: two declarations each need the other first.

The same routine grades a module's start code and every block in a body. The binding whose own literal holds the function doesn't count for that escape.

**Modules.** A module is graded when it is settled, from its own events and the finished summaries of the modules it imports. Nothing an importer does is read. An unrelated module in front changed none of 1,147 answers, positions included.

**std's own lists** (such as the digit buffer of `std:fmt`) count as nothing, because what std answers never depends on what an earlier call left there. `std:test` is the exception. This is today's rule. Without it, printing a number through `std:fmt` would stop every move past it. In the new core a std module should say so itself.

## 2. Where it does more than today, and where it accepts more than the spec's words

Robert's ruling was: refuse when a move would change a value or can't be shown safe, and keep moving every other. The new core can show more:
- **A write into a list a function built itself** is no effect, also through a helper, recursion, a nested function, a second name or a new list from a call. S3.6's Status lists these as today's gaps. Known cases D20570, D20571, D20573, D20574, D20575 and D20891 come out right.
- **A known function in a field or a parameter.** S3.6 calls a function known when it is bound to a name never assigned again, or handed to a built-in. Here `h.go()` and `ap(f)` are known too.
- **`const ys = xs` moves above `xs.push(3)`.** It looks into nothing, so both orders give the same list. S3.6 says "uses one it did not create itself", which can be read either way.

These follow from the ruling. The spec's wording should be widened when the new core is switched on. Until then today's compiler refuses these, so none of them is a wrong answer.

## 3. What I ran

| Set | Programs | Result |
|---|---:|---|
| Repo tests | 13,391 | 43 better, 0 worse than step 19: 29 now refused rightly, 9 no longer refused, 5 wrong outputs right |
| Start-order tests in the repo | 247 | 237 state an answer: step 19 differed on 52, now 9. Five need features step 19 lacks, four are type or parse gaps |
| `gen.vl`, new, answers from a model | 6,500 | all right; 1,102 of them need a move, 2,241 must be refused, a third import their helpers |
| C37's generators | 3,300 | 3,158 agree with today's compiler and 100 use something step 19 lacks. 42 are accepted that today refuses: 16 over start order (I read 4, all rightly accepted), 26 over types, not looked into further |
| C58's generator | 2,000 | 1,968 right; the other 32 are narrowing (`narrow-stored`), refused though valid |
| D20194's table and its reviewers' programs | 1,556 | one fault found and fixed: a list passed as a rest argument lost its origin. About 53 are accepted that today refuses; the ones I read keep their value. 48 couldn't be graded (missing features or files) |
| Known cases about start order and effects | 34 | 23 accepted, 10 refused, 1 crash. All 23 print the right output |
| 47 ways to reach a list by another path (`adv.mjs`) | 94 | every change through one is seen |

**Faults found and fixed:**
- A declaration already moved for one call was still taken as missing at the next.
- After that fix, a change of the object between the call and its declaration was let through (17 of 4,000).
- Review: `==` recorded only a look at the top, so `const n = [xs] == [[3, 1, 2]]` moved above a change of `xs`.
- Review: what a closure stores was lost when it was called by value, as in `ap(() => { t = xs }); t.pop()`.
- Beside it, my own find: what a function handed on by such a closure writes later was lost too.

My generator could not have found the last three: it never compares nested lists or calls a closure by value. `wrapv.mjs` now rewrites its programs so that calls run by value; all 3,043 keep their answer. `advv.mjs` hides a change of a list behind 64 paths through a closure called by value; all are seen.

**Not covered:**
- `extern` that calls back, the end of the top level and memory: closed in a later copy, see `std-leftovers.md`. Unreachable calls are closed there for calls by name; methods and operators in unreachable code are still open.
- Messages: here only the binding's name and the place. Today's also say where it is initialised, the calls that reach it and why it can't move. All of that is at hand when grading.
- One known case still crashes step 19's walk (D20812, before start order is reached).

**Time.** On 20 programs with 200 to 800 functions, or with much of std: between no difference and 85% more than step 19, mostly 20 to 50%. Before the pass went in call order, 600 small functions that each call the one above (`review/slow.vl`) took 4.4 s; now 236 ms, against 164 ms for step 19. A block that is walked again after a move costs one more walk.

## 4. What earlier chapters must record

This replaces the first list. **Changed** marks what differs.

Chapter 2, the walk:
1. Each instance records which module variables it reads and which it assigns, by module and name.
2. Each call records the instance called and its node, in unreachable code too.
3. Each call records the bindings without a value, **changed:** of all enclosing blocks of that function, each with the statement of its own block that is running.
4. An instance records whether it calls the host, and whether that host function may call back.
5. **Changed:** a block can be walked again in another order. Putting its finished code in another order is right only if the moved initialiser used nothing a test had proved. `exitguard2` in `e2.mjs`: `const n = x` below `if x is string { return }` moves above that test, where `x` is still `i32 | string`. Today's compiler builds an invalid module there. This is rare, so it can cost a second walk.
6. **New:** the events of each statement can be found again, so that a statement can be summed up like a function.
7. **New:** a default argument is read by the call, so what it reads counts for the call and isn't a read above the declaration.

Chapter 3, containers:

8. Every value knows where its object comes from, results included, **changed:** with the parts taken by field name. With only "somewhere inside", `out.items.push(xs)` counts as a change of `xs`, and a spec example is refused.
9. An instance records each change and each look, with that origin; **new:** and each put, with the part. A look has a depth: `==`, `!=`, printing a list or record, and a record as a map key read all the way down. Copies into another layout keep the origin of what they hold.

Chapter 4, function values:

10. A function used as a value is recorded with its node, as an event like a call, and marked if it stands in the literal its binding starts with.
11. **New:** a function value has an origin like an object, and a call by value applies what the function stores, as a call by name does.
12. **Dropped:** captured locals need no maker instance. Handing the closure on is a run point itself, so it is graded where it is made (`ownactivation`, `outerthroughparam`).

All chapters (from the review):

13. Names in origins are module and name, not numbers, since a module's summaries are kept between builds.
14. What is recorded by node is keyed by node and copy, because a walk over a type's fields visits a node several times.
15. A second walk of a block takes back what the first one recorded, chapter 1's log of puts included.

Chapter 5: a std module says whether its lists keep something between calls.

**For chapter 4's facts (C112).** The same summaries say precisely what a call may change. D20572 and the 32 programs of C58 are refused only because step 19 ends facts by field name. But facts feed types while the walk runs, and start order doesn't. Using the summaries there means they have to take part in the rounds, and I have not tried that. Two things must change for it: each instance keeps what earlier rounds recorded (here it is recorded anew at every walk, so it can shrink), and an origin not known yet counts as any object. A change event should also say whether the list got shorter, which facts need and start order does not.

## 5. std on the throwaway

721 repo tests import a std module; 578 of those should run, and 404 do. Why the other 174 don't, one cause per program:

| Cause | Programs | std modules | Covered by |
|---|---:|---|---|
| Memory: `__heap_base__`, loads, stores, growth | 52 | buffer, atomic, parts of fs and fmt | 5; needs the memory origin above |
| Intrinsics by width (`f32`, `i64` operands, `trunc_sat`), names shared with intrinsics | 33 | math | 2; step 19 has a hand-made table |
| SIMD vectors | 28 | simd | **no chapter names it**; I would put it after 5 |
| Literal unions: lists of `"a" \| "b"` through sort and filled | 9 | array | 4 |
| Facts through closures and `?.` | 8 | array, str, fmt | 4 |
| Host functions (`extern`): files, arguments, time, terminal | 7 | fs, args, io, time, process | 5 |
| `__callsite__` as a default | 5 | test, panic | 5 |
| Walks over a type's fields | 3 | json, fmt | **no chapter names it** |
| Small integers, `__array_copy__` | 2 | bytes, base64 | **no chapter names it**; storage is chapter 1's |
| Others: records, `is` on deep json, `null` joins, overloads | 27 | json (2 wrong outputs), fmt, array | 3 and 4 |

Modules whose every test passes: `date`, `map`, `utf16`. Streams have no test here that gets past the host functions. The four causes without a chapter or with a new origin should get one before chapter 5's brief is written, because "std's own tests pass" is what ends chapter 5.

## 6. The bill

| Part | Lines |
|---|---:|
| Pass after the walk: summaries, grading, moves (`start.vl`) | 307, measured |
| Recording: events, bindings without a value, escapes | about 160, measured |
| An origin on every value | about 30 of its own, plus one field on some 140 existing lines |
| Not built: `extern`, exports, memory, full messages | 150 to 300, guessed |
| Room for what building it finds | 100 to 150, guessed |

The old text-based section of step 19 (192 lines) goes away in exchange. Today's two files are 1,523 lines, and the effect files that feed them are more. Most of the recording belongs to chapters 2 to 4 and serves facts as well.

## 7. Found in today's compiler

- Of the 220 programs in one batch that S3.2 refuses, today's compiler accepts 19. Of the five I read, two trap when run and three move a declaration above a write that comes before it. The write goes through a helper's parameter (`shove(list2)`).
- `rev62_tostr_gen`: a `toString` that changes a list, called by a generic function's template, isn't seen, and the program prints 3 where the written order gives 2.
- `exitguard2` above builds an invalid module.
- 20 valid programs of the 380 in the same batch are refused, 4 of them with an internal compiler error ("after …'s rebuild").
- Since D20194's fix it refuses step 19's own source, over names that aren't bindings of the start code.
