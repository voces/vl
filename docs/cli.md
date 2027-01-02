# The `vl` command

This page is the user reference for the `vl` command: its subcommands and flags, exit codes,
where it finds std and its compiler seed, and its caches. `vl help <command>` prints the same
flags for one command. See [`internals/dev-reference.md`](internals/dev-reference.md).

## Subcommands

| Command | What it does |
|---|---|
| `vl run <file.vl>` | Compile and run; program output goes to stdout. Also `vl run -e "<src>"`, `… \| vl run` (stdin), or `vl run <prebuilt.wasm>`. Arguments after `--` go to the program. `--extern NAME=VALUE` gives an `extern let`/`extern const` global its value. |
| `vl build <file.vl>` | Compile to WebAssembly (`-o <out.wasm>`; `-O` optimize, `-O3` the release profile, `--engine=wasmtime` with either for a module that runs on wasmtime, `--wat` also dump text, `--no-validate` skip the instantiability check; `--import-memory` / `--heap-base=` / `--heap-limit=` lay a unit out to share a host-owned memory; `--shared-memory=<pages>` makes that memory shared across Web Workers; `--initial-memory=<size>` / `--max-memory=<size>` size it). |
| `vl check <path>` | Type-check and lint a file, or every `*.vl` under a directory (recursive; `vl check` is `vl check .`; `--exclude <glob>` prunes paths). Pretty output (carets, TTY color) or `--concise`. `--severity <hint\|info\|warning\|error>` sets the exit-code and display floor; `--codegen` also runs the emitter; `--fix` writes the safe lint fixes in place: `prefer-const` (`let` to `const`) and `redundant-type` (removes an annotation the initializer already infers, so `let x: i32 = 5` becomes `let x = 5`), and the braces that an `if`, an `else` or a loop misses. |
| `vl fmt <path>` | Format (AST-driven, via `format.vl`): stdout, `-w` write in place, `--check` as a CI gate; directories recurse. |
| `vl test [path]` | Discover `*.test.vl` files and run them in parallel; `-t <filter>` picks tests by name, and `-O` tests what `vl build -O` writes. |
| `vl addr2line <app.wasm> <offset>` | Map a trap's wasm byte offset back to the source line; `-` reads offsets from stdin. |
| `vl seed` | Write the resolved compiler seed to stdout (`--out <file>`, `--path`). |
| `vl std` | Report which std this run uses; `--list`, `--hash`, `--dump <dir>`. |
| `vl help <command>` | One command's help, the same as `vl <command> --help`. |

`vl build`, `vl run` and `vl test` print a refused program's errors as `vl check` does: the pretty
report by default, one line each under `--concise`.

`vl --version` names the host, the seed, the std, the digest of each, and where each came from.

## Build flags when a program runs

`vl run`, `vl run --batch` and `vl test` take these flags of `vl build`: `-O`, `-O3`, `--names`,
`--no-validate`, `--shared-memory=<pages>`, `--initial-memory=<size>` and `--max-memory=<size>`. The
program is then compiled as `vl build` compiles it with the same flags, so `vl test -O` tests the
optimized code. `-O` and `-O3` need binaryen (below). Each file is optimized on its own, which takes several times as long as a
run without `-O`.

## Source lines of a trap

`vl run` and `vl test` name the file, line and column where a program stopped, and those of its
callers. Under `-O` and `-O3` a call that was inlined shows only its innermost line, checks that were
merged show one of their lines, and no function is named.

A module that `vl build` wrote carries no lines, so that it stays small; `--names` without `-O` adds them to
it. `vl build --source-map` writes them to a `.map` file, which `vl run app.wasm` and `vl addr2line` read from
where the module names it, or else from `app.wasm.map`. The map has a mark of the code it belongs to, so
that of another build gives no lines instead of wrong ones. For a module that is already in use, build again
with the same flags and `--source-map`, which moves no code, and give the trap's offset to `vl addr2line`.

## Modules for a web page or Node

A module for a page or for Node is loaded by `@voces/vl-runtime`, which has no files, processes, servers, arguments or environment
to give it. Loading refuses a program that needs one. `vl build app.vl --target=browser`, or `--target=node`, says so while it
builds, at each such call:

```text
[ERROR]: `readTextFile` needs `std:fs`, which a web page doesn't have: declare an `extern function` and have the page provide it
```

Both refuse the same calls, also those that `-O` would remove. The module is the same as without the flag.

## Native programs

`vl build app.vl --target=linux-x64 -o app` writes a program for Linux on x86-64 instead of a WebAssembly module, and
`--target=linux-arm64` one for Linux on 64-bit ARM: one file that needs nothing else installed, but for the system's OpenSSL where it asks an `https:` or `wss:` address. It works from every system that runs `vl`. Copy the file to the machine and run it;
where it was written on Windows or copied without its rights, `chmod +x app` first.

`--target=macos-arm64` writes one for Macs with Apple silicon, macOS 11 or later. It asks `https:` and `wss:`
addresses by the LibreSSL that comes with macOS, which was tried on macOS 15 and 26, and `std:sqlite` uses its SQLite. Names of hosts that end in `.local` or that only a VPN knows are not found yet. The file carries an
ad-hoc signature, which macOS needs to start it. One that a browser downloaded is held back until `xattr -d com.apple.quarantine app`.

A file for Linux names its functions and source lines, so gdb, LLDB, `perf` and editors that use them can stop at a line, step and show
callers, but not the values of variables. That is a quarter to a third of the file, with the path of your source folder in
it, and the program never loads it. `strip app` takes it out.

A native program has no host, so
one that declares an `extern` of its own is refused with a message that names it. So are the flags
about a module (`--wat`, `--source-map`, `--dts`, the memory layout and others). Native programs are always optimized, so
`-O` and `-O3` change nothing and need no binaryen.

The garbage collector of a native program keeps its pauses short: it does its work in many small steps while the program
runs. With 100 MB alive, pauses are mostly under 1 ms. `--gc=throughput` is for a program that builds and drops
large trees, or many objects that live a little while, and where nobody notices a pause:

```text
vl build game.vl --target=linux-x64                      # short pauses, the default
vl build parser.vl --target=linux-x64 --gc=throughput    # long pauses
```

With `throughput`, such programs run up to a third faster, and most programs take less memory. But a pause grows with what
is alive, to some 0.1 s for 100 MB, and a program that keeps much alive can take longer in all too. Most programs run
equally fast either way, so measure yours with both. `--gc=low-latency` writes the default out. A WebAssembly module uses the collector of its
engine, so there `--gc` is refused.

## Optimizing: binaryen and `-O3`

`-O` / `-O3` (optimize) and `--wat` (text dump) call binaryen (`wasm-opt` / `wasm-dis`) on the
`PATH`: `brew install binaryen`, or the [prebuilt releases](https://github.com/WebAssembly/binaryen/releases),
or point `$VL_WASM_OPT` / `$VL_WASM_DIS` at them. Without them, `-O` and `-O3`
fail and write nothing, and `--wat` writes the module alone, with a note.

`-O3` is the release profile. It is a flag set, not a level:
`wasm-opt --closed-world -O3 --gufa -O3`. It removes per-tick scratch allocations: a union box
built by a helper and narrowed in a loop keeps all 4 of its allocation sites under `-O` and has
0 under `-O3`, because the lever is `--closed-world`, not the level. `-O` stays the fast
edit-loop setting (on a 1.1 MB module `-O3` is 60% slower and slightly larger).

## `vl build` validates its output

`vl build` checks the module it wrote and exits non-zero if the engine will not accept it. A
module that cannot instantiate is a compiler bug, and writing it silently would only move the
failure to `vl run`. The check reads the file back from disk (so `-O` output is covered), runs
after `--wat` (a broken module is the one worth disassembling), and leaves the file in place:
the exit code is the signal, not a missing file. `--no-validate` turns the check off. The
opt-out is an exact-string match, so a misspelled flag still validates.

## `vl check --codegen`

`vl check` type-checks and lints; it generates no code unless asked. `--codegen` also runs the
emitter and hands the module to the engine's validator, so a clean check promises the program
loads.

> Why opt-in: every emit refusal is an open row, so what a codegen
> check catches beyond `vl check` should shrink to compiler bugs, which the corpus and CI test;
> a default check 1.4 to 3.5 times slower does not pay for that.

## Exit codes

| code | meaning |
|---|---|
| `0` | success: the program ran, the module was written, the file is clean |
| `1` | your program failed: a compile diagnostic, output that cannot be written, a failing test, `fmt --check` drift; or, in a native program, a port that is in use |
| `2` | usage: an unparseable command line, an unreadable input, an unknown flag |
| `3` | `vl fmt` only: an internal formatter bug (the formatted output failed to re-parse) |
| `70` | a vl bug, not your program's: the compiler crashed, refused a program `vl check` accepts, or wrote a module the engine refuses |
| `134` | your program crashed: a runtime trap, such as an index out of range, or no memory left |

A native program ends with `0`, `1` and `134` in the same cases. A script that starts your program again after a crash can go by `134`; `1` is a
failure that the program or `vl` itself has reported.

A wasm trap looks the same whichever module raised it, so a crash inside the compiler could
look like your own out-of-range index. Exit `70` and a banner say which it is:

```text
vl: the compiler itself trapped while compiling decode.vl. This is a bug in vl, not in your program.
    please report it with this file and the output below (vl 0.1.0, seed 1832652 bytes)
```

Everything after the banner is the original error. The file you were compiling and that output
are the whole bug report: please [open an issue](https://github.com/voces/vl/issues). Nothing
you can write in VL is supposed to produce it.

## Where `vl` finds std and its compiler seed

std and the compiler seed both ship inside the binary. Every on-disk copy is a development
override, and it is explicit and announced. The first hit wins:

| | seed | std |
|---|---|---|
| explicit | `--compiler <wasm>` | |
| explicit, announced | `$VL_COMPILER_WASM` | `$VL_STD` |
| a development tree | `./build/vl-compiler.wasm` | `<tree>/std` |
| always present | the embedded seed | the embedded std |

A development tree is a checkout holding `compiler/entry.vl` and a real `std/`, found by walking
up from the binary's own location. A release binary (built with `--features embed-seed`, see
[`building.md`](building.md#self-contained-binaries)) takes neither development rung. It pairs only
with the copies inside it, so the current directory never decides which compiler it is, and it
prints one stderr line when `$VL_STD` or `$VL_COMPILER_WASM` overrides that. `vl std` says
which std this run will use.

Why: a `vl` on `PATH` can pair a master seed with a checkout far behind it, and a binary
that resolved its seed by working directory would be two compilers depending on `cd`.

### Pinning `vl` in another project

A release `vl` carries its own std and compiler seed, so a pinned toolchain is one file:

```sh
mkdir -p .vl && cp "$(command -v vl)" .vl/vl
.vl/vl --version                 # the commit, the seed bytes, the std digest
```

`vl std --dump .vl/std` writes the std sources out if you want to read or diff them, with
`language.md`, the language on one page. They are
not needed to run anything, and a `std/` beside the binary is ignored. `vl` says so on each run if the modules in it differ from its own.
`vl std --list` and `vl std --hash` say what is inside. Set `$VL_STD` only when you are working
on std itself; `vl` tells you it is in effect, and `vl --version` prints the digest of the std
in use beside the one the binary was built with.

## Project roots and `--root`

A `root:` import names a module by its path from the importing file's root: the nearest
directory, from the file's own up, that holds a `vl.json` or a `.git`
([modules.md M3.7](spec/modules.md#m3-7)). An empty `vl.json` marks a project that has no
repository. Every command that compiles a program (`vl run`, `vl build`, `vl check`, `vl test`)
takes `--root=<dir>`, the root of any module that has none of its own, which is how a
scratch script outside the tree reaches the tree:

```sh
vl run /tmp/try.vl --root="$HOME/game"   # in /tmp/try.vl: import { step } from "root:sim/step"
```

A module that has a root of its own keeps it; `--root` does not move it, so a scratch script
inside another repository resolves `root:` against that repository. The editor has no `--root`,
so it shows a `root:` import from a file with no root as the no-root refusal.

## Caches

A release binary has the seed built in, so it has no `build/vl-compiler.wasm` to keep a
`.cwasm` file beside. It caches the seed's compiled form under `$VL_CACHE_DIR`, else
`$XDG_CACHE_HOME/vl`, else `$HOME/.cache/vl`, else `%LOCALAPPDATA%\vl`. The first run on a
machine takes a few seconds to compile the seed; later runs start in milliseconds. The Linux download is machine code already, so
it keeps only your programs there. The cache is
keyed by content and repairs itself. A development build, which reads its seed from a file, also
keeps the last seed's machine code per function (`functions-*.bin`, about 90 MB), so a rebuilt
compiler recompiles only the functions that changed; `VL_CACHE_TRACE=1` prints how many were
reused. Delete it and the next run rebuilds it. If the directory is not writable, `vl` still
works, only slower.

The modules your programs compile to are cached the same way. `vl run x.wasm`, `vl run x.vl`,
`vl run --batch` and `vl test` keep the engine's native compile of each module under `modules/`
in that directory, keyed on the module's bytes (SHA-256) and the engine configuration, so running
an unchanged program again skips the compile (0.3 to 0.5 s on a 100 KB module, most of a short
run). Each entry carries a digest the host checks before loading it; one that fails is
recompiled and rewritten. The whole cache directory (seeds, modules and compile results) is pruned
to `$VL_CACHE_MAX_MB` (default 2048), least recently used first, at most once a minute.
`VL_NO_CACHE=1` turns the module and compile caches off, `VL_NO_CACHE=modules` or `=compile` one of
them (the seed cache stays on), and `VL_CACHE_TRACE=1` prints `hit`, `miss` or `rejected (…)` per module
on stderr. On Unix, `vl` uses a cache directory only if you own it and neither group nor others
can write it (it creates its own with mode 0700); anything else runs uncached, since a file
planted there would be loaded as native code. On Windows the default `%LOCALAPPDATA%` is already
per-user.

## Profiling a program

`vl run --profile` samples your program while it runs, once a millisecond, and writes
`vl-profile.json` (`--profile=<path>` names another file). Open it at
[profiler.firefox.com](https://profiler.firefox.com) for a call tree and a flame graph. Frames
carry your function names and source lines. On stderr it prints the compile time and the run
time separately, the program's GC collections and peak live set, and the ten functions with the
most samples as the leaf (`self%`), each with the share of samples it is anywhere on the stack
(`incl%`, a recursive function counted once per sample):

```
$ vl run game.vl --profile
vl: profile: compile 0.130 s, run 5.930 s; 27 GC collections, peak live 131072 KiB
vl: profile: wrote vl-profile.json (open it at https://profiler.firefox.com)
vl: profile: 5930 samples; the top 10 by self time:
    self%   incl%  function
    61.20   61.20  stepBodies@212
    18.04   79.24  tick@388
    ...
```

The profile covers the program only, never the compiler. A prebuilt `.wasm` shows names when it
was built with `vl build --names`. `--profile=perf` writes `/tmp/perf-<pid>.map` for Linux
`perf record -g vl run ... --profile=perf` and `perf report`, and `--profile=jitdump` writes
`jit-<pid>.dump` for `perf record -k mono` and `perf inject --jit`. `--profile` runs on wasmtime
only, so `--engine=node` and the other JS engines refuse it: use that engine's own profiler.

`--profile=lines` writes no file, and on Linux only the download whose name ends in `-rust` has it. It prints one text report by source line, meant to be read as it
is, by a person or a language model:

```
$ vl run -O main.vl --profile=lines
vl: profile: 2,700,017 objects, 131.7 MB; 102 samples of the time
vl: profile: time is sampled where a loop or a function begins, so a loop's line has the time of the lines in it
  time  bytes  line
   96%      -  main.vl:12  for i in 0 until ps.length {
     -    91%  main.vl:14  if i % 8 == r % 8 { ps[i] = { a: p.a + 1.0, b: p.b, c: p.c, d: p.d + 1 } }
               - 2,500,000 objects of 48 bytes (120.0 MB), 8 bytes of each lost between its fields
    4%     9%  main.vl:8  for i in 0 until 200000 { ps.push({ a: i as f64, b: i, c: 2.0, d: 3 }) }
               - 200,000 objects of 48 bytes (9.6 MB), 8 bytes of each lost between its fields
               - 17 arrays of list elements, 123,376 bytes on average (2.1 MB)
               - the list filled here is not stored flat: its fields are not all of one number type; in the order of their names they are f64, i32, f64, i32
```

- `time` is the line's share of the samples: the innermost line of your own files on the stack, so
  the time of a std function counts for the line that calls it.
- `bytes` is its share of all bytes that the program put in new objects, those that the collector
  has freed since included. What std makes counts for the line that called it. Where `-O` copied code
  of std into your function, its row is that function, as ``in `main` (main.vl:8)``, or
  `in the top-level code` where `-O` copied the function there as well; run without
  `-O` to see the line. The sizes are
  those of wasmtime's default collector.
- With `-O`, a list of records of numbers and booleans that is not stored flat has its reasons (none yet
  where the record type is also a member of a union; the others come once the fields fit), with the
  line that causes it where one does. A flat list keeps the numbers side by side in one array.

Counting makes the program somewhat slower, so compare run times without it. It needs the source: a
prebuilt `.wasm` counts nothing.

## Environment variables

| variable | effect |
|---|---|
| `VL_COMPILER_WASM` | compiler seed path (a `--compiler` flag wins) |
| `VL_STD` | std directory; the only candidate when set |
| `VL_WASM_OPT`, `VL_WASM_DIS` | binaryen tools for `-O` and `--wat` |
| `VL_CACHE_DIR`, `VL_CACHE_MAX_MB`, `VL_NO_CACHE`, `VL_CACHE_TRACE` | the caches above |
| `VL_GC` | the garbage collector `vl run` uses (below) |
| `NO_COLOR` | no ANSI color; `run`, `check`, `fmt` and `test` also take `--color=always\|never\|auto` |

`$VL_GC` picks the garbage collector `vl run` gives your program. It is a runtime tuning setting
and does not change what the program computes: `auto` (default; tracing, collects cycles),
`tracing`, `refcount` (shorter pauses, much lower throughput, cannot reclaim cycles), or `none`
(never collects; traps when the heap fills, for short batch runs only). It applies to the `vl`
host; a module you ship to a browser gets whatever that engine provides. Background and
details: [`architecture/README.md`](architecture/README.md).
