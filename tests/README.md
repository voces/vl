# tests/ — what each kind of test is for and how to run it

Each test root is a directory under `tests/`: the `vl test` roots (`vl/`, `vl-scripts/`, `vl-opt/`,
`vl-instruments/`, `vl-seed/`, `vl-heavy/`, `vl-align/`, `vl-oracle/`, `vl-scaling/`), each a gate.sh
row and a CI step, and `tests/node/<topic>.ts`, the JS-side tests run by `npm run test:node`
(`node --test`; gate.sh's `node tests` row, ci.yml's "JS-side tests" step in `ci-release-shape`):
the editor features (`node/lsp_*.ts`), the playground's runtime and LSP, and the JS-embedder claims
(`deno-deprecation.md` J1, J2). Their shared harness is `tests/node/support/`. **No test here imports
an assertion library**; a failure is `fail` (VL) or a `throw new Error` (TS) with want/got.

Run one root: `bash scripts/vl-test.sh "" "" tests/<root>` (it needs a seed:
`scripts/refresh-compiler.sh`), or one node file: `node --test tests/node/<file>`. The whole ladder
is `scripts/gate.sh`.
`tests/README.md` is held to the tree by `tests/vl-scripts/tests_readme.test.vl`.

## Families

A file must match a Files pattern in this table (the drift guard reads the first column
of each row, backticked, `*` = any run of characters).

| Files | What it grades | `gate.sh` row | `ci.yml` job |
| --- | --- | --- | --- |
| `vl-align/*.test.vl` | The corpus alignment: every `tests/cases/` case graded end to end by the native `vl` on the seed, through `scripts/lib/directives.vl`. Run: `bash scripts/vl-test.sh "" "" tests/vl-align` | `ci-native` | `ci-native` shards |
| `vl-oracle/**/*.test.vl` | The corpus oracle: every `tests/cases/` case adjudicated against its directives by the seed on the native host (`scripts/lib/corpus-oracle.vl`; six shard files, two per `shard<k>/`). Run: `bash scripts/vl-test.sh "" "" tests/vl-oracle` | `corpus oracle` | `checks-suites`, "Corpus oracle on the wasm compiler" |
| `node/oracle_*.ts` | The independent oracle (`scripts/oracle/`, which runs under Node): every `docs/spec/` example that says what it prints, run in the definitional interpreter and compared, plus its verdict table. Reads files only | `node tests` | `ci-release-shape`, and `ci`'s docs-only step (`oracle_smoke`) |
| `node/meta/*.ts` | The repo's own wiring and indexes, seedless, under `node --test` (`npm run test:meta`): the keyword vocabulary against the LSP's (`keyword_vocabulary`), and the module-arming gate's four implementations, run through its shared TS copy (`module_gate_agreement`) | `node meta tests` | `ci` |
| `vl-scaling/*.test.vl` | The scaling-shape pairs: same work, one axis reshaped, graded on a guest-fuel, allocation or CPU ratio. Run: `bash scripts/vl-test.sh "" "" tests/vl-scaling`, alone | `scaling shape` | `ci-cost`, "Cost ratchets (scaling shape …)" |
| `vl/*.test.vl` | Behaviour graded in VL under `vl test` (`std:test`), on the seed; a file that spawns the binary reads `$VL_BIN`, `$VL_COMPILER_WASM` and `$VL_TEST_TMP`. Run: `bash scripts/vl-test.sh` (it also fails an empty walk, D18367) | `vl tests` | `checks`, "vl test suite (tests/vl)" |
| `vl-scripts/*.test.vl` | The repo's own scripts, ratchets and instruments' inputs (`scripts/*.vl`, `scripts/lib/`), each driven over fixtures, the budget targets (`budget_*`), the IR kind lists, lowering imports, I8 holdouts and compaction and lazy-frame guards (`ir_*`), the changelog pin (`changelog_d`), the docs' named scripts and architecture entry points (`doc_script_paths`, `architecture_pages`), `ROADMAP.md` and `docs/roadmap/` staying an index of open work (`roadmap_honest`), the survey's `Measure:` blocks (`survey_measure`), the CLI's exit-code and value-flag tables against the host's (`cli_host_tables`), gate.sh's OOM watch (`oom_kills`), this index (`tests_readme`), and CI wiring (`ci_*`: which gate rows CI proves, the docs-only doc-reader list, the run verdict, which matrix templates a PR's sweep grades, refresh-compiler's refetch refusal) | `vl scripts tests` | `checks`, "vl test suite (tests/vl-scripts)" |
| `vl-opt/*.test.vl` | `-O` builds and the costlier per-PR files (`$VL_REP_SHADOW` sweeps included; the self-compile fuel grade, `budget_fuel_grade`) | `vl opt tests` | `checks`, "vl test suite (tests/vl-opt)" |
| `vl-instruments/*.test.vl` | The instruments' own suites (`check_filed_witnesses`, `emitter_state_audit`) | `vl instruments tests` | `checks`, "vl test suite (tests/vl-instruments)" |
| `vl-seed/*.test.vl` | The seed cache and recovery, each file with a private seed cache | `vl seed tests` (when `scripts/seed-surface.sh` reports a change) | `vl-seed` |
| `vl-heavy/*.test.vl` | Files too costly for `checks` | none | `sweep.yml`'s fnrep-shadow job, and nightly |

`ci-native` is `vl test` over `tests/vl-align`, which self-shards on `$VL_CI_SHARD`.
`tests/vl-scaling/` is its own row (`scaling shape`) and, with the cost ratchets, runs only off
pull requests in `ci-cost`.

## Fixtures and support

| Path | Role |
| --- | --- |
| `tests/cases/<area>/*.vl` | The corpus. A file's own `// @` directives classify it; a file with none is a module part, not a case |
| `tests/fixtures/` | Inputs for one suite (`opt-*` for the release shape, `vl-test*` for `vl test`, and so on) |
| `tests/support/` | Shared helpers; not tests |

### tests/cases directives

| Directive | Meaning |
| --- | --- |
| `// @run` with `// @log <line>` | Compiles and runs; stdout lines must equal the `@log` lines in order. These are the logged values |
| `// @check` | Must type-check clean and nothing more |
| `// @error <text>`, `// @error-at <line>:<col> <text>` | A checker reject; each diagnostic must match a directive and each directive a diagnostic. `error-*.vl` file names mark these by convention |
| `// @warning`, `// @info`, `// @hint` | The same contract at a lower severity |
| `// @trap` | Runs and must trap |
| `// @emit-error <text>` | Passes `check`, refused at emit |
| `// @skip` | Not graded |

The authoritative list and rules are the headers of `scripts/lib/corpus-oracle.vl` and
`tests/vl-align/native_align.test.vl`.

## Other instruments, not test roots

| What | Where | How to run | `gate.sh` row | `ci.yml` |
| --- | --- | --- | --- | --- |
| Capability probes: one program per capability gap | `scripts/capability-probes/*.vl` | `vl run scripts/capability-probes.vl -- --live-sites` or `--floor` | `capability probes` | `checks`, "Capability probes (live sites + clause-1 floor)" |
| Matrix templates: one template becomes a position x face grid | `scripts/capability-probes/matrix/*.matrix.vl` | `vl run scripts/capability-matrix.vl -- <template>` | none (graded by `tests/vl-scripts/capability_matrix.test.vl`) | none |
| Inventory witnesses: each row's `Repro:` program | `docs/internals/inventory/`, `inventory-2/` | `vl run scripts/check-filed-witnesses.vl -- --strict <dirs>` | `filed witnesses`, `inventory refs` | `inventory refs` only, inside `ci-native` |
| Distilled corpus | `scripts/silent-sweep/distilled/` | `vl run scripts/silent-sweep/distilled/regress.vl -- build/vl-compiler.wasm` | `distilled corpus` | none |
| `.vl` test files for `vl test` | `*.test.vl` | `vl test <path>` | none | none |
