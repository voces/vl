# New core: saving a module's record and using it again

C119, 2026-12-24. Design for CORE-2's owner to build. Tools and raw numbers: `tools/c119/`. The study's review (`saved-records-study-review.md`) is worked in. It adds to `compiler-redesign/reuse/README.md`, whose six rules stand.

**The plan holds.** Reading a record takes about 1% of the time today's check needs for the module; the stop line was a third of the walk. After a body edit a build walks one module. For the whole compiler (454 modules) that is an expected 0.7 to 0.9 s for a check, against 29.6 s today, *if* the core walks as fast as today's check.

## 1. Measured

Real results of step 19's walk (instances, types, calls, code) turned into records, written, read back into one shared table and compared. Best of 9, one core. "Front" is all a check needs; "code" is the IR.

| Program | Modules, lines | Today's check | Step 19's walk | Size: front, code | Build and write | Read front | Read code | Check all questions |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| VL's parser, with all it imports | 10, 15,559 | 690 ms | 3,870 ms | 238, 476 kB | 7.9 ms | 2.0 ms | 4.4 ms | 0.15 ms |
| roguelike, with std | 4, 1,473 | 37 ms | 26 ms | 10, 15 kB | 1.0 ms | 0.14 ms | 0.3 ms | 0.01 ms |
| tiny-db, with std | 5, 2,620 | 45 ms | 61 ms | 24, 36 kB | 1.5 ms | 0.22 ms | 0.5 ms | 0.01 ms |
| 34 copies of the parser's records, other names (a little larger than the compiler) | 374 records | | | 8.7, 15.6 MB | | 110 to 160 ms | 150 to 1,450 ms | about 5 ms (scaled) |

- **The parser is also the 10-module program**; no larger one runs in step 19. Its source was changed where step 19 lacks an operation (`u8`, memory reads, list copies): `prototype/shim.mjs`.
- **Step 19's walk is no measure of a real core's.** It is 6 times slower than today's check on the parser, because it repeats rounds and starts again when a layout is added. So every estimate below uses today's check time per line, which is also the core's own bar.
- **Reading code at size is mostly garbage collection:** 150 ms when no collection falls in it, up to 1,450 ms when some do. So code is read per function, and only when a function has to be generated again.
- Recording costs a fresh build about 1%. The records hold step 19's code, which already names layouts, so real IR should be no larger. Places are one number per node.

## 2. What an edit costs

Shares are over every function of the program, by lines. "Signature" counts the modules that ask about the function, when their own answers stay the same. "All above" is the ceiling: every importer at any depth.

| Program | Body edit | Signature edit | All above | std's lowest module (`bytes`): body, signature, all above |
|---|---|---|---|---|
| Compiler, 454 modules | 1 module, 1.4% | 1.9 modules, 2.7% | 45% | not imported |
| Parser, 10 | 1, 35% | 1.2, 41% | 72% | not imported |
| land-check, 13, with std | 1, 11% | 1.1, 12% | 41% | 2%, 67%, 83% |
| tiny-db, 5, with std | 1, 30% | 1.1, 33% | 66% | 6%, 77%, 100% |
| roguelike, 4, with std | 1, 28% | 1.1, 30% | 74% | 12%, 48%, 100% |

For `bytes`, "signature" is every module that imports it, so it is a ceiling for one function. A body edit to a function *without* annotations also walks the modules that call it, since they own its instances: 4% more modules in tiny-db, 3% in roguelike, none in the parser.

**Expected times** (estimates: today's processor time by share of lines, plus the measured reads, start-up and closing steps of part 5):

| | Today, any edit | Fresh | Body | Signature | All above |
|---|---:|---:|---:|---:|---:|
| Compiler, check | 29.6 s | up to 32 s | 0.7 to 0.9 s | 1.1 to 1.3 s | 15 s |
| Compiler, build | 54.8 s | up to 57 s | 1.3 to 1.5 s | 2.0 to 2.2 s | 26 s |

- **If a fresh compile were slower:** only the walked part grows. With a core half as fast as today's, a body edit in the compiler is about 1.1 to 1.3 s to check, and a fresh check about 62 s. The build row assumes generated code is reused per function (part 6). Without that, every build pays for turning all IR into code, 4 to 5 s here (`unit-code.md`).
- **"Fresh" counts start order twice,** since today's 29.6 s has a pass of its own for it. So it is a ceiling. **A body edit can cost more:** when the function newly reads or changes a variable outside it, start order is graded again, without a walk, in the modules where a run point can reach a variable without a value. Those are few (`chapter-5-build.md`, part 3); summing up every function would take about 3 s.
- **Module size sets the gain.** One module is a third of the parser's program. The worst case is `ast.vl`'s `nodeAt`: 265 modules import it, 85% of the lines.

## 3. The file

One file per module, or per group of modules that import each other. All numbers are variable-length; handles count from 0 inside the file.

| Part | Holds |
|---|---|
| Head | magic, length, SHA-256 of the rest |
| Names | each string once |
| Types | parts first, by index in this file: sort, name, names, marks, kids, body. **As written, with alias names.** Reading them goes through `table.vl:node`, which gives the program's handles |
| Declarations | name, kind, offset, SHA-256 of its text; its type |
| Questions | part 4 |
| Instances | declaration, parameter types, result, **its own** writes and reads (never those of what it calls), puts, start-order events and summary, calls (own instance or question, with node and copy), errors, length of its code |
| Module | imports as resolved, statements in written order and in the order walked, constants with a known value, logs for `brokenBy` |
| Code | per function: IR, then the generated bytes with a list of the names they refer to (part 6) |

- **A place** is module, declaration, offset in the declaration, copy. Never a line or an offset in the file. A declaration is named by its name and receiver type, a top-level statement by the hash of its text, with a number among equal ones.
- The front is read whole. The code part is a second file, or read from an offset, so a check never touches it. No record field is a counter that means something outside the file (`rrHeapKey`, slot and type indexes, variable numbers).
- **Errors of functions nothing reaches are kept too.** For a dependency (D4.7) they aren't shown, and printing decides that, not the record: the same module can be a dependency of one project and the project itself in another.
- **An error is kept as facts, without its suggestion.** "Did you mean `x`?" is looked up when the error is printed, from the fronts of that build.

## 4. When a record may be used

**File name:** SHA-256 of the compiler's own digest, the module's path, its text, and the settings that change a walk. `-O` is not one of them; it belongs to the generated code.

The file name only finds a candidate. It is used when **every question gets the same answer now**. Modules are taken in import order, so each question is put to a record that is itself current. A question is kept with who was asked, and the answer's SHA-256 (128 bits are enough). A weak hash gave false differences in my own test within minutes; it can as easily give false matches.

| Question | Answer |
|---|---|
| Which file is import `"./m"`? | the resolved path, or absent |
| What is name `n` in module `m`? | kind, declaring module, declared type **with its names**; or absent |
| What does type `T` of `m` stand for? | its written body, one level; parts are questions of their own |
| Which method, getter or operator `n` for receiver `R`? | one answer per place looked in, **the empty ones too** |
| What does function `f` of `m` give? | type with **parameter names and defaults by text** (and what a default looks up), result, what it calls by function type, whether it may call the host. **Not what it writes or reads:** those are the next two questions |
| Can function `f` of `m` change what this fact rests on? | yes or no, **both logged**, asked only where a fact stands at a call. About a variable, a field of what may be the same object (the type by content, chapter 1's test, not its name), or a list that may lose elements. A call of something unknown is a yes. Answered by following the calls through the records, and remembered for the build |
| What does `f` read and write for start order? | the summary, asked only after a hit (rule 9) |
| What is variable `v` of `m`? | asked for **every** exported variable, annotated or not: type, `const` or `let`, known value, **whether anything in `m` assigns it and with what types** |
| What is the text of `f` in `m`? | asked by a module that walks its own instance of `f`. Whatever that walk looks up in `m` is a question of the asker too |
| Which functions of the modules below are stored at function type `t`? | "these functions" **only if no module above can put one there**; a module that exports anything can't rule that out, and then it is "anything", with nothing to ask |
| Does known function `f` fit function type `t`? | yes or no (`knownFits`) |

Rules that follow, each closing a way to miss an error:

1. **"Absent" is an answer.** A new export, method or file can change a program that never named it.
2. **Answers compare types as written.** `typeKey` drops alias names. With it, renaming an alias would leave the old name in a kept message.
3. **An error that names a place in another module asks for that declaration's text.** Otherwise an edit there that changes no answer leaves the second place wrong.
4. **Nothing about importers is in a record.** "Nobody calls this", and what the entry module's exports start, are worked out at the end, from all fronts.
5. **A cycle is one record,** with every member's path and text in its name. An edit that opens or closes a cycle changes the group and so the name.
6. **The text that is walked is the text that is hashed.** Each file is read once per build.
7. **The door records the question before it answers,** and nothing else in `compiler/core/` can reach another module's record. A lint or an audit has to hold that.
8. **One function builds the answer for a declaration, and the walk reads only that answer.** Then a field that nobody put in the answer can't be used either. Types that aren't exported but show in a signature are part of it.
9. **The start-order summary is an answer of its own.** It is asked only when a run point can reach a variable without a value (`chapter-5-build.md`, part 3), and it includes the reads of everything the function calls in other modules. When only it differs, the module's start order is worked out again from its saved events. The module is walked again only if its statements now need another order than the one saved.
10. **A function whose parameters and result are all written has one instance, in its own module's record.** An importer reads the answer to "what does `f` give?" and never walks the body. Un-annotated and generic functions, and ones that take functions, may have one per importer. Measured on the compiler's own source (C132): without this rule 101,900 lines need 21,813 instances and 47 s, with it about 7,000 and 13 s, and the gap widens with size.
11. **Any other instance has a record of its own, named by its function and the content of the types it was asked at.** Every module that asks for it points at that name, and whoever finds it missing makes it. So deleting `b`'s call changes nothing for `c`, and modules that don't import each other share too. Functions that take functions stay out. From the review of C132, reasoned and not built.

## 5. Every build, whatever is reused

Measured on logs with the parser's counts per function (events and puts from step 19's walk with C113's pass; `tools/c119/closing/`), one core, best of up to 5, in ms:

| Functions, modules | `layoutsOf` | `brokenBy` | Start order as C113 has it | The same answers, faster code | One module's start order again |
|---|---:|---:|---:|---:|---:|
| 5,257, 112 | under 0.1 | 14 | 3,450 | 640 | 0 to 24, densest 200 |
| 10,261, 229 | under 0.1 | 28 | 7,200 | 1,310 | the same |
| 20,269, 463 | under 0.1 | 57 | 15,000 to 18,600 | 2,600 | the same |

- **After an edit the three take 0.06 to 0.26 s, under the bar of 1 s.** The table sums up every function. Chapter 5 asks first (`chapter-5-build.md`, part 3) and needs far less: a module keeps its events and its grade, and the summaries it read after a hit.
- **This is not a summary of one module alone:** it also rests on the summaries it read. They are answers like any other (rule 9), so a changed one is noticed.
- **Fresh, the three take 2.7 s (0.07 s of it grading), which misses the bar.** That is 9% on top of today's check. The faster code uses numbers for names and works out what is inside an object once between two stores (`fast.vl`). Without it, a fresh build would pay 15 to 19 s. `layoutsOf` and `brokenBy` are never kept. They read the logs in the fronts, whose reading is in part 1.

**What grows faster than the program:**

| Step | Smallest program | Today's code | With `storage.diff` |
|---|---|---|---|
| `brokenBy` | n record types put in one slot of `K`, and n writes through `K` | 2,000: 3.1 s; 4,000: 12 to 20 s | 5 and 10 ms |
| `brokenBy` | the same, and all n fields and n written values differ in type | 1,000: 3.6 s | 3.3 s |
| `layoutsOf` | n record types, each with one more field than the last, each value put in the one before | 100: 0.2 s; 200: 3 s; 400: 40 s | the same |
| Start order | n functions in a chain, each reading a variable of its own | 2,000: 0.25 s (faster code) | |

`storage.diff` (+22 lines) lists each type a slot's values have at a field once, with its first place. It gave the same answers on 3,000 random programs. Real code has few puts of a narrower value: 1 in the parser's 1,365 functions, 2 in tiny-db's 135. So the other two rows can wait.

## 6. Generated code

A function's bytes are kept beside its IR, with SHA-256 of: its IR, the layouts of each type it names, the `-O` setting, whether the program deletes from a map, the final signatures of the functions it calls, which lists are flat (C117), and the text of each body copied in. References are kept by name (`wasmRefsOf` lists them, five bytes each), so putting a module together is copying bytes and filling in indexes. When the hash differs, the IR is read and generated again. A new field in a list of `K` then costs the functions that name `K`, and no walk.

## 7. Where the files live, and what can go wrong

They go in the existing user cache, in a `records/` folder, with the host's own routines: `private_cache_dir`, `write_atomic`, `touch_lru`, `prune_user_cache`. Off with `VL_NO_CACHE=1`, and off in CI, like the compile cache.

| Case | What happens |
|---|---|
| Damaged, cut short, other format | length or SHA-256 fails in the host: no record, so a walk. The file is replaced |
| Hash right, contents senseless | a compiler bug. The reader checks every index against its table and gives up on the record, never on the build |
| Two builds at once | each writes a temporary file and renames it. A reader gets a whole old or new file, and either proves itself by its questions. There is no index or list of files that could disagree |
| Build stopped, or a crash | records written so far are good. A module whose walk ended in an internal error writes none |
| Disk full, folder read-only | no record is written; the build goes on without a word |
| Folder moved or copied | paths are relative to the folder of `vl.json` or `.git`, else to the entry's. The records are found again. std is `std:name`, a library its name and its path inside it |
| File renamed in the project | another name: a walk |
| Same text and path, other answers (two branches) | the newest replaces the older. That costs a walk, never a wrong answer |
| Module with errors | saved like any other, so an unfixed error elsewhere doesn't slow the next edit |

**Size:** about 24 MB for the compiler plus its generated code, then some 60 kB for each edit until the cache is pruned. **Checking itself:** as `VL_COMPILE_CACHE_VERIFY` does, a small share of reused modules is walked anyway and the two records compared byte for byte. A difference exits 71 and names the module and the first question.

## 8. For the builder

- **First:** the door and the questions, in memory, with `tools/stop1` `edits`. Then the file. The reuse rule is where errors get missed; the file is plain work.
- Write the record from the settled walk only, in content order, so the same module gives the same bytes. That makes part 7's comparison possible.
- Edits the bench lacks and this page needs: a new file that takes over an import, a method added where a lookup found none, an alias renamed, an edit above and inside a declaration that an error elsewhere points to, an import that closes a cycle, a function stored at a function type two modules down. Then the study's pairs in `tools/c119/review/edits/`: most are edits in a declaration the other module never names, or only in an importer. `storage.diff` is ready to land. Start-order summaries should be built on numbers from the start.

## 9. As built: what separate commands cost

PR #14027 on commit b815c7360 (master b71df4d01 plus batches 8 and 9 as they stood), 2026-12-25; the small program on c5caca309. Milliseconds of a whole command, start-up included, medians of 5 (7 for the small program), one job. "Today" is today's compiler with its own cache. Repeat with `tools/core2b/time.sh`.

| 2,020 functions, 10 modules, 22,239 lines (generated) | Check: new core | Check: today | Build: new core | Build: today |
|---|---:|---:|---:|---:|
| Nothing kept (`VL_NO_CACHE=1`) | 368 | 771 | 737 | 1,733 |
| First, writing the files | 502 | 763 | 868 | 1,655 |
| No edit | 5 | 5 | 6 | 6 |
| Body edit in one function | 295 | 753 | 398 | 1,725 |
| The same with PR #14103, which parses only the edited file (2026-12-26; 325 and 447 just before it) | 179 | 687 | 330 | 1,504 |
| Signature edit (a new default parameter) | 283 | 768 | 411 | 1,739 |

| `bench/games/raycast-fps`, 188 lines, 1 module | Check: new core | Check: today | Build: new core | Build: today |
|---|---:|---:|---:|---:|
| Nothing kept | 48 | 41 | 53 | 49 |
| First | 48 | 42 | 57 | 48 |
| No edit | 5 | 4 | 4 | 4 |
| Body edit | 48 | 41 | 55 | 49 |
| Signature edit | 50 | 42 | 57 | 48 |

- **Large programs:** after an edit a build takes 23% to 24% of today's time and a check 37% to 39%. Against the new core from nothing, reuse saves about 45% of a build and 20% of a check. The rest was reading and parsing every file, which ended with PR #14103, and putting the module together.
- **Small programs:** nothing to gain. The new core is 4 to 9 ms slower there, with or without saved files.
- **Writing costs** about 130 ms on a first check and on a first build of the large program.
- **Size:** 2.6 MB for the large program, 172 and 92 kB for each module of 56 kB of source; the module built is 520 kB. The compile cache's size limit covers them, oldest first.
- **The largest real programs** that the core takes have fewer than 200 lines, so the large one is generated. Its modules call each other little; a program whose modules all rest on the edited one gains less.
- **A module with a function inside another, or that hands a function on as a value, is walked on every build**, and so is one that hands a module below it something that calls back up. Its generated code is still reused.

Checked: 6,300 random edits (1,200 with a new process for each build) before the last merge of master, 660 damaged files, and on this version 1,495 programs of the repo built twice. No result differs from a build from nothing.

### The compiler's own source (PR #14136, 2026-12-26)

`vl check` with the new core, seconds, machine shared with other runs. The edit is one line in one function body.

| Program | From nothing | After an edit, before | After an edit, now | Files walked now |
|---|---:|---:|---:|---:|
| `typecheck.vl`, 210 files | 22 | 16 to 17 | 3.5 to 4.2 | 1 to 4 |
| `entry.vl`, 475 files | 156 | as from nothing | 72 and 109 | 16 and 29 |

Before that PR a program that walks a tree saved no results at all. Measured before master's faster check (PR #14128) was merged in.

With PR #14163 (2026-12-26, with master aad5d5bc): `entry.vl` 121 s from nothing, 22 s after an edit, 3 of 481 files walked.
