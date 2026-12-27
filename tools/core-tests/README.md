# core-tests: tests for the new core's chapters 3, 4 and 5

Random programs over records, lists, maps, unions, `null` and function values, each with the output
it must print from an evaluator of its own (`model.vl`), and the lists of existing tests each chapter
must pass. Built in C109, before the chapters. Copy the folder to local disk before running it.

Chapter 2 (numbers, strings, functions, loops, modules, and edits) has its own tool in `chapter-2/`, README there.
Which function a name means (chapters 2 to 5) has its own tool in `lookup/`, README there.
`tools/c120/` holds two more generators for chapter 4 that write the answer with each program: `held.vl` and `above.vl`.

**Chapter 5** (modules, start order, std, the host, edits of what a function touches) runs from one command, `sh chapter-5.sh`: see [its part](#chapter-5).

**Chapter 6** (errors) runs from `sh chapter-6.sh`: see [its part](#chapter-6).

## Random programs

```sh
vl build coretests.vl -o ct.wasm            # `vl run ct.wasm -- …` then starts faster
vl run ct.wasm -- run --seed 1 --count 2000                          # today's compiler
vl run ct.wasm -- run --seed 1 --count 2000 --cmd "env VL_CORE=new vl run"   # any command line
vl run ct.wasm -- run --seed 1 --count 2000 --compiler C.wasm --base OLD/verdicts.tsv   # what moved
vl run ct.wasm -- run --seed 1 --from 158 --count 1 --no-refuse --mods 1 --shrink 1 --rounds 300
```

- 2,000 files take 40 to 60 seconds on 4 cores with the batch runner (no `--cmd`). `--cmd` starts one process per file.
- The command given to `--cmd` gets one file, prints the program's output, and writes to stderr when it refuses. It has 10 seconds per program (`--limit`).
- Draw i gives `p<S>_<i>` in one file; every third i also `s<S>_<i>`, the same program over 2 to 5 files; and `x<S>_<i>`, the same with one mistake on the line marked `//!`.
- The last command reduces one failure, in up to a minute or two. Give the same `--skip` as the run that found it. A program depends on the generator's version, so keep the file too.
- `--skip a,b` leaves out families of shapes; `--only a,b` keeps kinds of mistake; `--plant KIND` plants one kind; `--drops` counts drawn programs that were not used and why.

Verdicts: `ok`, `wrong` (other output), `trap`, `refused` (at the check), `emit-refused`, `compiler-trap`,
`invalid-wasm`, `let-through` (a mistake not refused), `late-emit-refused` (a mistake refused only at
emit), `wrong-line`. For the new core, "not built yet" shows as `refused`: read the groups, not the count.

| File | Holds |
|---|---|
| `tree.vl` | types, which type may be delivered where, the syntax tree and its printer |
| `model.vl` | the evaluator. It drops programs with cycles, overflow, bad indexes, deep recursion |
| `gen.vl` | the generator; families: unions, null, fn, maps, readonly, wider, literals, generic, bare, loops, open, match, parts, floats, covariant, equality, narrow, recursive, modules, twice |
| `plant.vl` | the 24 kinds of mistake |
| `coretests.vl` | the runner, the grouping of failures and the reducer |

## How far to trust it

- **The evaluator** agrees with `scripts/oracle/oracle.ts` on 844 of 846 programs (seed 32; programs with a generic function, which the oracle can't read, not compared). Both others test a function field at another parameter type, where the oracle says no and spec T8.3 says yes; today's `vl` agrees with the model.
- **Ten faults planted in copies of today's compiler**, one at a time, seed 41, 2,000 programs each. All ten show:

| Fault | Verdicts that differ |
|---|---|
| a list copied where it is to be shared | 21 |
| a narrowing kept after the write that ends it | 48 |
| the last tag of a union test left out | 20 |
| a write through a `readonly` list not refused | 2 |
| a list of narrower elements accepted as a wider one | 34 |
| a `match` with a missing arm not refused | 25 |
| a map's store always at the first entry | 21 |
| `null` accepted where the type has none | 103 |
| a record test that takes "some values fit" as "fits" | 74 |
| any function passing a test at another function type | 11 |

`readonly` is the thinnest: 2 differences in valid programs that today's compiler refuses for the reason in D20982, so a compiler without that fault would show none. When that rule is the subject, plant it: `--count 600 --plant readonly --only readonly` shows the same fault in 18 of 50 mistakes.

- **Today's compiler**, seed 41 at 49c699b8: 1,691 of 2,001 ok. The other 310, all traced to `vl`:

| Count | What | Filed as |
|---|---|---|
| 126 | a record built part by part, "record under construction" | D20987 |
| 26 | a literal type beside a value `if`, "a lead below a statement" | D20988 |
| 91 | about 25 smaller refusals at emit | the emitter's own "cannot yet lower"; not filed one by one |
| 39 | valid programs refused at the check: two record layouts in one place (spec T4.6, "partial"), narrowing | D20972 to D20982 |
| 19 | a write or delivery no value can satisfy (`never`, spec "partial"), let through or caught only at emit | not filed |
| 4 | a `match` with a missing arm, let through or caught only at emit | D21002 |
| 5 | invalid module 2, wrong line 2, compiler trap 1 | D20986, D20989, D20981 |

- **Limits**: no std, no `extern` in these programs; `i64`, `f32`, sets and small integers only with `--with`; no getters or operators on records, no list changed while it is walked. Speed, edits and unrelated modules are C106's bench. What ends a narrowing, and where a narrowed value may go, is covered more densely by `tools/c112/` (`leak.vl`, `facts.vl`): run those too. There, only `.b.vl` must be refused; `.g.vl` and `.h.vl` may be refused, but may never print anything else.
- **Two things to add by hand for chapter 4** (`plans/core/chapter-4-facts.md`): `programs/rule-3-valid.vl` must stay accepted (rule 3's narrower form), and rule 7 needs a nominal type (`type T = new { … }`). Neither this generator nor `facts.vl` makes one, so add it to `facts.vl` when it runs on chapter 1's types. The study's own probes are in `tools/c112/review/`.

## Required tests

`required-chapter-3.tsv` (1,322) and `required-chapter-4.tsv` (10,607), one row per test:

- `lost`: the 18 tests step 19 of the redesign study failed (8 and 10)
- `repo`: tests whose syntax needs that chapter and nothing later (1,186 and 10,126)
- `known`: known cases in code the core replaces, from `plans/known-cases-by-owner.md` (128 and 471; D20294, D18553 and D20786 are fixed since). `want` means the file holds the output, `read` that only its comment says what is right

```sh
cp required.vl <checkout>/scripts/ct-required.vl && cd <checkout>
vl run scripts/ct-required.vl -- <here>/required-chapter-3.tsv /tmp/rq3 1 "env VL_CORE=new vl run"
```

It takes 13 seconds for chapter 3 and 2 minutes for chapter 4; the third argument takes every n-th row. Today's compiler gets
every `lost` and `repo` row right. `scope.vl` writes the lists again (usage at its top). Tests that need
std, `extern` or intrinsics (1,065) belong to later chapters. Chapter 2's own list
(`plans/core/chapter-2/tests-in-scope.txt`) holds about 85 tests that pass a function as a value; here they are in chapter 4.

<a id="chapter-5"></a>
## Chapter 5: modules, start order, std (C128)

```sh
cp -r tools/core-tests /tmp/ct && cd /tmp/ct
sh chapter-5.sh 1 2000                                                    # today's vl: 3 minutes, 80 seconds when run again
RUN="env VL_CORE=new vl run" BUILD="env VL_CORE=new vl build" sh chapter-5.sh 1 2000
PARTS="order host" sh chapter-5.sh 7 4000                                 # some parts, seed 7
```

`order` and `types` take a minute each for 2,000 programs on 4 cores. One line comes out per part, and everything is kept in `/tmp/core5` (`OUT`). Exit 1 when anything is not right; today's `vl` exits 1, for the known faults below. Seeds 1 to 4 run side by side. `VL_REPO` names the checkout whose `runtime/loader.js` the host part loads.

| Part | What it is | Today's `vl` |
|---|---|---|
| `order` | `coretests.vl --order`: declarations put below the statements that reach them, in 1 to 4 files. `order.vl` answers S3.2 and S3.6: as written, moved, or refused and where | 1,782 of 2,001 |
| `types` | `coretests.vl --with wide,sets,small`: `i64`, `f32`, sets, small integers in lists. Split programs also carry six mistakes between modules: `private`, `missing-export`, `imported-const`, `ambiguous`, `clash`, `no-module` | 1,700 of 2,006 |
| `std` | `std-calls/`: 42,843 calls of std's exports with the answers of today's `vl`, a file per module, `each/` a file per line of `std.tsv`, `traps/` 20 calls that must stop. When a module fails, its lines are run one by one | all, plain and `-O` |
| `host` | `host/cases.mjs`, 48 programs by hand: exports, `extern`, callbacks, facts across a host call. `run.mjs` loads them with `runtime/loader.js` | 46 of 48 |
| `edits` | `chapter-2/edits.vl --effects`: a new read, a new write with and without a fact above it, a write moved into a callee, a write gone, up to several modules away from the error, both ways. Answers from `effects.vl` | all of 3,000 |

`stdcalls.vl -- write --out std-calls` draws the calls again (2 minutes; needed only when `std.tsv` changes).

### How far to trust it
- **The start-order model** and C113's generator answer the same on 24,306 programs that both settle (`start-order-compare.vl`), of 60,000 drawn. A program in which what a function surely does and what it may do give two answers is dropped.
- **std's answers are today's own**, so a fault in today's std stays. C67 and C77 compared std with Python, Node and exact arithmetic.
- **Not called**: `atomicWaitI32`, and `env`, `args`, `fs`, `io`, `process`, `time`, `wasm`, `panic`, `test`, which std's own tests cover.
- **Seven planted faults, all caught** (`faults/ch5.vl`; the last two are kinds of `tools/stop1/fault.vl`):

| Fault | Shows |
|---|---|
| `cross`: a declaration moves past a change of a list it reads | 54 of 2,001 in `order` |
| `closure`: a function handed on as a value is not looked into | 1,010 of 2,001 in `order` |
| `pad`: padding counts bytes | `str` and `fmt` in `std` |
| `leap`: 2000 is no leap year | `date` in `std`. The first draw missed it, so the dates now hold the ends of centuries |
| `callback`: only a direct host call runs the exports | 1 of 44 in `host`, the one through two functions |
| `missed`: an error in a file that didn't change is lost | edit 5 of `edits` |
| `kept`: an old error in a file that didn't change stays | edit 8 of `edits` |

`callback` hangs on that one program, so host calls are the thinnest part. Give a planted std to the calls with `--cmd "env VL_STD=/tmp/f/pad/std vl run"`.

### What today's `vl` gets wrong here
- `order`: more than half of its misses are a `const` with a number in a template that does not move (D21045). The rest is "cannot yet lower" and the groups above.
- `types`: D21061 to D21064 (three invalid modules, one compiler trap), D21066, D21067. No wrong value.
- `host`: `end-of-top-level-never-assigned` (D20995) and `fact-kept-when-no-export-writes` (as D21065).
- **Where the spec refuses and today's `vl` doesn't**: a function kept in a `let` that is never assigned again, above the `const` it reads. The model follows the spec. It is on `plans/core/changes-at-the-switch.md`.
- **Not written**: getters, operators and methods in start order (`tools/c113/adv.mjs` has them), and import cycles.

<a id="chapter-6"></a>
## Chapter 6: errors (C138)

```sh
cp -r tools/core-tests /tmp/ct && cd /tmp/ct
sh chapter-6.sh 1 1540                                                    # today's vl: 5 minutes
CHECK="env VL_CORE=new vl check" RUN="env VL_CORE=new vl run" BUILD="env VL_CORE=new vl build" sh chapter-6.sh 1 1540
PARTS="one calls" sh chapter-6.sh 7 3000                                  # some parts, seed 7
BASE=/tmp/core6 OUT=/tmp/core6b CHECK="…" sh chapter-6.sh 1 1540          # only what moved since the run in /tmp/core6
sh mistakes/why.sh /tmp/core6/one.tsv <name>                              # one program: what was planted, what was said
```

`CHECK` has to take `--batch --json --severity error` and many files. The first run copies std, bench, tests and compiler out of `VL_REPO` (17 seconds). One line comes out per part, `$OUT/<part>.txt` has the kinds and an example of each failure. Exit 1 when anything is not right; today's `vl` exits 1.

| Part | What it is | Today's `vl`, seed 1 |
|---|---|---|
| `valid` | 5,042 programs of the repo with no mistake: std, bench, compiler modules, tests of 30 lines or more. No error may appear | all |
| `one` | one mistake of 77 kinds in those programs: 16 kinds change a line, 4 break the text, 57 add a line (22 of those are other languages' spellings). Every eighth program is reached through an import | 1,482 of 1,540 |
| `two`, `five` | that many mistakes in one program, no two about one value, none that stops the reader | 374 and 357 of 385 |
| `calls` | functions with un-annotated parameters called at several types, in one or two files, by the rule of chapter-6-errors.md, part 2 | 1,081 of 1,540 |
| `never` | about 530 programs of `one` and `calls`: a refused one prints nothing, exits 1, leaves no file, and `check`, `run` and `build` list the same places in the same order | all |
| `fix` | 350 programs with a `let` for a `const`, an annotation, an unused or missing import, a `${x}`, or one of these beside a real error: `--fix` mends them, they print what they printed, a second `--fix` changes nothing | 324 |
| `time` | 32 mistakes in four big compiler modules; more than a third and 40 ms slower fails | 21, worst 4.8 times |

The new core at #14169 (2026-12-26, seed 1): `one` 1,490, `two` 380, `five` 380, `calls` 1,443, `never` all, `fix` 336, `time` 26 to 28.

A report counts by its lines and by a word it must hold (the name or type that is wrong), never by its wording. "column too" counts those at the very column the design asks for; it decides nothing. Verdicts: `let-through`, `dropped` (one of several is missing), `misplaced`, `follow-on` (an error where nothing is wrong), `doubled`, `order`, `other-rule`, `false-error`, `crash`.

### What the repo's own tests pin

`mistakes/rules.tsv` (written by `rules.vl`) has a row per rule of the spec that refuses something. Of 184 rules, 163 have a refused example, 285 in all, which pin the start of the message and not the place. 139 have a test that cites the rule or carries its example's message, always with a line and column. Outside `known/`, only 27 refused tests give no place.

- **27 rules have their example and no other test found**: L4.1 L7.2 T2.2 T2.7 T3.5 T3.7 T4.9 T4.10 T7.2 T9.11a T9.11e T9.11g T9.13 T11.1 T11.4 E1.2 S1.3 S2.2 S2.4 S5.2 S7.1 N5.2 M2.3 M3.7 M6.2 STD3.8 STD3.9. T2.7, T9.13 and M6.2 are planned, not built.
- **17 have neither an example nor a test.** Most speak of severities, exit codes or std's versions. The rules a program can break are L7.4 (backtick), L8.1 (labels) and T9.11b/c.
- A rule and a test are matched by number or by message, so a test in other words is missed: read the 27 as "look here", not as "untested".
- **Several errors in one program, their order, and errors under a time limit are pinned by almost nothing**, so the parts above went there.

### How far to trust it

**Twelve planted faults, all caught** (`faults/ch6.vl`, seed 1, 462 programs a part):

| Fault | Shows |
|---|---|
| `lost`: a wrong operand of `-` is not reported | 6 of 462 in `one`, 8 of 115 in `five` |
| `fourth`: the fourth error is lost | all of `five`, 52 of 462 in `calls` |
| `twice`: an unknown type is reported twice | 18 in `one` |
| `line-off`: a wrong argument is reported one line up | 19 in `one`, 161 in `calls` |
| `follow`: a missing field brings a second error | 19 in `one` |
| `valid`: a `match` that names all three members is refused | 19 in `valid` |
| `per-call`: a mistake is reported for every call | 49 in `one`, 26 in `calls` |
| `order`: errors from the last line up | 112 of 115 in `two`, and `five` |
| `other-words`: a wrong element in another rule's words | 6 in `one` |
| `ran`: a write to a `const` is an error for `check` alone | 1 of 388 in `never` |
| `fix`: `--fix` removes an annotation that gave a literal its type | 3 of 350 in `fix` |
| `slow`: a missing field costs a long search | 1 of 32 in `time` |

`ran`, `fix` and `slow` are the thin ones. The first runs missed `order`, `ran` and `slow`. The first `order` and `ran` faults changed nothing a user sees and were planted again. `never` now also takes programs from std and bench, and `time` now warms up and times the clean programs twice.

- **The answers of `calls` come from the design page, not from a build.** The trial of C126 was not run on them. Where one operator has two wrong operands (`pair`), any place on the call's line counts.
- **Not written**: warnings (`redundant-type` and the others that need types), errors in a dependency (D4.7), a mistake in a type's declaration, and methods or operators chosen by type (`lookup/` has those).
- A check in the `time` part is timed, not counted, so a busy machine can give one or two false alarms near the limit.

### What today's `vl` gets wrong here

- **A refused `match` is accepted**, 1 of 1,540, and runs an arm for values it doesn't name (D21002). It needs only an unrelated function that puts a value of un-annotated type into a `let`: the types then take a second pass, and the first has already lowered the `match`. PR 13969, merged after these scores were taken, fixes it. To look for more of this kind, append such a function to a program: its errors must not change.
- `calls`: an error for each wrong use instead of one for each argument (150), one of two wrong arguments not reported (172), the place in the body and not at the call (137).
- `one`: 38 of the 58 failures are a missing `}`, `)` or closing quote, which give two errors or more. 11 are a name declared twice, whose later uses are judged as the second one.
- **An unrelated mistake makes correct code wrong**: 4 programs get "holds a fresh map, is built as Circle by this delivery …" elsewhere as soon as they hold any error.
- `fix`: all 26 are `toString`, whose import the error names and `--fix` does not add.
- `time`: an undeclared name or unknown type adds 1.5 to 3 seconds (C131 has the fix), a wrong callback result 1.4 to 1.8 times.
