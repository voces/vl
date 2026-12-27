# Second reviews outside chapters 5 to 7: rounds, what earlier reviews missed, model

| PR | Rounds read here | Found here that earlier reviews had not | Model |
| --- | --- | --- | --- |
| 13984 list loops (C144) | 1 | nothing; 2,800 random programs, a compiler with two planted faults failed 42 of 400 | Opus 5.6 |
| 13988 writes that end an inner block (C149) | 1 | one statement form newly refused (also refused before #13925); no wrong output | Opus 5.6 |
| 13986 lists with `new` types (C150) | 1 | nothing wrong; the cause of its +3% compile cost (`.some` with a lambda in `ir_eq.vl:isTagAnswer`) | Opus 5.6 |
| 13987 new core, maps, sets, type parameters (CORE-3) | 3 (OK at the third) | head 1: an internal error for an un-annotated function returning `Map()` (found on Opus by running all of tests/cases on the core). Head 2: an internal error and a false refusal that head 1 did not have (found on Fable the same way, then narrowed by hand) | Opus 5.6, then Fable 5.2 from 20:05Z |
| 13986, second head 577cfeb6 | 2 | nothing; 4,700 random programs again and 12 aimed at the three changes | Fable 5.2 |
| 13993 one operand rewriter (C153 part 1) | 1 | nothing wrong; one note (kinds `rhsOf` used to refuse now pass untranslated, none made today). 4,100 programs byte-compared on today's compiler, 3,270 on the core | Fable 5.2 |
| 13992 `Map<K, V>` spelling and `--fix` (C151) | 1 | nothing; `--fix` run over 1,877 repo files and 40 hand-written ones | Fable 5.2 |
| 13994 CORE-2 steps 4 to 6, head 24f9005e (the other reviewer read bfd8ad30) | 1 here | two wrong outputs (NaN sign bit, an intrinsic operand widening a `let`) and a run-time trap where a refusal is owed, all from running tests/cases on the core before and after | Fable 5.2 |
| 13988, second head 31860df5 | 2 | nothing; the round-1 finding ("if record join row") is fixed by the suggested change | Fable 5.2 |
| 13987, third head c7948e34 | 3 | nothing; OK | Fable 5.2 |
| 13993, second head 823c5444 | 2 | nothing | Fable 5.2 |
| 14001 `-O` units pass records as fields (C117 part B) | 1 | nothing; bytes of today's output on 5,360 builds, its random test at other seeds, one hand-built module. Thinner than the rest: no further hand-built modules | Fable 5.2 |
| 14002 records shared between modules (CORE-3), head 657342ae, read before CI | 1 | a missing field in a function that nothing calls is accepted where the core before refused it (`isGuessed`); the error for a write across modules can stand at an import that writes nothing; which of two puts is named depends on file names. Found by hand programs aimed at the three functions the author named; the repo run found none of them | Fable 5.2 |
| 13998 new core chapter 4 part 1 (CORE-4), last commit 25080906, after four architecture reviews | 5th read | two union members with a function field get no box whenever their tag types differ as types, also where one value fits both tags (`"a" \| "b"` beside `"b"`, `string` beside `"b"`, nullable or list tags); found by a table of storage and deliveries on both commits | Fable 5.2 |
| 13998, second head 835f0727 | 6th read, 2nd here | nothing; the fix follows the rule sent, 27 new rows on chains and joined groups | Fable 5.2 |
| 14005 the core answers the editor (C155), early head 7eb6ca93 | 1 | a field name in a type written in a function's head is shown with the type and declaration of a top-level variable of that name (found by reading 290 printed names); the words of 26 refusals change with nobody listening (found by the repo run). No trace left by asking, on 1,519 programs | Fable 5.2 |
| 14002, second head 0e08d106 | 2 | nothing wrong; four notes (one repo program lost to a refusal by name, an uncalled function with a bound checked only for what the bound grants) | Fable 5.2 |
| 14005, second head 2001db1b | 2 | nothing; all checks of round 1 run again | Fable 5.2 |
| 14002, third head 3bca1607 | 3 | nothing; 128 hand programs give the same output and errors | Fable 5.2 |
| 14013 `==` on lists, records, maps, sets; records and lists as keys (CORE-3), head ac37b90c | 1 | nothing wrong; two notes. One suspected fault (lists of types with no common value compared) was the spec's own rule, checked against E3.1 and a known case before reporting | Fable 5.2 |
| 14015 completion in the editor (C155 part 2), head 24567b44 | 1 | a crash when a function being typed has type parameters; answers lost in a typed top-level line after any other question (cache keyed by a key the copy shares); three gaps. No trace in 20,306 edits | Fable 5.2 |
| 14015, second head 178b8acd | 2 | nothing new; both faults fixed, 20,331 edits without a trace | Fable 5.2 |
| 14018 CORE-4 part A, null values and facts (early read), head 56dc1e5f | 1 | a write inside the tested condition leaves the fact standing (accepted mistake, null reference at run time); a valid program refused when one arm writes what the other reads. Also a T9.6 wrong answer on master that this PR uncovers | Fable 5.2 |
| 14018, second head baec0df3 | 2 | both faults fixed; one more of the family: a write on the right of `??` is taken as done (null reference at run time). An assignment used as a value has the variable type (valid program refused) | Fable 5.2 |
| 14023 second commit (C153 loops, ranks), 830f556f | 1 | nothing; same bytes on 1,586 programs, the rank table equal to the old ladder in 512 cases | Fable 5.2 |
| 14020 shorter CI (C156), cc44dc51 | 1 | nothing wrong; note: `imported` reads ` from "` anywhere in a test text and would hide both files of an import cycle | Fable 5.2 |
| 14024 chapter 3: shared records that widen, string loops, f32 type parameter (CORE-3), c1903a14 | 1 | nothing wrong; 19 programs through containing values, none reads one storage as another | Fable 5.2 |
| 14018, third head 01715afa | 3 | nothing new; 30 programs agree with today, none of the repo lost | Fable 5.2 |
| 14028 flat lists at -O on the new core, 7e68be71 | 1 | nothing; 400 random and 7 hand programs agree plain, -O and today, 880 repo programs the same at -O | Fable 5.2 |
| 14030 editor asks the new core, ac93023b then 04c28584 | 2 (OK at the second) | definition on the old line after lines are added right above a declaration; wrong tokens after a backtick is left open (today's editor too); authors had 1,540 programs and two reviews | Fable 5.2 |
| 14031 reuse: take fills its own list, aa1aa642 | 1 | nothing | Fable 5.2 |
| 14016 functions as values on the new core, 295e453d then 25a33c16 | 2 (OK at the second) | a captured name brought to a nested function for its callee hides the nearer name that the function reads itself (wrong number, or a string read as a number); both-cores and 266 lines of tests had passed | Fable 5.2 |
| batch 4 merge da69e651 (#14029 onto #14022) | 1 | nothing | Fable 5.2 |
| 14033 null tests show fields and shared variables, 61784185 | 1, then a second commit | nothing from me in 45 programs; the architecture review then found three facts that outlive their end (an import renamed beside an own `let`, a user function named `print`, a loop inside one arm of an `if`), all missed here | Fable 5.2 |
| batch 5 merges ccad33f4, 27ac65cf, 2f9357c0 | 1 | nothing | Fable 5.2 |
| 14037 list copies in one step on the new core, 5eec9c05 | 1 | nothing | Fable 5.2 |
| 14034 valid programs the new core refused, e6e3db3e then f0b4cb68 (half replaced by 14032) | 1 on the final head | nothing wrong; a note that `isApart` refuses four forms that ran right | Fable 5.2 |
| batches 1 to 3 on master, mixes | 1 | a literal where `Meters \| null` is wanted is refused with a type error (#14010 meeting #14018) | Fable 5.2 |
| batch 5 (#14039), combining commit 9be7a4ae | 1 | nothing; note: a loop with a declared operator is refused by name after a test whose block has closed | Fable 5.2 |
| #14027 d47bd5c8 | 1 | one error message keeps an internal name from before the edit (found by the repo cases of several files, not by 240 hand steps) | Fable 5.2 |
| #14040 8591a9be | 1 | nothing | Fable 5.2 |
| batch 6 (#14041) at 674d48af | 1 | two wrong answers: `<T>` bound by the place (`half(1)` at f64 gives 0.5), from #14034, which my own review passed; a lambda as an assignment value built at i32 | Fable 5.2 |
| #13990 as merged 1bfd308c | 1 | nothing (bytes equal on 4,271 programs, plain and -O) | Fable 5.2 |
| #14042 482f1d98 | 1 | nothing; three declared differences noted | Fable 5.2 |
| #14043 e57fc8a0 | 1 | a test of a record in a field, undone by a write to its own field, is accepted and traps (the architecture review came before this code) | Fable 5.2 |
| #14046 27cbcc99 | 1 | nothing; two valid programs refused with a type error noted | Fable 5.2 |
| #14044 47f48a4c | 1 | nothing | Fable 5.2 |
| batch 6 second read d8e27aa7 | 2 | nothing new | Fable 5.2 |
| #14045 b634a5a0 | 1 | nothing; 9 answers from the last check where part 1 had none, noted | Fable 5.2 |
| CORE-4b part 3, patch on 3c060bf8 | 1 | a shared variable not raised between modules; two kinds of valid program refused with a type error (one is a repo case) | Fable 5.2 |
| batch 7 combine 1fbc2191 | 1 | nothing | Fable 5.2 |
| #14050 6456900b | 1 | VL_TOUCH_SET dump after a build loses names | Fable 5.2 |
| #14049 4e1fac14 | 1 | a kept build accepts a caller after its callee began to write (12 of 12 edits) | Fable 5.2 |
| #14043 second read (in batch 8) | 2 | a record found to be N handed on as N, then written as W: cast failure | Fable 5.2 |
| #14051 4d0207c7 (in batch 8) | 1 | nothing | Fable 5.2 |
| #14052 39697ac7 | 1 | nothing | Fable 5.2 |
| batch 8 5a4dfed2 | 1 | #14049 fault through the cache folder (null reference at run time); a wrong answer in a repo program from #14043 | Fable 5.2 |
| #14054 448fdea6 | 1 | nothing | Fable 5.2 |
| batch 8 8a958d76, e6f5ba55, d17964e0 | 3 | #14043's repair left the fault open through a type that doesn't name the written field (12 programs trap); two false warnings of the new core, on master already | Fable 5.2 |
| #14043 fb14c7f8 (third read) | 3 | as above: `A | N` holding a `W`, read as `N` after `w.v = "s"` | Fable 5.2 |
| #14049 part 2, element facts, 7cc433ab | 1 | nothing | Fable 5.2 |
| batch 8 / #14043 7a78bd6b (fourth read) | 4 | the same fault open where the tested name has no written type (`const u = a`, untyped and generic parameters, a call's result): 7 programs trap | Fable 5.2 |
| #14027 repairs 4c259cfb..86416d14 | 1 | nothing (62 sequences, 285 repo folders) | Fable 5.2 |
| #14055 02c7d01c (second read; first was the patch) | 2 | nothing new; the three kinds of valid program refused in the patch run | Fable 5.2 |
| #14056 de9300c7 (in batch 9) | 1 | nothing (closes the fourth read's fault) | Fable 5.2 |
| #14052 75121bac (in batch 9) | 1 | nothing (23,078 builds of today's compiler byte-equal) | Fable 5.2 |
| batch 9 685b8ba3 | 1 | nothing; a compiler trap in a fresh build seen on the way (growing types through a handed function) | Fable 5.2 |
| #14060 475137814b (speed; first read as a bundle) | 1 | nothing (27 programs three ways, 23,079 builds of today's compiler byte-equal, repo programs equal master) | Fable 5.2 |
| #14049 named refusals c3926e42 | 1 | not blocking: 16 hand programs and 2 must-error repo cases with a real mistake are now called "not built yet" (null side of a test, closed block, `fill`/`delete`/`clear`, an inner function's own `xs`) | Fable 5.2 |
| CORE-4b part 4, 2b37e26954 (functions written later) | 1 | no wrong answer; for a ruling: 24 programs that today's compiler refuses with a type error now run (a function of another written type taken by a list or field) | Fable 5.2 |
| #14058 b897fd1dd2 (tables emptied at emission) | 1 | nothing (23,079 builds, 285 folders and the self-build byte-equal) | Fable 5.2 |
| batch 10 merge 539fbdd795 (`keptOf` keeps `thrown`) | 1 | nothing (read; kept-build sequences on batch 10 equal fresh) | Fable 5.2 |
| #14064 60ad171a (types that grow without end) | 1 | nothing blocking; a 101-deep shrinking recursion that the base ran is refused with the words for growth | Fable 5.2 |
| #14063 8d98895d (records under construction, uncalled functions) | 1 | nothing (103 programs, 15 kept-build steps, repo programs: none lost) | Fable 5.2 |
| #14066 8cc1bdd2 (faster list reads and stores, map walks) | 1 | nothing (15 programs three ways, repo programs on batch 11: none lost) | Fable 5.2 |
| batch 11 merge 53065201 (`growth.vl:fitsIn`) | 1 | nothing (30 programs, 50 kept-build steps) | Fable 5.2 |
| #14067 e4c3724e (casts, `match T`, field walks, number unions, loop values) | 1 | no wrong answer; a cast to a twin list or record type gives a value its own type refuses (false type error on valid programs, three repo cases); five older false type errors on master that the repo run now reaches | Fable 5.2 |
| #14069 06f374c3 (named refusal only where the test would have helped) | 1 | nothing (45 + 16 programs, 15 kept-build steps, repo programs word for word as batch 10) | Fable 5.2 |
| #14065 0a183d0d (repo converted to `Map<K, V>`) | 1 | nothing (27,626 builds equal to the old spelling's; the one changed line matters in 27 programs and is right in each) | Fable 5.2 |
| #14071 5176b07e (containers of functions at written types, inner generic functions) | 1 | no wrong answer; an inner type parameter beside `i32` in a union is refused as "the same at run time" (valid program, false type error); on the parent too: the compiler stops on a kept build after an edit, one internal error | Fable 5.2 |
| #14072 138c0041 (a map or set as a key refused by name) | 1 | OK; six ways a written key type still reaches the internal message (parameter, field, list, nullable, union, type argument); a wrong key to `has` now reads "not built yet" | Fable 5.2 |
| #14067 second head 13039cc7 (the cast repair, writes to fields in a walk) | 2 | nothing; the finding of round 1 is repaired (8 new programs, 27 kept-build steps, repo programs: none lost, 435 newly right) | Fable 5.2 |
| #14069 at a9fe5a39 (a write to an element starts a fact; the commits after 06f374c3) | 1 | nothing (113 new programs, 261 older ones, 13 kept-build steps, repo programs: 2 newly right, none lost) | Fable 5.2 |
| #14073 f2daf37b (today's compiler: type walks keep answers over cycles) | 1 | nothing (28,812 single-file builds, 570 folder builds and the compiler's own build give the same bytes or the same failure) | Fable 5.2 |
| #14076 9e1d2a57 (the parser refuses `{[K]: V}`, `--fix` rewrites it) | 1 | OK; a hint that only the brace form gets makes `--fix` drop a map's type in 5 of 2,029 files (same output); two older `--fix` faults on master (a dropped cast leaves `m \| null`, an import added ten times) | Fable 5.2 |
| #14067 third head 0d9bd21e (batch 12 merged in by hand) | 3 | nothing (25 new programs, 134 of both reviews, 27 kept-build steps, repo programs: none lost, 442 newly right) | Fable 5.2 |
| #14077 779fee29 (loops over constant lists that functions also read) | 1 | nothing (30 programs plain and `-O`, 17 kept-build steps, all repo programs the same, the 17 it changes also at `-O`) | Fable 5.2 |
| #14081 e24d3e1d (one linked test file, heap budget variable, `lamRet` rows) | 1 | nothing (595 tests before and after, 200 programs the same bytes at two budgets) | Fable 5.2 |
| #14079 49c1fca0 (the new core reuses files that have functions inside others) | 1 | nothing (81 kept-build steps in ten folders, 286 repo folders, all 14,406 repo programs the same as the base) | Fable 5.2 |
| #14078 063b0976 (unions that only function types tell apart, known functions beside a written type) | 1, not yet | a call after a test traps where one member of the union fits the other (runs today, refused by name on the base); a fully annotated lambda refused as fitting several; one internal error | Fable 5.2 |
| #14082 c852ca65 (ruled-out arms walked for mistakes, known function values, results that may be null) | 1 | nothing from the PR (82 programs three ways, 18 kept-build steps, repo programs: none lost); noted: a record or null with no `return` is still refused, which the author's own probe shows | Fable 5.2 |
| #14083 2ea84afb (views of a found record, joined new records, `==` on unions, which member a literal is made for) | 1 | 4 valid repo programs renamed from "not built yet" to a type error; a wrong answer older than the PR in the function it rewrites (a literal with an empty list made for the wrong member); 3 repo cases whose answer the PR changes on purpose, for a ruling | Fable 5.2 |
| #14081 second head 3613135c (memory part of today's compiler) | 1 | nothing (28,858 single-file builds and 576 folder builds the same bytes or failure, 28 more differ only in a crash trace; 14 files past line 2^20 or column 2^11 and with a second compile report the same places) | Fable 5.2 |
| #14086 768757c8 (stores in unrolled loops, copied leaves after a branch argument; today's compiler) | 1 | nothing (1,300 loops and 400 calls written two ways all agree, where master has 21 wrong answers and 61 failed builds; all 28,890 repo builds the same bytes or failure) | Fable 5.2 |
| #14078 repair 2461356f | 2, OK | nothing (the three findings of round 1 fixed; 81 programs, 16 kept-build steps, 16,647 repo files the same as the batch) | Fable 5.2 |
| CORE-7c bundle c117-union-members 48673a8c (union members stored as themselves, string loops) | 1 | nothing (151 programs, 33 kept-build steps, 16,647 repo files the same as the batch or newly right) | Fable 5.2 |
| #14083 newer head 39b8c019 (batch 1225q merged in) | 1 (second head) | nothing new: same finding as the first head (valid programs renamed to type errors), 16,647 repo files nothing lost | Fable 5.2 |
| CORE-4 element rule 466180af (a store at another written key keeps what is known of `xs[0]`) | 1, not yet | two written `f32` map keys that are one key count as two places: accepted, stops on a null (199 programs, 21 kept-build steps, 16,647 repo files otherwise clean) | Fable 5.2 |
| #14092 c05838f5 (lambdas and functions in records at the types their uses give) | 1, not yet | a function's written parameter outvotes the list or map beside it: 4 kinds of valid call that ran on the base are type errors (its own 11,434-program run lost none) | Fable 5.2 |
| #14093 07f09ed6 (CORE-4c part 4: union member of a new record, one-field facts, string constants) | 1, OK with a finding | 3 valid repo programs and one hand shape renamed from "not built yet" to a type error; four older wrong member choices in `onlyOne` that the PR leaves (nested empty list, through a `const`, two full members, two empty-or-not lists) | Fable 5.2 |
| CORE-4 element rule, repaired head e378da09 (+ `never` functions that end, typed module consts compared) | 2, OK | nothing blocking; one internal message beside the right error (`never` function that returns its own call) | Fable 5.2 |
| #14092 repair a2160a8e | 2, OK | nothing (111 programs, 36 kept-build steps, 16,647 repo files identical to the batch) | Fable 5.2 |
| #14095 27fb6458 (C161: tests hold past calls and around loops, ends of un-annotated bodies) | 1, OK | nothing blocking (51 programs, 25 kept-build steps, 16,647 repo files nothing lost); one older nonsense message ("expected void, got void") now alone on a valid program | Fable 5.2 |
| CORE-4 additions 2d9652e7 (one error for a `never` function, dead returns count) | 3, OK | a ring of two `never` functions where one can return is accepted when uncalled and gives an internal message when called | Fable 5.2 |
| #14091 merged head 048edbde (union members stored as themselves, on batch 16) | 2, OK | nothing (277 programs, 33 kept-build steps, 14 `-O`, 16,648 repo files nothing lost) | Fable 5.2 |
| #14096 03f13027 (optional calls, function sets per call, late shared variables) | 1, OK by the rule | one repo program that ran on batch 16 is refused (taken out of right.txt, PR says nothing lost) with a false second error; four older false type errors on valid programs uncovered | Fable 5.2 |
| CORE-7c boolean-lists bundle c7ceca21 (boolean[] in bytes, reads above the stack, constant lists passed on) | 1, OK | nothing (27 programs plain and `-O`, 8 kept-build steps, 16,648 repo files; three messages name a union in the other order) | Fable 5.2 |
| CORE-4 ring repair 1a1afb5d | 4, OK | nothing (35 programs give today's errors, 14,406 repo files identical) | Fable 5.2 |
| #14101 71b9e51b (tests of map entries, walks over several map types, tested records kept) | 1, NOT YET | `const w = m` or an unwritten result after `m is Map<i32, i32>` keeps the found type: a null written by another name traps (5 programs, one valid on today's); the list form of it is on master | Fable 5.2 |
| #14101 repair 5e7e6e33 | 2, NOT YET | first fault fixed; a later argument of the same call that writes the tested map (`sum(m, poison())`, un-annotated parameter) still traps; the same for lists and records is on master | Fable 5.2 |
| #14103 08be1893 (C152: parse only the edited file's bodies, keep what a text settles) | 1, OK | nothing (36 edit scenarios, 288 repo folders with one module edited at a time, 14,406 programs on a shared cache: all equal a build from nothing) | Fable 5.2 |
| CORE-4 short circuits ab950e01 (what holds past `||`, `&&`, `??`; methods of a string known to be one text) | 1, OK | no mistake accepted in 60 programs; two valid forms remain type errors (std:str functions such as `repeat`, `padStart` on a known text; code after `if x == null || …` where the types decide the left side) | Fable 5.2 |
| #14101 38e90571 | 3, OK | both blocking findings fixed (85 programs); one older accepted mistake on master: a `map` callback that writes the tested list it walks traps | Fable 5.2 |
| #14096 second part beec952d (records whose own functions use the variable, `===` of inner functions) | 2, OK | first-part loss repaired; one valid repo program renamed from "not built yet" to a type error (`===` on a union with a function member) | Fable 5.2 |
| #14103 1ccef1fe | 2, OK | nothing (same scenarios and repo folders again) | Fable 5.2 |
| CORE-4 follow-up 185c64a4 | 2, OK | nothing (both findings repaired, 12 new programs right or refused) | Fable 5.2 |
| #14096 third part afa48ba7 | 1, NOT YET | a declaration in a nested function moves above a write made by its outer function or through a parameter (5 programs print the value from before the write) | Fable 5.2 |
| batch 20 merges (331b306e) | 1, OK | nothing | Fable 5.2 |
| #14110 at 0f57841d | 1, OK | nothing | Fable 5.2 |
| #14111 at d4a27d3d | 1, OK | nothing in the PR (an older null-reference trap on master found by the random run) | Fable 5.2 |
| #14117 at 38b6971b | 1, OK | nothing (my l1e repaired; one misnamed refusal) | Fable 5.2 |
| CORE-4 still variables 852796ac | 1, OK | nothing | Fable 5.2 |
| #14114 at cb0b1ffe | 1, OK | nothing | Fable 5.2 |
| #14118 at 02b40816 | 1, OK | nothing | Fable 5.2 |
| CORE-4 bff5a7dd (kept set names) | 1, OK | nothing | Fable 5.2 |
| batch 21 merges (528c2c91) | 1, OK | nothing in the batch (an older internal error on master, x5.vl) | Fable 5.2 |
| #14096 fourth look (9590496d) | 4, NOT YET | two wrong answers: a declaration moved above a write to a value a declared operator gave; `if c { a } else { g }` loses the way through another function type | Fable 5.2 |
| #14125 effect rows as steps (67c85537) | 1, NOT YET | a chain of 1,420 functions checks in 1.3 s on master and 227 s here (the million-binding limit of `touchHad`) | Fable 5.2 |
| CORE-4 f62f3feb + d1fddb16 | 1, OK | nothing in them (older: the field of a list element tested twice inside a function is refused, f9) | Fable 5.2 |
| #14096 fifth look (8da74bac) | 5, OK | nothing new in it; its repo run uncovers an older wrong answer of master (`[r ?? 2.5]` at `(i32 | f64)[]` is f64 for an i32) | Fable 5.2 |
| #14125 at e9315366 | 2, OK | the cliff is gone; no late read of the emptied tables | Fable 5.2 |
| #14128 faster core (4a8a6bdf) | 1, OK | nothing | Fable 5.2 |
| #14117 at 009d43c2 | 2, OK | nothing (the regression at 6f716944 was the other reader's find) | Fable 5.2 |
| CORE-4 b6367bc2 | 1, OK | nothing new (an entry compared with a text after a null test is still refused, as on batch 23) | Fable 5.2 |
| #14130 fixed texts by bytes (eae593eb) | 1, OK | nothing | Fable 5.2 |
| #14096 merge with batch 25 (0fe43d95) | 1, OK | nothing wrong; c08 of the #14117 set is refused after the merge (today's refuses it too) | Fable 5.2 |
| #14128 merge with batch 25 (8c89f0d6) | 1, OK | nothing | Fable 5.2 |
| CORE-4 aa94b760 one text | 1, OK | nothing | Fable 5.2 |
| #14096 slots of an export (a782f0ca) | 1, OK | nothing | Fable 5.2 |
| #14133 smaller files (6cdf5db2) | 1, OK | nothing | Fable 5.2 |
| CORE-4 50cf1ffd + 7fc0232f | 1, OK | nothing wrong; a misleading message for an element fact after a loop with a clock call | Fable 5.2 |
| #14135 test kept past a slot call (e74ac2b6) | 1, NOT YET | an exporter's own writing function moved by the importer from one exported list into another is not counted: accepted, null trap (c4) | Fable 5.2 |
| #14139 rings walked again where it matters (in batch 27, bd1047a0) | 1, OK | nothing | Fable 5.2 |
| #14136 reuse where trees are walked (c37fe91f, read after merge) | 1, OK | nothing | Fable 5.2 |
| #14145 one number for a tested text (694e53ba) | 1, OK | nothing | Fable 5.2 |
| #14149 (CORE-4c part twelve) at 3b9221bf | 1 so far | NOT YET: a write into one of several map types stores a text, number, list, record or key that one of them can't hold (9 programs); two internal errors. Linked tests and both-cores had passed. | Fable 5.2 |
| #14147 a new record that its name alone reaches (9fe0b704; final head 33651067 same code) | 1, OK | nothing | Fable 5.2 |
| #14151 toString of a whole number in its text (17a0df27, a14bff19) | 1, OK | nothing | Fable 5.2 |
| #14135 test kept past a slot call, third look (e8c1e43f) | 3 looks: NOT YET, stopped, OK | nothing new on this head (master's core ran 9 start-order programs wrongly; the head refuses them) | Fable 5.2 |
| #14152 a callee's store at a written key (272a0f1c, 69b7511e) | 1, OK | nothing (the reuse fault of the first head was found by its author's architecture review; my scenario confirms the repair) | Fable 5.2 |
| Batch 29 as a whole, mixed parts (a3a73d6b) | 1, nothing found | nothing | Fable 5.2 |
| #14149 at e5d5a6ac, number choices at literal places | 4 (third round was OK by the other reader) | my own false alarm: I blocked on a list-literal answer that T3.6 and known.txt call right, withdrawn about 15 minutes later; left: two-arm choices in a list literal and a nested whole-number choice in a variable still land per literal (older) | Fable 5.2 |
| #14157 a copy for each fixed text at -O (c8ecfe8a) | 1, nothing found | nothing | Fable 5.2 |
| #14159 element facts into loops (71ee918d, and its patch ahead) | 1, nothing found | nothing | Fable 5.2 |
| #14161 one object for an inner function, slots from an export's (cf7c58c0) | 1, nothing found | nothing | Fable 5.2 |
| #14149 at b4b5fa84 (batch 29 merged, answers dropped per walk) | 5 | nothing new; older: a list literal's else-if link keeps a literal, a cached refusal names a function type 'function' | Fable 5.2 |
| #14166 variables share a local (1973d89a) | 1, nothing found | nothing, and my OK missed a fault: an architecture review found after merge that a build after an edit could write other bytes than a fresh one (a caller copied a function's body with shared locals when its code was made, and without when it was kept). My 61 kept-build steps had no function small enough to be copied into a caller whose own module was kept. Repair: in #14175 | Fable 5.2 |
| #14167 fromJson, fromJsonValue (aa1cd6b6, then 34d1f074 OK) | 2 | fromJsonValue names errors in the order of the type's fields, so it reports a missing member before a mismatch and disagrees with fromJson and STD3.10 (495 of 5,350 random valid texts) | Fable 5.2 |
| #14168 typed field writes, a list of one's own, map walks (085f8016 / 8d8df1fb) | 1, nothing found | nothing, and my OK was wrong: the architecture review found a wrong answer after merge (`p.next != null && p.next.next != null`, then `q.next = t` keeps the fact about `p.next.next`; a field name twice on the tested path). None of my 90 mistakes repeated a field name in a path. Repair: #14172 | Fable 5.2 |
| #14172 a field name once on a fact's way, a map's method, lengths (e758f447, c36735b6, 27817dad OK) | 3 heads | an older wrong answer, found while reading: a fact from `x.length == 2` outlived push, pop, delete and stores (told to the author, who added the repair); then on that repair: it missed a list that is an element or a map entry (12 of 84 programs still printed 3 for a `2`) | Fable 5.2 |
| #14170 variables of several functions, inner functions read by name (14e09750) | 1, nothing found | nothing | Fable 5.2 |
| #14179 `vl type` from the new core (862f921e, 54c52577, OK at c02cce41) | 2 | the command traps on 280 of 14,464 repo programs (a generic function whose inner function reads its variable); rows lost or wrong for a type declared in a body, names bound by a match pattern, keyword-named fields; a generic's unwritten result listed as the join of its calls | Fable 5.2 |
| #14183 strings and lists of several types by index and in a loop (68e606d4, OK at 722ee031) | 2 | a loop over `string | i32[]` walks bytes, S5.7 says code points (seen in the code by the other reviewer, shown here on the build) | Fable 5.2 |
| #14184 wasmtime pin, `ref.test` without null and i31 checks (8340c2f6) | 1, nothing found | nothing | Fable 5.2 |
| #14182 one log of ends, map walks as reads (cb4d7851) | 1, nothing found | nothing | Fable 5.2 |
| #14191 strict mode for `fromJson` (7c4805fd) | 1, nothing found | nothing | Fable 5.2 |
| #14196 null numbers, shared constants, unread values (8b900eab, fbbfa633) | 1, nothing found (two notes) | nothing | Fable 5.2 |
| #14198 literal rule, map `set` by key (95c25b9f, a59b2bc6) | 2: NOT YET, then OK | a store through another name of a map lost its "not built yet" and says "may be null again" (w2.vl); earlier reviews and both-cores did not count it | Fable 5.2 |
| #14201 references, rename, hints from the new core (28294eab) | 1: OK, two findings | a local `self` lambda's dotted call is not found; hints after an edit differ from a check in 28% of my edits, the body says 1 of 1,011 | Fable 5.2 |
| #14213 a choice between reads shown to be a literal (d69cf750) | 1, nothing found | nothing | Fable 5.2 |
| #14207 build large programs in half the time (37b9f510, e4c9044c, e044f8ef) | 1, nothing found | nothing | Fable 5.2 |
| #14212 a cast never copies (c04ee726, ff6ce8e1, 8e1cedcd) | 1, nothing found in the PR | an older wrong answer beside it: an argument that writes the list between `is` or `as!` and `slice` or a spread gives a `K[]` holding 9 (o1.vl) | Fable 5.2 |
| #14213 next part: loop indexes, element kinds (2a887c78) | 1, nothing found | nothing | Fable 5.2 |
| #14207 second part: less short-lived data (14ee0180, 168e5b43) | 1, nothing found | nothing | Fable 5.2 |
| batch 40 join (0f3a9357), batch 41 join (45c54145) | 1 each, nothing found | nothing | Fable 5.2 |
| #14207 third part: `strict: boolean` for `fromJson` (30013138) | 1, nothing found | nothing | Fable 5.2 |
| Batch 43 join 26bdcfbb (#14217 with #14212, picks.vl) | 1, nothing found | nothing | Fable 5.2 |
| #14224 a field followed into a loop (9543b4d0) | 1, nothing found | nothing (the architecture reviewer's 40 attacks had found nothing either) | Fable 5.2 |
| #14212 third part (98298a0f): T9.9, function tests, empty lists, copies | round 1: NOT YET | two wrong answers of `is` between function types: `w is T` false for the very function with `w: F \| G`; a function of both types out of a `W` result, element or field not counted | Fable 5.2 |
| #14229 named parameters in std, method lookup (90a27259) | 1, nothing found | nothing; a note on an older refusal of today's core for a free call with a named argument on a Regex | Fable 5.2 |
| #14231 wasmtime fork: 12-byte GC header, copy loop (1829dbe9) | 1, nothing found | nothing (no reader before but the author) | Fable 5.2 |
| #14236 hold less at the end of a build (449318ce) | 1, nothing found | nothing; a note that #14230 edits the same lines | Fable 5.2 |
| #14230 ask, read and hold less after an edit (2c7bc091) | 1, nothing found | nothing | Fable 5.2 |
| #14212 third part, repair ad6b9b80 | 2 (NOT YET at 98298a0f, OK here) | both faults now refused by name; 17 new routes found nothing | Fable 5.2 |
