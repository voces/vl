# New core, chapter 2: the walk (design notes for the brief)

From the design study, 2026-12-24. Builds on CORE-1 (types and storage) and CORE-2a (the IR a core can use).

## What it delivers

One walk that types a function's body at the argument types of each call and produces today's IR in the same pass, behind `VL_CORE=new vl build`, off by default and not documented for users.

- **In:** numbers, strings, booleans, `let` and `const`, operators, templates, `if`, `while`, `for` over ranges, declared functions with and without annotations, recursion, methods on these types, `print`, and imports between files of the program.
- **Out, refused as "not built yet" with the name of the missing part:** lists, records, maps (chapter 3); unions, `null`, `is`, `match`, function values, lambdas (chapter 4); std and the full start order (chapter 5).
- **Size:** 6,000 lines, as in `after-a1.md`. Stop and ask at 9,000.

531 of the repo's 11,611 test files stay inside this (`chapter-2/tests-in-scope.txt`): 384 should run, 147 should be refused. Counted with today's parser by the kinds of syntax they use, so a few that use a function as a value may be in the list wrongly. Step 19 gets 375 of the 384 right and refuses 114 of the 147.

## The six rules from step 19

Each closes a way for one module to change another. The last column says when it can be tested; the *shape* of a function's result has to be right in this chapter, even where nothing fills it yet.

| # | Rule | Chapter 2 builds | First real test |
|---|---|---|---|
| 1 | What a function may write, with the type written, is part of its result. A call adds its callee's writes to its own. No table over the program | The field in the result, filled for module variables | 2, fields in 3 |
| 2 | Methods, operators and getters are looked up in the scope of the module around the call, then in the module that declares the receiver's named type (E11.4) | All of it, for numbers and strings | 2 |
| 3 | A captured fact lasts as N5.3 says. A function only ever called by its name keeps the facts each call finds standing; any other keeps facts only of names nothing assigns | Which functions are only called by name | 4 |
| 4 | A call through a stored function is recorded in the result by its function type. The module being settled answers what that may write | The place for it in the result | 4 |
| 5 | Parameters and result of a written function type are slots | Nothing; CORE-1 has the slots | 4 |
| 6 | One module is parsed and its repeated names renamed at a time | All of it. The prototype got this wrong by joining all files into one text | 2 |

## Other rules for the walk

1. **"Some K" is one member in every join, narrowing and comparison.** The walk never lists a slot's layouts; only lowering does. Step 19 did list them and became 1.7 times slower.
2. **Checking never asks for a layout,** and the walk has no access to the layouts table. A build with random extra layouts gives the same errors.
3. **A type test on "some K" is never settled as "no" because `K` lacks a field.** By Robert's ruling (N2.2) a `K` slot in `K | X` may hold a record that is also an `X`. The running program answers from the record; the checker keeps the arm. (Chapter 4 needs this; it is written here because it decides what a settled test may rest on.)
4. **One record per module.** It holds the module's instances, their results, IR and errors. Another module is read through one function, which logs the question and the answer.
5. **Names, not numbers,** in everything a record holds. Counters stay inside one module's walk. `rrHeapKey` is unique within one compile only, so it stays out of records.
6. **Rounds end.** An instance's result only rises, and an answer that a type rests on is not taken back. A bound on rounds is a compiler bug report, not an ending.
7. **Union members in a message are ordered by name,** never by the order in which types were made.
8. **An error that is still there when the walk settles is reported once, at the first place in the text.** In step 19, another module could change which of two errors came first.

## What chapter 1 leaves to the walk

From `docs/architecture/core/README.md` and my review (`chapter-1-study-review.md`). Items 1, 7 and 8 bind chapter 2; the others start with the first slots, in chapter 3, but the module's record needs a place for them now.

1. `Types.knownFits` is final before the first question that needs it. Answers are kept, so a provisional one from a round must not reach `stands` or `tests`.
2. `putInto` for every value that goes into a slot, by a cast too. A declared function's arguments and result are puts as well, for each function type its slots have.
3. `testedAs` for the view a test leaves.
4. Every write is logged with its receiver's type, its field and the type written, because `brokenBy` is asked again on every build, for reused modules too. The integrator has ruled (2026-12-24): a module is judged on its own log and those of what it imports, at any depth, and never refused because of a module it can't reach. Where only an importer brings the write and the value together, the error is reported there and names both places. This chapter builds that loop.
5. A literal is delivered part by part: a part that isn't itself a literal is not `fresh`.
6. Where `checked` is true, the code looks at the layout and traps. It is never an error at compile time.
7. All arms of a join are gathered before `join` is asked.
8. A log kept between builds holds types by content, and a place includes its module.

## The 18 required tests

`plans/compiler-redesign/step19/misses-new.tsv`: programs the study lost with its last change. **None can run in chapter 2,** because all of them use lists, records, maps, `null` or function values. They become required tests of the chapter that first covers them, and that brief should name them:

- **Chapter 3, lists, maps and records (8):** arrays/anon-record-row-keyed-by-its-type, lists/held-list-call-adopted-at-destination-positions, the four soundness/record-list-* tests, structs/width-param-declared-return-instance, types/error-record-join-nested-value. **Three of these are wrong programs that step 19 accepts:** record-list-const-index-part-handed-on-reject, record-list-const-spread-beside-wider-part-handed-on-reject, error-record-join-nested-value.
- **Chapter 4, unions, `null` and function values (10):** closures/narrowed-fn-arm-place-call, closures/record-fn-field-two-results-any-depth, generics/union-alias-instance-applied-at-emit, maps/readonly-view-same-element-runs, match/object-arm-nested-object, records/recursive-row-atom-field, the two soundness/recursive-nullable-alias-* tests, structs/nested-width-nullable-existing-record, unions/list-covariant-nested-container.

CORE-1 can already use the types in them as input to its own tests, above all the recursive ones: five of the 18 crashed the prototype.

## Speed

Measured from the day the first program runs, not at the end. Same machine, same minute, best of 5, with today's build cache cleared.

**Compile time.** The tests are too small to show it, so there is a generator, `chapter-2/gen-big.vl` (small functions that call each other; `vl run gen-big.vl -- a` to `d` for the four sizes). For the annotated column, `: i32` was added to every parameter and result. First numbers, processor time of a whole `vl build` for today:

| Functions | Today, no annotations | Today, annotated | Step 19, either way |
|---:|---:|---:|---:|
| 125 | 0.8 s | 0.2 s | 0.1 s |
| 250 | 1.9 s | 0.4 s | 0.2 s |
| 500 | 4.2 s | 0.6 s | 0.3 s |
| 1,000 | 11.4 s | 1.3 s | 0.6 s |

Not a fair race yet: step 19 writes text and skips today's passes, verifier and byte writer. One run each, on one shape of program. At 6,000 functions step 19 trapped, and I did not look into why. What it does show is what to aim for: time that grows with the program, and no penalty for leaving annotations out.

**Bar:** on annotated programs no slower than today, everything included, and linear from 1,000 to 4,000 functions. Report the walk apart from what follows it, because the second part is today's code. More than 10% slower stops the chapter ("What would make us stop", point 3).

**Speed of the output.** 19 files in 12 of today's benchmarks are in scope: `arith/` f64-accum, i32-accum, i64-accum, intdivmod; `recursion/` ackermann, deeprec, fib, flatcall, flatcall-inlined, mutual, tailcall; the hand-optimised lambda-hot. Bar: within 10% of today on each, plain and `-O`. tailcall and deeprec also show whether tail calls survive.

## Done when

1. The 384 programs print the right thing and the 147 are refused at the right place. Every exception is listed with a cause.
2. 5,000 random programs from the shared generator, cut down to this chapter, in two separate batches on one frozen version: none wrong, every refusal explained.
3. **The property.** Over the in-scope tests, an unrelated module changes no status, output, message or position. Harness: `step19/tools/un.mjs`. The unrelated modules include the repo's own tests, because random ones missed a leak that those found.
4. **Reuse, in small:** random programs of 3 to 10 modules, 1,000 edits. After an edit the reused build gives the same errors and the same bytes as a build from nothing, and a body edit walks only its own module.
5. Both speed bars are met, with the numbers in the PR.
6. A clean self-compile, gates green, and today's compiler builds the same bytes.

## Suggested order, each step running programs

1. One module, annotated functions, numbers, `print`. First speed numbers.
2. Un-annotated functions and recursion: instances and rounds.
3. Strings, templates, methods. Rule 2.
4. Two modules, the log, rule 6, the property test.
5. Module variables and what a function writes. Rule 1.
6. The edit test, then both speed bars.

## CORE-1's rulings against the study's rules

I read the rulings of 2026-12-23 22:20Z, 23:30Z and 2026-12-24 00:25Z. **No clash.** Two things to hold on to:

- The run-time check that traps where a narrowed value is delivered reads the heap type. That is fine because it is code. It must not turn into an error at compile time when the layouts table happens to show the record can't occur, or another module decides whether a program is accepted.
- `storedApart` refuses 393 pairs "stored apart". It must keep answering from the types alone.

## Settled by the integrator (2026-12-24)

The brief is `briefs/CORE-2-walk.md`; it wins where the two differ.

1. The module log stays in this chapter.
2. Refusals match today's on position and kind for now. Wording comes in chapter 6.
3. If CORE-2a's index list slips, the edit test compares whole modules.
