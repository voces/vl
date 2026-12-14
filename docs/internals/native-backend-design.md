# Native code: off wasmtime, off Rust, and as little JS as a browser allows

Design for the owner's long-term goals as stated to the coordinator on 2026-12-03: limit Rust and
ultimately remove it, with VL compiling its own machine code for the architectures we care about,
and drop JavaScript as far as possible. Deno is planned separately
([deno-deprecation.md](deno-deprecation.md)); this document covers the Rust host, the runtime it
embeds, and the JS that ships to users. It is a design, not a ruling: §5 lists what the owner
decides.

Measured at master `d3b50926` (2026-12-03). Each number is **[ran]** (a command in §A, run here),
**[read]** (a doc or source in the tree) or **[cited]** (an external source, linked). Size
estimates for unbuilt VL code are labelled **[est.]** and derived from the comparators measured
in §2.5.

## TL;DR

- **The Rust that ships is 14,810 lines in 6 files** **[ran]**. The brief's 56 files and 16.9k
  lines also count 50 benchmark comparators under `bench/` (2,066 lines), which ship to no one.
  `main.rs` is 13,014 of the 14,810. Only about 4,400 lines (the wasmtime embedding and the host
  imports) are tied to wasmtime. The other ~8,600 are a CLI, caches, a test runner, source maps
  and profiling knobs, and about 7,000 of them can move into VL on any runtime (§4.0).
- **The compiler seed imports nothing and uses 101 distinct wasm opcodes** **[ran]**. It is a pure
  function over exported memory. By static count it is ordinary GC code: `struct.get`, `call`,
  `if` and `local.*`, plus 12,655 `return_call`s. The 8,985 `tests/cases` modules use 193 opcodes
  outside SIMD and atomics, and only 57 and 14 modules use those two. That input language is
  small enough for VL to compile to machine code itself.
- **Recommendation: option (b), an ahead-of-time wasm-to-native compiler written in VL** (working
  name `vlc-aot`), plus a small runtime in VL: a precise copying GC, explicit trap checks, and a
  syscall layer. It takes VL's own validated wasm as input, so **no #11060 step is a
  prerequisite**, its correctness oracle is wasmtime running the same bytes, and the wasm
  validator remains VL's memory-safety proof. Wizard (Virgil) and wazero (Go) are working
  precedents for a wasm engine written in a non-Rust language.
- **Option (c), a backend from VL's IR, has the higher long-run ceiling, but it is the wrong
  first move** (§2.6). The wasm hides types (25,090 `ref.cast`s in the seed), layouts (80% of
  the self-compile's allocations are list headers and backings) and call targets. But (c) waits
  on FNREP, INST, BUILT and TOTAL (901 refusal templates and 753 legacy imports remain **[ran]**),
  and about three quarters of (b) is the machine layer and runtime that (c) would reuse.
- **Existing backends** (§2.7): only LLVM and Cranelift guarantee both the tail calls and the
  precise moving GC that VL needs. Both keep a large non-VL toolchain, and VL has no FFI to drive
  either without a host in its language.
- **Option (a), WASI under a stock wasmtime (H-M2), is a waypoint the plan does not need.** It
  deletes our embedding and keeps Rust as a dependency we do not write. Q4 asks whether to park it.
- **The wasm backend never goes away.** The browser runs only wasm, through JS. The native
  backend is a second *target*, not a replacement. The JS a browser forces is a loader (a few
  hundred lines, which `vl build --js` could generate, #11295), the playground's DOM glue, and the
  VS Code client stub. The LSP server (~10.7k lines of TS) can become VL.
- **Intermediate steps worth doing now** (§4.0): move about 7,000 of the Rust host's lines (CLI,
  test runner, caches, source maps) into VL, which every long-range option needs. Separately, N0
  (`native/census.vl`), a one-PR census of the wasm VL emits. Neither waits on #11060.
- **The owner's comments of 2026-12-03** are recorded in §5 as statements: no decision is needed
  now; the 1.25× bar is a guide, not a cutoff; wasmtime's remaining roles are broader targeting
  and the CI oracle; the LSP should be VL compiled to wasm and run in Node. The tree's numbers
  support Node: V8 runs VL modules about 2× faster than wasmtime.
- **What native can do that wasm cannot** (§6): 22 rows. 16 are transparent speed-ups, such as
  SIMD and word-at-a-time scans over strings, hardware CRC (14.0× **[ran]**), zero-copy reads
  (D18341) and bounds-check elision. Four are capabilities with a browser fallback, and a C ABI
  is native-only. Inline aggregates, unboxed unions, zero-copy slices and layout control need
  (c). The rest (b) reaches through VL-private opcodes and hints that the browser build lowers.
- **Size:** about 35–55k VL lines to replace wasmtime on the five release targets at baseline
  code quality, and 10–20k more for an optimizing tier **[est.]**. The compiler is 507k lines
  today **[ran]**.

---

## 1. Inventory

### 1.1 The Rust we own

`git ls-files scripts/vl-host | xargs wc -l` **[ran]**. There is no other shipped Rust. The other
50 `.rs` files (2,066 lines) are benchmark comparators under `bench/`, each the Rust twin of a VL
benchmark.

| file | lines | role |
|---|--:|---|
| `src/main.rs` | 13,014 | everything below, by role |
| `src/js_engine.rs` | 734 | `vl run --engine=node\|bun\|deno` (js-engine-executor-design.md) |
| `src/compile_cache.rs` | 457 | the user-module compile cache |
| `src/heap_names.rs` | 376 | GC type names for diagnostics |
| `build.rs` | 196 | stages the seed, generates `floor_sigs.rs` from `FS_FLOOR` |
| `src/std_embedded.rs` | 33 | embeds `std/` |
| **Rust total** | **14,810** | |
| `src/engine_shim.mjs` | 528 | JS embedded in the binary for `--engine` (counted in §1.4) |
| `Cargo.lock` | 1,710 | wasmtime 49.0.5 and its transitive tree |

`main.rs` by role. Each top-level `fn`'s span, up to the next `fn`, is assigned by its name. The
script is in §A. Spans include their doc comments, so a border can move a few hundred lines; read
the table as ±10%.

| role | lines | tied to wasmtime? |
|---|--:|---|
| wasmtime embedding: engines, GC config, instantiate, the seed's I/O pump | 2,605 | yes |
| CLI: help, flags, version, std and seed resolution, `main` | 2,443 | no |
| host imports: the 17-row floor (`fs`, `args`, `proc`, `env`), print, `extern` globals | 1,820 | the ABI, not the logic |
| traps, diagnostics, source maps, `vl addr2line` | 1,681 | trap frames only |
| `vl test` runner and `vl check` pool | 1,244 | no |
| caching: seed `.cwasm`, user modules, pruning | 960 | serialized code is wasmtime's format |
| profiling and census knobs (`$VL_FUEL`, guest profiler, shadows) | 849 | fuel and the profiler are wasmtime's |
| `-O` pipe to the in-VL optimizer and `wasm-opt` | 816 | no |
| fault injection (test-only) | 485 | no |
| (file header) | 112 | |

**What this says.** A runtime swap deletes the first row and rewrites the host floor's ABI, about
4,400 lines. The other ~8,600 lines are tool logic written in Rust because the host was the only
place that could do I/O. The `-O` port already moved one such block into VL rung by rung
([optimizer-in-vl.md](optimizer-in-vl.md)), and the same method applies to the rest (§4.1, H).

### 1.2 What we take from wasmtime

`grep` over `src/*.rs` for each `Config` call and API **[ran]**, and the reasons stated beside
each call **[read]**.

| service | how the host uses it | what replaces it in option (b) |
|---|---|---|
| **Compilation** (Cranelift, AOT) | `Engine::precompile_module`; a release ships the seed precompiled and zstd-compressed; `.cwasm` caches | `vlc-aot` itself |
| **GC** | three collectors chosen per store: copying for the compiler ([`profiling-the-compiler.md`](profiling-the-compiler.md)), `Auto` for programs, null or DRC on request. The null collector reaches 2.4 GB peak on sunpa's `game.vl` | a precise semispace collector in VL. Virgil's is 826 lines in `rt/gc/` **[ran]** |
| **Traps** | `Trap::` (11 sites), `WasmBacktrace` → `vl-src` source lines | explicit checks branching to a trap stub that unwinds with our own frame table; no signal handlers in the first stages |
| **Stack overflow** | `max_wasm_stack` with a dedicated large native stack thread (D2182: ~950 nested blocks at the default) | a stack-limit compare in every prologue, against a stack we `mmap` |
| **Memory growth** | linear memory, `memory.grow`, exported memory | `mmap` reserve and commit, explicit bounds checks |
| **Threads and atomics** | `wasm_threads(true)`, `shared_memory(true)` for a `--shared-memory` module. Nothing spawns a thread: CPU parallelism is deferred ([concurrency-design.md](concurrency-design.md)) | single-threaded lowering of atomics until threads are designed |
| **SIMD** | on by default; `std:simd` emits v128 (56 `SIMD_*` opcode constants in `wasmEmit.vl` **[ran]**). Relaxed SIMD deliberately off | SSE4.1/AVX2 and NEON lowering, a late stage |
| **Tail calls** | the seed has 12,655 `return_call` and 21 `return_call_indirect` **[ran]** | required from the first stage the seed runs in |
| **Fuel and epochs** | `consume_fuel` for `$VL_FUEL` and every fuel gate (self-compile L2, `plumb-shape-cost`, `vl_scaling_shape_test`); `epoch_interruption` for deadlines, SIGINT and the copying heap's growth clock | an instrumented build mode with its own counter (open question Q3) |
| **Profiler** | wasmtime's `GuestProfiler` (`$VL_PROFILE_GUEST`) | a sampling profiler over our own frame table, late |
| **Exceptions** | not emitted. `try_table` appears only in the wasm reader and `opt_multivalue.vl` **[ran]** | not needed |

### 1.3 The wasm VL emits

`wasm-dis build/vl-compiler.wasm`, then a count of every instruction head in function bodies
**[ran]**:

- **No imports.** The compiler is a pure function: the host writes source into exported memory
  and drives exports. Its only ambient need is memory, a stack, and a GC.
- **Types:** 579 struct types, 73 array types, 232 `sub` declarations, one rec group.
- **101 distinct opcodes.** The ten most frequent are `local.get` (542,916), `i32.const`, `struct.get`
  (268,601), `if`, `call` (138,795), `global.get`, `local.tee`, `local.set`, `i32.eq` and `i32.add`.
  The GC set is `struct.{new,new_default,get,set}`, `array.{new,new_default,new_fixed,get,get_u,set,len,copy,fill,init_data}`,
  `ref.{cast,test,is_null,as_non_null,null,eq}` and `br_on_{null,cast}`. Floats are 20 `f64.const`
  and a handful of arithmetic ops; memory loads and stores are 9 sites in total.
- **Absent from the seed and present in the emitter:** f32, SIMD,
  atomics, the full load/store width matrix ([memory-gc-design.md](memory-gc-design.md)), and the
  host-floor and `extern` imports.

**The corpus.** Every `tests/cases/**/*.vl` built with the native `vl` at this commit
(8,985 of 10,490 files build; the rest are refusal cases and imported helpers), then the same
count over each module **[ran]**:

| | distinct opcodes | modules using any |
|---|--:|--:|
| all | 458 | 8,985 |
| scalar, control, GC and memory | 193 | 8,985 |
| SIMD (`v128`, `*x*` lanes) | 198 | 57 |
| atomics (`*.atomic.*`, `memory.atomic.*`, `atomic.fence`) | 67 | 14 |

- **No `call_ref` and no exception opcodes appear anywhere.** Function values go through
  `call_indirect` (1,957 modules) and `return_call_indirect`, over a `funcref` table.
- **Imports** are the print family (`__print_i32__`, `__print_char__`, `__print_bool__` and
  `__print_str_flush__` in 8,732 modules; `f64`, `i64` and `f32` in fewer), the fs floor in 10–15
  modules, `std:process` and `args` in 1–2, and `extern` declarations in 26.
- So the input language for the first native stages is about **190 opcodes**, which is 101 for
  the seed plus floats, the narrow and wide memory widths and conversions. SIMD and atomics are
  real but rare, and they can come last.

### 1.4 The JS and TS that ship to users

`git ls-files … | xargs wc -l`, excluding tests **[ran]**.

| what | lines | where it runs | a browser forces it to stay JS? |
|---|--:|---|---|
| LSP server: `lsp/src/*.ts` minus `extension.ts` | 10,694 | Node, inside the VS Code extension host | **no.** Its feature logic can be VL compiled to wasm, run in Node behind a thin JS interface (Q7) |
| LSP client: `lsp/src/extension.ts` | 953 | VS Code extension host | **yes**, the extension API is JS |
| playground: `playground/**` (ts, html) | 3,973 | browser, plus `build.ts`, `serve.ts` and `verify.ts` at build time | the DOM glue and the wasm loader, **yes**; the checker and LSP logic it calls, **no** (it can be the VL LSP core compiled to wasm) |
| `compiler/optHost.ts`, `runtime/loader.js` | 346 | bundled into the LSP and playground | the browser half of the host floor, **yes**, as a loader |
| `std/embedded.ts` | 29 | generated; embeds `std/` for the LSP and playground | **no.** It is data; it dies with the TS server |
| `scripts/vl-host/src/engine_shim.mjs` | 528 | inside `vl`, for `--engine=node\|bun\|deno` | **yes**, by the owner's 2026-11-29 ruling that JS-engine executors are product |
| JS embedding loaders (#11295) | 0 in the tree | users' own code; the issue counts eight hand-written copies | **yes**: `WebAssembly.instantiate`, print sinks and memory views. `vl build --js` would generate one, so it is emitted output rather than maintained source |

**The browser's floor.** A page reaches wasm only through JS: compile and instantiate, imports,
and every DOM, worker and fetch call. That floor is a loader of a few hundred lines plus whatever
DOM glue the page needs. Everything else (checking, completions, formatting, the LSP's features)
is compiler logic, and it can be VL compiled to wasm. The end state is one VL LSP core compiled to wasm, with two thin JS hosts: Node inside
VS Code, and a Web Worker in the playground (Q7).

---

## 2. Options

### 2.1 (a) H-M2 as written: WASI preview 1 under a stock wasmtime

Emit WASI p1 imports (`fd_write`, `path_open`, `args_get`, `proc_exit`, …) in place of the
`imports::*` floor. Copy GC strings into linear memory at the boundary. Ship the program as a
`.wasm` that `wasmtime run` executes.

- **Deletes:** the host floor and the embedding (~4,400 lines). The CLI, cache and test runner
  either move into VL (they must, for `vl` itself to be a WASI module) or stay as a Rust
  launcher.
- **Keeps:** wasmtime, Cranelift and the Rust toolchain as dependencies we do not write. The
  release still ships a Rust binary; it is just not ours.
- **Costs:** WASI p1 has no `fork`/`exec`, so `std:process` (`__proc_spawn__`) has no WASI p1
  answer. There is no ambient filesystem: preopens make `vl` sandboxed, which changes the "NO
  SANDBOX" contract stated in `main.rs`. Every string at the boundary is copied. **[read]**
- **Needs from the compiler:** a WASI-shaped host floor in the emitter and std. No #11060 step.
- **Risk:** low. It does not meet "VL compiles its own machine code".

### 2.2 (b) A wasm-to-native AOT compiler in VL, plus a runtime in VL

`vlc-aot` reads a module VL emitted, validates it, and writes an executable for one target. The
runtime is VL code compiled the same way: a GC, a trap and unwinding path, and a syscall layer
under the host floor.

- **Deletes:** wasmtime and Cranelift, the embedding, and with H (§4.1) the whole Rust host. The
  release becomes `vl` built by `vl`.
- **Input:** a closed, specified language. It is the 101-opcode subset plus what the user-program
  census adds, which is far smaller than full wasm. The front end exists in part:
  `compiler/wasm_read.vl` (333 lines) decodes instructions, and `opt_scan.vl` and
  `opt_multivalue.vl` already walk function bodies for `-O` **[read]**.
- **The oracle is free.** wasmtime runs the same bytes. Every `tests/cases` module, the distilled
  corpus and the seed's self-compile are differential tests with no new expectations to write.
- **The validator stays the safety proof.** memory-gc-design.md rejects a VL-managed heap partly
  because it "discards the wasm validator as VL's memory-safety proof". (b) keeps the proof:
  the AOT accepts only validated wasm, and a miscompile is a bug in a small, separately testable
  program.
- **Precise GC is easy here.** wasm locals and struct fields are typed, so a stack map is the set
  of ref-typed locals and spill slots live at each call and allocation. No conservative scanning
  is needed, and no shadow stack.
- **Costs:** a decoder and validator, a code generator per ISA, an object writer per OS
  (ELF, Mach-O with an ad-hoc code signature, PE), a GC, and a syscall layer. §2.5 sizes it.
- **Risk:** code quality. A single-pass compiler produces code slower than Cranelift's (§2.5).
  The seed runs every `vl build`, so `vl` must not get slower. That is a staging question: the
  native path stays opt-in until it reaches a measured bar (Q2).
- **Needs from the compiler:** nothing beyond what it emits today.

### 2.3 (c) A second backend from VL's IR to x86-64 and aarch64

Lower `compiler/ir*.vl` directly to machine code, with its own object layout, GC and runtime.

- **Deletes:** the same as (b), and also the wasm step on native targets.
- **Gains over (b):** the IR knows more than the wasm does (whole-program types, `fnRep` classes,
  effects), so some optimizations are cheaper to express. There is no decode step.
- **Costs:** everything (b) builds, plus a target-independent object layout. Today a rep *is* a
  wasm type: WasmGC struct and array types are the layout spec, and nothing else in the tree
  states one. Lowering must also be written twice, once per target family, over an IR that is
  still changing under four lanes.
- **Risk: high now.** Every C1–C5 cause in the soundness review becomes a cause in two backends.
  Today's lowering has 901 distinct refusal templates and the IR builder imports 753 legacy names
  (`scripts/arch-ratchets.vl -- --tsv` **[ran]**). A second lowering written against that
  surface inherits each refusal or adds its own. And native code from the IR has no validator:
  `ir_verify` would become the only memory-safety proof, and it checks the IR, not the bytes.
- **Needs:** §3's list, all of it.

### 2.4 (d) What else there is

- **(d1) wasm to C, then a system C compiler** (as wasm2c and w2c2 do). It is cheap and portable,
  but trades Rust for a C toolchain at every user's site, and does not meet "VL compiles its own
  machine code". It fits only as a bootstrap or porting aid.
- **(d2) A VL-hosted wasm interpreter** (Wizard's in-place interpreter is the precedent). It is
  the smallest thing that deletes wasmtime and runs on any host VL already reaches, but it is
  10× or more slower than compiled code. It is worth having for fuel, for profiling, and as a
  bring-up tier for a new OS, not as the product's executor.
- **(d3) (b), built so that (c) is a later front end. This is the recommendation.** The
  machine layer (an SSA with virtual registers, a register allocator, encoders, object writers,
  the GC and the runtime) takes a small target-independent input. The first front end decodes
  wasm. A second one, from VL's IR, can be added after TOTAL, and then only if the measured gain
  justifies it. This is how wazero is organized: its `frontend/` lowers wasm to its own `ssa/`,
  and `backend/isa/{amd64,arm64}` consume that **[ran]**.

### 2.5 How others did it, and how big each piece is

Sizes are lines counted in shallow clones (§A) **[ran]**. Claims about each project are
**[cited]**.

| project | how it reached native code | lesson for VL |
|---|---|---|
| **Zig** | Its own x86-64 backend has been the default for Debug builds since 0.15.1 ([release notes](https://ziglang.org/download/0.15.1/release-notes.html), [ziggit](https://ziggit.dev/t/self-hosted-x86-backend-is-now-default-in-debug-mode/10447)). It has its own Mach-O linker, which has produced code-signed arm64 binaries since 0.8.0 ([notes](https://ziglang.org/download/0.8.0/release-notes.html)), and a wasm linker. The plan to drop LLVM is still open ([#16270](https://github.com/ziglang/zig/issues/16270)). It bootstraps from `zig1.wasm` through a small in-tree `wasm2c` and the system C compiler, which replaced ~80k lines of C++ ([goodbye-cpp](https://ziglang.org/news/goodbye-cpp/)) | The fast in-house backend came first, for debug builds. An optimizing dependency stayed for release builds until the in-house one caught up. Its bootstrap also shows that a wasm seed plus a tiny translator is a portable root |
| **Go** | Its own assembler and linker ([asm](https://go.dev/doc/asm)). The GC is concurrent mark-sweep, non-moving, written in Go ([gc guide](https://go.dev/doc/gc-guide)). On Linux it makes raw `SYSCALL`s ([sys_linux_amd64.s](https://github.com/golang/go/blob/master/src/runtime/sys_linux_amd64.s)). The runtime has called through libSystem on macOS since 1.11, because Darwin syscalls are not a stable ABI ([1.11](https://go.dev/doc/go1.11)). The linker writes the ad-hoc code signature itself ([codesign.go](https://go.googlesource.com/go/+/HEAD/src/cmd/internal/codesign/codesign.go)). Go 1.5 machine-translated the C toolchain to Go ([1.5](https://go.dev/doc/go1.5)) | It is the existence proof for a runtime with no libc on Linux. It also shows what N5 must do: link `libSystem` and sign |
| **OCaml** | `ocamlopt` has native backends per ISA: x86-64 and arm64 in 5.0, with others restored later ([5.0](https://ocaml.org/changelog/2022-12-16-ocaml-50)). The runtime and GC are C ([runtime/](https://sources.debian.org/data/main/o/ocaml/5.4.1-1~exp1/runtime)) | The counter-example: the runtime language outlived every backend. VL's runtime should be VL from the start |
| **Virgil** | Self-hosted. "Its entire compiler and runtime system is implemented in Virgil" and it talks directly to the kernel ([README](https://github.com/titzer/virgil)). The GC is a precise Cheney copying collector ([arXiv 2410.11094](https://arxiv.org/abs/2410.11094)). The tree at `9558743` has x86, x86-64, arm64 and riscv64 backends and per-OS `rt/` directories **[ran]** | The closest precedent for (b)'s runtime: GC, syscalls and stack maps are each under a thousand lines in the language itself |
| **Wizard** (in Virgil) | A wasm engine with three tiers: a portable interpreter, a fast x86-64 interpreter and a single-pass compiler. Its README marks the GC and exception-handling proposals as supported in all three ([README](https://github.com/titzer/wizard-engine); [in-place interpreter, OOPSLA 2022](https://arxiv.org/abs/2205.01183); [single-pass compiler](https://arxiv.org/abs/2305.13241)) | Proof that a WasmGC-capable compiler of about 15k lines can be written in a small self-hosted language |
| **Roc** | Had a "dev backend" from its mono IR straight to x86-64 and aarch64 object files, plus a surgical linker (96 ms against 3,219 ms) ([gen_dev](https://github.com/roc-lang/roc/blob/0.0.0-alpha2-rolling/crates/compiler/gen_dev/README.md), [Zulip](https://roc-lang.github.io/zulip-export/stream/395097-compiler-development/topic/Windows.20Surgical.20Linker.20Bug.html)). The 2025 rewrite in Zig drops the dev backends for an interpreter and emits LLVM bitcode ([plan](https://gist.github.com/rtfeldman/77fb430ee57b42f5f2ca973a3992532f)) | A warning for (c): an IR-direct second backend, maintained beside a primary one while the IR changed, was abandoned |
| **wasm2c / w2c2** | Translate wasm to C. RLBox in Firefox ships wasm2c output ([Mozilla](https://hacks.mozilla.org/2021/12/webassembly-and-back-again-fine-grained-sandboxing-in-firefox-95/)). wasm2c's proposal table has no GC row ([wabt](https://github.com/WebAssembly/wabt)); w2c2 covers Wasm 2.0 plus threads and SIMD ([w2c2](https://github.com/turbolent/w2c2)) | (d1). Neither handles WasmGC, so VL could not use either as is |
| **WAMR** | Its AOT compiler `wamrc` is built on LLVM ([wamrc](https://github.com/bytecodealliance/wasm-micro-runtime/blob/main/wamr-compiler/README.md)). It has supported GC in the interpreter, AOT and JIT since 2.0.0 ([2.0.0](https://github.com/bytecodealliance/wasm-micro-runtime/releases/tag/WAMR-2.0.0)) | WasmGC AOT is done in production, but on LLVM. That is a dependency swap, not an exit |
| **Wasmer singlepass** | A linear-time compiler for adversarial input that compiles 140–160× faster than Cranelift and produces slower code ([docs.rs](https://docs.rs/wasmer-compiler-singlepass), [2.2](https://wasmer.io/posts/wasmer-2_2)). No GC support was found | Single-pass is the right first tier for N1 and N2 |
| **wazero** | A pure-Go runtime with no dependencies beyond the Go standard library: an interpreter everywhere, and an optimizing AOT compiler for amd64 and arm64 ([wazero](https://github.com/wazero/wazero), [how it works](https://wazero.io/docs/how_the_optimizing_compiler_works/)). It claims Core 1.0 and 2.0, not GC | The layout to copy for (d3): a wasm frontend into its own SSA, with ISA backends under it |
| **Winch / Liftoff** | Baseline compilers. Winch emits a fixed instruction sequence per opcode and is slower than Cranelift ([wasmtime docs](https://docs.wasmtime.dev/examples-fast-compilation.html)). Liftoff's code "can be significantly slower" than TurboFan's ([v8.dev](https://v8.dev/blog/liftoff)). [TPDE](https://arxiv.org/abs/2505.22610) measures code 1.14× faster than Winch's at near-Winch compile speed | Q2's bar is real. A baseline tier alone will lose to Cranelift on the self-compile |
| **QBE** | About 70% of the performance of industrial optimizing compilers in 10% of the code, in less than 8k lines of C, for amd64, arm64 and riscv64 ([QBE](https://c9x.me/compile/), [llvm.txt](https://sources.debian.org/src/qbe/1.2-3/doc/llvm.txt)) | The size of a respectable N7 |

Two facts for N5. arm64 macOS refuses any binary without at least an ad-hoc signature
([Go issue 42684](https://golang.org/issue/42684)), and Go's and Zig's linkers write that signature
themselves. Wasmtime added the copying collector in 45.0.0
([release](https://newreleases.io/project/github/bytecodealliance/wasmtime/release/v45.0.0)), and
it is the algorithm N2 starts with.


| comparator | language | what | lines |
|---|---|---|--:|
| Wizard `engine/compiler` + `engine/x86-64` (`1fd1e3e`) | Virgil | single-pass wasm compiler (4,847 generic + 1,648 x86-64 + 1,925 macro-assembler) and a fast x86-64 interpreter (4,394) | 14,587 |
| Wizard `CodeValidator.v3` + `BinParser.v3` + `WasmParser.v3` | Virgil | decoder and validator | 3,637 |
| Wasmer `lib/compiler-singlepass` (`29e67da`) | Rust | single-pass, x86-64, arm64 and riscv64 | 43,885 |
| wazero `internal/engine/wazevo` (`f534ce2`) | Go | optimizing: frontend 5,943, `ssa` 5,678, backend 26,036 (amd64 11,805, arm64 11,727, regalloc 1,532) | 44,799 |
| Virgil `aeneas/src/mach` + `x86-64` + `arm64` (`9558743`) | Virgil | machine layer and two ISA backends | 15,250 |
| Virgil `lib/asm/x86-64`, `lib/asm/arm64` | Virgil | instruction encoders | 6,018; 1,004 |
| Virgil `aeneas/src/exe/ELF.v3`, `MachO.v3` | Virgil | executable writers | 307; 191 |
| Virgil `rt/gc` | Virgil | semispace GC with stack-map root scanning | 826 |
| Virgil `rt/x86-64-linux`, `rt/arm64-linux`, `rt/x86-64-darwin` | Virgil | per-OS runtime over raw syscalls | 852; 613; 305 |

What the table says about (b) in VL **[est.]**:

| piece | VL lines | basis |
|---|--:|---|
| decode and validate the emitted subset | 2–3k | Wizard 3.6k for full wasm; `wasm_read.vl` exists |
| machine layer: SSA, simple linear-scan register allocator, frame and stack maps | 6–10k | Virgil `mach` 9.9k; wazero `ssa` + regalloc 7.2k |
| x86-64 encoder and lowering | 5–8k | Virgil asm 6.0k + backend 3.0k; Wizard 3.6k |
| aarch64 encoder and lowering | 4–6k | Virgil 1.0k + 2.4k; wazero 11.7k (optimizing) |
| ELF, Mach-O (with ad-hoc signature), PE writers | 1.5–2.5k | Virgil 0.5k for the first two |
| GC (semispace, precise) and object model | 1–2k | Virgil 0.8k + `MachRtGcTables` 0.2k |
| traps, unwinding, frame table, stack limit | 1–2k | |
| syscall layer per OS, under the host floor | 0.5–1k each | Virgil `rt/*` 0.3–0.9k |
| SIMD, atomics | 2–4k | 198 SIMD and 67 atomic opcodes in the corpus (§1.3) |
| **to replace wasmtime on five targets, baseline quality** | **~35–55k** | |
| optimizing tier (inlining is already in VL's IR; this is global regalloc and instruction selection) | +10–20k | wazero's backend minus the ISA encoders |

### 2.6 Over a long horizon, does (b) still beat (c)?

The owner asked this, and the honest answer is: **not on code quality. (c) has the higher ceiling.**
(b) wins on how soon wasmtime and Rust can go and on how little it depends on unfinished compiler
work. Over decades, the deciding question is how much of (b) survives into (c).

**What an IR backend sees that the wasm hides.** Each item is a cost that wasm charges for every
program, and that a backend reading the wasm cannot fully take back. Counts are from the seed
(§1.3) **[ran]**.

| what wasm forces | in the seed | what (c) could do instead |
|---|--:|---|
| a `ref.cast` wherever VL's types are finer than wasm's | 25,090 | omit it: the checker already proved the type |
| a bounds check on every `array.get`/`array.set` | 54,773 | keep only what `ir_bce.vl` cannot prove away. (b) can redo BCE, but with less information |
| a signature check on every `call_indirect`, the only way function values are called (§1.3) | 77 sites, and every closure call in 1,957 corpus modules | a direct call through a typed code pointer; `fnRep` `Direct` and `Tag` classes need no table at all |
| no array inside a struct, so a list is a header object plus a backing array | 80% of the self-compile's 241.6M allocations are list headers and backings (perf-review-2026-12 §6) | one object with an inline or a pointer-swapped backing; a layout the GC agrees to |
| no interior pointers, no unboxed unions, no `i31` choice of our own | – | the union-unboxing and flat-record designs without wasm's limits |
| structured control flow and one value stack | – | irrelevant for VL's own code; no cost after register allocation |
| suspension only through a host (JSPI or stack switching) | – | the I/O concurrency design's suspension directly on our own stacks |

Some of these, like casts, signature checks and bounds checks, a wasm-to-native compiler can
partly recover by analysis, as V8 and Cranelift already do. The layout ones (list headers,
unions, interior pointers) are decided at emit time, and only an IR backend can choose otherwise.

**What (b) carries into (c).** (d3) builds (b) so that the answer is "most of it":

| piece of (b) | carries into (c)? |
|---|---|
| machine layer: SSA with virtual registers, register allocator, frame layout | **yes**, unchanged. (c) is a second producer of the same input |
| x86-64 and aarch64 encoders, ELF, Mach-O and PE writers, code signing | **yes**, unchanged |
| syscall layer, host floor, trap and unwind path, frame and source tables | **yes**, unchanged |
| GC: collector, stack maps, safepoints | **the collector and stack maps, yes. The object model changes** if (c) adopts its own layouts, and every layout change is a GC scanning change |
| the differential harness against wasmtime | **yes**, and it becomes a harness between two front ends of the same backend |
| wasm decoder and validator, wasm-op lowering | **no.** It stays as the fallback and oracle path: about 2–3k decode lines and the per-op lowering |

By the §2.5 sizes, roughly three quarters of (b) is the shared machine layer and runtime **[est.]**.
The rest is the price of starting before TOTAL. The other path is to wait for TOTAL and go
straight to (c). That skips the decoder but delays any removal of wasmtime or Rust until #11060
is finished, and it starts the backend against an IR that is still changing.

**Performance, measured.** V8 runs the same VL module about 2× faster than wasmtime 49
(perf-review-2026-12 §5; `struct.new` 5.8 against 14.8 ns, an allocation-free loop 11.5 against
20.8 ns) **[read]**. A single-pass backend produces slower code than Cranelift does (§2.5). So
(b) at baseline quality is slower than today's `vl`, and parity takes N7's optimizing tier.
(c)'s advantages above are what could put VL past V8 rather than level with wasmtime.

### 2.7 Existing tooling, or write it ourselves?

The owner asked this too. An existing backend replaces the **machine layer, the ISA encoders and
the optimizing tier**, roughly 20–35k of §2.5's estimate. It does not replace the GC runtime, the
syscall layer, the front end that lowers wasm or IR into it, or (for most of them) the linker.
Sizes marked **[ran]** are from shallow clones at the commits given. The rest are **[cited]**.

| backend | language, size | how VL would drive it | precise moving GC | guaranteed tail calls | targets, output | licence | code quality |
|---|---|---|---|---|---|---|---|
| **LLVM** | C++; millions of lines (unsourced) | text `.ll` through an installed `llc`/`clang`, or the C API (`llvm-c`) from a host that links it | yes: `gc.statepoint` and stack maps ([Statepoints](https://llvm.org/docs/Statepoints.html)) | yes: `musttail` with `tailcc` ([test](https://llvm.googlesource.com/llvm-project/+/refs/heads/main/llvm/test/Verifier/tailcc-musttail.ll)) | everything we ship; object files, then a linker | Apache-2.0 with LLVM exception | the reference point |
| **Cranelift** | Rust; `codegen/src` 127.6k `.rs` + 66.7k ISLE, with x64 21.4k and aarch64 46.1k of that (`b6f9d53`) **[ran]** | a Rust crate with no C API, so a Rust host stays | user stack maps; a maintainer says it now reloads values after a safepoint, so moving GC works, though the docs lag ([source](https://raw.githubusercontent.com/bytecodealliance/wasmtime/main/cranelift/codegen/src/ir/user_stack_maps.rs), [Zulip](https://bytecodealliance.github.io/zulip-archive/stream/217117-cranelift/topic/Support.20for.20moving.20GCs.20via.20user.20stack.20maps.html)) | yes: `return_call` under the `tail` convention | x86-64, aarch64, s390x, riscv64 ([README](https://github.com/bytecodealliance/wasmtime/blob/main/cranelift/README.md)); objects via `cranelift-object` | Apache-2.0 with LLVM exception | about 14% slower than an LLVM-based compiler, about 10× faster to compile (README) |
| **QBE** | C; under 8k lines ([llvm.txt](https://sources.debian.org/src/qbe/1.2-3/doc/llvm.txt)) | text IL in, assembly out, as a separate process. Then a system assembler and linker | no | not found | amd64 (SysV, Apple, Windows), arm64 (incl. Apple), rv64 ([1.3](https://c9x.me/compile/release/qbe-1.3.html)) | MIT | "70% of the performance … in 10% of the code"; about 63% on CoreMark ([LWN](https://lwn.net/Articles/1080519)) |
| **MIR** | C; 41.4k lines at the top level, all ISAs and the interpreter included (`b1360f3`) **[ran]** | C API from a host that links it, or textual MIR | not mentioned ([MIR.md](https://raw.githubusercontent.com/vnmakarov/mir/master/MIR.md)) | **no general tail call**: `JCALL` takes no arguments | x86-64 and aarch64 on Linux and macOS, ppc64le, s390x, riscv64; JIT in memory, or C | MIT | 91% of GCC `-O2` on 15 small benchmarks ([README](https://github.com/vnmakarov/mir)) |
| **libgccjit** | part of GCC | C API from a host that links it | no | yes: `require_tail_call` ([test](https://gnu.googlesource.com/gcc/+/12a4785c9120beeef42f1bded52cc2674e206f57/gcc/testsuite/jit.dg/test-factorial-must-tail-call.c)) | GCC's targets; can write an executable ([docs](https://gnu.googlesource.com/gcc/+/feeb0d68f1c7085199c3734e6517a3a4b58309ef/gcc/jit/docs/topics/compilation.rst)) | GPL-3.0+, which constrains shipping it linked into `vl` | GCC's |
| **TPDE** | C++; its LLVM-IR backend is under 8k lines | LLVM IR, so LLVM's IR library comes too | not mentioned | not found | x86-64 and aarch64, ELF only ([repo](https://github.com/tpde2/tpde)) | Apache-2.0 with LLVM exception | close to LLVM `-O0`, 8–24× faster to compile ([arXiv](https://arxiv.org/abs/2505.22610)) |

**Two hard requirements thin the list.** VL emits a tail call at 12,655 sites in the seed, and
its collector should be allowed to move objects. Only **LLVM** and **Cranelift** guarantee both.
QBE, MIR and libgccjit would force a shadow stack, which memory-gc-design.md names as the cost
that rules out a self-managed heap. MIR and possibly QBE would also lose the tail calls.

**What each gives up of the goal.** None of them is "VL writes its own machine code", and none
removes a non-VL toolchain:
- **LLVM** is a much larger C++ dependency than wasmtime, shipped or required at the user's site.
- **Cranelift** is the code generator inside wasmtime. Using it directly keeps Rust and saves
  only wasmtime's runtime half, which (b) would rewrite in VL anyway.
- **QBE** is small and MIT-licensed, and could be vendored. It needs an assembler and a linker,
  and fails both hard requirements.
- **MIR** and **libgccjit** need a C host linked into `vl`, and libgccjit brings GPL.

VL also has no foreign-function interface to call a C or Rust library from VL code. Every
library route therefore keeps a host in that library's language, which is the Rust we want gone.
The text-IR routes (`.ll`, QBE IL) avoid that, but need the tool installed at the user's site.

**A middle path, not a recommendation.** This is Zig's: our own backend for fast debug builds,
with LLVM optional for release builds, until the in-house backend is good enough
([0.15.1](https://ziglang.org/download/0.15.1/release-notes.html), [#16270](https://github.com/ziglang/zig/issues/16270)).
For VL that would be N1–N6 as planned, plus `vl build --release` writing `.ll` for a user who
has `clang`, in place of N7. It saves N7's 10–20k lines and keeps LLVM entirely optional. It
costs a second lowering to maintain (`.ll` beside our own machine input) and an oracle that
users can see. It needs no decision now.


---

## 3. What each option needs from the #11060 architecture work

State of #11060 at this commit **[ran, `gh api`]**: done are P1–P5, W1, R1, L2 S3.4d/e, I1, K1, K2,
UNION, V1 and the generator. Open are R2, R3, R4, L2 S4, L2 S5, I2, I3 and B1.

| step | (a) WASI | (b) wasm AOT | (c) IR backend |
|---|---|---|---|
| W1 whole-program IR (done) | – | – | needed: the backend lowers all functions after all are built |
| FNREP R2–R4 | – | – | **needed.** Without one `fnRep(class)`, a native lowering must rebuild today's storage arms, which P1 froze for deletion |
| INST I2, I3 | – | – | **needed.** A lowering must read `tyAt(node, inst)` from one reader, not three producers |
| L2 S4, S5 | – | – | needed through I3 |
| STACK K1, K2 (done) | – | – | K1's strict ANF is the form a register allocator wants. The native lowering runs *before* K2's stackify, which is wasm-only |
| UNION (done) | – | – | needed: a union's layout must be decided once |
| BUILT B1 (+ V1, done) | – | – | **needed.** `repOf(builtTy)` must be the only rep producer, because the native object layout is derived from it |
| TOTAL §4.5 (ratchets) | – | – | **needed at zero, or near it**: no legacy classifier imports in the builder, and a `_`-less lowering `match` over op × rep. Otherwise every refusal template has a twin |
| *not in the review:* a target-independent layout (rep → field offsets, header, GC map) | – | – | **needed**, and unplanned. Shared between the targets is the layout *query*: a semantic field or slot id, and the constraints on it (aliasing, mutability, an external byte layout). Each target gives its own answer: a heap type and field index for WasmGC; size, alignment, byte offset, pointer map and barrier for native |

**What #11060 must leave for (c).** (c) is not part of #11060, but #11060's end state decides
what information is left for (c) to read. The architecture's target boundary
([README §3](../architecture/README.md#3-core-data-structures)) keeps three facts in the IR beside
every rep: each node's type at its instance, each value call's obligation and plan
([`call-plan`](../architecture/proposals/call-plan.md)), and each delivery's verdict
([`assign`](../architecture/proposals/assign.md)). A WasmGC heap index, `v128` and stack
scheduling are not part of any key that identifies a fact about the program. Lowering does not
read the AST to choose a callee, layout or conversion. A useful check of that boundary: if the AST
were discarded once the IR, its plans and the diagnostic spans exist, would the encoder emit the
same module? Every lookup that would then fail marks an unfinished boundary. That is enough for N8
to start from the IR without rebuilding facts from emitted wasm. Splitting the IR into a logical
form and a physical form verified separately is N8's own first step, not #11060's: no consumer
needs that split before N8, so doing it earlier only adds work.

**(b) needs none of them.** Its input is the wasm the compiler emits, and every step only changes
which valid wasm that is. Two steps change what (b) sees and should be in its differential set
when they land: R2 (more `call_indirect` and closure allocations where tags become closures) and the
UNION layouts. Neither changes what (b) must support, because both emit opcodes the census
already lists. (b) is the only option whose schedule is independent of the review.

**(a) needs none either**, but it touches the emitter's host floor and `std:fs`, `std:process`
and `std:env`. That collides with STD-1.

---

## 4. Recommendation and staged plan

**Build (b), shaped as (d3).** The machine layer takes a small typed SSA. Its first front end is
wasm, and the IR front end is deferred until TOTAL holds and a measurement says it pays. In
parallel, and independent of the backend, move the Rust host's tool logic into VL (track H
below), because that Rust dies under every option. Finish (a) only if a Rust-free `vl` slips
past the point where shipping a WASI build would help users (Q4).

### 4.0 Intermediate steps worth doing now

The owner called the goal ultra long range and welcomed intermediate steps. These two pay off
under every long-range answer, including "use an existing backend" (§2.7), and neither waits on
#11060.

**I-1. Move the Rust host's tool logic into VL (stage H).** A closer read of the ~8,600 lines in
§1.1 that are not tied to wasmtime splits them three ways **[ran, by the role split and `grep`]**:

| part | Rust lines | needs | portable now? |
|---|--:|---|---|
| help, usage, version, command suggestions; source maps, `vl-src` rows, `addr2line`, the trap-line mapping; the wasm-rewriting fault injection | ~3,000 | only the existing floor (`fs_read`, `fs_write`, `args`, `env`) | **yes**. The help and flag logic partly lives in `compiler/cli.vl` (5,109 lines) already |
| the `vl test` runner and check pool, std and seed resolution, the rest of the CLI, the `-O` pipe, the opt and check caches | ~4,000 | host calls the floor lacks: `remove`, `rename`, `mkdir -p`, `canonicalize`, a clock, a SIGINT hook, and running work in parallel (the Rust uses 21 thread or `rayon` sites; VL has no threads, by [concurrency-design.md](concurrency-design.md)). Parallelism becomes processes: a non-blocking `__proc_spawn__` and a wait | **after about eight new floor rows**, each a small `FS_FLOOR` row, a Rust handler and a `std:fs` or `std:process` export (std review applies) |
| fuel and profiler knobs, the `.cwasm` caches | ~1,500 | the runtime itself | **no.** These belong to whichever runtime runs the program, so they are rewritten at N3, not ported |

- **Size:** about 7,000 Rust lines out, about 7–9k VL lines in, in 8–12 PRs, each a rung graded
  identical against the Rust it replaces, as the `-O` port was ([optimizer-in-vl.md](optimizer-in-vl.md)) **[est.]**.
- **Depends on:** one structural decision first. The seed imports nothing today, and the LSP and
  playground load it in a browser. If the driver's I/O moves into VL, either the seed gains floor
  imports (and the browser hosts stub them), or the build produces two artifacts from one source:
  an import-free compiler for editors and a driver that imports the floor for `vl`. The second
  keeps the seed's property and is the recommendation (Q9).
- **Helps every option:** (a) must have it, because a WASI `vl` contains its own tool logic. (b)
  and (c) must have it to delete Rust. An external backend (§2.7) also needs it unless Rust stays.
  It also shrinks `main.rs` regardless of whether any backend is ever built.
- **Collisions:** it touches `scripts/vl-host/src/main.rs`, `compiler/cli*.vl`, `std/fs.vl` and
  `std/process.vl`. STD-1 owns `std/*.vl`, so the floor rows wait for STD-1 or go through it.

**I-2. N0, the input census.** It is cheap. This document's census took three commands and about
ten minutes of CPU over the corpus. As `native/census.vl` over `compiler/wasm_read.vl`, it is one PR
of 300–500 lines. It gives every option a measured contract of what VL emits, and an emitter
change that adds an opcode becomes visible in review. It is worth doing even if no backend
follows.

### 4.1 Stages

Each stage ships something a user or a gate can run, and deletes something where it can.
"Graded" means against wasmtime on the same module: identical stdout, exit code and trap reason.

| stage | ships | deletes | size [est.] | gate |
|---|---|---|--:|---|
| **N0** input census | `native/census.vl`: opcode, type-feature and import census of a `.wasm`, over the seed and every `tests/cases` module; a baseline of the *input language*; a test that reds when the emitter adds an opcode the AOT's table does not list | – (it is the contract) | 0.3–0.5k | its own baseline; runs in seconds |
| **N1** first native executable | `vl build --target=x86_64-linux`: decode, validate, single-pass lowering of scalars, control flow, `call`, `return_call`, globals and linear memory; ELF writer; `write`/`exit`/`mmap` syscalls; the print family | – | 8–12k | graded on the integer and control subset of `tests/cases`; unsupported input is a loud `cannot yet target` naming the opcode, counted by N0 |
| **N2** GC and traps; the seed runs native | WasmGC structs and arrays, `ref.*`, casts, `call_indirect` over a `funcref` table; precise semispace GC with stack maps; explicit trap checks with `vl-src` lines; stack-limit checks. **`vlc-aot build/vl-compiler.wasm` → a native compiler for linux-x64** | the null-collector and `.cwasm` paths for the compile on linux-x64, behind a flag | 5–8k | the self-compile's output is byte-identical to the wasmtime-run seed's; the full `tests/cases` graded |
| **H** (parallel, any time) tool logic into VL | §4.0 I-1: the CLI, the test runner, the caches, source maps and `addr2line` as VL, ported rung by rung beside the Rust and graded identical, as `-O` was | ~7,000 Rust lines (the other ~1,500 go at N3) | 7–9k VL | the existing CLI and test suites, identical |
| **N3** `vl` on linux-x64 without wasmtime | the host floor (`fs`, `args`, `env`, `proc` via `fork`/`execve`/`pipe`) as VL over raw syscalls; `vl run` = compile, AOT and exec. An instrumented mode counts executed wasm ops for the fuel gates (Q3) | on linux-x64: the embedding (~2,600) and floor ABI (~1,800). wasmtime remains for the other targets and as the oracle | 3–5k | everything in `scripts/gate.sh` on a native-built `vl`; fuel gates rebaselined once (Q3) |
| **N4** linux-aarch64 | arm64 encoder and lowering | the zigbuild cross step for that target | 4–6k | as N3, on an arm64 runner |
| **N5** macOS (x64, arm64) | Mach-O with an ad-hoc code signature; system calls through `libSystem`, because Darwin syscalls are not a stable ABI | Rust on macOS | 2–3k | as N3 |
| **N6** Windows x64 | PE/COFF; `kernel32` imports; the Windows half of the floor | Rust and wasmtime from the release; `Cargo.toml`, `build.rs`, the cargo steps in CI | 2–3k | as N3; release workflow builds `vl` with `vl` |
| **N7** performance and the rest | linear-scan register allocation across blocks, SIMD, atomics, sampling profiler | – | 10–20k | `vl` self-compile wall time within Q2's bar of today's wasmtime build |
| **N8** (optional) IR front end | VL IR → the machine layer, skipping wasm on native targets | the decode step for native builds | 5–10k | only after TOTAL's ratchets are near zero and a measurement shows the gain |

**Order.** N0 → N1 → N2 → N3 on linux-x64, which is where CI runs. H runs beside them from day
one. N4–N6 widen the platform set. N7 can start at N2, because the seed is the benchmark. The
Rust host disappears at N6 + H. wasmtime then stays only as a test oracle in CI, a development
dependency like binaryen is now, unless Q5 rules otherwise.

**JS track** (independent of N): (J-a) `vl build --js` emits the loader (#11295), so loaders
become generated output; (J-b) the LSP server's feature logic moves into one VL core compiled
to wasm, hosted by a thin JS interface in Node (VS Code) and in a Web Worker (the playground), as
the owner prefers (Q7); (J-c) `extension.ts` and the server's TS shrink to that interface. After
J-b, the JS a user receives is the loader, the LSP and playground interfaces, the playground's DOM
glue and `engine_shim.mjs`.

### 4.2 The first step that can start now

**N0, `native/census.vl`.** It is a new top-level directory, so it touches no file of FNREP, INST,
L2 or B1 (`compiler/check_*`, `emit_*`, `ir_*`), DENO-1 (`deno.json`, `scripts/*.ts`, `tests/`)
or STD-1 (`std/*.vl`). It imports `compiler/wasm_read.vl` read-only. It needs no seed change, so
it carries no seed-size, fuel or identity proof. It answers the question this document could
only half-measure: exactly which opcodes, types and imports the AOT must accept, per corpus
module. Its baseline becomes N1's acceptance list. About one PR, 300–500 lines.

The second PR is N1's skeleton: an ELF that prints an `i32` from a module with one exported
function, graded against wasmtime in one `tests/vl_*` file.

### 4.3 Risks

| risk | where | mitigation |
|---|---|---|
| a native `vl` is slower than wasmtime's Cranelift code | N2–N3 | native stays opt-in until Q2's bar is met; N7 owns the gap; the seed self-compile is the benchmark from N2 |
| a miscompile looks like a compiler bug | every stage | every graded run diffs against wasmtime on the same bytes; a disagreement is filed against `vlc-aot`, never against the emitter, until the emitter's module is shown invalid |
| the fuel gates lose their instrument | N3 | Q3 decides between keeping wasmtime in CI and an instrumented native mode; one ledger line rebaselines |
| macOS signing and notarization | N5 | an ad-hoc signature runs locally; notarization is a release-process question (Q6) |
| GC pauses on large compiles | N2 | semispace first (the same algorithm as today's default copying collector); generational later only if measured |
| scope creep into a general wasm runtime | all | the input is VL's emitted subset, ratcheted by N0; a module VL does not emit is out of scope |

---

## 5. Open questions for the owner

None is ruled. Each has a recommendation. The owner commented on the first draft (2026-12-03,
relayed by the coordinator). Those comments are recorded below as statements, not rulings.

| # | question | options | recommendation |
|---|---|---|---|
| Q1 | Which option is the long-term plan? | (a) WASI under stock wasmtime; (b) wasm AOT in VL; (c) IR backend; (d3) (b) shaped to accept (c) later; an external backend (§2.7) | **(d3)**, and no need to decide now. §2.6 answers whether (b) holds up against (c) over a long horizon; §2.7 compares writing our own with using existing tooling |
| Q2 | What performance bar must native code meet before it becomes the default `vl`? | a fixed ratio; a judgement at the time | **opt-in at any speed. As a guide, not a cutoff: default once its self-compile wall time is at most 1.25 × wasmtime's on the same machine, that is, up to 25% slower** |
| Q3 | What measures fuel once wasmtime is gone? | keep wasmtime in CI as the fuel instrument; a counting mode in `vlc-aot` (one count per executed wasm op), rebaselined once; switch the gates to wall time | **wasmtime in CI until N6, then the counting mode**, rebaselined with one ledger line. Wall time is too noisy to gate (CLAUDE.md, "Grade cost by fuel, not time") |
| Q4 | Is H-M2 (WASI) still worth building? | finish it as a waypoint; park it | **Park it.** It stays useful only as a sandboxed `.wasm` CLI for users before N6, or for an architecture the native backend does not cover |
| Q5 | Does wasmtime stay after N6? | as a user-facing `--engine=wasmtime`; in CI only; not at all | **In CI only**, as the differential oracle and (until the counting mode) the fuel instrument |
| Q6 | Which targets are "the architectures we care about"? | today's five release triples; add riscv64 or wasm32-wasi later | **the five release triples** (`scripts/build-binary.sh`). Others on request |
| Q7 | Where does the LSP server run? | VL compiled to wasm and run in Node behind a thin JS interface; a native `vl lsp`; keep TS | **VL compiled to wasm, in Node** where the editor supplies Node, as the owner prefers. The data agrees (below). Native `vl lsp` only if a measurement shows a large gain |
| Q8 | Does native code keep the "no sandbox" contract (`main.rs`, host floor)? | full user privileges, as today; a capability layer at the syscall boundary | **As today.** A capability model is a language design question; the syscall layer is where it would land |
| Q9 | How does tool logic in VL (§4.0 I-1) reach the host without giving the seed imports? | the seed imports the floor, and the browser hosts stub it; two artifacts from one source: an import-free compiler and a driver that imports the floor | **Two artifacts.** The editors and the playground keep loading an import-free compiler |
| Q10 | How is a native-only (class C, §6.1) API gated so the browser build refuses it? | a `std:native` module a wasm-target build refuses, like Rust's `cfg`; a per-module target annotation; a runtime capability check | **none yet.** §6.1 states the question |

**The owner's statements, 2026-12-03.**
- **Q1:** "This is ultra long range. I don't think we need to decide now. If we want to do
  something intermediate, I'm fine with that." The owner asked two questions: over a very long
  horizon, does (b) make sense compared with (c) (answered in §2.6), and should we use existing
  tooling or write everything ourselves (answered in §2.7). The intermediate steps are §4.0.
- **Q2:** "1.25×" read as ambiguous. It is now defined above. The owner does not want a strict
  cutoff.
- **Q4 and Q5:** "What's the point of keeping it around if we don't need it? I guess it might
  give us broader targeting for architectures we don't support?" The remaining reasons to keep
  wasmtime are therefore two: broader targeting (any architecture wasmtime supports and the
  native backend does not), and its role in CI as the oracle for the native backend.
- **Q7:** where the host hands us Node (VS Code), the owner prefers the LSP as VL compiled to wasm
  and run in Node behind a tiny JS interface. No native implementation ships unless it gives a
  significant performance gain. The owner believes Node runs it faster than wasmtime.

**What the tree says about Q7.** The owner's belief holds for steady-state code. No
measurement in the tree covers an LSP request or a self-compile on Node.
- The same module runs about **2× faster on V8 than on wasmtime 49**: `struct.new` 5.8 against
  14.8 ns, an allocation-free loop 11.5 against 20.8 ns, `toString(i32)` 31.7 against 65 ns
  (perf-review-2026-12 §5). That review traces the gap to Cranelift's code and wasmtime's
  allocation sequence, not to the host's configuration **[read]**.
- On a WasmGC `f64` array kernel V8 is 2.95× faster. On the same kernel over linear memory,
  wasmtime is 1.13× faster (perf-landscape.md) **[read]**.
- A decode benchmark takes 1.7× as long on wasmtime as on V8 (perf/decode-bench-gap-2026-09.md)
  **[read]**.
- Unmeasured: the cost of V8 compiling the 6 MB seed at server start. A long-lived language
  server pays it once. The `ci-engine` corpus timings (js-engine-executor-design.md §3) have no
  wasmtime column, so they say nothing about speed.
- The LSP already loads the seed in Node (`lsp/src/wasmCheckerNode.ts`). The owner's shape is
  today's architecture with the TS feature logic moved into VL.
- A native `vl lsp` from (b) at baseline quality would be slower than Cranelift's code, which is
  itself slower than V8's. So a native server is not expected to beat V8 before N7, if ever.

## 6. What a native target can do that wasm cannot

The owner asked for this catalogue to plan (b) and a later (c) by functionality and performance.
The wasm target stays, because browsers run only wasm, so every row also asks what the browser
build does. Proposal phases are from the WebAssembly
[proposals README](https://github.com/WebAssembly/proposals) and
[finished-proposals.md](https://github.com/WebAssembly/proposals/blob/main/finished-proposals.md),
read on 2026-12-03 **[cited]**. "#n" refers to a WasmGC constraint in
[memory-gc-design.md §2](memory-gc-design.md#2-what-wasmgc-structurally-cannot-do).

What native needs:
- **(b)**: transparent to VL source. `vlc-aot` does it from the plain wasm VL emits today.
- **(b)+hint**: (b) plus a VL-private extension opcode or custom-section hint (§6.2).
- **(c)**: the layout or the proof is fixed when wasm is emitted, so only the IR-direct backend
  can choose differently.

Class (§6.1): **A** is a transparent optimization, **B** a capability with a wasm or browser
fallback, **C** native-only.

| # | item | kind | wasm today; proposal (phase) | browser fallback | native needs | value, with evidence | class |
|--:|---|---|---|---|---|---|:-:|
| 1 | SIMD over string and byte data in GC arrays | perf | `v128` addresses only linear memory (#1). **Multibyte Array Access**, which adds multi-byte access to `(array i8)`, is at Phase 2 | none for GC arrays | (b)+hint | `str-eq`'s ladder: 59 ns for a 64-char compare on a GC array unrolled 8×, 2.9 ns with `i8x16.eq` on linear memory, about 1.9 ns for `rustc -O` (perf-landscape §4.1) **[read]** | A |
| 2 | wider vectors (AVX2, AVX-512, NEON, SVE) and table-driven byte classification | perf | SIMD is fixed at 128 bits. **Flexible Vectors** is at Phase 1. Relaxed SIMD is finished (3.0), but VL keeps it off (§1.2) | 128-bit SIMD, over linear memory only | (b)+hint | unmeasured. The tree's remaining gap on `i32-accum` is "entirely SIMD width" (perf-landscape) **[read]** | A |
| 3 | word-at-a-time (SWAR) compare, hash and UTF-8 checks | perf | no reinterpretation of an array (#4). Multibyte Array Access (Phase 2) would add it for `(array i8)` | none for GC arrays | (b)+hint | the same ladder: an `i64.load` of 8 bytes a step takes 4.5 ns against 59 ns (perf-landscape §4.1) **[read]** | A |
| 4 | inline aggregates (a flat `Point[]`, inline hash entries) | perf | an array of structs holds references (#2). No proposal | none | (c) | 80% of the self-compile's 241.6M allocations are list headers and backings (perf-review-2026-12 §6) **[read]**. No Swiss table (memory-gc §2.1) | A |
| 5 | zero-copy slices and substrings | perf | no interior pointers (#3). No proposal | an offset-and-length view object: no copy, but one allocation | (c) | a slice copies today. Unmeasured | A (immutable data) |
| 6 | unboxed or tagged unions | perf | one type per field (#7). `i31ref` (GC, finished 3.0) holds 31-bit scalars only | `i31ref` | (c) | a `{tag, value}` box is one allocation per union value. Its share of allocations is unmeasured | A |
| 7 | layout control: field order, alignment, packing | perf | packed i8 and i16 fields only (#5). No proposal | none | (c) | unmeasured. Nothing in the tree depends on it today | A |
| 8 | proven bounds-check and cast elision | perf | the engine checks every `array.get`, `array.set` and `ref.cast`. No proposal | the engine's own elision (V8, Cranelift) | (b) for what analysis of the wasm recovers; (c) for what the checker proved | 25,090 `ref.cast` and 54,773 bounds checks in the seed (§2.6) **[ran]**. In D18342, 36 bounds checks and 66 `struct.get` in one SHA-256 block function hold about 5× **[read]** | A |
| 9 | arena allocation with bulk free | perf | no free and no collector hint (#9). **Memory control** (Phase 1) covers linear memory only | the null collector (wasmtime) or none | (b)+hint ("this instance's heap dies with it") | the null collector beats a tracing one on the self-compile by 2.59 s to 3.92 s (memory-gc §4.2) **[read]**, but it peaks at 2.4 GB on `game.vl` (§1.2). A region is both fast and bounded | A |
| 10 | identity hashing | perf | `ref.eq` but no address or stable hash (#6). No proposal | a side counter stamped into each object (A15) | (b)+hint (a header hash bit that survives a move) | one field per identity-keyed object. Unmeasured | A |
| 11 | zero-copy I/O and mmap | perf | no copy between a GC array and linear memory (#10), so the host fills arrays element by element. Memory control (Phase 1) maps into linear memory only | `ArrayBuffer` copies into linear memory in bulk | (b): the runtime owns the array layout, so `read` writes into the backing | D18341: a 26 MB `readFile` takes 4.59 s at about 175 ns a byte, against under 0.1 s to read and hash it with `sha256sum` **[read]** | A |
| 12 | crc32, AES, SHA, clmul, pext/pdep and 64×64→128 multiply | perf | none of these instructions. **Wide Arithmetic** (128-bit add and wide multiply) is at Phase 4 | the portable VL code | (b)+hint (a VL-private opcode that `std:hash` uses) | CRC32C over 64 MiB: 2.120 ns/B with a table, 0.151 ns/B with SSE4.2, so **14.0×**. The high word of a 64×64 multiply: 0.884 ns native, 3.753 ns from four 32×32 products, so **4.2×** (§A) **[ran]**. `std:hash`'s `sha256` runs at about 40 MB/s against `sha256sum`'s 800 MB/s (D18342) **[read]** | A |
| 13 | CPU-specific tuning and AOT startup | perf | V8 compiles at load. wasmtime precompiles for a baseline ISA (`.cwasm`) | none | (b) | unmeasured. V8's compile of the 6 MB seed is the open item in §5 | A |
| 14 | cheaper host calls and direct syscalls | perf | each import costs about 17 ns in wasmtime and 3–5 ns in V8 (memory-gc §1.3) **[read]** | none | (b): the host floor becomes VL | the per-call channels left measured small (9,790 calls, 0 ms) **[read]**. The value is in row 11 | A |
| 15 | threads over a shared GC heap | func | WasmGC references cannot cross threads. **Shared-Everything Threads** is at Phase 1. Threads over linear memory are at Phase 4 and ship in browsers behind COOP/COEP | Web Workers with message passing; a `Buffer` in shared linear memory (concurrency-design §1) | (b)+hint and a std API, plus a GC with safepoints that stops every thread | the parallelism concurrency-design wants and wasm does not have **[read]** | B for message passing; C for a shared mutable heap until the proposal ships |
| 16 | weak references and finalization | func | no proposal, active or finished (#8) | JS `WeakRef` and `FinalizationRegistry` via `externref`, one JS hop each | (b)+hint and a std API (the GC clears a weak table) | interning and memo tables can only grow (#8). Unmeasured | B |
| 17 | stack switching: coroutines and green threads | func | **Stack Switching** is at Phase 3. wasmtime has fibers for async host calls | **JS Promise Integration (JSPI)**, Phase 5 (standardized) | (b): our own stacks, ahead of the standard | concurrency-design's I/O step 4 **[read]** | B |
| 18 | deep recursion on large or growable stacks | func | the engine fixes the stack. wasmtime's `max_wasm_stack` is configurable; a browser's is not | none: a program that recurses past the browser's limit traps there | (b): a large `mmap`'d stack, or a growable one | D2182: about 950 nested blocks overflow the compiler at the default (§1.2) **[read]** | B |
| 19 | a C ABI: FFI to C libraries, VL embedded as a library | func | imports and exports only. Component Model is at Phase 1 | `extern` to JS, if the library exists for the web | (b)+hint: `extern` lowered to a C call, with pinned or copied GC values | no FFI today (§2.7) **[read]** | C |
| 20 | mmap'd files, signals, processes and sockets | func | a host import per service. WASI p1 has no `fork` or `exec` (§2.1) | `fetch` and WebSocket through JS; no processes or signals | (b): the syscall layer | `std:process` exists only through the Rust host (§2.1) **[read]** | A for read-only file mapping inside `readFile`; B for sockets; C for processes and signals |
| 21 | native debuggers and profilers (DWARF, `perf`) | func | wasmtime's `GuestProfiler` today. A browser debugs wasm in its devtools | devtools | (b): DWARF and our own frame table | tooling only. Unmeasured | A |
| 22 | a single static binary | func | a release is `vl` with wasmtime and the precompiled seed inside. A user program needs `vl run` or a JS loader | the loader of §1.4 | (b) | deployment. Unmeasured | A |

Proposals from the README with no row: FP16, Rounding Variants and Compilation Hints (Phase 2)
and Custom Page Sizes (Phase 3) are either available to wasm as well or not needed by VL. No
proposal covers casts, inline aggregates, interior pointers or address hashing.

### 6.1 One source program, two targets

Of the 22 rows, 16 are **A**: the same program with the same output, faster on native, so no VL
source chooses a target. Row 20's read-only file mapping is A too. Rows 16–18 are **B**, a
capability whose browser build falls back (to JS weak references, to JSPI, or to a trap at the
browser's stack limit), and so are row 15's message passing and row 20's sockets. Row 19 is
**C**, and so are a shared mutable heap (row 15, until Shared-Everything Threads ships) and
processes and signals (row 20).

A **B** item needs a std API whose contract both builds meet. A program that uses a **C** item
does not build for the browser, so the C API must be gated.

**Open question for the owner (Q10).** How is a C API gated? One shape is a `std:native` module
that a wasm-target build refuses to import, the way Rust's `cfg(target_…)` removes items.
Others are a per-module target annotation, or a runtime capability check that traps. This
document does not decide it.

### 6.2 How (b) gets the A rows from wasm input

(b) reads wasm, but nothing stops VL from emitting wasm that only `vlc-aot` reads.
- **VL-private extension opcodes** in a reserved prefix. Examples are a CRC32 step, a wide
  multiply, an SWAR load from `(array i8)` or a scan over 32-byte vectors. Only the native build
  emits them. The browser build lowers each to the portable sequence, so its wasm validates
  everywhere. Rows 1–3 can use ops shaped like Multibyte Array Access's on the native path now,
  and the browser path can switch to the standard ops if they ship.
- **Custom-section hints** that a browser ignores or `wasm-opt` strips. Examples are "this
  instance's heap dies with it" (row 9), "this type is identity-hashed" (row 10) and "this loop's
  bounds checks are proven" (row 8, where the checker supplies the proof and `vlc-aot` uses it).
  A wrong hint is a memory-safety bug, so a hint must name something `vlc-aot` can check, or it
  stays an optimization of checks `vlc-aot` can still prove itself.
- **Rows that need (c) instead**: 4, 5, 6 and 7, and the checker-proved part of 8. Each is a
  layout or a proof fixed when wasm is emitted. A hint cannot turn an array of references into an
  array of structs. These are §2.6's layout items, and they are where (c)'s higher ceiling comes
  from.

**What a wider or interior-pointer lowering must preserve.** These are the acceptance tests for
rows 1–3 and 5, whichever of (b)+hint and (c) builds them, graded against the WasmGC build:
- **Wide scans** (rows 1–3). The same lane semantics, masks, bounds and floating-point contract
  as the scalar loop. A wider access never adds a trap and never reads past the extent the
  program proved. An explicit `std:simd` shape keeps its lane count. Tested on tails, unaligned
  starts, empty ranges and the position of the first match.
- **Interior views** (row 5). A view is an owner, a checked offset and an extent, with stated
  mutability and aliasing. A derived base address keeps its owner live and is recomputed after a
  safepoint unless the collector tracks interior pointers. Growing a list's backing either moves
  the view with it or leaves it on the old backing, and the view's contract says which. `slice`
  keeps its copying semantics where a program can observe them. Tested on nested views, a
  mutation of the owner, growth of the backing, and a forced collection between two accesses. A
  copying slice is the negative control.

A native build must meet each obligation on its own, even where the wasm it reads validates.

### 6.3 Why a wasmtime fork does not help

A fork that adds the A rows to wasmtime moves away from the goal on three counts. It stays Rust,
and removing Rust is the point. It is a large, fast-moving codebase to rebase. wasmtime 49 is
the current pin, and the copying collector arrived only in 45.0.0 (§2.5). And everything it adds
is non-standard wasm that browsers reject, so the browser artifact still needs the lowering that
§6.2 gives `vlc-aot`. Writing the extension once in our own AOT does the same job without the
fork. A fork is worth a few days only as a throwaway prototype, to measure a row's value (say,
row 1 or 12 on the self-compile) before `vlc-aot` exists.

## A. Commands

Run from the checkout root at `d3b50926`. `$S` is a scratch directory.

    # 1.1 Rust inventory
    git ls-files scripts/vl-host | xargs wc -l
    git ls-files '*.rs' | grep -v '^scripts/vl-host' | xargs wc -l
    # main.rs by role: each `^(pub )?fn` span, to the next one, assigned by the first matching
    # name regex, in this order (abridged):
    #   fault|corrupt|wrong_ref → fault injection;  trap|src|source|addr2line|invalid → traps;
    #   profile|fuel|census|shadow|report_* → profiling;  floor|wasi_errno|u8_list|extern → imports;
    #   test|check_|pool|worker → test runner;  opt|binaryen|disassemble → -O;
    #   cache|precompile|seed_hash|prune → caching;  engine|gc_|collector|instantiate|load_compiler
    #   |compile_vl|run_program|cli_pump → embedding;  everything else → CLI

    # 1.2 wasmtime API use
    grep -noE '(cfg|config)\.[a-z_]+\(' scripts/vl-host/src/main.rs | sort | uniq -c
    grep -c 'Trap::\|WasmBacktrace\|GuestProfiler\|set_fuel' scripts/vl-host/src/*.rs

    # 1.3 the seed's wasm
    scripts/fetch-seed.sh && npm ci
    ./node_modules/.bin/wasm-dis build/vl-compiler.wasm -o $S/seed.wat
    sed -n '/^ (func /,$p' $S/seed.wat | grep -oE '\((([a-z0-9]+\.)?[a-z_0-9]+(\.[a-z_0-9]+)*)' \
      | sed 's/^(//' | sort | uniq -c | sort -rn      # minus non-instruction heads
    grep -c '(import' $S/seed.wat
    # the corpus: build each case, then the same head count per module
    find tests/cases -name '*.vl' | xargs -P4 -I{} sh -c \
      'scripts/vl-host/target/release/vl build "{}" -o $S/corpus/$(echo {} | tr / _).wasm'
    wasm-dis --all-features <each module> | <the same head count, distinct per module>

    # 1.4 JS/TS
    git ls-files 'lsp/src/*.ts' | grep -v test | xargs cat | wc -l
    git ls-files playground | grep -E '\.(ts|js|mjs|html|css)$' | xargs wc -l

    # 2.5 comparators: shallow, blobless clones
    git clone --depth 1 --filter=blob:none --no-checkout https://github.com/titzer/wizard-engine
    git clone --depth 1 --filter=blob:none --no-checkout https://github.com/titzer/virgil
    git clone --depth 1 --filter=blob:none --no-checkout https://github.com/wasmerio/wasmer
    git clone --depth 1 --filter=blob:none --no-checkout https://github.com/tetratelabs/wazero
    # then sparse-checkout the directories in §2.5 and `find … | xargs cat | wc -l`

    # 6 row 12: one C file, gcc 13.3 -O2 -msse4.2, Xeon @ 2.30 GHz, `taskset -c 2`, min of 5.
    # CRC32C (Castagnoli) over 64 MiB of pseudo-random bytes: a 256-entry table, one byte a step,
    # against _mm_crc32_u64 eight bytes a step. The high 64 bits of a[i]*a[i+1] over 8M u64s:
    # unsigned __int128 against four 32x32->64 products and carries. Both pairs agree on results.
    gcc -O2 -msse4.2 m.c -o m && taskset -c 2 ./m

    # 3 ratchets and #11060
    vl run scripts/arch-ratchets.vl -- --tsv
    gh api repos/voces/vl/issues/11060 --jq .body | grep -E '^\s*- \[[ x]\]'
