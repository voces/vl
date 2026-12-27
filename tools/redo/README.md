# Work the new core does again (2026-12-27)
Programs that a compiler which keeps its answers compiles fast. `things.vl` has 26 things of size M, each used in N places (in one function, in N functions, in N modules). The text grows by M + N, so the work should.
- `within.vl COMPILER OUT.tsv [M] [N] [name part]`: one run, no cache. again = F(M,N) - F(M,2) - F(2,N) + F(2,2) in the compiler's fuel. Near 0 is right; anything else was worked out at each place.
- `between.vl COMPILER OUT.tsv SEEDS [M] [N] [name part]`: runs after small edits on one cache folder: fuel over that of the run where nothing changed, and in brackets how many modules were walked. SEEDS: the `seed` folder of a VL_CACHE_DIR in which COMPILER ran once with VL_FUEL=1.
- `size.vl COMPILER [M]`: one use, the thing twice as large. 2 is in step, 4 the square.
- `prof.sh COMPILER NAME PLACE M N check|build`: a fuel profile (compiler built with `--names`).
COMPILER is a tooling compiler (compiler/entry_tooling.vl).
These tools build by full path and fuel grows with its length, so compare numbers from one folder only. State of each cause: handoffs/repeated-work.md.

## They show the two known faults
- Kept answers lost at each function (before #14207, 37a0926a against 891002ab, M = N = 40): "union passed", check, again 6 M to 1 M fuel; "literal union", build in functions, 36 to 20; and all programs of 40 functions build with 20 to 35% less.
- Nothing saved (before #14205, 891002ab): "arguments in turn" walks 22 of 22 modules when nothing changed, 0 after. "types in a ring" in one module saves 486 KB, 57 after.

## What is still done again (1a1e8085, batch 42; M = N = 40; fuel in millions)
| program | all | again | where |
|---|---|---|---|
| union `==`, build, one function | 907,336 (51 s) | 903,410 | `ir_unit_store.vl:lengthsTo` adds up all holes for each statement row. `row-sums.diff`: 32,340 (7.8 s), same bytes. What is left: the comparison is written out at each place, 1.1 MB of wasm |
| union `==`, build, 40 functions | 53,954 | 51,141 | the same; 31,400 with the diff |
| union `==`, check | 1,243 | 1,153 | code for each pair of members, at each place |
| union, a field read, build | 1,885 | 1,801 | `records.vl:readInBox` writes a way for each member at each place; lengthsTo is half: 823 with the diff |
| union in a list | 414 | 297 | `storage.vl:logPuts`, 61% of a check: every member's put is noted again in each function |
| union, the rest passed | 211 | 78 | `values.vl:isAt` and `unions.vl:plainLayoutOf`, M * M for each argument; only the types decide the answer |
| union or null passed | 136 | 38 | the same two, 53% of a check |
| union tested | 130 | 41 | `logPuts` 28% |
| record `==`, check | 50 | 17 | `exprs.vl:valued`, through `costs.vl:listIn` and names compared as text |
| result without a type | 72 | 21 | `opens.vl:openSets` |
| literal union, build | 81 | 15 | `some` with `same` for each member |
| overloads, check | 71 at 60 | 28 | `calls.vl:methodOf`, `overloads.vl:takersOf` ask every overload at each call |

With the thing alone (one use, M 40 to 80): union `==` 7.7 times the fuel to build, types in a ring 4.7 (`shapes.vl:write` in the content key: `seen.indexOf` and `headText` for each start), union in a list 3.5, union `==` check 3.6, types nested deep 3.3.

## After an edit
An empty line or a comment line above a type's declaration gives the type another identity, so every module that imports it is walked again: `identity.vl:typeDigests` takes the newline tokens before the declaration into its digest. `identity.diff` leaves them out: 21 modules to 1, "union passed" 69% of a fresh check to 13%. A type's own text over more lines still counts as a change.
All other edits tried (a body, a function at the end, a comment at the end, an edit undone) walk one module or none.
