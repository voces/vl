# Building VL

How to build VL from source, build release binaries, and set up the developer tools. To just use
VL, the [quick start](../README.md#quick-start) is enough.

## How the pieces fit

The compiler is written in VL ([`compiler/*.vl`](../compiler)). It is compiled to a WebAssembly
seed, `build/vl-compiler.wasm`, which runs inside a thin Rust host
([`scripts/vl-host`](../scripts/vl-host)). The host is an OS and wasmtime shim that never parses
or types VL itself; all CLI policy is VL. How the seed was bootstrapped is in
[`internals/genesis-design.md`](internals/genesis-design.md), and the host design in
[`internals/cli-design.md`](internals/cli-design.md).

For a sandboxed environment with node, deno, rust and Claude behind a network firewall (safe for
`claude --dangerously-skip-permissions`), see the [Dev Container](../.devcontainer/README.md).

## Building from source

You need Rust 1.96 or newer for the host (the pinned wasmtime requires it) and a compiler seed.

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
on every master push, and the immutable `seed-v0` release anchors the lineage. There is no
TypeScript path to a seed; the project keeps no second compiler. The full design is
[`internals/genesis-design.md`](internals/genesis-design.md).

## Self-contained binaries

A self-contained binary has the seed built in, so `vl` is one file that runs anywhere with
nothing else to download:

```sh
scripts/fetch-seed.sh           # seed into build/
scripts/build-binary.sh         # → dist/vl (host); --target <T> or --all to cross-build
```

`scripts/build-binary.sh` wraps `cargo build --release --features embed-seed`; the release
workflow builds every target this way. The two linux-gnu targets link with `cargo zigbuild`
against glibc 2.17, so they need `zig` and `cargo-zigbuild`, and they run on Ubuntu 20.04 and
older. Each binary also carries the seed precompiled for its target's baseline CPU, so a first
run starts in well under a second instead of compiling the compiler. `deno task compile` is an
alias for the host build. How a release binary finds its std and seed is in
[`cli.md`](cli.md#where-vl-finds-std-and-its-compiler-seed).

## binaryen

`vl build -O`, `-O3` and `--wat` call binaryen (`wasm-opt` / `wasm-dis`); see
[`cli.md`](cli.md#optimizing-binaryen-and--o3) for installing it. `npm ci` installs the pinned
JavaScript build that the test suites use. Set `VL_BINARYEN` to a directory holding binaryen's
native release (the version in `package.json`) and the suites use it instead: the output is
byte-identical, `-O` is about 5x faster, and each call skips node's start-up. On Linux and macOS
`gate.sh` sets it itself from `scripts/fetch-binaryen.sh`, which downloads the pinned release
once into `~/.cache/vl`; Windows has no pinned build there.

## Developer tooling (deno and npm)

The test suite, the LSP and the playground run on deno and npm. Install the pinned dependencies
once, then use the tasks:

```sh
deno task install               # = npm ci
```

| Task | What it does |
|---|---|
| `bash scripts/vl-test.sh "" "" tests/vl-oracle` | Run the corpus oracle over `tests/cases/` (each root under `tests/vl*` runs the same way). |
| `npm run playground` | Build the in-browser playground (Monaco and a client-side LSP) and serve it. |
| `npm run playground:build` / `playground:verify` | Build or verify just the playground bundle. |

The whole gate is `scripts/gate.sh`; `scripts/gate.sh --fast` is the quick local check. The rules
for changes are in [`AGENTS.md`](../AGENTS.md).

## Editor (LSP)

The language server lives in [`lsp/`](../lsp/README.md). It type-checks with the wasm seed
in-process.

## Developing on Windows

Everything above runs natively on Windows, with Git for Windows supplying the shell.

- Install Git for Windows, Rust, Deno, and Node (for `npm ci`).
- Put `C:\Program Files\Git\bin` on `PATH` ahead of `System32`. A bare `bash` otherwise
  starts WSL.
- Run the `.sh` scripts under Git Bash: `bash scripts/gate.sh`, `bash scripts/refresh-compiler.sh`.
- Create `<drive>:\tmp` on the checkout's drive. Several fixtures write `/tmp/...`, which a
  native process resolves on the current drive.
- `vl` prints paths with `/` separators on every OS, so compare test output against
  `slashed()` from `tests/support/filePath.ts`.
- If a virus scanner excludes a folder, set `VL_TMP` to it: `gate.sh` then puts every row's
  temp files there. A scanner that inspects each process launch and new file otherwise costs
  the gate about 10–15% of its wall time.
- `bash scripts/gate.sh --fast` is a local check to run before pushing: every row except the slow
  ten. It takes about a minute on Windows and is not the merge gate.
- `gate.sh` runs at most 6 rows at a time on Windows unless `GATE_MAX_PAR` says otherwise
  (elsewhere the default is twice the core count, and on Linux a row also waits until its
  memory estimate fits; `GATE_MEM_BUDGET_MB=0` turns that off).
  Measured on a 24-thread box, 2026-10-12: every row at once 501 s; 12 at a time 342 s;
  8, 332 s; 6, 306 s; 4, 333 s.
- For `VL_BINARYEN`, see [binaryen](#binaryen); Windows has no pinned native build.
- `gate.sh`'s CPU column reads 0 here. Git Bash's `times` cannot see a native child's CPU,
  and no gate grades on that column.

## Repository layout

| Path | Contents |
|---|---|
| [`compiler/`](../compiler) | The self-hosted compiler: `lexer.vl`, `parser.vl`, `typecheck.vl`, `wasmEmit.vl` and more. |
| [`scripts/vl-host/`](../scripts/vl-host) | The Rust `vl` host (wasmtime embedding). |
| [`scripts/`](../scripts) | Bootstrap, fixpoint and gate scripts (`fetch-seed.sh`, `refresh-compiler.sh`, `native-fixpoint.vl`, `gate.sh`). |
| [`std/`](../std) | The VL standard library (`std:` modules, such as `std:fmt`). |
| [`tests/`](../tests) | The `.vl` corpus (`tests/cases/`) and unit and integration tests. |
| [`lsp/`](../lsp) · [`playground/`](../playground) | Editor server and in-browser playground. |
| [`docs/`](README.md) | Docs: `guide/` (the language), `spec/` (the specification), `internals/` (compiler and contributor). |
