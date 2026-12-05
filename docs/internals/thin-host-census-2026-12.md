# The native host by region: what could be VL (census for `thin-host`)

**Status:** a measurement, nothing built. This note answers the owner's question "all code that
can be VL is VL" for `scripts/vl-host`, measured at `origin/master` `eaf25e047e` on 2026-12-05.
The mechanism and the port order are
[`docs/architecture/proposals/thin-host.md`](../architecture/proposals/thin-host.md); this note
holds the counts and timings, which an architecture page does not.

## Files

| file | lines | class |
|---|---:|---|
| `src/main.rs` | 11,265 | 8,170 N, 3,095 V (table below) |
| `src/js_engine.rs` | 745 | about 250 V (wasm rewriting: `companion`, `start_as_export`, which is a compiler question rather than a host port); the rest N (child launch that inherits stdio) |
| `src/compile_cache.rs` | 597 | N: a hit replays a transcript with no seed |
| `src/heap_names.rs` | 376 | N: reads wasmparser's validator operand stack |
| `build.rs` | 197 | N: cargo build script |
| `src/std_embedded.rs` | 35 | generated |
| `src/engine_shim.mjs` | — | the JS engine shim, not Rust |

Total Rust 13,215 lines; about **3,350 could be VL**, about **9,900 stay native**.

## `main.rs` by region

N is must-be-native; V is could-be-VL. A V count is an upper bound on Rust deleted: the
mechanism inside a V region becomes a command handler.

| lines | n | class | region | reason / what VL needs |
|---|---:|:-:|---|---|
| 1–68 | 68 | N | header, `mod` declarations | |
| 69–206 | 138 | N | colour gate, `Palette` | `isatty`; the print import styles user output |
| 207–283 | 77 | N | `version_report` | must work when the seed does not load |
| 284–400 | 117 | V | `CommandLine` read-back | deleted when nothing acts on the record in Rust |
| 401–671 | 271 | N | std resolution, std hashes | `std-resolve`'s one producer; the cache replay and `--version` read it with no seed |
| 672–1231 | 560 | N | engine and GC config, GC stats log, seed GC headroom | wasmtime `Config`, timer thread, log hook |
| 1232–1264, 1412–1443 | 65 | N | guest string read-back | transport |
| 1265–1411, 1444–1486 | 190 | V | diagnostic rendering for `build`/`run` | `cli.vl` already renders (`cliFmtPretty`) |
| 1487–1932 | 446 | N | seed resolution, embedded and precompiled seed, seed `.cwasm` cache | runs before any seed exists |
| 1933–2096 | 164 | ~60 V, ~104 N | `vl seed`, `vl std` | the report text is V; the seed bytes, `--precompile`, `--cache-files`, `--dump` writes are handlers |
| 2097–2384 | 288 | N | load and instantiate the compiler, compile lock | embedding |
| 2385–2643 | 259 | N | user-module `.cwasm` cache | `Module::serialize`/`deserialize` |
| 2644–2722 | 79 | N | `read_module_key`, `dir_listing`, `module_root_of` | the replay reader and the `CMD_LIST_DIR` handler |
| 2723–3015 | 293 | N | `RootIn`/`StrIn`/`BytesOut`/`StrOut`/`io_mem` | bulk ABI transport |
| 3016–3069 | 54 | V | `has_template_hole` | the seed lexes the source anyway |
| 3070–3120 | 51 | N | VL root and cwd staging | process facts |
| 3121–3312 | 192 | N | seed identity, stamp memo | keys the seed cache before load |
| 3313–3469 | 157 | V | `stage_program` (host-driven module fetch) | the pump's VL fetch |
| 3470–3524 | 55 | V | `LinkOpts` | the seed parsed every flag |
| 3525–3676 | 152 | N | `compile_vl_located`, cache blob packing | embedding, compile cache |
| 3677–3792 | 116 | V | invalid-module sentence | validator text via `CMD_VALIDATE` |
| 3793–4169 | 377 | N | guest profiler, fuel, RSS, deadline, SIGINT | epochs, fuel, signals, `/proc` |
| 4170–4411 | 242 | N | `compile_vl_instance` | embedding |
| 4412–4849 | 438 | V | ten dev-instrument reports (`$VL_IR_SHADOW`, `$VL_CLS_CENSUS`, …) | read guest counters, print |
| 4850–4964 | 115 | N | print-import number formatting | the user program's import surface |
| 4965–5009 | 45 | V | trap explanation text | a string table |
| 5010–5060 | 51 | N | `run_program` | embedding |
| 5061–6770 | 1,710 | N | the host floor and extern registration (170 lines `#[cfg(test)]`) | the user program's import surface |
| 6771–6907 | 137 | V | `--extern` value parsing | pure parsing |
| 6908–6998 | 91 | N | `instantiate_program` | embedding |
| 6999–7196 | 198 | V | `run --batch` driver | loop over cases; each run a command |
| 7197–7768 | 572 | V | binaryen orchestration, `opt_pipeline`'s request loop | process command; `wasm-opt` dominates time |
| 7769–7996 | 228 | V | `run` driver | run command |
| 7997–9159 | 1,163 | N | test and check worker pools | threads; the seed has none |
| 9160–9293 | 134 | N | `CMD_*` table, fault-injection seam | |
| 9294–10187 | 894 | N | ABI check, `cli_pump`, check cache, `pump_session` | the pump; shrinks in port 0 |
| 10188–10384 | 197 | V | wasm name parse, trap source frames, `--source-map` writer | reads `vl-src` rows the seed wrote |
| 10385–10516 | 132 | N | trap attribution statics, exit codes | |
| 10517–10576 | 60 | V | `report()` banner text | the crash fallback stays native |
| 10577–10664 | 88 | N | `main`, the seed-stack thread, OOM score | |
| 10665–10742 | 78 | V | `$VL_INLAY_PROBE` | test instrument |
| 10743–10872 | 130 | N | build cache action, `wasm_opt_id` | keyed before load |
| 10873–11265 | 393 | V | `build` driver | |

The largest native blocks are the import surface (1,710), the pools (1,163), the pump (894) and
engine configuration (560). A thin host is about 8,000 lines of `main.rs` plus the new handlers,
not a few hundred; the 410-line `scripts/wasmtime-host.rs` spike has no caches, pools, profiler or
floor.

## Timings

Release host, warm seed `.cwasm`, mean of 20 runs, in this cloud container.

| command | cache on | `VL_COMPILE_CACHE=0` |
|---|---:|---:|
| `/bin/true` | 2.5 ms | |
| `vl --help` (parsed in the seed) | 2 ms | 18.5 ms |
| `vl run hello.wasm` | 4 ms | 18.3 ms |
| `vl run hello.vl` | 3 ms | 24.8 ms |
| `vl check hello.vl` | 3 ms | 21.1 ms |
| `vl --version` (no seed; hashes the 7.6 MB seed) | 18.8 ms | 18.8 ms |

- Every uncached command already instantiates the seed to parse argv (about 15 ms), so policy
  moved into the seed adds no load, only pump crossings.
- A cache hit skips the seed (2–4 ms); ports must keep it.
- A VL walk over `std:fs` (`listDir` then `pathKind` per entry) took 330 ms over 31.7k entries in
  967 directories; `find` took 118 ms. `listDir` returns no kind, so each entry costs a `stat`;
  `CMD_LIST_DIR` returns kinds, so a pump walk does not.
- The seed has no import section and 531 exports.
