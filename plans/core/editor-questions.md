# New core: the editor's questions

**State, 2026-12-24 (C155).** Point 8 is in today's compiler (#13978: 99.6% right elsewhere, 9 of 208 files). Points 1, 2, 5 and 6 are built for hover and definition in #14005. Completion (after a dot, names in scope, also in a statement being typed) is on master (#14015, in batch #14021): `takeEdit` walks the one statement in a copy of its module. Decided there: a question always walks again on a copy, top-level code too (0.3 ms in a function, 130 ms once for a top level with 3,000 calls), so the check does not keep the listener on for open files (point 4). Point 7 is answered from the walks at guessed types until chapter 6's walk is there. Names come from the walk, not yet from chapter 6's names pass.

C140, 2026-12-24. Read-only on the repository. Tools, rows and the trial's changes: `tools/c140/`.

**The answer.** Walking one function again answers them, fast enough and with today's answers. In `check_operators.vl` (5,532 lines, 185 modules) a walk of one function takes 0.8 ms at the median and 24 ms at worst, against 50 ms or so for a hover today. What it finds is today's hover for 6,980 of 7,108 names, and today's definition wherever I could compare it (6,194). **Price: about 3,100 lines,** not 2,500. Two things are not tried: completion inside a half-typed function, and a module read from a saved record. The larger gain is elsewhere: in the middle of an edit, today's editor often goes blank, and it needn't (part 2, point 8).

## 1. The list

| Question | Asked | Needs | Answered today by |
|---|---|---|---|
| Errors, warnings, needless annotations | per pause (75 ms) | the check | chapter 6, not here |
| Colours | per pause, whole file | tokens; which names are functions or parameters (names); whether a member is a method (types) | `check_sym_occ` rows |
| Type hints | per pause, whole file | types | `symInlayScan` |
| Folding, outline, formatting, tests, imports to tidy, completion in an import list | per pause or on request | tokens, tree | `extents.vl`, `tokens.ts`. **Stay** |
| Hover, and `vl type` (every name of a file) | on request | types; the `///` text and constants need only names | `check_query`, `cli_type` |
| Go to definition, uses in this file | on request, uses at each caret stop | names; for a method, getter or operator the receiver's type | `check_sym_occ` rows |
| Uses in all files, rename, the count above an export | on request, counts for what is in view | names, tokens, then the same per file | `exportUsers.ts`, `rename.ts` |
| Completion after a dot | per dot | types, and the methods that fit | `symMemberScanAt`, `symUfcsScanAt` |
| Completion of a name | on request, per word | names in scope, their types for display | `symScopeAt` |
| What a place expects (fields, literals, `match` cases) | per `{`, `"`, `(` | the type wanted there | `symDueRowsAt` |
| The signature while typing a call | per `(` and `,` | names; types for a method or a stored function | `symSigAt` |
| What a function writes, reads and costs (a line in hover) | with hover | its own analysis | effect rows. **Not priced here**; chapter 5's summary holds the reads and writes, not the cost |

**What can stay.** The editor's own 8,000 lines ask through some 60 exported functions; if those keep their shape, nothing there changes. Of the compiler's 2,700 lines, about 1,000 need no types: `///` text, constants, default values as written, word at a position, `vl type`'s rows and filters, and the exported functions themselves. The rest reads tables that the new core won't fill.

## 2. The design

**1. Two sources, each with its own questions.** What a plain name means comes from chapter 6's names pass, for everyone: the walk, definition, uses, colours, rename. It needs no walk, so it also answers in code nothing reaches. What needs a type comes from the walk, through one listener: an expression's type and the type wanted there, a variable's type, the function a method, getter or operator picked, a member read. It is off in builds and checks. In the trial it took about 45 lines.

**2. A question walks the function around the place again,** with the settled state: same instance, same parameter types, callees read and not walked, calls looked up as from its own module. It writes nothing into the record. Of the trial's 5,612 functions that something calls, 5,486 then give the same code, byte for byte, and 108 of the others are the trial's own library. My first try looked callees up from the last module: 159 new instances, half the functions different. So make "same code, same rows" a test in CORE-2. Top-level code isn't tried; walk it as one function first, and time that.

**3. A module read from a saved record** lacks what this needs: types of un-annotated locals and of lists that got their type from use elsewhere, and the facts a lambda was made under. **The first question about such a module walks it once,** in memory; nothing is added to the format. For `check_operators.vl` that is 1.8 s in the trial, once, and only until the file is first edited.

**4. After an edit the open file's record is new,** and the check walks that file anyway. Colours and hints are asked right then, for the whole file. A second walk of everything costs a quarter more there (31 ms for `fmt_util.vl`, 616 lines; 560 ms for `check_operators.vl`, 5,532). **So the check keeps the listener on for open files,** and holds those rows until the next edit. Walking a function again is for files opened or asked about without an edit, and it is the same listener. (This goes a step past "walk again on request", as settled in `chapter-7-compiler.md`.) Longer work after a check needs an exported step per function, or a key press can't stop it.

**5. What is kept:** one answer per instance, on its record, and dropped with it or with any edit to its module. Places are kept as module, declaration and offset. Lines, `///` text, effects and everything about *all* callers are looked up when asked: an edit in `main.vl` can add a call of `lib.vl`'s `id("a")` and leave `lib.vl`'s record as it is.

**6. A function made at several types** shows the join for an un-annotated parameter: `x: i32 | string`. The callers that count are those in the loaded files. A written type parameter keeps its name (`xs: T[]`). At a call, hover shows that call's instance. Completion after a dot offers what every member of the join has, as for a written union. Today such a parameter shows as `x: A`, and completion after it offers `x`, `y`, `z`, `w`, the parts of a `v128`.

**7. Code that nothing reaches,** a whole function or one arm, is answered from chapter 6's walk with unknown parameters. `const n = s.length` for a written `s: string` has its type. A bare parameter shows "no type yet: no call in the loaded files". Today shows what the body asks of it, `x: {name: A}`; I wouldn't build that for hover alone.

**8. A parse error costs the declaration it is in, no more.** Today 15 of the parser's error places let the check go on; any other blanks the whole file. I broke 86 files as typing does, seven ways each: in **271 of 602** hover was gone nearly everywhere. Then, on 26 of them and with an eighth way, I left only the damaged declaration out before today's check:

| The edit | Hovers right elsewhere, today | Declaration blanked | First line kept, body emptied |
|---|---:|---:|---:|
| rest of a line deleted | 50% | 99% | 99% |
| a dot typed | 13% | 99% | 100% |
| `if x` typed, no block yet | 13% | 100% | 100% |
| `}` deleted | 31% | 99% | 100% |
| `)` deleted | 87% | 100% | 100% |
| closing `"` deleted | 32% | 99% | 99% |
| half a word deleted | 95% | 100% | 100% |
| a declaration renamed | 97% | 96% | 97% |
| **All, 26,964 names** | **52%** | **98.9%** | **99.3%** |
| **Broken files with new errors elsewhere, of 208** | **50** | **107** | **33** |

Keeping the first line is what makes it good. The rules:
- **The damage ends at the next line that starts a declaration at the margin,** also inside an unclosed string, template or comment.
- **A left-out declaration keeps every name it introduces,** imports and exports too, with the types its first line gives and unknown otherwise. A method or operator keeps its receiver, and lookup stops there; else `"abc".startsWith("a")` goes to std's.
- **Names in the damaged text count as used and written.** Else an import used only there is "unused", and the fix removes it.
- **Rename, tidying imports and "remove unused" refuse** while a declaration is left out.

This works from outside the parser (`mend.ts`), so **today's editor can have it before the switch**.

**9. Completion inside the damaged declaration,** the most common case of all: `x.` was just typed. The mended declaration is walked alone, against the rest of this text's settled module, at the parameter types its callers ask for; so a call of a left-out function still records its argument types. **Not tried, and the first thing to try:** walking the whole module for each dot would be 1.8 s in `check_operators.vl`. Today it is a whole check, often two: 0.5 s on average in std, bench and scripts, 2 to 3 s in the compiler's files.

**10. Uses and rename across modules.** The records say which modules asked for a name or a picked method, so those are the ones to look in. That includes the records of instances, which belong to the module whose text they walk: `util.vl`'s `p.plus(1)` can call a `plus` it never imports, which today's search misses. A file without a current record is checked first. A member of that name on an unknown receiver is listed as "may be a use", and rename refuses. Today's last step stays: the renamed program must have no new error. **Asked of chapter 2:** the place of a call is kept for getters and operators too.

## 3. The recording

`record.ts` runs the editor's own feature code over a list of files and writes one row per question: file, place, word, question, answer. `compare.ts A B` counts same, same but for spelling, only in one, and different, and shows examples. A second run over 11 of the files gave the same 30,020 rows. Another core is chosen by its compiler file (`SEED`) or an exported switch (`SWITCH`).

- **100 files** (22 compiler, 28 std, 40 bench, 10 scripts), 227,417 rows. Hover, definition and uses for every name; in files that load over 40 modules, for 1,200 names, since there an answer takes 80 ms. Completion at up to 18 places a file, 40 signatures, all hints, uses in all files for 5 exports.
- **86 of them broken** in the first seven ways: 169,617 rows.

**A row is what today says, not the truth.** I judged 233 rows by hand, drawn at random per question. Types, definitions and uses were right in all but one. What is wrong:

| Fault today | Rows | |
|---|---:|---|
| A `new` type is shown as the type under it: `U16View: { base: i32, length: i32 }` | 626 | marked |
| Completion asked in the middle of a member's name offers the names in scope | 48 | marked |
| A std file open in the editor: its own functions offered twice | 71 | marked |
| The line on effects: `loadI32` "reads: none", though it reads memory; `join` "writes memory reachable from its arguments", though only its own list | not counted | kept as rows of their own, not to be matched |
| An un-annotated parameter shown as `A`, completion after it offers `v128` parts | none in these files | see point 6 |

`wrong.ts` marks the first three, and `compare.ts --wrong` counts them apart. **Empty answers are gaps, not faults.** In the 78 files outside the compiler: definition on a type name (1,420) and on a field or built-in method (3,118); hover on a field name in a record literal (785), a built-in method (646) and a type parameter (186). A core that answers there shows as "only in B".

**A fault in the compiler itself, met on the way:** in a `match` over a union, only the first record pattern narrows. After `{ kind: "c" } => s.r`, the arm `{ kind: "s" } => s.side` is refused: no `side` on `C`. `if s is { kind: "s" }` narrows. No known case has it that I could find; `tools/c140/second-arm.vl`.

## 4. The riskiest part, tried

C132's trial, on `check_operators.vl` with all it imports (180,000 lines). After the program has settled, each function is walked again by itself. Times are the trial's, on one busy machine.

| | Functions | Median | 90% | 99% | Longest |
|---|---:|---:|---:|---:|---:|
| All modules | 9,909 | 0.25 ms | 1.9 ms | 14 ms | 55 ms |
| `check_operators.vl` | 206 | 0.84 ms | 8.7 ms | | 24 ms |

**The bar of 50 ms is met** by all but one or two functions, without speeding anything up. Today a hover there costs 50 ms: five questions, each reading all tokens or all rows of the program to find the place. The new core must find a place by search in its own module.

**Against today's rows,** for names in `check_operators.vl`:
- Hover: 6,980 of 7,108 the same, once `Ty` and `Node` are written out. 119 of the rest are constants that today shows as `string` and the walk as their text, `"[]="`. Six are names of types that my comparison doesn't write out. Three are narrowed types, where the trial lacks chapter 4's rules.
- Definition: 6,194 of 6,229 the same. The other 35 are my tool's: 24 are one line off, 11 stand behind a character of several bytes.
- Not tried: the names of called functions (2,782), types, completion, expected types, signatures.

4,297 of the 9,909 are functions that nothing calls; they have times, but no code to compare. Top-level code was left out.

## 5. The price

| Part | Lines | Rests on |
|---|---:|---|
| Listener, walking one function again, joining instances, keeping answers, the step per function | 450 | Tried: 45 lines in the trial, and the checks around it |
| Place to node and function | 100 | Judged |
| Hover and what `vl type` reads | 250 | Today's 200 |
| Definition, uses, colours, hints | 300 | Tried for definition; names come from chapter 6's pass |
| Completion after a dot, of a name, and by expected type | 650 | Today's 480 and C130's notes; not tried |
| Walking a mended declaration alone | 200 | Judged; not tried |
| Signatures | 150 | Today's 170 |
| Uses and rename across modules, from records, with unchecked files | 350 | Judged. About 200 lines of `exportUsers.ts` can go |
| Parse errors cost one declaration, and the names it keeps | 500 | Tried from outside the parser, without the names |
| Exported functions, as today | 150 | Counted |
| **All** | **3,100** | range 2,300 to 4,200 |

About 850 more lines of today's stay as they are. **Order:** parse errors first, in today's compiler, since the parser stays. Then, when chapter 4 is in: the listener with hover and definition, held against the rows. Then completion, starting with point 9. Chapter 7's row in `total.md` goes from 5,400 to 6,000.

**First tests:** `const xs = []; const add = (v) => { xs.push(v) }; add(1); const first = xs[0]` in a module read from a record; completion at `ps.map((q) => q.` in a 5,000-line file, timed from the key; the `util.vl` rename.

**Review** by the architecture reviewer: "buildable after changes", twelve points, all worked in above. The new text has had no second look.

## 6. What a user would see

| | Pick |
|---|---|
| 1. A parse error blanks one declaration, not the file; rename refuses meanwhile | Yes, and in today's editor first |
| 2. An un-annotated parameter shows the types it is called with, not `A` | Yes |
| 3. One that nothing calls shows "no type yet: no call in the loaded files" | Yes; it loses today's `{name: A}` |
| 4. A `new` type says so in hover | Yes |
| 5. Hover on a constant string: `string`, or its text? | Its text: numbers show theirs already |
| 6. Definition on types and fields, hover on a record literal's fields | Yes: the listener has them |
