# CORE-2b: the new core reuses its work between commands (PR #14027)
How it works: `docs/architecture/core/reuse.md`. Timings and sizes: `plans/core/saved-records.md`, part 9. Tools: `tools/core2b/` (`reuse.vl` random edits in one process, `edits.vl` one process per build, `dm.vl` damaged files, `time.sh`).

## If you add to the core
- A field on `Instance` goes to `saved.vl:putInstance`, `getInstance` and `reuse.vl:fill`; one on `Signature` or `Answer` to `reuse.vl:textOf`; one on `Code` to `saved_code.vl`. A test in `tests/vl/core/linked/reuse.vl` lists the fields and fails when one is new.
- Name things by their place in the module (`values.vl:placeName`), never by a raw node number: numbers move when another module changes.
- A module's record must not hold what only the host's calls made (`Module.own`).
- Put new kinds of value into the random programs (`tools/core2b/progs.vl`), then run both edit tools.
- The check that finds most: build every program twice from the cache (`both-cores.vl --check --again`).

- A fact that rests on who called whom first can't be judged from saved results: nothing is saved then (`reuse.vl:tookWrongly`, for T9.8). Copying the order of calls was tried and failed twice.
- Whenever a walk reads something new of a callee, `calls.vl:isRead` has to say so: the saved answer is compared only then.
- Random edits miss shapes they don't contain. Four reviewers found all the late faults; their programs and a runner are in `tools/core2b/review/`.

## Types that grow without end (T9.8, PR #14064)
- `compiler/core/growth.vl`: `grows` only ends the walk; `refuseGrowing` judges the finished calls, so the order of calls doesn't matter. A type written out in the body never counts; three growing steps of one call refuse.
- Small programs, accepted and refused: `tools/core2b/review/grow/`. No program of the repository has these shapes, so run them after a change there.
- Not fixed: a function that calls itself with a lambda around its parameter (`sum(n - 1, (s) => k(s + n))`) is refused, since each lambda has its own type. Today's compiler runs it: `generics/recursion-handing-on-a-call-of-its-parameter.vl`.

## Functions inside others (PR #14079)
- A module's file is a group: its own instances, those inside others too, and its guests (`reuse.vl:groupOf`). Adding a way for a walk to use another instance? It needs a `noteAsk`: `stands.vl` lacked one, and a rebuild trapped (`late-reviews/14071/scn/k7`).
- How an inner function was made is only asked through `known_funcs.vl:functionOf`. A second way to ask would miss `Run.lost` and give an old answer.
- The second reader's edit scenarios: `tools/late-reviews/*/scn*/`, run with `tools/core2b/seq.sh DIR` (`CW=` the tooling compiler). `tools/core2b/reuse_rate.sh WASM` counts what is walked again when nothing changed.
- `VL_WALK_LOG` switches the whole-command cache off, so don't time an unchanged check with it: that is where 0.34 s in `plans/core/stop-1.md` came from. It takes 5 ms.

## Parsing only the edited file (PR #14103)
- A fact kept for a text (`record.vl:Facts`, `texts.vl`) must rest on the text alone; `factsBytes` and `factsOf` list the fields by hand.
- The core reads the tree through `compiler/core/tree.vl`. After a merge, names like `nodeAt` come back into the `../ast` imports: `tools/parses/norm.py` moves them (run it in the repository's root, then build; check that each file still imports what it uses).
- A counter of the parser that outlives a function body needs a count in `Gap` (`patSerial` has one), or such a body has to be parsed always (`btSeq`).
- To see who still reads an unchanged file: profile a check after an edit with a `--names` build and `VL_PROFILE_GUEST=F.json`, then `vl run tools/parses/tree.vl -- F.json 0.3 60 | grep readBodies`. No line should come.
- An editor's build leaves nothing out. `tests/node/lsp_core.ts` is the only test that shows a fault there.
- Tests: steps in `scripts/lib/core-records.vl`, and the reviewer's 27 scenarios in `tools/parses/scn/` for `tools/core2b/seq.sh`.

## Many files (PR #14118)
- An unchanged module isn't asked what its own functions are (`reuse.vl:isSettledByText`). Whatever `textOf` says of such a function must follow from the module's text and its face: a new part of a signature that can come from another module's value has to be left out there, as defaults are.
- 1,600 files of 10 functions: a check after an edit 3.3 s, now 1.4 s, and linear (0.8 to 0.9 ms a file). 22,239 lines in 10 files: 185 ms, now 164.
- To look for costs that grow with the number of files: `tools/asks/wide.vl` writes such a program, `scale.sh` times it, `under.vl` says what runs under a function of a profile. Anything that goes through all instances or all modules once for each module is the fault to look for.
- The profile is flat now. In the 1,600-file check: reading the saved walks 9%, taking them 15%, the parse 6%, the host's texts and records 8%.

## Files walked again without need (PR #14136)
- Three causes, all fixed: any program with one call at a wider type (a walk of a tree) saved nothing; a function that another file had made was saved without its answers about its own file; the warning about equal members of a union read every body.
- Forget instances through `growth.vl:letGo`, never `record.vl:forget` alone: a trial walk that is thrown away may have grown. Only `editor.vl:withoutTrace` differs, on purpose.
- Growth is judged after three steps, or where a function comes to fifty others of itself (`isDeep`). A program of the second kind is walked whole by each build.
- Tools in `tools/walks/`: `scn/` (edit scenarios, run with `V=1 CW=X.wasm CMDS="check run bytes" bash scn.sh DIR`), `body.sh` (times an edit of the compiler's own files and lists what was walked), `why.diff` (prints why a module was walked; apply it to a scratch worktree).
- `typecheck.vl` (210 files) after an edit: 16 to 17 s, now about 4 s. `entry.vl` (475 files): 72 to 109 s, 156 s from nothing.

## Functions made inside another file's function (PR #14163)
- `Instance.makes` names what an instance made, `Module.rests` the files that a file's record rests on. `functionOf` and `heldBy` are the only readers; `remade` walks the maker once more on a copy, `Run.remaking` and `Run.placed` stop it going round. `Run.lost`: start from nothing.
- A new field that a walk gets from its caller (like `shown`) goes to `remadeOf` and to both places that set `Run.placed` (calls.vl, functions.vl). A new question whose answer needs a body is saved with the instance (`Instance.guard`).
- `entry.vl` after an edit: 22 s, 3 of 481 files walked; 96 to 121 s from nothing. Time it after each merge: a new question of master's cost 35 s and no test shows that.
- Review programs: tools/walks/scn/review1/ and review2/ (with the three generators). Run `scn.sh` only after warming the compiler for its cache folders, or everything times out.

## Bodies that are parsed for small questions (also PR #14163)
- An edit cost 29 s, a fifth of it parsing bodies of unchanged files. `ofFinding` asks for a place only where its words show one; `readAll` parses all files that findings are shown in at once, since moving the parser's later rows is 80% of one read.
- `Module.twins` is saved with a file, `Module.said` is not: what exports show depends on the file the program starts at. A finding put in `twins` may rest on the text and the imported types alone.
- A name with "/" isn't always an inner function: a getter on `N<"a/b">` has one too. Ask `home.tops` or `functionOf`. `saved.vl`, `reuse.vl`, `bytes_io.vl`, `generics.vl`, `place.vl`, `ends.vl` and `redundant.vl` still read "/" in names; the reviewer found no wrong answer there.
- What a caller copies must be the same whether a function's code was made or kept: a pass that changes the `IrFn` after `unitReady` breaks that (`irUnshare`).
- The faults showed in three places only: the linked tests, the readers' programs (rnd/s00376: build, edit, check, build) and a review. The repository run missed all of them.

## Asking and holding less (PR #14230, the last piece)
- #14205 (growth judged exactly, smaller saved types) is merged. #14230 is open at 2c7bc091e, branch `claude/project-thread-6wy4qf`, with master of 01:45Z in. Read and approved (late-reviews/14230-ask-read-hold-less-after-an-edit.md); #14236 touches the same lines of `program.vl`, keep one function there: `dropWalks` with `relied`, `turns` and `trusts` added, without `letNotesGo`. Its body has the numbers, the checks and its state.
- After an edit of one file: check `entry.vl` 8.6 s (was 14.6), build it 23 s (was 38 to 45), check `entry_tooling.vl` 31.5 s, build it (both cores) 119 s, 161 s from nothing. Budget 3584M.
- `Ask.holds` may skip a question only while `Instances.lost` stands still. A plain "it held" flag was wrong: a function made for a thrown-away round wasn't made again ("not built yet: a call of a function that was not walked").
- `record.vl:dropWalks` empties the walk's lists before code is made. A list that code generation starts to read has to leave it.
- An old host with a new compiler silently saves and reads nothing. Take host and compiler from one tree when timing.
- `tools/core2b/e4.sh`: "WALKED TOO MUCH" is no wrong answer. Any other failure is always printed; of the first kind only ten are.

## What stands between 8.6 s and the 1 s of the design
The design (plans/core/saved-records.md) reads only the files that a change reaches. As built, every check goes through all 483. Shares of a check of `entry.vl`, measured on the version before the last merge (about 10 s): garbage collection 2.3 s, asking the saved questions 2 s, all writes of the program 1.2 s, reading the records 1.3 s; loading files, ordering and parsing them make up most of the rest. The three walked files are a small part.
1. **First: skip a whole file.** One digest over everything a file rests on (its text, the faces of its imports, the answers it asked for); equal means that no question is asked and its record isn't opened. It needs 2 as well, or the record is opened anyway.
2. A summary for each file for the checks of the whole program: writes (`writes.vl`), puts (`storage.vl:closed`), calls and growing steps (`growth.vl`). This is most of the work, and where a wrong answer can hide.
3. Saving costs 12 to 15 s of a first check of the compiler (47 s without, 61 s with), where the design said 1%. Not looked into; probably the cheapest large gain for a build from nothing.
4. A build makes the IR of kept functions again only to compute their keys: 22 to 27% of its CPU. Skipping it needs a digest of the storage of the whole program, and the heap types still have to be made.
5. The two-core build holds 1.84 GB, half of its budget, and collects 90 times. On an older base this change held 1.50 GB and took 92 s. Look between 4db9a12d and 37a0926a (#14208, #14211) first, as the integrator noted; I didn't find the cause.
6. Files walked by each build: `ir_lower`, `ir_build`, `ir_helper` (`Run.lost`, `isTellable`); programs in tools/walks/scn/review2/.

## Bugs of today's compiler met on the way
- A lambda in a lambda (`xs.filter((i) => !ys.some((c) => c === i))`) in a function that nothing calls can stop the build: "`__lambda_N` was removed as unreachable". Naming the inner test in a function of its own avoids it.
- `{[string]: Instance[]}`: "map value slot has no resolved vals backing".
- "convert record -> str" in a generic walk over lists; a nullable record through a generic; `for k, v` over maps of `u8[]`; `u8[]` into a generic `concat`.
- `had` loses its narrowing after a `delete` on a map in a loop.
- One list stored in two fields makes the whole check run twice.
- Python and bash started the commands in a few scripts: vl can't yet time a child process's wall clock and sort lines as briefly.
