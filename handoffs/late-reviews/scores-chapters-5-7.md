# Final reviews of the new core's chapters 5 to 7
Reviewer's model: Opus 5.6. The other final reviewer keeps its own list on Fable.

| PR | Chapter | Review rounds before mine | My rounds | What I found that earlier reviews missed | Verdict |
|---|---|---:|---:|---|---|
| #13994 | CORE-2 steps 4 to 6 (sent to me by its author) | 2 | 2 | A wrong number caused by an unrelated call; internal errors on ordinary programs; a reuse difference | OK at b5dab864 once CI is green |
| #13997 | CORE-7b part 1 | 0 | 1 | An accepted mistake graded "open"; the core's own fault graded "refused"; kept answers of std's tests go stale | OK after 3 small fixes; merged |
| #13999 | CORE-6a, named facts for errors | 0 | 1 | Nothing in the PR; two older poor messages | OK; merged |
| #14000 | CORE-6b part 1, names | 0 | 1 | Overloads on literal types refused; `_` as two parameters refused | OK, both fixes in at e00a5246 | Second look at 985318aa: OK, two import hints name the wrong module.
| #14003 | CORE-7b part 3, check and test | 0 | 1 | Nothing | OK |
| #14004 | CORE-5a, start order | 0 | 1 | Nothing wrong; `extern let` reads as never assigned | OK after #13994 and CI |
| #14006 | CORE-7a, moves of generator state | 0 | 1 | Nothing wrong; an unlisted change (a mint no longer syncs the rep table) with no effect today | OK |
| #14008 | CORE-6a part 2, the place of a mistake | 0 | 1 (and the patch before) | An error blamed on a caller that can not put it right (a record made of its parameter) | OK |
| #14007 | CORE-5b, std and overloads | 0 | 1 | A bound method taken from the wrong module; a named type that loses its name in an untyped function | OK after the fix, at a4c5940d |
| #14009 | CORE-2, an index for names | 0 | 1 | Nothing | OK |
| #14011 | CORE-7c, -O | 0 | 1 | Nothing | OK, read again at two later heads |
| #14010 | CORE-5c, host, memory, nominal types | 0 | 1 | An untyped export parameter takes the type it is probed with | OK after the fix, at 7449cbf1 |
| #14014 | CORE-7b, trap places | 1 | 1 | Nothing new; one known gap is wider than it reads | OK |
| #14012 | CORE-7a, start of a module | 0 | 1 | Nothing | OK |
| #14019 | CORE-7c, strings in loops | 0 | 1 | Loops that index a string and call a function are 5 to 10% slower than before it, level with today's core | OK |
| #14022 | CORE-6b part 2, constants and exports | 0 | 1 | A refusal of labels that never fires | OK, fix can follow |
| #14023 | CORE-7a, moves (commits 1 and 3) | 0 | 1 | Nothing | OK |
| #14010 | CORE-5c, at 649b05eb | 1 | 1 | A write lost before its initializer; shared nominal variable gives an invalid module (missed by my first read) | Not yet |
| #14025 | `--dts` on the new core | 0 | 1 | Nothing | OK, after #14010 |
| #14010 | CORE-5c, at c54b7870 | 2 | 1 | Nothing blocking; a folded `export const` is a mutable global | OK |
| #14022 | CORE-6b, new head c5cb51e3 | 2 | 1 | A rebuild repeats an error of the text it replaced (can follow) | OK |
| #14029 | CORE-6a warnings, at a98885ad | 1 | 1 | A false warning in `n ?? z ?? 7` | Not yet |
| #14029 | CORE-6a warnings, at 51e878a4 | 2 | 0 | Nothing | OK |
| #14032 | CORE-5c, operators and getters, at bc5335bb | 1 | 2 | An atomic load refused and a string order accepted in a getter | OK once both are fixed |
| #14036 | CORE-6b follow-up, at 43eadf97 | 2 | 1 | Errors of a library signature lost, so a wrong program ran | OK |
| #14038 | three warnings, at 89d8e4b1 | 2 | 1 | False warning for a constant quotient inside a sum | OK |
| #14048 | two warnings on ends, at 37992d06 | 1 | 1 (+1 for reused builds) | --fix turns a nested block into a record | OK once fixed |
| #14059 | three warnings on tests, at 604f02e5 | 1 | 0 (2 older wrong answers) | none | OK |
| #14061 | type names in shared calls, merged in batch 11 | 4 | 2 (out of memory on `Li<null>`; recursion through `Maybe<T>` refused) | the author found a crash on 22 repo programs after my first OK; my second OK missed `Maybe<T>` | OK, last fault fixed in #14070 |
| #14070 | named numbers, repeated names, at 200f2a8a | 4 | 1 (`[x, y].includes(y)` refused); 2 odd rebuilds that led to a wrong answer after a rebuild | I called those rebuilds harmless; the author found the `mk(null)` crash itself | OK |
| #14074 | batch 12, merge changes only, at c9acfdea | 1 | 0 | | OK |
| #14075 | seven warnings, at bb047d65 | 1 | 0 (3 notes) | | OK |
| #14080 | batch 13, merge changes only, at f8fcb683 | 1 | 1 program lost and 2 dropped from right.txt, not blocking | | OK |
| #14084 | batch 14, merge changes and the end of #14081, at 06263322 | 1 | nothing blocking; one less helpful message | | OK |
| #14084 | the repair 2461356f, at 3219dec2 | 1 | 0 | | OK |
| #14087 | start order beside a leftover walk, at e3dfb4ad | 1 | 1 wrong name in a message, not blocking | | OK |
| #14089 | hint for redundant annotations, at 77e9a020 | 1 | 1 false hint whose fix changes a number; 1 shared with today | | fix, then OK |
| #14089 | the repair, at 6223bdf6 | 2 | the same false hint at `i64 \| null` places; 1 shared with today | | fix, then OK |
| #14094 | batch 16, merge changes, first repair of #14089, and #14090, at e7fae49b | 1 | nothing new blocking | | OK |
| #14089 | the second repair, at 9a2a896f | 3 | 0 | | OK |
| #14097 | table of std exports from the new core, at e3bc62ce | 1 | 1 stop of the compiler and 3 differing rows, on forms std does not use | | OK |
| #14098 | batch 17, merge change, at 46d471e1 | 1 | 1 valid form refused (from #14095, missed before), not blocking | | OK |
| #14097 | its last commit, 03272cb3 | 2 | 0 | | OK |
| #14102 | unused results of calls, at c408b9ef | 1 | 0 | | OK |
| #14100 | values at wider places, at c68b3815 and on batch cb37aa72 | 4 | 2 valid forms refused (three architecture reviews before) | | fix |
| #14100 | its repair, 43aae8ad on batch 71e5ffae | 5 | 1 valid form refused, which my first read missed too | | fix |
| #14108 | a new record out of a list, last fix for #14100, at c1bff518 | 1 | 0; the same shape out of a map still refused (from #14100, missed twice) | | OK |
| #14112 | C164 part C, methods and `<T>`, at cfb30a9e | 1 | 1 valid form refused (range bound) | | fix |
| #14113 | errors that say how to fix the program, at 6aff3a5f | 1 | 8 pieces of false advice, none changes a program | | OK, repair advice |
| #14116 | print, loops, equality of several types, at 828db5f9 | 1 | one internal error, one literal compare, notes on changed answers | | OK |
| #14112 | repair at cb066cb4 | 2 | - | | OK |
| #14120 | C164 part B, operator order and undeclared fields, at 1be55b8a | 1 | 1 kind of valid call refused (`T` from literals alone) | | fix |
| #14121 | equality and keys, numbers and records that meet, at aab68cbc | 1 | recursive functions that fill an empty list refused | | fix |
| #14120 | repair at 57d8b710 | 2 | - | | OK |
| #14127 | constants beside several types, small integers in flat records, at 047aed96 | 1 | an unannotated literal beside a flat record keeps its own type (300 for 44); field by field refused | | fix |
| #14117 | merge with master at 6f716944 | 1 | a function behind a test, read as a value twice, loses the test (master runs it) | | fix |
| #14113 | second look at 365226da | 2 | five small pieces of advice, none blocks | | OK |
| #14121 | repair at d4845021 | 2 | - | | OK |
| #14127 | repair at eb6165da | 2 | - | | OK |
| #14117 | repair at 009d43c2 | 2 | - (my first suggested repair was wrong; the author found the right one) | | OK |
| #14131 | batch 25: combining changes at 58096192, with #14130 at 320744ac | 1 | - (one fault that master has: a test for several texts reads past the shortest) | | OK |
| #14134 | local types, tested empty lists, nested number choices, at ff64b77c | 1 | a `match` of three number arms in a list stops the compiler (master runs it); a whole number beside a nested choice is a decimal (older) | | fix |
| #14138 | CI shards and two memos in today's compiler, at 779eef0c | 1 | - | | OK |
| #14134 | repair at 35ba7a3d | 2 | two faults that master has: a whole number beside a text becomes a decimal; `f32 \| null` refuses a choice | | OK |
| #14140 | keys of several types, facts in inner functions, guards, at 0f0eb0b3 | 1 | a guard that may be one of two functions traps; a writing lambda in `map` newly refused | | fix |
| #14142 | messages, third part, at 9814fada | 1 | three small cases of false advice | | OK |
| #14143 | two arms that need a list at two types, choices beside a text, at 0c30779d | 1 | two kinds of valid program refused, one new wrong answer (boolean arm) | | fix |
| #14140 | repair at f23b44af, read inside batch 27 | 2 | - | | OK |
| #14141 | batch 27 at 266ae71c | 1 | - | | OK |
| #14148 | today's checker skips a second check, at 910ca422 | 1 | - | | OK |
| #14150 | later calls, match arms, at 2fb783df | 1 | one half-true text for a `match` over a union; an older wrong answer in start order | | OK |
| #14149 | repairs at 74676bb6 (first head read by Fable) | 2 | valid choices of numbers at `f32` and literal places newly refused, missed by the first reader and by 14,406 repo programs | | fix |
| #14143 | repairs at 314cf1d4 | 2 | three small shapes newly refused (`concat` of an open list between arms; `has`/`includes` alone before a loop or `.filter`) | | OK after the first |
| #14153 | hints asked again after an edit, at 176f17c2 | 1 | - | | OK |
| #14154 | the new core builds itself, at 75694c15 | 1 | a lambda giving an unused empty list, kept at a written type, newly refused; an older inexact text after an edit | | OK |
| batch 29 | the joins of #14135, #14154 and #14143, at 8adb1f4d | 3 (on #14135) | two valid kinds newly refused by #14135 itself: a function called through a function type under `x == null`, and lambdas of an exported list put into another list | joins OK; the first wants a two-line repair |
| #14149 second look, at e5d5a6ac | CORE-4c | 1 | nothing new wrong; an older wrong `is` over records with different other fields | OK |
| #14156 | a field of a new record as its literal gave it, at c440dbad | 0 | valid programs stop where a record gets a second name after a write | not yet |
| #14158 | messages part 6, at 2c92c70b | 1 | `--fix` adds a clashing import; a sentence that blames the function for a wrong call | OK with a small repair |
| #14156 second look, at 1d634a4d | C163 | 1 | nothing | OK |
| batch 29 recheck, master at 5f84f4ab | | | nothing | OK |
| #14149 third look, at b4b5fa84 | CORE-4c | | nothing (the author found the stale answer that my second look missed) | OK |
| #14164 | messages part 7, at 8c566d0b | 1 | `--fix` adds a clashing import beside `type toString` or `extern function toString` | OK, left for later |
| #14165 | C163, `.map`/`.filter` of an empty list, at 08aa26dc | 1 | type mistakes in the callback go unreported | OK, repair to follow |
| #14169 | messages part 8, every repair of `--fix`, at b23b943e | 1 | an annotation that doesn't parse, or names a type the file lacks; `zeroBytes` beside a type or extern; 17 forms of missing `return` left alone | OK, repairs to follow |
| #14170 | CORE-4b, inner functions across modules, at 14e09750 | 1 | nothing in the PR; on its base (since #14161, by its build order), a callback that knows a variable isn't null is refused once an inner function reads it as a value | OK |
| #14171 | CORE-4c part 13, at 3980a4dc | 1 | nothing in the PR; two old faults (a failed cast, `[a] is T[]` with functions) | OK |
| #14173 | C163, generic functions inside functions, at 465d9aaf | 1 | nothing | OK |
| #14174 | C168, shared parts move, at 54972b4e | 1 | nothing | OK |
| #14175 | C167, seven faults of our own test files, at 9aec9aa6 | 2 | nothing (one failed read in a loop still names the loop, as the PR says) | OK |
| #14163 | C152, inner functions from the cache, at 4802cf9f | 1 | nothing; two clashes with #14175 and three places to watch in the merge | OK at 67fbaad4 (round 2) |
| #14180 | C168, errors and warnings of a check move, at d491d370 | 1 | **missed by me**: today's compiler lost the "redundant annotation" hint; CI's oracle found it after my OK (I compared without hints) | OK at 9b28fe15 (round 2) |
| #14181 | CORE-4b, a function passed on keeps what a test showed, at 3d0c1069 | 1 | one program that master runs stops with "do not settle" (a function that nothing calls) | OK at 11bc9120 (round 2) |
| #14183 | CORE-4c part 14 (read only, given to L5cUR3) | 0 | a loop over a string beside lists walks bytes, S5.7 says code points | with L5cUR3 |
| #14187 | C163, more valid programs, at de30a9f0 | 2 | two kinds of program lost (`a ?? b ?? []` beside a number traps, `?? Map()` refused) | OK at 0fb95c70 |
| #14186 | CORE-6a, messages and `--fix`, at 8327c0ad | 1 | a function ending in a `match` without values refused; `--fix` writes `=> return` | OK at d401993c (round 2); **missed by me**: kept messages of a `const` lambda, found in batch 35 |
| batch-1226zc | six PRs together, at 9a81bcb7 | 1 | nothing | OK |
| batch-1226zd | the join in program.vl, at 20c75084 | 2 | a kept build says "function" for a lambda that a `const` holds | OK at 486fc239 |
| #14197 | C167, the default core, at b69e3bc9 | 1 | an older compiler gets the new core unasked | OK, repair advised |
| #14199 | `f<i32>` as a value, N5.1a, at fa33e86c | 1 | valid programs with an untyped handed-in function refused (wider than the PR says) | OK at 551be8e0 (round 3) |
| #14200 | C168, the split of driver.vl, at 3a1b0dc8 | 1 | answers the same; two lambdas that give `null` cost a second full check (+44% fuel, CI shows it too) | OK once CI is green |
| #14203 | C163, a library with functions in records built again, at c56a955e | 1 | nothing | OK |
| #14208 | which core answers, tokens for JavaScript, at c23490c0 | 1 | literal choices inside records and lists still give wrong answers to a host; a lambda of an unwritten type cannot be handed back | OK, both before the switch |
| #14211 | C163, more valid programs, at 535cf5bc4d | 1 | nothing | OK |
| #14214 | CORE-4b, functions held in fields, void type parameters, at a11e209bc8 | 1 | `typeof` of `const a = true` refuses `a`; a top-level `const k: string` read as its literal inside a function | both repaired at e49fa5eb8c, OK |
| #14215 | C168, reports name the function, at eca27e1ee3 | 1 | a name could stay from one program to the next (read, not shown) | OK |
| #14205 | C152, an edit of the compiler rebuilds from saved results, at f0c13ab1 | 1 | nothing | OK |
| #14210 | C157, editor hints inside inner functions, at 297b0554 | 1 | two hints still missing, also on master | OK |
| #14218 | C163, more valid programs, at 3c607a6177 | 2 | `has` wrong on a set of literals read at a wider type; a misleading refusal of `u["k"] ?? []` | OK |
| #14219 | C167, host values by type, at a4ff168317 | 2 | records and texts refused where they fit a union | OK |
| #14217 | CORE-6a, messages and refusals, at 01c8b3448a | 2 | false advice to declare a view that is refused, for lists in lists | OK |
| #14223 | C168, crash reports without today's core, at 6b9f2099d | 1 | nothing wrong; +2.75% build cost (CI's find) traced to a function-typed parameter | repaired at 0736f85c22, OK |
| #14227 | CORE-4b, any function into an export list, at 7b4b9c1617 | 1 | an own function no longer goes to a written type; `q!` lets null pass | repair on the way |
| #14226 | `both-cores --repeats`, at 62e468018e | ? | 1 | counts change with the length of the folder's name (steady in CI); the message names no action | OK |
| #14227 | CORE-4b, the repair, at 5fd9d87990 | 1 | 2 | nothing new; (a, b) => b beside another at a written type stays refused | OK |
| #14232 | C163, functions that fill an empty list around them, at 40aad39f23 | ? | 1 | a library that never finishes compiling, a valid program newly refused, rebuilds that differ from fresh ones | NOT OK, repair is with C163 |
| #14234 | CORE-3, `===` on values that hold functions, at 755a4a1b81 | ? | 1 | nothing | OK |
| #14235 | CORE-6a, nine mistakes more refused, at 85cfc0857a | ? | 1 | `-1e39 as f32` still accepted (not a loss) | OK |
| #14232 | C163, the repair, at b42decbd89 | ? | 2 | nothing new; all three repaired | OK |
