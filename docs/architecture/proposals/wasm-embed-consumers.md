# The consumers `std:wasm` is sized to (`wasm-embed`)

[Architecture](../README.md) › [Proposals](README.md) › [`wasm-embed`](wasm-embed.md) › consumers

**Status:** partial: the step-1 to step-4 consumers are ported (marked "step 1" to "step 4");
`alloc-census.ts`, as `self-compile-time.sh` and `bench-fuel.vl` run it, and `fn-coverage.ts`, as
the default population's coverage runs it, are TypeScript.

What each tool that drives a wasm module in-process does with it, read from its source. This census
sets the surface: no export lands without a consumer below. Every exported function any of them
calls takes only `i32`s and answers one `i32` or nothing.

| consumer | instance | imports | calls | text in | bytes out | globals |
|---|---|---|---|---|---|---|
| `scripts/pin-guard-census.vl`, through `compileEntry` in `scripts/lib/seed-guest.vl` (step 1) | fresh per program | none | `pinGuardArm`, `modReset`, `srcReset`, `srcNeedsModules`, `modCommit`, `modPendingCount`, `compileSrc`, `pinGuardRowCount`, `pinGuardRowN`; a seed without `srcNeedsModules` is refused by name | `srcPush`, `modKeyPush`, `modSrcPush`, one code point per call | `modPendingLen(i)`/`modPendingAt(i, j)`, `pinGuardRowLen(i)`/`pinGuardRowAt(i, j)` | none |
| `scripts/probe-rollback-census.vl`, as above (step 1) | fresh per program | none | as above, with `probeRollbackArm`, the `probeRollbackRow*` reads, `diagCount`, `diagLine`, `diagCol`, `rbyteLen` | as above | as above, with `diagMsgLen(i)`/`diagMsgAt(i, j)` and `rbyteLen()`/`rbyteAt(i)` | none |
| `scripts/shared-instance-diff.vl` and `tests/vl-instruments/shared_instance_diff.test.vl`, through `compileSig` and `diffAfter` in `scripts/lib/shared-instance.vl` (step 2) | one instance compiles two programs in turn; a trap in the first is caught and the second runs on the same instance | none | `modReset`, `srcReset`, `compileSrc`, `diagCount`, `diagLine`, `diagCol` | `srcPush` | `diagMsg*`; `rbyteAt` hashed | none |
| `scripts/fn-coverage.vl:worker` (step 4) | fresh per program, "recorder"; a trap is counted and the run goes on | `env.log_execution(i32)`, recorded; the script reads the set after each program and keeps the whole run's union | as the census | as the census | `modPending*` | none |
| `scripts/fn-coverage.ts:worker` for the default population | as above, through `WebAssembly.Instance` | `env.log_execution(i32)`, which sets the id's bit in a whole-run set and a per-program set | as the census | as the census | `modPending*` | none; stays while the VL costs more CPU over that population |
| `scripts/alloc-census-run.vl:compileWith` (`--self`) (step 3) | fresh, no imports | none | as the census | as the census | `rbyteLen()`/`rbyteAt(i)` | the `__ac_*` `i64` counters, after the compile, named by the export section of the bytes it instrumented |
| `scripts/alloc-census-run.vl` (a program, or `--wasm`) (step 3) | one per module, "program" | `std:io`, output kept as bytes; a module that prints answers `link` | none: the start function is the program | none | none | as above, after the run |
| `scripts/alloc-census.ts` for `self-compile-time.sh --self` and `bench-fuel.vl --wasm` | one per module, through `runtime/loader.js` `load` | print, `std:io` and the default externs | none | none | none | as above; stays until the VL census costs no more CPU, and the benchmarks write through `std:io` |
| `rows` in `tests/vl-instruments/pin_guard.test.vl` and `probe_rollback.test.vl` (step 1) | fresh per case | none | as their census | `srcPush` | the row reads | none |
| `pump` in `tests/vl-instruments/cli_args_pump.test.vl` (step 1) | fresh per argv | none | `cliArgReset`, `cliArgCommit`, `cliNext`, `cliExitCode`, `cliFileCommit`, `cliDirCommit` | `cliArgPush` | `cliCmdDataLen()`/`cliCmdDataAt(i)` | none |

The other suites that drive only the seed's exports, on a fresh instance with no imports, use the
same operations. Ported in step 1, under `tests/vl-instruments/` through
`tests/vl/support/seed.vl`: `checker_program_isolation`, `elab_arg_rep`, `elab_rets_reach`,
`hole_row_binding`, `mint_facts`, `module_gate_seed`, `shared_instance`,
`shared_instance_check_state`, `union_inst_renote`, `check_skip`, `check_within`, `diag_code`
(its payload decoder with it), `iface_hash` (`wasm-dis` spawned through `std:process`),
`ident_audit` and `lint_parse_bank`. Still TypeScript: `opt_inline_const`, which tests the
JavaScript `optHost.ts` chain (coordinator ruling); `parse_replay` and `parse_image_stable`, until a
module's first compile costs less (about 26 CPU-s for the 8 MB tooling compiler, which the gate
rebuilds on every run that touches the parse; a repeat run of the same bytes is a disk load); a
port re-measures its CPU against the TypeScript's.

A suite that tests a JavaScript host stays TypeScript and is not a consumer. That covers the LSP
and playground suites; the loader's memory, extern and `.d.ts` suites (`exported_memory`,
`import_memory`, `shared_memory`, `shared_memory_bands`, `bulk_intake`, `bulk_readback`,
`initial_memory`, `extern`, `dts`); and the engine-specific ones (`opt_js_host`, `addr2line`,
`deep_nesting`, `deep_else_chain`).

`scripts/alloc-census-run.vl:funcNames` and `globalExports` read a module's `name` and export
sections from the bytes the script holds, with no `std:wasm` call.
