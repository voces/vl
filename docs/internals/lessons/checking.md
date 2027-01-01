# Lessons: building, testing and measuring a change

Read before the first build of a chapter. [`worker.md`](../worker.md) says which checks a PR needs; this page says what goes wrong with them.

## Building

- `scripts/refresh-compiler.sh --quick` leaves the old compiler in place when the build fails. Read its log before testing.
- The refresh takes minutes to report a mistake. `vl check compiler/core/walks.vl` names one in about 20 s, but single modules checked alone can report errors that the whole compiler does not have.
- After merging a master that changes `std/` or the host's sources, run `scripts/fetch-host.sh` first. Otherwise the seed isn't refreshed and the tests use the old one.
- Two clean merges can give a tree that does not compile, or a wrong answer that neither side has. Build first, then test; have the merged form read again when both sides changed the same mechanism.
- To go on editing while a compiler builds, copy `compiler`, `std` and `runtime` to another folder and build there with `VL_STD` set to its `std`.
- `VL_NO_CACHE=compile` belongs in every measurement and every build of the compiler by hand.
- `vl build --names compiler/entry_tooling.vl -o X --compiler Y` gives a compiler whose traps name functions.
- To see inside the compiler, collect text in a list and give it out as the name of an `unbuilt` fault or the `why` of `unit.vl:buildProgram`. `print` in compiler code does not load.
- The compiler may import nothing from its host: `sort`, `filled`, `repeat`, `toUpperAscii`, `toLowerAscii` and checked `as! u8` need one, and only `refresh-compiler.sh` says so. Modules that `entry.vl` reaches can't interpolate an `i64` either.
- A list read once into a local goes stale when a later call replaces the list. `vl check` is silent; the next compiler traps on its own source.
- An exported function of `entry.vl` must keep its result type, since the hosts check it. One that takes a value holding texts makes the whole compiler compare texts letter by letter.
- A new field in a saved record needs a letter in `saved.vl:sortsOf`. Without it modules are never reused, and only the linked tests notice.
- Text from `showType` that is kept for another module goes stale in a warm build. Make it with `Types.wordedAt` at -1, or at the module that the text is about.

## Which check finds what

| Check | Finds | Traps |
|---|---|---|
| Linked tests (`linked.test.vl`, `linked_values.test.vl`) | faults that thousands of generated programs, the corpus and reviews miss. Run both before the first review | run through `scripts/vl-test.sh <vl> <seed> <file>`; a bare `vl test` traps without a reason. Each file takes about 5 minutes and 4 GB. Name the files: the directory runs both at once |
| Small files `tests/vl/core/{annotations,fits,laws,shapes,storage}.test.vl` | stops of the compiler | `ready-check` leaves them out |
| Corpus oracle (`tests/vl-oracle`) | hints and warnings that a case does not declare, shifted `@error-at` lines | one folder: `VL_ORACLE_ONLY=known/` with `VL_BIN`, `VL_COMPILER_WASM`, `VL_STD` and an existing `VL_TEST_TMP` |
| `node scripts/oracle/oracle.ts cases` | wrong answers in new cases, in 40 s | it does not know `new` types, number types apart, or literals past a test: such programs go to `tests/vl/core/linked/` |
| `vl run scripts/other-builds.vl` | `-O`, cached builds, `--fix`, repeated work | `-- --shard 1/400` runs the limits of repeated work alone in about a minute. It takes no `--help` |
| `tests/vl-scaling/scaling_shape.test.vl` | costs that grow too fast, and anything allocated per element of a literal | sits near the 4 GB limit |
| `scripts/spec-grammar.vl`, `spec_examples.test.vl` | syntax and examples that differ from the spec | a new example also needs `node --test tests/node/oracle_smoke.ts` |
| Fuel and allocations of the self-build | +1% is the limit of a PR | measure early: `VL_NO_CACHE=1 VL_FUEL=1 vl build compiler/entry.vl -o x.wasm --compiler <wasm>`, and `scripts/alloc-census.vl -- --self <wasm>` |
| `npm run test:node` | hosts and editor | no CI tier runs all of it |

- `bookkeeping-preflight` and `lint-self.sh` refuse a stale seed. That is not a pass: refresh, then run them, and run them before the long checks.
- Do the reviews before the long checks, since each change to `compiler/` starts those again.
- A 15 GB machine holds three builds or linked test files at once, not four. Don't refresh the compiler while a check runs on it.
- `vl fmt FILE` prints, `vl fmt -w FILE` writes, and `vl fmt -w` without files waits for input. Formatting splits lines, so check `@error-at` again after it.
- `@error-at` counts lines and columns from 0; `vl check` prints them from 1. `vl check` writes its findings to stderr.
- An interpolation is `\{x}`. A probe program with `{x}` tests nothing.
- Never put `scripts/*.vl` in a corpus run: they run for real.
- `grep -o` over all files stops at a binary one without `-a`.
- After a merge, search `docs/` for conflict markers; no check does.
- No check runs on a PR head usually means that it conflicts with master.
- Tests that fail on some machines without any change: `std_fs_write` needs GNU `time`, and `tests/node/deep_nesting.ts` needs about 1 MB of stack or an `-O` seed. Try master before looking for a cause.

## What `lint-self` refuses

- Two or more `if n is Kind { … }` in a row (`kind-ladder-incomplete`). One `||` expression, or a `match` that names every kind, passes.
- Comments that tell history ("was", "were"), and comment blocks over 4 lines.
- A closed set of texts under a type or field name that another type uses: it reads fields by name.
- A setter in disguise: `scripts/phase-state-census.vl -- --list` names exported functions of at most three lines that write a module variable. Put more of the state into one value.

## Generated programs

Random programs find most faults when they aim at the change; uniform ones find little. Generators to run or copy from, and a script that makes a failing program small, are in [issue 14566](https://github.com/voces/vl/issues/14566). What the ones that worked had in common:

- **The expected output is worked out in the generator**, by a small model. Comparing two compilers misses what both get wrong. A model must treat `p = q` as a second name for one record.
- **Write the same program twice** and compare: with an alias in place of `new`, with the type written and left out, directly and through a variable or a function, with one caller more.
- **Mix neighbours**: null, a literal, a lambda and an empty list side by side; a `new` type over a union or over `T | null`; three members of a union and not two; records where one has a nullable field more; types that hold themselves.
- **Use the value** after the test, and write a field afterwards. Programs that only read miss whole families.
- **Nest it**: a function inside a function that nothing calls, one read as a value twice, labelled loops in loops, several `let`s in a block.
- **Put a call that writes** right before the store or test in question.
- Use numbers at the edge (`2147483647`, then `+= 1`), since a wrong width shows only there.
- `vl run --batch` in four parts is the fastest way: about 1,000 programs in 30 s. Give scripts that run side by side a folder each.
- Before believing "0 differences", plant a fault and see it found. Two equal error texts such as "No such file" also count as equal.
- Give each reviewer's programs a folder, and run them all again after every repair. Repairs break programs of earlier readings.
- Compare with a build of today's master, not an older one.

## Reviews

- The architecture review of the final form finds what generators miss, mostly small programs with a neighbour that nobody had in mind. Have each later form read again.
- Designs that list exceptions fail: one more is found each time. Designs that hold list what is safe, or ask one function that already decides.
- Before the first review, list every place that makes or compares the thing in question (each `unionOf`, `join`, writer or reader) and say for each why it is right.
- "Always", "only if" and "any other" in new rules are the sentences that turn out false.
- Put a change of what a hint or rule means to the owner, with its reason, before building it.

## Measuring

- Compare fuel, sizes and allocations only between two compilers built the same way by the same compiler. `build/vl-compiler.wasm` after `--quick` is made by the older seed and reads 1.5% to 3% higher.
- The first run of a new compiler takes 8 to 25 s, since its machine code is made then.
- Self-builds side by side vary by 20%. One at a time, four rounds tell about 5%.
- The fuel of one file can hide that everything is walked twice. Measure the whole compiler.
- A compile that never ends: see the hang recipe in [`profiling-the-compiler.md`](../profiling-the-compiler.md). One stack in every sample is an endless loop; a slow refusal can be the text of its message.
- To time the files of a `vl test` run, set `VL_TEST_TRACE=1`.

## Changing many files

- Cut by script, then run `scripts/unreached.vl -- --with <test dirs that import compiler/> --write` until it finds nothing. It misses a module that nothing imports, and it edits two generated or multi-line files wrongly: restore `compiler/std_receivers.vl` and `compiler/cli_help.vl`.
- A byte check over the corpus misses programs written inside tests. Search for the producers of every value of a field, not only of the field.
- After a deletion, stale rows turn up in the tables of `scripts/`, `tests/vl/compile_cache_host.test.vl` and `tests/vl-opt/opt_after_link.test.vl`.
- `for c in text` walks code points, not bytes. `a until b` reads `b` once; `for x in xs` reads the length each round.
- `git reset --soft origin/master` after a fetch silently reverts newer merges. Merge instead.
- Import cycles are refused. A hook that a later file installs becomes a record of functions passed as a value.
- A function passed as an argument into a recursion copies the whole recursion. Pass a choice of literals.
- Comments alone leave the compiler's bytes the same: build twice and compare, and no new reading is needed.
