## `std:wasm`

- **Which clause admits it.** `docs/internals/std-design.md` D2 (b), "anything the toolchain itself
  drives": the census and diff instruments and the seed-driving suites load the seed in-process
  (`docs/architecture/proposals/wasm-embed-consumers.md`). D19612 was the row; step 4 closes it,
  its scope being all five instruments. `compiler/lint.vl`'s `stdFloor`
  lists `wasm` on the coordinator's 2026-12-16 ruling, which accepted the design and its four-step
  build.
- **Step 1's surface.** `compileWasm`, `instantiateWasm` with the "none" kind, `callWasm`,
  `callWasmVoid`, `pushWasmCodePoints`, `readWasmBytes` and `dropWasm`. `WasmImportKind` is
  `"none"` alone, not the three-member union of the design, so a program cannot name a kind the
  host does not bind. Steps 3 and 4 widen it: only a caller that matches exhaustively over
  `WasmImportKind`, or narrows it to `"none"`, observes that, and it observes it as a check error.
  `wasmRecorded` lands with the row that serves it.
- **Step 3's surface.** `WasmImportKind` widens to `"none" | "program"`, with `readWasmGlobal` and
  `wasmStdout` and their rows `__wasm_global__` (`(i32, u8[]) => i64`) and `__wasm_stdout__`
  (`(i32) => u8[]`). "program" binds `std:io`'s three rows and the window drain only. The print
  family and `__trap_flush__` that `vl build` still declares are bound as one arm
  (`bind_print_until_io_step2`), which io's step 2 deletes: a print answers `link` at its first
  call, so `bench-fuel.vl`'s benchmarks, which print, stay on `alloc-census.ts` until then.
- **Step 4's surface.** `WasmImportKind` widens to `"none" | "recorder" | "program"`, with
  `wasmRecorded` and its row `__wasm_recorded__` (`(i32) => u8[]`, the set as little-endian
  `i32`s, ascending). `instantiateWasm` matches the kind exhaustively, so a fourth kind is a
  check error in std, not a silent `0`. The set is a bit per `i32` in pages made on first use, so
  a value already recorded costs two lookups and a load: the first build, under a lock and a
  hash map, cost `fn-coverage` about twice the TypeScript's CPU per program, and this one less
  than it. `fn-coverage.vl` ports `fn-coverage.ts`, byte-identical in every mode; the TypeScript
  stays for the default population, where the guest engine's slower run of the largest compiles
  costs the VL about a quarter more CPU.
- **Ten floor rows.** `__wasm_compile__`, `__wasm_instantiate__`, `__wasm_call__`,
  `__wasm_push__`, `__wasm_read__`, `__wasm_global__`, `__wasm_recorded__`, `__wasm_stdout__`,
  `__wasm_drop__` and `__wasm_error__`. A row answers one value,
  so its outcome sits in a per-program cell that `__wasm_error__` reads: empty after a success,
  else a kind byte and the message. Kind 0 is a misuse (an unknown, dropped or wrong-kind handle,
  or an unknown import kind) and std calls `__trap__` with its message (STD2.4); 1 to 5 are
  `compile`, `link`, `trap`, `export` and `value`.
- **Handles.** One counter per program run, from 1, never reused; past `2^31 - 1` the host
  answers a misuse. A forged handle is admitted (D19671): it can only name a guest the same
  program made.
- **The host.** `scripts/vl-host/src/wasm_embed.rs`: one guest engine and module cache per
  process, and one embed thread per program, sized for the seed's stack, so a guest's deep
  recursion traps as `trap` under `vl test` workers as under `vl run`, and a guest that loops
  holds up only its own program. The engine shim defines the rows and withholds them, so the loader
  refuses a `std:wasm` program, naming the module (STD2.7, which also closed D19719).
- **Lifetime.** A module lives until the program ends and its compiled code until the process
  ends (the host's cache is process-wide); only instances are freed. A later export that frees a
  module would be named `dropWasmModule`.
