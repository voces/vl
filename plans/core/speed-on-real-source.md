# The new core's speed on real source (C139)

**Answer:** well inside the bar. On the compiler's own source a check by the new core's walk takes 0.23 to 0.63 of today's time. The bar is 1.1. With lints and start order put back in, I estimate 0.26 to 0.67.

## The figures

One core, best of five (best of three for the last two), in turn with today's `vl check --skip-imports`, 2026-12-24.

| Entry | Lines | Functions | Today | Slice | Ratio | Memory today / slice |
|---|---|---|---|---|---|---|
| `ast.vl` | 8,500 | 647 | 0.25 s | 0.16 s | 0.63 | 150 / 320 MB |
| `parser.vl` | 15,700 | 920 | 0.61 s | 0.32 s | 0.52 | 297 / 353 MB |
| `check_init_order.vl` | 42,800 | 2,690 | 1.47 s | 0.44 s | 0.30 | 419 / 352 MB |
| `typecheck.vl` | 213,000 | 10,285 | 11.24 s | 2.53 s | 0.23 | 2,091 / 1,122 MB |
| `ir_rec_writes.vl` | 381,000 | 17,819 | 20.85 s | 5.42 s | 0.26 | 2,680 / 2,144 MB |

- Today's figure is the whole command. Its start-up is 0.017 s, measured on a one-line program, so taking it off moves the first ratio to about 0.67 and the others hardly.
- The slice's figure is its own clock from reading the files to the last check of a write. It leaves out loading its own wasm, which a shipped core has compiled already, as today's has.
- Both get a first heap of 256 MB, which is what today's check gets. With `vl run`'s 16 MB the slice takes up to 40% longer on the small modules, all of it garbage collection. The memory column of the small modules shows that heap, not what they need: 158 and 236 MB with the small one.
- The early figures sent to the integrator (0.81 and 0.65, or 1.0 to 1.5 "with start-up taken off") had the small heap, and I took start-up for 0.05 to 0.14 s. These replace them.
- `--skip-imports` keeps today's lints to the one named file. Lints on every module are 3.1% of a check of `typecheck.vl` (9,683 samples), too little to see in the times, which vary by 10 to 20% between runs.

### With lints and start order put back in (an estimate)

| Entry | Today, all lints | Slice, lints, start order asked first | Ratio | Start order for every function | Ratio |
|---|---|---|---|---|---|
| `ast.vl` | 0.26 s | 0.17 s | 0.67 | 0.26 s | 0.99 |
| `parser.vl` | 0.63 s | 0.35 s | 0.55 | 0.46 s | 0.74 |
| `check_init_order.vl` | 1.5 s | 0.5 s | 0.34 | 0.9 s | 0.56 |
| `typecheck.vl` | 11.6 s | 3.0 s | 0.26 | 4.3 s | 0.37 |
| `ir_rec_writes.vl` | 21.5 s | 6.3 s | 0.29 | 8.5 s | 0.39 |

Today's column is the measured time plus 3.1%. Lints are taken at what they cost today. Start order is 0.2 s for 20,000 functions if it asks first, and 2.7 s if it sums up every function (C123's expectation and C119's measurement), by the number of functions. Measured since: 0.01 s without a hit ("Start order at full size").

**This replaces "6 s against 13.4" for `typecheck.vl`.** I had taken 13.4 s from one slow run and read the difference as the price of lints.

## What the slice does

It parses, resolves names across modules, walks every function that has no type parameters to the end, and generic ones at the types callers give. In it: unions, `null`, `is`, `match`, `==`, casts, facts on variables and paths with joins and loops, lists, maps, sets and records, function values, defaults and named arguments, un-annotated functions in rings, what is stored where (`layoutsOf`, `storageOf`), and which writes break it (`brokenBy`). It keeps the IR that CORE-2's walk builds for numbers, calls and branches.

**Coverage:** 17,814 of 17,819 functions of the largest entry pass with no complaint. The 6 false complaints are: a parameter's default with open function types (3), a variable's literal type through a call (2), `pop` in an argument (1). About 4% of expressions are not marked as walked on their own; the ones I looked at are `&&` and `||`, which are walked as conditions.

**It really looks:** I planted 94 changes meant as mistakes (45 in `parser.vl`, 49 in the larger entries). 90 were reported, nearly all on the line or the one after. The other four:
- Three are legal code. One is a `return 1` in `strContains`, whose result type isn't written. It then gives `boolean | i32`, and nothing in `parser.vl` calls it, so today's check accepts it too. From `typecheck.vl` the slice reports it, at the callers' conditions.
- One is a real miss: a made-up intrinsic name, `__x__q(…)`. The slice takes any name of that form without looking it up. The real core has to look it up in the list of intrinsics to refuse it.

## Rounds

Bodies that are walked again are not a problem.

| | `typecheck.vl` | `ir_rec_writes.vl` |
|---|---|---|
| Functions walked more than once | 500 of 10,285 | 950 of 17,819 |
| Most walks of one body | 4 | 4 |
| Expressions walked again | 90,000 of 490,000 | 181,000 of 910,000 |
| of those bodies, for a question about a call | 253 | 520 |
| Loops walked again | 103 of 6,804 | 188 of 12,328 |

The largest rings are in `check_relate_core.vl` and `emit_mono.vl`. `ir_build.vl` and `ir_lower.vl` have large functions that call each other, but most have written results, so they form no ring.

## What the slice leaves out

| Left out | Price | From |
|---|---|---|
| Lints | 3.1% of today's check | measured on `typecheck.vl` |
| Start order | 0.02 s on `parser.vl`; 0.01 s at 20,000 functions; up to 2.7 s if it doesn't ask first | C142, C119 |
| Closures that write what a fact is about, exact facts through function values | a few percent | guess |
| Error wording | nothing on a clean check | |
| `extern`, shape functions, types of small intrinsics | a few percent at most | guess |

### Start order: what "asks first" means, for chapter 5

Most functions can't go wrong, so sum up only those that can. After a module's walk (`chapter-5-build.md`, part 3):
1. List the variables that have no value yet at some point where code runs. Leave out those that only their own function uses.
2. Mark the functions that read or assign one of them, and those that call a marked function or use it as a value.
3. A point that runs an unmarked function is fine. That is nearly all of them.
4. Only for the others, sum up the function and what it calls, and grade it.

It rests on one rule: making or naming a function counts as running it. On VL's parser this took 0.012 to 0.015 s, against 2.7 to 4.0 s for summing up every function, both in the text-based trial. At 20,000 functions it takes 0.01 s (next section). Two things keep it true:
- Mark each function once, by the latest-declared variable that it reaches. Marking once for each variable grows faster than the program.
- Work on numbers, not names (`tools/c119/closing/fast.vl`).

## Start order at full size (C142)

**Answer:** yes. Without a hit, start order takes at most 0.2% of a fresh check on the compiler's own source, and 0.6% on generated programs of 20,000 functions. A **hit** is a call above a variable that the function can reach. A hit has to be paid for, so a flat 1% bar can't hold there: the worst one costs about a third of the check. No growth faster than the program is left.

Asking first now runs inside C139's slice (`tools/c142/`). Best of 3 to 7 runs, on one core.

| Program | Functions (run points) | Marked | Slice, all | Start order | Share | Today's whole check |
|---|---|---|---|---|---|---|
| `ast.vl` | 647 (8) | 428 | 0.17 s | 0.2 ms | 0.1% | 0.29 s |
| `parser.vl` | 920 (8) | 428 | 0.38 s | 0.3 ms | 0.1% | 0.66 s |
| `check_init_order.vl` | 2,690 (28) | 1,033 | 0.48 s | 0.9 ms | 0.2% | 1.59 s |
| `typecheck.vl` | 10,285 (132) | 2,537 | 2.64 s | 5.1 ms | 0.2% | 12.6 s |
| `ir_rec_writes.vl` | 17,819 (186) | 4,022 | 6.04 s | 11.8 ms | 0.2% | 21.0 s |
| 8 late variables, no hit | 5,000 / 10,000 / 20,000 (41) | all | 0.39 / 0.95 / 2.18 s | 2.7 / 4.4 / 13.0 ms | 0.7 / 0.5 / 0.6% | 2.4 / 4.2 / 7.9 s |
| A late variable for every 4 functions, no hit | same (41) | all | 0.42 / 1.28 / 2.32 s | 2.7 / 6.2 / 13.6 ms | 0.6 / 0.5 / 0.6% | 2.0 / 5.1 / 10.7 s |
| One hit that reaches 1 function | same (2) | all | 0.23 / 0.59 / 1.15 s | 3.3 / 148 / 14.6 ms | 1.4 / 25 / 1.3% | 1.7 / 2.9 / 10.0 s |
| A hit for every 20 functions, each small | same (251 to 1,001) | all | 0.37 / 0.75 / 1.54 s | 19 / 28 / 348 ms | 5 / 4 / 23% | 1.2 / 2.8 / 6.1 s |
| One hit that reaches 3 of 4 functions | same (2) | all | 0.66 / 1.74 / 3.70 s | 0.25 / 0.63 / 1.28 s | 38 / 36 / 35% | 3.2 / 11.3 s / out of memory |
| `typecheck.vl` with `const early = checkNode(-1)` near the end | 10,285 (133) | 2,540 | 3.5 to 4.8 s | 0.8 to 1.4 s | about 30% | 13.3 s |

- A "late" variable is one declared below the first statement of its module that runs a function.
- The 148 ms, and about 300 of the 348 ms, are one garbage collection that happens to fall there. With a first heap of 1 GB the 348 ms are 74.
- Two of these programs would miss 1% only because the rest of their check is so small (14.6 ms of 1.15 s).

### What the walk has to record

It records none of this today. **Light** is what I recommend:
- For each function: which top-level variables it names, and which functions it uses as values. The slice already keeps whom it calls.
- For the top level of each module: everything it does, in order, as numbers. That is 6,057 events on `typecheck.vl`.
- After a hit, the bodies that the hit reaches are walked again with everything recorded.

| Recording | Cost on every check | A hit that reaches 7,282 bodies of `typecheck.vl` |
|---|---|---|
| Light | -3 to +9% of the walk over the five entries, so not told apart from noise | 0.8 to 1.4 s, nearly all of it walking again |
| Everything, always | 2 to 8% of the walk on four entries, 22% on `typecheck.vl` | 0.14 s |

Light wins, because a hit is rare: no module of the compiler has one.

### After a hit

Reads decide too, and the times above include that. Two things grew much faster than the program at first. Both are fixed in the slice, with the same answers on every program:
1. **A function's summary held all that its callees read and write.** One hit that reached everything took 4.6 s at 5,000 functions, and 17 s when the functions call each other in a ring. Now a summary holds its own reads, writes and calls. One walk over the calls collects the rest, for the call in question only. 0.25 to 0.36 s at 5,000.
2. **A summary also held what the modules' variables contain.** The generated programs never showed this. The hit in `typecheck.vl` did: 18.4 s. That is now kept once for all functions, and summing up takes 0.07 s of the 0.8.

### Why functions are marked that can't go wrong

On the compiler all marked functions are of that kind, since nothing is hit. Of the 2,537 on `typecheck.vl`:
- 1,268 use a list, map or record of their own module that is declared below the first call at its top level.
- 207 use only a counter or flag that starts with a literal.
- 1,062 only call or name such a function.

What makes a variable late is mostly a small helper above it: `newParseTables()`, `sparseNew(-1)`, `memoKeyNew(3)`. 132 calls make 989 variables late. The helpers reach none of them, so asking ends there. Marking fewer would save at most 5 ms, so it isn't worth a rule.

### Answers against today's

- **Six faults planted in the compiler's modules: all found, none missed.** Each kind twice: a read directly above its value (`ast.vl`, `check_init_order.vl`), through a call (`lexer.vl`, `check_nj_join.vl`), through a stored function (a record's field, a list that a loop runs). Same line as today each time. In two of them today names another variable first.
- Three harder ones are found too: in a callback of `map`, through a function parameter, and through a function that another module keeps. No fault needs the full recording: both ways give the same answer. Two harmless changes are accepted by both.
- 6,500 programs of `tools/c113/gen.vl`: 608 use something the slice hasn't built. Of the other 5,892 one differs, for a missing operator.
- 173 start-order tests: 28 can't be built. Of the others the slice refuses 4 valid ones, and accepts 2 wrong ones whose fault isn't start order. All six are gaps of the slice: a default counts as run where the function gets it, and a bare name as running it.

**One correction to the plan.** "Making or naming a function counts as running it" is not quite today's rule: `const f = () => x` above `const x` is accepted while nothing runs `f`. So whoever reads such an `f` has to be marked by what `f` reaches. The slice does that.

## `vl build`

Not measured, but bounded. If the new core wrote code with no gain at all, a build would cost the slice's time plus everything today's build does after its check:

| Entry | Build today | Check part today | Slice plus today's rest | Ratio |
|---|---|---|---|---|
| `ast.vl` | 0.57 s | 0.25 s | 0.48 s | 0.84 |
| `parser.vl` | 1.25 s | 0.61 s | 0.96 s | 0.77 |
| `check_init_order.vl` | 2.52 s | 1.47 s | 1.49 s | 0.59 |
| `typecheck.vl` | 20.6 s | 11.2 s | 11.9 s | 0.58 |

The real figure should be lower: in a profile of `typecheck.vl`, more than half of the time spent writing the module goes to building IR from the syntax tree, which the walk does itself. This says nothing about how fast the *output* is.

## What was slow, and the fixes

**Chapter 1, with a patch** (PR #13968):
1. **Handing on a whole union is cubic.** Each member of a union read from a slot is known as every member, so 90 members meet 90 slots 90 times. One `list.push(x)` with a whole `Rhs` cost `brokenBy` 2.1 s. A value known as a member of the slot's type goes to that member, so that is taken first. The check of writes on `ir_rec_writes.vl` drops from 2.8 to 0.1 s.
2. **`putsOf` asks the same thing of the slot once for each member of the value**, and the log is keyed by text. Asked once and keyed by number.
3. C119's fix for `brokenBy` (`tools/c119/closing/storage.diff`) is worked in.

Checked: old and new give the same 120,000 deliveries, 37,445 puts and 432,000 answers about writes on random types. An architecture review found one answer that had changed, in which value a refused write names. It is fixed, with a test.

**Chapter 2, no patch:**
- Importing `../ir` makes the core depend on the whole emitter (345 modules). Each check of the core took 30 to 50 s and now takes 5 with a small file of the IR types.
- `instanceOf` builds a text key from its parameter types at every call of an un-annotated function. That was 8% of the walk on `parser.vl`. A function with all its types written can keep its instance beside its name.
- The slice's questions about calls follow each kind of write up through the callers once, for all questions together. They take 0.09 s on the largest entry, with the bodies walked again for them.

After these the profile is flat: garbage collection takes 19%, and nothing else over 3% on its own.

## What this doesn't show

- The slice accepts some wrong programs. A stricter rule could cost more, though none is known that would.
- Programs that aren't the compiler. Its source writes nearly all parameter types and few result types. C106's bench covers un-annotated code.
- The heap matters: a core run with a small first heap would lose the margin on small programs.
