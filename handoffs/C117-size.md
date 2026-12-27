# C117: what makes the new core's output larger than today's (2026-12-26)

Measured on `compiler/entry.vl` and `bench/strings/json-render`, each built by both cores, then `wasm-opt -O` as
published (no names, no rows). Base: `claude/batch-1226h` (batch 25). Tools: tools/core-size/ (README there).

| | today's | core before | core now |
|---|---|---|---|
| compiler, whole file | 6.74 MB | 7.40 MB (+10%) | 6.99 MB (+3.7%) |
| compiler, code | 6,194,313 | 6,523,661 (+5.3%) | 6,471,125 (+4.5%) |
| `json-render`, whole file | 25,559 | 30,094 (+18%) | 28,910 (+13%) |
| start of the compiler on Node | 3.4 ms | 6.2 ms | 3.1 ms |

`json-render` is so small that its texts and tables count for most of what is left; its code is 1.6% larger.

## Shapes in the compiler, of the whole file

| Shape | Instructions | Bytes | Share | |
|---|---|---|---|---|
| a fixed text listed byte by byte in a global | 0 in code | 390,000 | 5.3% | removed: one data segment, filled at the start |
| tests of a last `match` arm that takes all that is left | about 12,000 | 38,000 | 0.5% | removed |
| a record cast to its own type on the way from one union to another | 2,000 (964 `ref.test`, 1,000 `ref.cast`) | 16,700 | 0.2% | removed; long chains that also ran |
| `ref.test` where today's compares a number in the record | 26,000 | 104,000 | 1.5% | stays: it is how a union without boxes is told apart, and today's reads and compares instead (its `struct.get` and constants are in the rows below) |
| fixed texts told apart one test at a time, where today's holds a number | 7,768 tests on 2,757 values | about 150,000 (estimate) | 2% | open, see below |
| module variables that start as null or 0 and are set by the start function, then read as "maybe null" | 3,700 sets, 8,100 `ref.as_non_null` | about 35,000 | 0.45% | under the bar: an entry could hold an empty list or a number at once |
| types section | | 7,700 | 0.1% | under the bar |
| more `array.copy` (cause not looked for) | 2,200 | 9,000 | 0.1% | under the bar |

## One number for a text that several tests ask about (next PR, C117-text-numbers.patch)

Where a function asks one variable for three fixed texts or more of like length, the length and up to five units make
one number before the first test, and each test compares that. Code of the compiler: 6,242,053 to 6,209,852 bytes
(-0.52%). A `match` on 20 operators: 29% smaller, 25 to 35% faster on wasmtime and Node. The compiler's own time does
not change. Of 7,768 tests 6,175 are left; those on an open `string` can't use it, since the number doesn't prove the text.
Both cores on batch 27: 10,969 right, nothing lost, 11,536 of 11,536 the same at `-O`.

Nothing else above 0.5% is left that also runs, so the size work ends there.
