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
  `main.rs` is 13,014 of the 14,810. Only about 4,400 lines (the wasmtime embedding and the host imports) are tied to wasmtime.
  The other ~8,600 are a CLI, a cache, a test runner, source maps and profiling knobs, and they
  could be VL today, on any runtime.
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
- **Option (c), a second backend from VL's IR, is the wrong first move.** It doubles every
  lowering defect class while §4.5 TOTAL is open (901 refusal templates and 753 legacy imports
  remain in the IR builder **[ran]**). It also gives up the validator as the safety proof. It
  becomes a sensible *later* front-end into the same machine layer that (b) builds, once FNREP,
  INST, BUILT and TOTAL have landed (§3).
- **Option (a), WASI under a stock wasmtime (H-M2), is a waypoint the plan does not need.** It
  deletes our embedding and keeps Rust as a dependency we do not write. Q4 asks whether to park it.
- **The wasm backend never goes away.** The browser runs only wasm, through JS. The native
  backend is a second *target*, not a replacement. The JS a browser forces is a loader (a few
  hundred lines, which `vl build --js` could generate, #11295), the playground's DOM glue, and the
  VS Code client stub. The LSP server (~10.7k lines of TS) can become VL.
- **First step, startable now and touching no lane's files:** `native/census.vl`, an
  input-language census and ratchet over the seed and the `tests/cases` modules (§4.1, N0). Then
  N1: a Linux x86-64 ELF for the scalar, control and call subset, graded against wasmtime on
  `tests/cases`.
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
| **GC** | three collectors chosen per store: copying for the compiler (DECISIONS, "The compiler's collector is copying by default"), `Auto` for programs, null or DRC on request. The null collector reaches 2.4 GB peak on sunpa's `game.vl` | a precise semispace collector in VL. Virgil's is 826 lines in `rt/gc/` **[ran]** |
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
| LSP server: `lsp/src/*.ts` minus `extension.ts` | 10,694 | Node, inside the VS Code extension host | **no.** A language server is a process speaking JSON-RPC over stdio. `vl lsp` can be VL, as `gopls` is Go and `rust-analyzer` is Rust |
| LSP client: `lsp/src/extension.ts` | 953 | VS Code extension host | **yes**, the extension API is JS. It shrinks to a launcher for `vl lsp` |
| playground: `playground/**` (ts, html) | 3,973 | browser, plus `build.ts`, `serve.ts` and `verify.ts` at build time | the DOM glue and the wasm loader, **yes**; the checker and LSP logic it calls, **no** (it can be the VL LSP core compiled to wasm) |
| `compiler/optHost.ts`, `compiler/vlHostImports.ts` | 346 | bundled into the LSP and playground | the browser half of the host floor, **yes**, as a loader |
| `std/embedded.ts` | 29 | generated; embeds `std/` for the LSP and playground | **no.** It is data; it dies with the TS server |
| `scripts/vl-host/src/engine_shim.mjs` | 528 | inside `vl`, for `--engine=node\|bun\|deno` | **yes**, by the owner's 2026-11-29 ruling that JS-engine executors are product |
| JS embedding loaders (#11295) | 0 in the tree | users' own code; the issue counts eight hand-written copies | **yes**: `WebAssembly.instantiate`, print sinks and memory views. `vl build --js` would generate one, so it is emitted output rather than maintained source |

**The browser's floor.** A page reaches wasm only through JS: compile and instantiate, imports,
and every DOM, worker and fetch call. That floor is a loader of a few hundred lines plus whatever
DOM glue the page needs. Everything else (checking, completions, formatting, the LSP's features)
is compiler logic, and it can be VL compiled to wasm in the browser and to native code everywhere
else. The end state is one VL LSP core with two hosts: `vl lsp` over stdio, and a Web Worker
behind a JS adapter in the playground.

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
- **Costs:** WASI p1 has no `fork`/`exec`, so `std:process` (`__proc_run__`) has no WASI p1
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
  (`scripts/arch-ratchets-baseline.txt` **[ran]**). A second lowering written against that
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
([LLVM D96164](https://reviews.llvm.org/D96164)), and Go's and Zig's linkers write that signature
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
| *not in the review:* a target-independent layout (rep → field offsets, header, GC map) | – | – | **needed**, and unplanned |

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

### 4.1 Stages

Each stage ships something a user or a gate can run, and deletes something where it can.
"Graded" means against wasmtime on the same module: identical stdout, exit code and trap reason.

| stage | ships | deletes | size [est.] | gate |
|---|---|---|--:|---|
| **N0** input census | `native/census.vl`: opcode, type-feature and import census of a `.wasm`, over the seed and every `tests/cases` module; a baseline of the *input language*; a test that reds when the emitter adds an opcode the AOT's table does not list | – (it is the contract) | 0.3–0.5k | its own baseline; runs in seconds |
| **N1** first native executable | `vl build --target=x86_64-linux`: decode, validate, single-pass lowering of scalars, control flow, `call`, `return_call`, globals and linear memory; ELF writer; `write`/`exit`/`mmap` syscalls; the print family | – | 8–12k | graded on the integer and control subset of `tests/cases`; unsupported input is a loud `cannot yet target` naming the opcode, counted by N0 |
| **N2** GC and traps; the seed runs native | WasmGC structs and arrays, `ref.*`, casts, `call_indirect` over a `funcref` table; precise semispace GC with stack maps; explicit trap checks with `vl-src` lines; stack-limit checks. **`vlc-aot build/vl-compiler.wasm` → a native compiler for linux-x64** | the null-collector and `.cwasm` paths for the compile on linux-x64, behind a flag | 5–8k | the self-compile's output is byte-identical to the wasmtime-run seed's; the full `tests/cases` graded |
| **H** (parallel, any time) tool logic into VL | the CLI, cache, `vl test` runner, source maps and `addr2line` as VL over the existing host floor, ported rung by rung beside the Rust and graded identical, as `-O` was | ~8,600 Rust lines | 7–10k VL | the existing CLI and test suites, identical |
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
become generated output; (J-b) the LSP server's logic moves into VL behind one core, run as
`vl lsp` and as a Web Worker in the playground; (J-c) `extension.ts` shrinks to a launcher.
After J-b, the JS a user receives is the loader, the playground's DOM glue, the VS Code client
stub and `engine_shim.mjs`.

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

None is ruled here. Each has a recommendation.

| # | question | options | recommendation |
|---|---|---|---|
| Q1 | Which option is the long-term plan? | (a) WASI under stock wasmtime; (b) wasm AOT in VL; (c) IR backend; (d3) (b) shaped to accept (c) later | **(d3).** It meets "VL compiles its own machine code", depends on no open architecture step, and keeps the validator as the safety proof |
| Q2 | What performance bar must native code meet before it becomes the default `vl`? | parity with wasmtime; within 1.5×; within 2× while shipping as opt-in | **opt-in at any speed; default at ≤ 1.25× wasmtime's self-compile wall time** on the same machine. Users feel `vl build` time |
| Q3 | What measures fuel once wasmtime is gone? | keep wasmtime in CI as the fuel instrument; a counting mode in `vlc-aot` (one count per executed wasm op), rebaselined once; switch the gates to wall time | **wasmtime in CI until N6, then the counting mode**, rebaselined with one ledger line. Wall time is too noisy to gate (CLAUDE.md, "Grade cost by fuel, not time") |
| Q4 | Is H-M2 (WASI) still worth building? | finish it as a waypoint; drop it | **Drop it from the critical path.** Keep it parked: it is useful only if users need a sandboxed `.wasm` CLI before N6 |
| Q5 | Does wasmtime stay as a *user-facing* engine after N6, like `--engine=node`? | yes, as `--engine=wasmtime` if installed; no, CI only | **CI only.** A user-facing engine we do not ship is a support surface with no user asking for it |
| Q6 | Which targets are "the architectures we care about"? | today's five release triples; add riscv64 or wasm32-wasi later | **the five release triples** (`scripts/build-binary.sh`). Others on request |
| Q7 | Does the LSP server move to VL (J-b)? | yes, one VL core for `vl lsp` and the playground; no, keep TS under Node | **Yes**, after N3. Before then it would run on wasmtime, which is fine, but it would compete for the same lanes as H |
| Q8 | Does native code keep the "no sandbox" contract (`main.rs`, host floor)? | full user privileges, as today; a capability layer at the syscall boundary | **As today.** A capability model is a language design question; the syscall layer is where it would land |

---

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

    # 3 ratchets and #11060
    cat scripts/arch-ratchets-baseline.txt
    gh api repos/voces/vl/issues/11060 --jq .body | grep -E '^\s*- \[[ x]\]'
