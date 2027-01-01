# Lessons: std, externs and the host

Read before changing `std/`, intrinsics, `extern`, `runtime/loader.js`, the Rust host or the command line. Pages: [`std-resolve.md`](../../architecture/std-resolve.md), [`js-embed.md`](../../architecture/js-embed.md), [`cli-pump.md`](../../architecture/cli-pump.md), [`host-floor.md`](../../architecture/host-floor.md).

## Editing std

- Order after an edit: `vl run scripts/gen-std.vl`, `scripts/fetch-host.sh` (the binary carries std), `scripts/refresh-compiler.sh`. `VL_STD=$PWD/std vl run x.vl` tries it without a build. Check std first, or the host is built twice. Don't leave `VL_STD` on a copy while the default cache is used.
- std can't use a new intrinsic, operator or type until a released seed knows it. The modules that the compiler imports (`std:utf8`, `std:bytes`, `std:str`) neither.
- Errors in std look like errors in the program.
- A new module owes: `stdFloor` in `scripts/self-lint-rules.vl`, the floor list in [`std-api-review.md`](../std-api-review.md), a row in `docs/spec/std.md`, and `tests/node/lsp_ufcs_import.ts` if it takes any receiver.
- What several exports share, with its edges and examples, stands in a section: a `// ── title ──` block with a blank line between it and the next doc comment, so the 4 lines of a doc comment don't bind it. A ```` ```vl ```` fence in a comment of `std/*.vl` is graded as one in the spec is (`tests/vl-scripts/spec_examples.test.vl`).
- A comment that moves lines changes the `as!` reasons of its module in every program that holds them (`as! u8 at std:json:749:21`), and nothing else in a build.
- A name that std loses gets a row in `compiler/std_removed.vl`, and an intrinsic's name one in `check_builtin_names.vl:isMathName`. The advice gives the same result type.
- A parameter changed from `T[]` to `readonly T[]` no longer tells a list that began empty its type. Test `f(e)` and `e.f()`, with a wider result, in a record, and beside another list. `<T, N: T>` for a needle refuses ordinary calls.
- A module-level `const` filled by a loop stays in every program that uses the module. Fill tables on first use.
- A limit on output bounds the memory, not the time: test many tiny blocks.

## `std:json`

- `allApart` and `needs` refuse when compiling, `byTag` picks by the first literal field, `choose` and `weigh` look at all members. What `needs` takes as a literal and what `isLiteral` takes at run time stay the same.
- A check that only compiles stands where no program comes (`if r.n < 0 { allApart… }`). A `refuse` after a `return` still counts; a call of a function that refuses doesn't.
- A function's walks have 500 turns in all, so the inner walk goes in a function.
- `match T`: `null` alone needs an arm, and `Json =>` takes every union that a `Json` can be.
- Fields are written in alphabetical order, a `u8[]` as a list of numbers, and a union where some text could fit two members is refused when compiling.
- Giving a list's bytes to a string without a copy promises that nothing uses the list afterwards. Nothing checks it.

## Externs

- `core/abi.vl:kindOf` is the one producer of what crosses. An extern's type is read by its spelling in two lists (`core/syntax.vl`, `core/hosts.vl:typeNamed`); the next step resolves it to a type and deletes both. Records, lists and unions need that first.
- An older loader passes empty objects for a kind it doesn't know, silently. New kinds need a new generation of `vl-abi`, which more kinds can join until it is published.
- A parameter that is only read (`readonly u8[]`) has a `heldAt` type, or constants are refused.
- After an edit of `runtime/loader.js`: `fetch-host.sh` and `gen-std.vl`.
- Calls through the checked loader take 218 ns and raw exports 25.

## Host and command line

- A flag for all commands goes into `cli_args.vl:SHARED_FLAGS` and by hand into `HELP_BUILD_FLAGS`.
- Any edit under `scripts/vl-host`, a comment included, and any in `compiler/check_intrinsics.vl`, makes the host stale. After a wasmtime upgrade use `fetch-host.sh`, not a bare cargo build.
- A new row of the host floor touches `check_intrinsics.vl`, `HOST_FLOOR` in `main.rs`, `engine_shim.mjs`, `js_engine.rs:deno_permissions` and the `FLOOR` program of `tests/vl-opt`.
- Never refuse a plain `vl run` with an old seed: CI runs scripts with the published one before a refresh.
- A host copied out of the checkout needs `--compiler` and `VL_STD`, or it exits at once. Check exit codes in scripts that compare.
- Removing a command touches `tools/vl/driver.vl` (two lists), `cli-pump.md`, `tests/vl-scripts/cli_host_tables.test.vl` and the "did you mean" fixture.
- Places for traps are written only together with names, so `vl run -O` emits names and strips them. Whether a source map belongs to a module covers the offset where the code starts as well as the code.
- V8 hosts overflow their stack on long chains, `vl` doesn't. How many links fit depends on how warm the code is, so measure in a fresh process.

## wasmtime

- The fork is `voces/wasmtime`, pinned in `Cargo.toml`: three commits of the crates as published, then vl's own. To upgrade: download the crates, commit them as published, cherry-pick vl's commits, `cargo update -p wasmtime --precise <v>`, move `CRANELIFT_PATCH`. Its `AGENTS.md` forbids AI co-author lines and pull requests upstream by agents.
- What vl's commits gain: list access about 30% on 19 benchmarks and 20% of the self-build, the 12-byte header half the memory of `binarytrees`, the copying loop 6% of the self-build. The one for type tests and the 2.5 GB compile budget gain nothing measurable and can go at the next upgrade.
- vl passes its tests on wasmtime as published.

## CI

- The measure is the median of a merged PR's own job minutes plus its share of the batch. GitHub's usage report rounds each job up, so don't mix it with job times. A partial re-run lists kept jobs twice.
- Put the label `full` on only once the run of the last push has started; a push event that arrives later cancels the full run. Never skip that by pushing again.
- Of 1,741 failed runs, the fuel of the self-build, lint, script tests, the corpus and the `vl` tests each failed alone often, so each catches what others miss.
- A matrix cell that starts to run fails the nightly until it leaves `@@REFUSES@@` or `matrix-holdouts.jsonl`. A wrong cell needs a `row: D<id>` with a case in `tests/cases/known`. One template by hand: `capability-matrix-shard.vl -- --shard 1/400 --also <template>`.
- `self-compile` can't build a base whose source a new rule refuses, and then reports a false rise. Accept it with `self-compile-time.sh --write-baseline` and a ledger line, again after each merge.
- A wide PR gets a new conflict with each compiler PR that lands. Ask the integrator early to hold the others.
