# Building VL

How to build VL from source, build release binaries, and set up the developer tools. To just use
VL, the [quick start](../README.md#quick-start) is enough.

## How the pieces fit

The compiler is written in VL ([`compiler/*.vl`](../compiler)). It is compiled to a WebAssembly
seed, `build/vl-compiler.wasm`, which runs inside a thin Rust host
([`scripts/vl-host`](../scripts/vl-host)). The host is an OS and wasmtime shim that never parses
or types VL itself; all CLI policy is VL. See [`internals/dev-reference.md`](internals/dev-reference.md).

For a sandboxed environment with node, rust and Claude behind a network firewall (safe for
`claude --dangerously-skip-permissions`), see the [Dev Container](../.devcontainer/README.md).

## Building from source

You need Rust 1.98 or newer for the host and a compiler seed.

```sh
# 1. Build the native `vl` host (or scripts/fetch-host.sh, which downloads it on linux-x86_64)
cargo build --release --manifest-path scripts/vl-host/Cargo.toml

# 2. Get a compiler seed into build/vl-compiler.wasm
scripts/fetch-seed.sh           # download the published compiler seed
#   or, from a source checkout with an existing seed:
scripts/refresh-compiler.sh     # self-compile compiler/*.vl with the seed (~40s)

# 3. Run a program
echo 'print(6 * 7)' > hello.vl
scripts/vl-host/target/release/vl run hello.vl
```

Put the host on your `PATH`:

```sh
export PATH="$PWD/scripts/vl-host/target/release:$PATH"
```

## Self-hosting and the seed

The compiler compiles itself: the seed compiles the current `compiler/*.vl` into a new seed, and
the result is a byte-for-byte fixpoint.

```sh
scripts/refresh-compiler.sh     # rebuild the seed from current source (self-compile)
vl run scripts/native-fixpoint.vl      # prove stage3 == stage4 byte-identical
```

`scripts/fetch-seed.sh` downloads the seed from a published release artifact. It is republished
from master about twice a day, and the immutable `seed-v0` release anchors the lineage. There is no
TypeScript path to a seed; the project keeps no second compiler. See [`architecture/README.md`](architecture/README.md) §6.

## Self-contained binaries

A self-contained binary has the seed built in, so `vl` is one file that runs anywhere with
nothing else to download:

```sh
scripts/fetch-seed.sh           # seed into build/
scripts/build-binary.sh         # → dist/vl (host); --target <T> or --all to cross-build
```

`scripts/build-binary.sh` wraps `cargo build --release --features embed-seed`. The release
workflow's `binaries` target builds every target this way and attaches each one that passes to
the `vl-latest` release, once a day from master. The two linux-gnu targets link with `cargo zigbuild`
against glibc 2.17, so they need `zig` and `cargo-zigbuild`, and they run on Ubuntu 20.04 and
older. Each binary also carries the seed precompiled for its target's baseline CPU, so a first
run starts in well under a second instead of compiling the compiler. How a release binary finds its std and seed is in
[`cli.md`](cli.md#where-vl-finds-std-and-its-compiler-seed).

The Linux downloads are another build. `scripts/native-binary.sh <target>` makes `dist/vl-<target>`, the `vl` that is
machine code throughout: it has no Rust host or WebAssembly engine in it and needs no system library to start. What
`build-binary.sh` made for that target moves to `dist/vl-<target>-rust`. The release has both:

| Linux download | Made by | Only it has |
|---|---|---|
| `vl-x86_64-unknown-linux-gnu`, `vl-aarch64-unknown-linux-gnu` | `scripts/native-binary.sh` | timers, sockets and `fetch` under plain `vl run` |
| the same with `-rust` at the end | `scripts/build-binary.sh` | `--profile=lines`, `vl run app.wasm` without a JavaScript engine |

## binaryen

`vl build -O`, `-O3` and `--wat` call binaryen (`wasm-opt` / `wasm-dis`); see
[`cli.md`](cli.md#optimizing-binaryen-and--o3) for installing it. `npm ci` installs the pinned
JavaScript build that the test suites use. Set `VL_BINARYEN` to a directory holding binaryen's
native release (the version in `package.json`) and the suites use it instead: the output is
byte-identical, `-O` is about 5x faster, and each call skips node's start-up. On Linux and macOS
`gate.sh` sets it itself from `scripts/fetch-binaryen.sh`, which downloads the pinned release
once into `~/.cache/vl`; Windows has no pinned build there.

## Developer tooling (npm)

The LSP and the playground run on npm. Install the pinned dependencies once, then use the tasks:

```sh
npm ci
```

| Task | What it does |
|---|---|
| `bash scripts/vl-test.sh "" "" tests/vl-oracle` | Run the corpus oracle over `tests/cases/` (each root under `tests/vl*` runs the same way). |
| `vl run --compiler build/vl-compiler.wasm scripts/build-native.vl` | Build the native `vl` of this tree, `build/vl-native`, or with `-- --arm64` the one for Linux on ARM, `build/vl-native-arm64`, and with `-- --macos` the one for Macs with Apple silicon, `build/vl-native-macos`. `VL_NATIVE=build/vl-native bash scripts/vl-test.sh` then runs the tests with it, and `VL=$PWD/scripts/native-vl.sh scripts/gate.sh --row "lint-self + fmt"` a row of the gate. |
| `npm run playground` | Build the in-browser playground (Monaco and a client-side LSP) and serve it. |
| `npm run playground:build` / `playground:verify` | Build or verify just the playground bundle. |

The whole gate is `scripts/gate.sh`; `scripts/gate.sh --fast` is the quick local check. The rules
for changes are in [`AGENTS.md`](../AGENTS.md).

## Editor (LSP)

The language server lives in [`lsp/`](../lsp/README.md). It type-checks with the wasm seed
in-process.

## Developing on Windows

Everything above runs natively on Windows, with Git for Windows supplying the shell.

- Install Git for Windows, Rust, and Node (for `npm ci`).
- Put `C:\Program Files\Git\bin` on `PATH` ahead of `System32`. A bare `bash` otherwise
  starts WSL.
- Run the `.sh` scripts under Git Bash: `bash scripts/gate.sh`, `bash scripts/refresh-compiler.sh`.
- Create `<drive>:\tmp` on the checkout's drive. Several fixtures write `/tmp/...`, which a
  native process resolves on the current drive.
- `vl` prints paths with `/` separators on every OS, so expect `/` in test output.
- If a virus scanner excludes a folder, set `VL_TMP` to it: `gate.sh` then puts every row's
  temp files there. A scanner that inspects each process launch and new file otherwise costs
  the gate about 10–15% of its wall time.
- `bash scripts/gate.sh --fast` is a local check to run before pushing: every row not tagged
  `slow`. It is not the merge gate.
- `gate.sh` runs at most 6 rows at a time on Windows unless `GATE_MAX_PAR` says otherwise
  (elsewhere the default is the core count, and on Linux a row also waits until its
  memory estimate fits; `GATE_MEM_BUDGET_MB=0` turns that off).
- For `VL_BINARYEN`, see [binaryen](#binaryen); Windows has no pinned native build.
- `gate.sh`'s CPU column reads 0 here. Git Bash's `times` cannot see a native child's CPU,
  and no gate grades on that column.

## Repository layout

| Path | Contents |
|---|---|
| [`compiler/`](../compiler) | The self-hosted compiler: `lexer.vl`, `parser.vl`, `core/` (the types), `wasmEmit.vl` and more. |
| [`scripts/vl-host/`](../scripts/vl-host) | The Rust `vl` host (wasmtime embedding). |
| [`scripts/`](../scripts) | Bootstrap, fixpoint and gate scripts (`fetch-seed.sh`, `refresh-compiler.sh`, `native-fixpoint.vl`, `gate.sh`). |
| [`std/`](../std) | The VL standard library (`std:` modules, such as `std:fmt`). |
| [`tests/`](../tests) | The `.vl` corpus (`tests/cases/`) and unit and integration tests. |
| [`lsp/`](../lsp) · [`playground/`](../playground) | Editor server and in-browser playground. |
| [`docs/`](README.md) | Docs: `guide/` (the language), `spec/` (the specification), `internals/` (compiler and contributor). |
