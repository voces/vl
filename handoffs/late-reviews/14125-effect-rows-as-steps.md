# #14125 at 67c85537 (base bea03f26): NOT YET, one cliff in time. 458d25ee is being read.

Programs and scripts: tools/late-reviews/14125/.

## The cliff: `touchHad` starts over at a million bindings, and then every question is paid again
`chain.sh M` writes M functions, each reading one later variable and calling the next, and M
top-level `let a_i = f_i()`. Row `f_i` touches M - i + 2 bindings, so the sets of all rows hold about
M*M/2. `vl check`, same messages on both sides:

| M     | master (bea03f26) | #14125  |
| 1,000 | 0.76 s            | 0.83 s  |
| 1,300 | 1.09 s            | 1.17 s  |
| 1,420 | 1.32 s            | 227 s   |
| 1,440 | 1.44 s            | 223 s   |
| 3,000 | 6.1 s             | over 300 s (stopped) |

1,420 is where M*M/2 passes `TOUCH_HELD`. Past it `esTouched` empties `touchHad` on each call that finds
it over the limit, and the callers ask for the same rows again and again (`ioDemandTop`, `ioGrade`,
`ioChangeWhy` call `esTouched(r)` inside their loops, and `ioTryMove` asks for one row per declaration),
each time walking the whole chain of steps. Master kept one set per row and paid for each once.
A limit that drops the oldest sets, or that never drops the rows of the question at hand, would keep
the saving without the cliff; so would building the set once per caller and holding it in a `const`.

## What held
- Order of what `esTouched` gives, functions in circles: 2,000 random programs (gen.vl: 3 to 8
  variables, 2 to 7 functions that call each other, lambdas, nested functions, functions as values,
  runs between the declarations). 1,927 are refused with the same messages in the same order, 73 build
  to the same bytes.
- The repo, plain builds of 14,406 programs: 9,667 the same bytes, 4,723 refused alike with the same
  text, 16 differ only in a trap's addresses or the std folder's name in a note.
- Wide programs (2,000 to 3,000 top-level runs of functions over 600 to 1,500 variables): 0.40 s
  against 0.51 s and 0.95 s against 1.24 s, same messages.

# 458d25ee and e9315366: OK

- 458d25ee (four tables emptied when `monomorphize` returns): built a copy whose every read of `mfrUses`,
  `mfrCand`, `mfrPlannedRoots` and `mfrPlannedRootsState` traps once `monomorphize` has returned and
  until `monoFlowReads` starts again (41 reads). No trap in plain builds of 16,400 programs (the repo and
  2,000 random ones, bytes and messages equal the base's), `vl check` of 7,203, `-O` builds of 419, 291
  folders of several modules, `vl check --batch` of 40 files in one run, and five test files that
  compile several programs in one instance (check_batch_frame_reset among them). The editor is not run.
- e9315366 (the limit is gone): `vl check`, base against head: chain of 1,300 functions 1.7 s and 1.2 s,
  1,420: 1.5 s and 2.1 s, 3,000: 6.6 s and 6.8 s, wide 3,000 by 1,500: 0.99 s and 1.12 s. Same messages.
  The change only takes the reset out, so the earlier comparison of bytes and messages stands.
