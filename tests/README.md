# tests/ — the corpus and the test roots

Each `tests/vl*/` directory is a `vl test` root, run on the seed by `scripts/vl-test.sh`, and
`tests/node/` holds the JS-side tests (`npm run test:node`). `scripts/gate-rows.txt` names the row
that runs each root and says what it grades; ci.yml runs those rows. **No test here imports an
assertion library**; a failure is `fail` (VL) or a `throw new Error` (TS) with want/got.

Run one root: `bash scripts/vl-test.sh "" "" tests/<root>` (it needs a seed:
`scripts/refresh-compiler.sh`), or one node file: `node --test tests/node/<file>`. The whole ladder
is `scripts/gate.sh`.

`tests/cases/` is the corpus, graded by the corpus oracle (`tests/vl-oracle`,
`scripts/lib/corpus-oracle.vl`); `$VL_CI_SHARD=<k>/<n>` runs one shard of it. A file's own `// @`
directives classify it (`scripts/lib/directives.vl` parses them); a file with none is a module part.

| Directive | Meaning |
| --- | --- |
| `// @run` with `// @log <line>` | Compiles and runs; stdout lines must equal the `@log` lines in order |
| `// @check` | Must type-check clean and nothing more |
| `// @error <text>`, `// @error-at <line>:<col> <text>` | A checker reject; each diagnostic must match a directive and each directive a diagnostic. `error-*.vl` file names mark these by convention |
| `// @warning`, `// @info`, `// @hint` | The same contract at a lower severity |
| `// @trap` | Runs and must trap |
| `// @emit-error <text>` | Passes `check`, refused at emit |
| `// @no-instantiate <text>` | Compiles clean; the module fails to instantiate |
| `// @skip` | Not graded |
| `// @known D<id> <outcome>`, `// @want <line>`, `// @want-error <text>` | An open defect (`tests/cases/known/`). It files today's outcome (`check_reject`, `emit_reject`, `compiler_trap`, `silent_invalid_wasm`, `trap_loads`, `silent_wrong_value`) with today's output or message in `@log`, `@trap` and `@error` lines, and what is right: the stdout in `@want` lines, or the refusal in `@want-error`. The oracle fails when today's answer changes. One that becomes right moves to its area as a regression case |
