# Could `vl` ship without wasmtime? The compiler on Node, Bun and Deno

**Status:** a measurement, nothing built and nothing ruled. The owner asked, not as a priority,
whether `vl` could ship as a JavaScript package that runs the compiler itself on Node, Bun or Deno
instead of wasmtime. This note answers the four questions the coordinator set (2026-11-29). It
follows `vl run --engine` (`js-engine-executor-design.md`), which already runs *programs* on those
engines; this note is about the *compiler*.

**Setup:** one 4-core box, otherwise idle. The seed and host of master `5acb036b0` (the seed is 7,056,511
bytes, and it rebuilds itself byte-identically on every face below). Node 22.23.5, Bun 1.4.4, Deno
2.9.6. The JS driver is `bench/js-compile/vlc.mjs`, about 90 lines on `node:*`; the same file runs on
all three engines:

    node bench/js-compile/vlc.mjs build/vl-compiler.wasm std compiler/entry.vl out.wasm
    bun  bench/js-compile/vlc.mjs …        deno run -A bench/js-compile/vlc.mjs …

## 1. Time and memory against wasmtime

**The seed needs no host imports at all.** It instantiates against an empty import object, which
the corpus oracle and the LSP already rely on. All a JS host does is the host's half of the
driver protocol, done the way `stage_program` does it:
- stage the VL root, the cwd and the entry path;
- run the module fetch loop, which reads each module the compiler asks for, maps `std:` keys to
  `std/`, and answers each module's project root;
- move strings through the bulk staging window, then call `compileSrc` and read the bytes back.

**Every output is byte-identical to `vl build`'s,** on every engine, for every program below.

**The self-compile** (`compiler/entry.vl`, 286 modules), two runs each, wall seconds and peak RSS:

| face | run 1 | run 2 | peak RSS |
| --- | --: | --: | --: |
| wasmtime, copying collector (the default) | 62.2 s (cold cache) | 42.6 s, 47.2 s (warm) | 4.9 GB cold, 4.3 GB warm |
| wasmtime, `VL_COMPILE_GC=null` | — | 31.9 s (warm) | 4.8 GB |
| Node 22 | 30.7 s | 29.8 s | 1.9 GB |
| Bun 1.4 | 26.3 s | 27.8 s | 2.9 GB |
| Deno 2.9 | 30.5 s | 27.3 s | 2.3 GB |

"Cold" on wasmtime means an empty `$VL_CACHE_DIR`. Its extra 14 to 20 s is Cranelift compiling
the seed: `[profile] load_compiler: 13974 ms` on a run that missed. The three JS engines keep no
compiled wasm between processes, so run 1 and run 2 are the same case for them. V8 instantiates the
seed in 42 to 60 ms, because it compiles lazily, and it tiers up during the compile.

**The JS engines self-compile as fast as wasmtime's fastest setting, and faster than its
default.** They also take less than half its memory. The likely reason is the collector:
- V8 and JavaScriptCore are generational.
- The native copying collector is not, and its semispaces double the heap.
- Under `null` wasmtime nearly matches the JS engines' time, but holds every byte it allocates.

This is the same finding as the frame probe's (`bench/frame-probe/README.md`), from the other side.

**Five more programs**, one run each with wasmtime's cache warm. Wall seconds, then peak RSS in MB:

| program | wasmtime | Node | Bun | Deno |
| --- | --: | --: | --: | --: |
| `tests/cases/arith/float-literal-operation-nested-f32.vl` | 0.03 · 56 | 0.12 · 75 | 0.12 · 96 | 0.14 · 74 |
| `bench/recursion/treewalk/main.vl` | 0.02 · 56 | 0.16 · 80 | 0.14 · 96 | 0.19 · 81 |
| `tests/cases/modules/overload-head-classes/entry.vl` | 0.08 · 82 | 0.37 · 130 | 0.26 · 110 | 0.38 · 125 |
| `scripts/silent-sweep/distilled/regress.vl` | 0.29 · 157 | 0.65 · 160 | 0.53 · 158 | 0.67 · 159 |
| `scripts/check-filed-witnesses.vl` | 0.74 · 239 | 0.83 · 175 | 0.66 · 190 | 0.93 · 206 |

- **Small programs are 0.1 to 0.3 s slower on JS.** That is engine startup plus cold, unoptimised
  wasm. Wasmtime's warm cache hands it optimised code at once.
- **The gap closes by about a 50 kB source**, where tier-up has paid for itself.
- **The cold first build on wasmtime is 13.1 s** (empty `$VL_CACHE_DIR`, the 1 kB program), where
  every JS engine is under 0.2 s.

## 2. What the compiler needs from a host beyond `vl run`'s shim

The `vl run` shim (`scripts/vl-host/src/engine_shim.mjs`) serves a *program's* imports. The
compiler imports nothing. What a JS `vl` would need is the rest of the Rust host's work around it:

| host job | the Rust host | JS equivalent | gap |
| --- | --- | --- | --- |
| module reads, `std:` mapping, project roots (`\0root:`), dir listings (`\0dir:`) | `read_module_key` | `node:fs` and `node:path`; `vlc.mjs` does all but listings in 20 lines | none |
| the std library | `std/` beside the binary, or embedded (`embed-seed`) | ship `std/` in the package | none |
| bulk string staging and readback (`*Reserve`, `*Load`, `rbyteStore`) | `StrIn`, `BytesOut` | typed arrays over `ioMem`/`memory` | none |
| diagnostics rendering for `vl build`/`vl run` | `render_diags` | port, or reuse the LSP's `wasmChecker.ts` reader | port work, no capability gap |
| `vl check`, `vl fmt`, `vl test` policy | `compiler/cli.vl`, already VL | the same module, driven through the pump | none |
| the CLI pump's 15 commands: list dir, read and write file, stdout and stderr, stdin, validate, the check pool | `cli_pump` (`CMD_*`) | `node:fs`, `process.std*`, `WebAssembly.validate` | none |
| `vl test`'s mechanism: instantiate, catch a trap, run tests in parallel | Rust threads plus wasmtime | `WebAssembly.Instance`, try/catch, `worker_threads` (Bun and Deno have Workers) | port work |
| `vl check`'s parallel pool (`CMD_CHECK_POOL`) | OS threads, each with a seed instance | workers, each with a seed instance | port work |
| `-O`/`-O3` | spawns binaryen's `wasm-opt` | `binaryen` from npm (already a dependency, used by the playground) | none |
| program execution (`vl run`) | wasmtime | `engine_shim.mjs` plus the companion module | none: `vl run --engine` |
| `--shared-memory` programs | wasmtime threads | workers with a shared memory | port work, not built |
| a trap's source lines | `vl-src` plus wasmtime frames | the seed's report (`trapHost.ts`) plus V8 frames | Bun/JSC reports no wasm frames |

**Nothing in the list is a capability gap on Node or Deno.** Every row is a JS port of host code
the Rust host already has, and much of it exists in JS already: the LSP's checker, the playground's
runtime, `trapHost.ts`. On Bun the trap-frame row is a real gap, the same one `vl run --engine`
names.

## 3. What would not carry over

- **The fuel-metered gates.** `consume_fuel` and `[fuel] guest`/`[fuel] program` are wasmtime
  features; no JS engine counts executed instructions. The self-compile ratchet, `bench-fuel.vl`,
  `plumb-shape-cost.vl`, the scaling-shape test and the L2 bisect rule all read fuel, so they stay
  on wasmtime in CI whatever ships.
- **The collector choice and its gates.** `VL_GC`/`VL_COMPILE_GC`, the pinned 2 GiB heap and the
  collections ratchet (`self-compile-time.sh`) describe wasmtime's collectors. A JS build uses the
  engine's collector and has no such knob.
- **The native caches.** The module cache, Cranelift code serialized under `$VL_CACHE_DIR`, has no JS
  counterpart, and none is needed: V8 starts the seed in under 0.1 s. The compile cache
  (`VL_COMPILE_CACHE`) is host logic and could be ported.
- **Startup.** It inverts. Wasmtime pays 13 to 20 s once per seed per machine, then about 0.02 s per
  small build. A JS engine pays about 0.1 to 0.2 s on every build, forever.
- **A single self-contained file.** `release.yml`'s per-OS binaries need no runtime. A JS package
  needs the user to have Node, Bun or Deno; `deno compile` or `bun build --compile` could bundle one
  back in, at the size of a JS runtime.
- **The compiler-bug attribution.** `FAULT_IN_COMPILER` and the "the compiler itself trapped" banner,
  the named-seed backtraces and `VL_PROFILE_GUEST` are wasmtime-backed; a JS host would map V8 frames
  instead, with no profile.

## 4. Recommendation

Keep wasmtime as the shipped `vl` and as CI's engine, and do not build a JS-hosted compiler now. The
fuel gates, the per-OS self-contained binary and its near-zero warm start are worth more to the
project than anything a JS package offers. What a JS package offers is a `vl` for people who
already run Node, Bun or Deno, one an editor extension or a web page could call in process.

The measurements remove the reason one might have expected for not doing it someday: the JS engines
are not slower. They self-compile byte-identically in 26 to 31 s against wasmtime's 43 to 47 s
default, in less than half the memory. The time gap is the copying collector's, since wasmtime
under `null` matches them. That is one more data point for the owner's row-16 ruling, which keeps
the native collector as it is and sends a program that wants a generational one to a JS engine.
If a JS `vl` is wanted later, it is a port of host code with no capability gaps on Node or Deno.
`vlc.mjs` is its compile path; the CLI pump, the test runner's workers and the diagnostics renderer
are what remain.
