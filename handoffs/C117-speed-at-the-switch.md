# Speed at the switch: today's core against the new one, `-O` (2026-12-26)

**In total the new core's programs are faster than today's: 3.2% on wasmtime (59.5 s to 57.6 s) and 0.9% on Node (52.9 s to 52.4 s).** By the middle of the ratios (geometric mean) it is 3.9% and 1.8%. 20 programs are over 5% faster on wasmtime and 9 on Node; 6 are over 5% slower on wasmtime and 3 of those also on Node. The files are 4.3% smaller (327,173 to 313,146 bytes for all 76).

- **Programs:** the 75 of `bench/`, whole programs (`apps/`, `games/`) included. Each pair prints the same. `vs-rust/k.vl` is a library that does no work when run, so it counts only for size.
- **Compilers:** master with batch 28 (0c102c4daf) and #14151. Both cores' output goes through the same `wasm-opt`.
- **Timing:** alone on the machine, the two files in turn, mean of the fastest third of 6 to 30 runs. Milliseconds, less the start-up of an empty program. The 11 programs that #14151 changes and the rows that looked slow were timed again; the last timing counts. Rows under about 25 ms are uncertain by several percent.
- **Before #14151** the totals were 2.6% faster on wasmtime and 1.1% on Node.

## Rows over 5% slower, with the cause

| program | engine | ratio | cause | what follows |
|---|---|---|---|---|
| unions/arm-read-wide | wasmtime, Node | 1.33, 1.06 | a type test that fails is slow on wasmtime (`ref.test`); 1.12 with our change to wasmtime | waits for Robert's answer on the wasmtime change. About 4 ms and 1 ms |
| unions/arm-read-bound | wasmtime, Node | 1.14, 1.06 | the same; 0.99 with the change | the same |
| unions/arm-read | wasmtime | 1.11 | the same; 1.06 with the change | the same |
| recursion/fib | wasmtime | 1.13 | none in the code: the recursive function is the same, instruction for instruction. Put first in the file, it takes 1155 ms and not 1301 | nothing to repair |
| strings/char-scan | wasmtime | 1.08 | the order of two parameters of the function that holds the loop, which changes how wasmtime assigns registers. With them swapped by hand: 1.00. Node: level | no rule to take from one program |
| strings/str-build | wasmtime, Node | 1.08, 1.11 | `toUpperAscii`, 1.35 and 1.30 alone: std passes the wanted case as one of three fixed texts. Today's core stores such a choice as a small number, the new core as the text | decided in chapter 4 (a choice of texts is a text). The other four functions in the program are level |

## Repaired in #14151

- `"key" + toString(i)` made a string for the digits first: 58% slower on wasmtime and 38% on Node, now level. It is used in map-string, set-ops, word-freq, int-format, kv-pubsub and others.
- A map's lookup held the text of a trap that can't happen: 2 to 4% on Node in map-string and set-ops.

## All rows

| program | today, wasmtime | new | ratio | today, Node | new | ratio |
|---|---|---|---|---|---|---|
| algorithms/astar | 771.7 | 685.0 | 0.89 | 562.7 | 550.9 | 0.98 |
| algorithms/binarytrees | 5055.7 | 5038.3 | 1.00 | 7272.3 | 7447.6 | 1.02 |
| algorithms/dispatch-table | 355.9 | 267.7 | 0.75 | 264.8 | 229.8 | 0.87 |
| algorithms/lambda-hot | 210.3 | 210.3 | 1.00 | 216.8 | 217.6 | 1.00 |
| algorithms/lz77 | 569.6 | 535.1 | 0.94 | 464.9 | 468.1 | 1.01 |
| algorithms/mandelbrot | 3656.1 | 3835.6 | 1.05 | 3801.5 | 3803.5 | 1.00 |
| algorithms/map-filter-reduce | 560.2 | 527.6 | 0.94 | 401.5 | 389.6 | 0.97 |
| algorithms/nbody | 2906.1 | 2892.6 | 1.00 | 2503.7 | 2508.5 | 1.00 |
| algorithms/spectralnorm | 1879.6 | 1753.8 | 0.93 | 1568.6 | 1583.4 | 1.01 |
| algorithms/value-call | 334.0 | 239.9 | 0.72 | 307.5 | 170.7 | 0.56 |
| apps/kv-pubsub | 547.1 | 514.4 | 0.94 | 667.6 | 642.1 | 0.96 |
| apps/lru-cache | 551.4 | 543.8 | 0.99 | 538.6 | 532.9 | 0.99 |
| apps/tiny-db | 838.9 | 828.2 | 0.99 | 959.8 | 980.9 | 1.02 |
| arith/bitcount | 279.4 | 267.7 | 0.96 | 220.9 | 224.3 | 1.02 |
| arith/bitops | 474.9 | 443.3 | 0.93 | 412.1 | 378.8 | 0.92 |
| arith/convert | 662.0 | 649.9 | 0.98 | 1048.1 | 759.9 | 0.73 |
| arith/f64-accum | 652.4 | 648.1 | 0.99 | 559.2 | 561.7 | 1.00 |
| arith/floatops | 562.6 | 528.2 | 0.94 | 495.6 | 507.4 | 1.02 |
| arith/i32-accum | 299.9 | 292.8 | 0.98 | 261.9 | 263.0 | 1.00 |
| arith/i64-accum | 398.6 | 386.7 | 0.97 | 261.6 | 263.7 | 1.01 |
| arith/intdivmod | 368.0 | 290.4 | 0.79 | 313.1 | 315.3 | 1.01 |
| arith/mixed-width | 248.4 | 245.7 | 0.99 | 219.7 | 220.6 | 1.00 |
| arrays/binsearch | 1703.3 | 1726.3 | 1.01 | 1347.9 | 1353.6 | 1.00 |
| arrays/fill-sum | 527.5 | 519.5 | 0.98 | 459.6 | 464.0 | 1.01 |
| arrays/matmul | 987.0 | 1005.7 | 1.02 | 567.4 | 569.7 | 1.00 |
| arrays/push-growth | 668.6 | 652.1 | 0.98 | 551.3 | 561.1 | 1.02 |
| arrays/push-known-size | 219.5 | 151.9 | 0.69 | 156.2 | 141.5 | 0.91 |
| arrays/reverse-inplace | 714.7 | 706.8 | 0.99 | 514.1 | 513.5 | 1.00 |
| arrays/sort-heap | 618.3 | 649.2 | 1.05 | 496.4 | 495.8 | 1.00 |
| arrays/struct-aos | 660.6 | 647.9 | 0.98 | 477.5 | 480.0 | 1.01 |
| arrays/struct-soa | 530.4 | 510.8 | 0.96 | 389.6 | 388.0 | 1.00 |
| collections/id-table | 226.0 | 236.0 | 1.04 | 259.1 | 269.8 | 1.04 |
| collections/live-set-churn | 107.9 | 108.6 | 1.01 | 94.4 | 93.8 | 0.99 |
| collections/map-i32 | 532.4 | 489.4 | 0.92 | 289.9 | 293.4 | 1.01 |
| collections/map-record | 135.2 | 129.2 | 0.96 | 92.4 | 93.2 | 1.01 |
| collections/map-string | 1195.4 | 1125.2 | 0.94 | 768.1 | 759.7 | 0.99 |
| collections/record-sort | 105.9 | 109.4 | 1.03 | 102.0 | 99.9 | 0.98 |
| collections/set-ops | 543.6 | 506.9 | 0.93 | 453.0 | 450.9 | 1.00 |
| collections/struct-alloc | 332.8 | 326.8 | 0.98 | 407.3 | 397.6 | 0.98 |
| collections/struct-array-scan | 544.3 | 329.4 | 0.61 | 264.4 | 239.1 | 0.90 |
| collections/struct-field | 486.0 | 480.3 | 0.99 | 413.0 | 413.8 | 1.00 |
| collections/vec3-loop | 569.9 | 571.0 | 1.00 | 365.7 | 366.4 | 1.00 |
| collections/word-freq | 572.3 | 546.5 | 0.95 | 435.7 | 431.7 | 0.99 |
| games/arena | 487.5 | 499.3 | 1.02 | 364.3 | 366.8 | 1.01 |
| games/bullet-hell | 828.2 | 797.1 | 0.96 | 797.5 | 814.8 | 1.02 |
| games/chess | 2007.1 | 2030.8 | 1.01 | 1374.7 | 1367.4 | 0.99 |
| games/falling-sand | 1113.3 | 1098.8 | 0.99 | 885.9 | 874.2 | 0.99 |
| games/raycast-fps | 1143.7 | 893.2 | 0.78 | 919.8 | 925.3 | 1.01 |
| games/roguelike | 1052.4 | 853.1 | 0.81 | 679.6 | 596.8 | 0.88 |
| games/rts | 1044.5 | 1064.9 | 1.02 | 604.2 | 611.2 | 1.01 |
| games/tower-defense | 965.6 | 928.6 | 0.96 | 736.1 | 724.1 | 0.98 |
| recursion/ackermann | 900.8 | 727.3 | 0.81 | 646.3 | 644.6 | 1.00 |
| recursion/deeprec | 1624.8 | 1629.4 | 1.00 | 2334.9 | 2342.1 | 1.00 |
| recursion/fib | 1129.8 | 1274.5 | 1.13 | 1535.8 | 1540.1 | 1.00 |
| recursion/flatcall | 1874.8 | 1873.6 | 1.00 | 1253.6 | 1256.2 | 1.00 |
| recursion/flatcall-inlined | 1845.4 | 1850.8 | 1.00 | 1253.7 | 1255.8 | 1.00 |
| recursion/mutual | 1041.6 | 1042.0 | 1.00 | 624.7 | 628.9 | 1.01 |
| recursion/tailcall | 779.3 | 780.1 | 1.00 | 627.7 | 629.4 | 1.00 |
| recursion/treewalk | 649.4 | 659.7 | 1.02 | 635.1 | 618.9 | 0.97 |
| strings/char-scan | 923.9 | 1001.4 | 1.08 | 942.9 | 944.7 | 1.00 |
| strings/concat-build | 49.6 | 50.7 | 1.02 | 39.3 | 40.5 | 1.03 |
| strings/f64-format | 135.1 | 138.3 | 1.02 | 120.7 | 123.4 | 1.02 |
| strings/int-format | 1183.7 | 844.5 | 0.71 | 657.5 | 593.1 | 0.90 |
| strings/json-parse | 35.0 | 34.3 | 0.98 | 55.8 | 55.5 | 0.99 |
| strings/json-render | 86.0 | 82.2 | 0.96 | 86.7 | 82.1 | 0.95 |
| strings/keyword-match | 749.5 | 754.5 | 1.01 | 748.2 | 723.9 | 0.97 |
| strings/slice-extract | 1132.8 | 1174.5 | 1.04 | 1015.5 | 1002.3 | 0.99 |
| strings/str-build | 22.6 | 24.4 | 1.08 | 23.5 | 26.0 | 1.11 |
| strings/str-eq | 691.3 | 685.4 | 0.99 | 637.3 | 638.6 | 1.00 |
| strings/substr-search | 104.8 | 105.9 | 1.01 | 101.1 | 103.1 | 1.02 |
| strings/token-count | 1435.7 | 1253.4 | 0.87 | 690.1 | 703.1 | 1.02 |
| strings/utf8-decode | 249.5 | 246.6 | 0.99 | 252.5 | 253.7 | 1.00 |
| unions/arm-read | 12.0 | 13.3 | 1.11 | 17.1 | 16.6 | 0.97 |
| unions/arm-read-bound | 11.7 | 13.3 | 1.14 | 17.5 | 18.5 | 1.06 |
| unions/arm-read-wide | 13.2 | 17.5 | 1.33 | 18.8 | 20.0 | 1.06 |

Tools: `tools/core-speed/` (`build.sh`, `time.mjs`, `tab.mjs`; paths at the top of each).
