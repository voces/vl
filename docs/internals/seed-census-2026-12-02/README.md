# Seed dead-code census, 2026-12-02

Function bodies of a `--names` build of master `cc6820e16`'s seed (6,673,624 B
in 22,456 functions), each instrumented with a first-entry hit and run through a
self-compile, the distilled corpus, the `tests/cases` corpus (native align
suite), and the full gate plus `deno task test`. Static reachability is the
`wasm-dis` call graph (roots: exports, start, elem).

| bucket                                                   | functions | bytes     |
| -------------------------------------------------------- | --------- | --------- |
| executed by self-compile and the corpus                  | 17,949    | 5,235,453 |
| statically unreachable (dead-function elimination stubs) | 3         | 9         |
| executed only by gate or test paths (`gateonly.tsv`)     | 3,652     | 1,253,475 |
| reachable, never executed (`never.tsv`)                  | 852       | 184,687   |

`never.tsv` is an upper bound: under the instrumented seed, the native suites
that compare seed bytes or provenance failed, and paths only they reach are not
counted. Never executed in the corpus is not dead: a program outside it may
reach the function. Each deletion classifies its functions by reading the source
first (coordinator ruling, 2026-12-02).

## Tooling that stays in the default seed

- `check_stats.vl` (`$VL_CHECK_COST`, 8,443 B): the oracle-adoptions gate row
  (`scripts/oracle/cases.ts --check-adoptions`) reads its `adopt` and `fnty`
  rows from the default seed on every pull request, so moving it would build the
  tooling compiler on every gate run (+44 CPU-s) to save 8 KB (coordinator
  ruling, 2026-12-02).
- `cli_budget.vl` (`vl check --budget`): a shipped CLI flag.
- `check_rollback.vl`: the checker's quiet-probe mark and rollback, not tooling.
