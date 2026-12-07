# Typed JSON decode: baselines

The measurement harness for `fromJson<T>` (the `shape-walk` architecture proposal).
Each program reads one flat record, `{ id: i32, name: string, note: string | null, score: f64 }`,
from a 56-byte document 200,000 times and prints a checksum, then the nanoseconds per record.

| program | what it measures |
|---|---|
| `tree.vl` | today's typed read: `parseJson` builds the `Json` tree, then a deep `is` checks it |
| `onepass.vl` | a hand-written one-pass decoder, the code `fromJson<Rec>` would compile to |
| `fastnum.vl` | `onepass.vl` with digits read in place instead of `slice` + `parseF64` |
| `scan.vl` | only the byte walk through a cursor record: the floor before any decoding |
| `alloc.vl` | only the cursor and the record allocation |
| `rust/` | Rust `serde_json` with `#[derive(Deserialize)]` into the same struct, built for wasm |
| `c/bench.c` | yyjson, a SIMD C parser, parse plus four field reads, built for wasm |
| `node.js` | V8's `JSON.parse`, a reference row |

The Rust, C and JavaScript programs are the independent baselines, so they are not VL.

## Running

```sh
VL_WASM_OPT=node_modules/.bin/wasm-opt vl run -O scripts/perf/typed-decode/onepass.vl
cargo build --release --target wasm32-wasip1 --manifest-path scripts/perf/typed-decode/rust/Cargo.toml
wasmtime run scripts/perf/typed-decode/rust/target/wasm32-wasip1/release/rsbench.wasm
node scripts/perf/typed-decode/node.js
```

For yyjson, fetch `yyjson.c` and `yyjson.h` from `ibireme/yyjson` tag `0.10.0` (`src/`) next to
`c/bench.c`, then build with the WASI SDK, with and without `-msimd128`:

```sh
$WASI_SDK/bin/clang --sysroot=$WASI_SDK/share/wasi-sysroot -O3 -msimd128 -o c-simd.wasm bench.c yyjson.c
```

Use the wasmtime release the host embeds (`scripts/vl-host/Cargo.toml`), so every wasm row runs on
one engine. Add `RUSTFLAGS="-C target-feature=+simd128"` for the SIMD build of the Rust row.

## Results

These were measured once on master `b210401751`, on a quiet 4-core machine, with wasmtime 49.0.5.
They are nanoseconds per record over three runs. Re-run before quoting them.

| program | ns per record |
|---|---|
| `tree.vl` | 1167, 1187, 1155 |
| `onepass.vl` | 398, 398, 402 |
| `fastnum.vl` | 248, 253, 252 |
| `scan.vl` | 96, 95, 95 |
| `alloc.vl` | 2, 2, 2 |
| Rust `serde_json`, wasm32 | 108, 107, 107 |
| Rust `serde_json`, wasm32 with simd128 | 108, 108, 107 |
| yyjson 0.10.0, wasm32 (wasi-sdk 25, `-O3`) | 124, 123, 123 |
| yyjson 0.10.0, wasm32 with `-msimd128` | 117, 116, 121 |
| Node `JSON.parse` | about 148 |

What the numbers say:
- Walking the bytes alone costs VL about as much as `serde_json`'s whole parse. The scanner's
  per-byte read is the first lever.
- The number path is the second lever.
- The two wasm-native parsers are within about 10% of each other. SIMD buys yyjson about 5% on a
  record this small.
