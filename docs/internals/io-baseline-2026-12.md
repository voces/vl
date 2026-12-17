# IO baseline, 2026-12-16

The measurements behind [`io`](../architecture/proposals/io.md), taken on master at `79ebd4a1fb`
with the published host, a 4-core cloud runner. The page keeps the ratios; the numbers, counts and
method are here so they can be re-run.

## Baseline

`vl run` on this checkout's host (4 cores), best of three runs, output to `/dev/null`; the
programs and the JS harness are reproduced under Method below.

| program | wasmtime | node engine | `write(2)` calls |
|---|---|---|---|
| loop alone, no output | 23 ms | 49 ms | — |
| 1M × `print(s)`, `s` 38 bytes | 1,375 ms | 967 ms | 1,000,003 |
| 1M × `stdout.writeLine(s)` | 1,322 ms | 2,363 ms | 1,000,003 |
| 1M × `print(i)`, `i: i32` | 249 ms | 193 ms | ~1M |
| 1M × `stdout.writeLine(i)` | 1,314 ms | 1,278 ms | ~1M |
| the same 39 MB built in VL, one `stdout.write` | 137 ms (91 of it building) | 1,624 ms | 4 |
| **prototype**: both 1M-line loops above through a 64 KiB `Buf` drained by `appendFile`, in today's VL | **239 ms** (vs 1,624) | **161 ms** (vs 1,160) | **704** |

The prototype's output is byte-identical to the two `print` loops'. It is plain VL over
`std:buffer`, `std:fmt`'s `toStringI64Into` and `std:fs`'s `appendFile`, so it is a floor on what
the design gains, not a projection.

Where the time goes, on wasmtime:

- **About 31 ns per byte** for a string `print`: 100k prints of a 389-byte string take 1,215 ms,
  1M prints of a one-byte string 332 ms. That is about 33 MB/s, against about 850 MB/s for the one
  bulk write above.
- **About 1.3 µs per `std:io` write** whatever its length (1M one-byte `writeLine`s: 1,367 ms). The
  host roots the `u8[]` and reads its GC array through wasmtime's reference API
  (`read_u8_list`); the copy is bulk but the per-call cost is not. And each write first copies the
  string into a fresh `u8[]` (`encodeUtf8`).
- **One `write(2)` per line** on every path.

The JS boundary, measured directly (Node 22.23, a hand-written module; MiB/s moving 1 MiB):

| crossing | wasm → JS | JS → wasm |
|---|---|---|
| one call per byte (today's `print`, `__vl_u8_get__`, `__vl_u8_set__`) | 20 to 26 | 25 to 28 |
| linear memory, `(address, length)`, bytes already in memory | 1,597 | 1,639 |
| from a GC array: a wasm copy loop into memory, then `(address, length)` | 341 to 445 | 404 |
| V8's `wasm:text-decoder` / `wasm:text-encoder` builtins on a GC array | 526 to 567 | 539 to 569 |

For a 64-byte message, one message per call: 784 ns per byte-at-a-time crossing out and 3,881 ns
in, against 64 to 195 ns for memory or the builtins.

Size, for the record (`vl build -O3`, bytes): `print(1)` 62, `stdout.writeLine(1)` 937;
`print(1.5)` 69, `stdout.writeLine(1.5)` 7,868. A host renders `print`'s numbers for free; VL
renders a float with `std:fmt`'s shortest round-trip, about 7 KB that every program interpolating
a float already carries (`"n=\{1.5}"` with `print`: 7,523).

## `print`'s footprint

Call sites of a free `print(`, counted with `grep -rhoE '(^|[^_a-zA-Z.])print\('`:

| where | files | sites |
|---|---|---|
| `tests/cases` | 10,982 | 63,714 |
| `scripts/silent-sweep` and `scripts/capability-probes` | 19,935 | 52,539 |
| `docs/spec` | — | 740, of which 596 examples carry `// prints` and 13 `// prints null` |
| other `.vl` under `compiler`, `std`, `scripts` | 145 | — |

## Method

The programs, run with `vl run <file>.wasm > /dev/null` and `--engine=node`:

```vl
import { stdout } from "std:io"
const line = "the quick brown fox jumps over the dog"
let i = 0
while i < 1000000 { stdout.writeLine(line); i = i + 1 }
```

The `stdout.writeLine` variants import `stdout` and `writeLine` from `std:io` and call
`stdout.writeLine(line)` or `stdout.writeLine(i)`. The prototype keeps a 64 KiB `Buf`, copies a
string's bytes in with `store8`, renders an `i32` with `toStringI64Into` into a 24-byte `u8[]`,
and drains with `appendFile("/dev/stdout", window(buf, 0, fill))`. `write(2)` counts are
`strace -f -c -e trace=write`. The JS table is a hand-written GC module (`wasm-as`) driven from
Node 22.23 with `{ builtins: ["js-string", "text-decoder", "text-encoder"] }`, 20 rounds of 1 MiB
per row, and 200,000 rounds for the per-message figures.

## Size per call site

`vl build -O3`, bytes, with each argument computed at run time from `monotonicNanos()` so nothing
folds. The marginal per site is the slope from 11 to 41 sites.

| sites | `writeLine(i32)` | `print(i32)` | `writeLine(string)` | `print(string)` | `writeLine(f64)` | `print(f64)` |
|---|---|---|---|---|---|---|
| 1 | 1,404 | 137 | 986 | 279 | — | — |
| 11 | 1,490 | 211 | 1,044 | 791 | 9,869 | 290 |
| 21 | 1,561 | 283 | 1,095 | 1,301 | — | — |
| 41 | 1,701 | 423 | 1,195 | 2,321 | 10,289 | 710 |
| per site | ~7 | ~7 | ~5 | ~51 | ~14 | ~14 |

The 11-site `writeLine(i32)` module's code section is 778 bytes: the `writeLine<i32>` body 517, an
allocation helper 65, the start function 95, and the five `__vl_u8_*` helpers 91; its type section
is 303 bytes, against 12 in the 11-site `print` module, whose code section is 86.
