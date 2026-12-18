# VL cross-runtime benchmark results (PRELIMINARY)

Generated 2026-12-18T04:15:31 by `bench/run.sh`. **PRELIMINARY** — other work may have been on the
machine during this sweep. Re-run `bench/run.sh` on an idle box for authoritative numbers.

| | |
|---|---|
| reps per configuration | 5 (median reported; min/max in results.json) |
| cpu pinning | `taskset -c none` |
| rustc | rustc 1.97.0 (2d8144b78 2026-07-07) |
| node | v22.23.5 |
| vl repo commit | 324cb6c6da |
| VL execution | prebuilt `.wasm` (`vl run x.wasm`); compile time is a separate column |
| ratios | computed on **startup-subtracted** times |

## Startup baseline (empty program)

| runtime | median ms |
|---|---|
| rust | 4.97 |
| vl | 6.17 |
| vl-run-src | 8.35 |
| node | 30.93 |

`vl-run-src` is compile+run of an empty program in one process; `vl` is a prebuilt module.

## Noise floor

| runtime | bench | first median ms | repeat median ms | spread |
|---|---|---|---|---|
| vl | arith/i32-accum | 341.01 | 347.99 | 2.0% |
| rust | arith/i32-accum | 96.08 | 97.41 | 1.4% |
| node | arith/i32-accum | 644.59 | 668.65 | 3.7% |

Within-configuration (max-min)/median across every measured run: p50 10.2%, p90 24.2%, p99 100.9%.

Outliers (a single sample >1.5x its own configuration's median): **17 of 2235 samples**, affecting 17 of 447 configurations. Almost every affected configuration has exactly ONE such sample, i.e. this is isolated interference from unrelated work on the box rather than broad noise — which is why the median of 5 absorbs it and why the `vl/node(min)` column below should agree with `vl/node`. Where they disagree, believe neither and re-run.

**Noise floor taken as 10.2%.** Differences smaller than this are not differences.

## Results

Times are medians in **ms**, startup-subtracted. `vl/rust` is HEADROOM, not a loss.

| benchmark | rust | vl | vl -O | vl -O3 | node | V8←VL | V8 TF←VL | vl/rust | vl/node | vl/node(min) | V8←VL/node | V8 TF←VL/node | verdict | flags |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|---|
| strings/json-parse | - | 80.9 | 65.3 | 65.5 | 29.4 | 82.5 | 119.7 | - | 2.75 | 3.90 | 2.81 | 4.07 | PRIORITY-LOSS | O3-GAP-1.24x, STARTUP>51%(node) |
| arrays/matmul | 250.6 | 2326.9 | 2292.4 | 2331.5 | 859.6 | 746.4 | 776.3 | 9.28 | 2.71 | 2.90 | 0.87 | 0.90 | PRIORITY-LOSS |  |
| strings/str-eq | 57.1 | 1277.9 | 1272.0 | 1201.9 | 569.5 | 780.5 | 767.5 | 22.38 | 2.24 | 2.22 | 1.37 | 1.35 | PRIORITY-LOSS | RUST-GAP-22x |
| strings/json-render | - | 161.0 | 125.8 | 143.7 | 75.0 | 111.9 | 155.5 | - | 2.15 | 2.13 | 1.49 | 2.07 | PRIORITY-LOSS | O3-WORSE-THAN-O-1.14x, STARTUP>29%(node) |
| arrays/struct-soa | 209.9 | 1509.5 | 1419.0 | 1479.7 | 860.8 | 522.2 | 492.3 | 7.19 | 1.75 | 1.62 | 0.61 | 0.57 | LOSS |  |
| strings/int-format | 608.2 | 1863.5 | 1989.6 | 1652.8 | 1131.2 | 883.6 | 857.4 | 3.06 | 1.65 | 1.75 | 0.78 | 0.76 | LOSS | O-WORSE-THAN-O3-1.20x |
| arrays/fill-sum | 208.4 | 1357.1 | 1296.6 | 1327.6 | 917.9 | 642.2 | 655.6 | 6.51 | 1.48 | 1.27 | 0.70 | 0.71 | LOSS |  |
| arith/convert | 476.7 | 805.7 | 786.6 | 822.8 | 601.3 | 1041.4 | 1064.8 | 1.69 | 1.34 | 1.34 | 1.73 | 1.77 | LOSS |  |
| arrays/reverse-inplace | 273.7 | 1083.5 | 1603.0 | 1576.0 | 834.8 | 722.4 | 726.6 | 3.96 | 1.30 | 1.36 | 0.87 | 0.87 | LOSS | O3-REGRESSION-1.45x, OPT-LOSES-1.45x |
| collections/word-freq | 320.2 | 911.8 | 924.9 | 906.3 | 708.3 | 558.0 | 583.1 | 2.85 | 1.29 | 1.24 | 0.79 | 0.82 | LOSS | IDIOM-GAP-1.33x(opt) |
| strings/substr-search | 64.6 | 232.0 | 286.8 | 280.4 | 191.4 | 277.8 | 313.6 | 3.59 | 1.21 | 1.25 | 1.45 | 1.64 | PAR | O3-REGRESSION-1.21x, OPT-LOSES-1.21x, STARTUP>13%(node) |
| strings/f64-format | - | 243.0 | 221.4 | 220.2 | 201.0 | 170.5 | 190.9 | - | 1.21 | 1.21 | 0.85 | 0.95 | PAR | STARTUP>13%(node) |
| recursion/flatcall-inlined | 1525.7 | 2196.4 | 2231.2 | 2173.8 | 1852.8 | 1494.1 | 1490.7 | 1.44 | 1.19 | 1.18 | 0.81 | 0.80 | PAR |  |
| arrays/push-known-size | 82.2 | 279.7 | 287.3 | 305.5 | 237.6 | 207.8 | 206.5 | 3.40 | 1.18 | 1.17 | 0.87 | 0.87 | PAR | IDIOM-GAP-1.21x(opt), STARTUP>11%(node) |
| recursion/flatcall | 1526.6 | 2153.4 | 2175.3 | 2135.5 | 1843.0 | 1491.4 | 1498.6 | 1.41 | 1.17 | 1.17 | 0.81 | 0.81 | PAR |  |
| arith/floatops | 713.5 | 610.8 | 600.1 | 580.5 | 548.7 | 612.3 | 621.1 | 0.86 | 1.11 | 1.06 | 1.12 | 1.13 | PAR |  |
| recursion/mutual | 858.7 | 1241.2 | 1267.7 | 1207.6 | 1121.1 | 759.9 | 762.9 | 1.45 | 1.11 | 0.92 | 0.68 | 0.68 | PAR |  |
| algorithms/lambda-hot | 174.8 | 347.5 | 254.6 | 251.7 | 327.2 | 273.9 | 302.7 | 1.99 | 1.06 | 0.89 | 0.84 | 0.93 | PAR | IDIOM-GAP-1.36x(opt), O3-GAP-1.38x |
| collections/live-set-churn | 66.9 | 265.5 | 205.5 | 209.9 | 250.4 | 140.0 | 180.7 | 3.97 | 1.06 | 1.00 | 0.56 | 0.72 | PAR | O3-GAP-1.26x, STARTUP>10%(node) |
| algorithms/spectralnorm | 1496.9 | 2814.9 | 3497.8 | 2866.1 | 2666.9 | 2536.2 | 1824.1 | 1.88 | 1.06 | 1.05 | 0.95 | 0.68 | PAR | O-WORSE-THAN-O3-1.22x |
| arrays/sort-heap | 535.3 | 1014.5 | 904.7 | 922.7 | 966.6 | 681.1 | 659.6 | 1.90 | 1.05 | 1.02 | 0.70 | 0.68 | PAR | IDIOM-GAP-1.29x(opt) |
| collections/map-string | 915.5 | 1856.8 | 1788.3 | 1585.7 | 1849.0 | 1091.9 | 1100.7 | 2.03 | 1.00 | 1.04 | 0.59 | 0.60 | PAR | O3-GAP-1.17x, O-WORSE-THAN-O3-1.13x |
| arith/bitops | 461.0 | 489.2 | 502.4 | 507.4 | 488.1 | 513.0 | 519.1 | 1.06 | 1.00 | 0.93 | 1.05 | 1.06 | PAR |  |
| algorithms/nbody | 2115.0 | 3719.4 | 3805.9 | 3804.5 | 3730.5 | 2797.6 | 3007.8 | 1.76 | 1.00 | 1.01 | 0.75 | 0.81 | PAR |  |
| algorithms/mandelbrot | 3901.0 | 4228.7 | 4042.8 | 3986.9 | 4313.1 | 4863.8 | 4847.7 | 1.08 | 0.98 | 1.23 | 1.13 | 1.12 | PAR |  |
| arith/f64-accum | 691.3 | 656.7 | 655.9 | 680.3 | 677.7 | 606.9 | 705.4 | 0.95 | 0.97 | 1.15 | 0.90 | 1.04 | PAR |  |
| strings/keyword-match | 249.0 | 1485.3 | 1586.6 | 1526.1 | 1603.9 | 1154.2 | 1088.6 | 5.96 | 0.93 | 0.85 | 0.72 | 0.68 | PAR |  |
| collections/set-ops | 663.9 | 1086.3 | 1155.1 | 1073.1 | 1177.1 | 701.0 | 726.5 | 1.64 | 0.92 | 0.86 | 0.60 | 0.62 | PAR |  |
| algorithms/dispatch-table | 230.3 | 497.8 | 457.9 | 451.3 | 573.5 | 342.1 | 366.0 | 2.16 | 0.87 | 0.96 | 0.60 | 0.64 | PAR |  |
| strings/char-scan | 388.1 | 1913.1 | 1624.4 | 1607.3 | 2218.2 | 1190.8 | 1230.1 | 4.93 | 0.86 | 0.86 | 0.54 | 0.55 | PAR | O3-GAP-1.19x |
| arith/i64-accum | 180.8 | 606.4 | 394.1 | 395.2 | 706.9 | 328.2 | 361.0 | 3.35 | 0.86 | 0.95 | 0.46 | 0.51 | PAR | O3-GAP-1.53x |
| arrays/struct-aos | 437.1 | 1412.4 | 1844.4 | 1941.6 | 1725.9 | 852.5 | 845.7 | 3.23 | 0.82 | 0.93 | 0.49 | 0.49 | PAR | O3-REGRESSION-1.37x, OPT-LOSES-1.31x |
| strings/utf8-decode | - | 427.2 | 395.2 | 353.6 | 532.7 | 315.1 | 301.8 | - | 0.80 | 0.70 | 0.59 | 0.57 | PAR | O3-GAP-1.21x, O-WORSE-THAN-O3-1.12x |
| strings/slice-extract | 451.6 | 1616.1 | 1725.4 | 1664.5 | 2022.1 | 1389.4 | 1421.0 | 3.58 | 0.80 | 0.73 | 0.69 | 0.70 | WIN |  |
| arrays/binsearch | 1697.5 | 2282.2 | 2304.9 | 2297.9 | 2873.6 | 1920.4 | 1966.0 | 1.34 | 0.79 | 0.84 | 0.67 | 0.68 | WIN |  |
| algorithms/binarytrees | 6427.8 | 5832.0 | 5875.8 | 5798.6 | 7355.1 | 6169.2 | 6344.3 | 0.91 | 0.79 | 0.80 | 0.84 | 0.86 | WIN |  |
| collections/record-sort | 184.4 | 226.9 | 183.2 | 208.5 | 298.7 | 158.4 | 158.1 | 1.23 | 0.76 | 0.77 | 0.53 | 0.53 | WIN | O3-WORSE-THAN-O-1.14x |
| arith/intdivmod | 375.4 | 747.3 | 721.3 | 743.4 | 1075.1 | 750.5 | 772.5 | 1.99 | 0.70 | 0.68 | 0.70 | 0.72 | WIN | IDIOM-GAP-1.98x(opt) |
| collections/struct-alloc | 1134.9 | 467.8 | 460.0 | 467.8 | 674.1 | 609.6 | 645.5 | 0.41 | 0.69 | 0.73 | 0.90 | 0.96 | WIN |  |
| collections/struct-array-scan | 239.2 | 1168.3 | 1723.5 | 1740.7 | 1691.5 | 449.3 | 467.1 | 4.88 | 0.69 | 0.66 | 0.27 | 0.28 | WIN | IDIOM-GAP-1.56x(opt), O3-REGRESSION-1.49x, OPT-LOSES-1.48x |
| arith/mixed-width | 267.7 | 257.5 | 265.3 | 255.3 | 373.5 | 285.3 | 297.8 | 0.96 | 0.69 | 0.64 | 0.76 | 0.80 | WIN |  |
| strings/str-build | - | 45.8 | 42.1 | 46.4 | 68.7 | 44.1 | 93.1 | - | 0.67 | 0.67 | 0.64 | 1.35 | WIN | O3-WORSE-THAN-O-1.10x, STARTUP>31%(node), STARTUP>11%(vl) |
| recursion/treewalk | 797.5 | 1253.5 | 1158.3 | 1070.8 | 1971.0 | 1160.6 | 1039.1 | 1.57 | 0.64 | 0.64 | 0.59 | 0.53 | WIN | O3-GAP-1.17x |
| strings/token-count | 481.3 | 1963.6 | 2244.8 | 2227.7 | 3196.9 | 890.5 | 936.4 | 4.08 | 0.61 | 0.60 | 0.28 | 0.29 | WIN | OPT-LOSES-1.13x |
| algorithms/value-call | 310.5 | 686.2 | 488.6 | 248.7 | 1156.9 | 488.5 | 501.5 | 2.21 | 0.59 | 0.59 | 0.42 | 0.43 | WIN | O3-GAP-2.76x, O-WORSE-THAN-O3-1.96x |
| unions/arm-read-wide | - | 30.4 | 53.4 | 38.9 | 52.7 | 64.9 | 57.9 | - | 0.58 | 0.45 | 1.23 | 1.10 | WIN | O3-REGRESSION-1.28x, OPT-LOSES-1.28x, O-WORSE-THAN-O3-1.37x, STARTUP>36%(node), STARTUP>16%(vl) |
| recursion/fib | 814.6 | 1338.2 | 1303.6 | 1286.3 | 2328.1 | 1820.8 | 1816.3 | 1.64 | 0.57 | 0.58 | 0.78 | 0.78 | WIN |  |
| algorithms/map-filter-reduce | 234.9 | 959.4 | 960.9 | 916.2 | 1691.0 | 703.4 | 692.9 | 4.08 | 0.57 | 0.56 | 0.42 | 0.41 | WIN |  |
| arith/bitcount | 355.0 | 263.4 | 286.0 | 310.4 | 465.2 | 275.4 | 315.2 | 0.74 | 0.57 | 0.54 | 0.59 | 0.68 | WIN | O3-REGRESSION-1.18x, OPT-LOSES-1.09x |
| unions/arm-read-bound | - | 31.5 | 30.9 | 27.0 | 55.9 | 46.6 | 82.6 | - | 0.56 | 0.49 | 0.83 | 1.48 | WIN | O3-GAP-1.17x, O-WORSE-THAN-O3-1.14x, STARTUP>35%(node), STARTUP>16%(vl) |
| arith/i32-accum | 91.1 | 334.8 | 319.4 | 335.5 | 613.7 | 330.3 | 339.0 | 3.67 | 0.55 | 0.46 | 0.54 | 0.55 | WIN | IDIOM-GAP-1.41x(opt) |
| unions/arm-read | - | 31.2 | 39.9 | 43.3 | 57.1 | 51.4 | 55.2 | - | 0.55 | 0.47 | 0.90 | 0.97 | WIN | O3-REGRESSION-1.39x, OPT-LOSES-1.28x, STARTUP>35%(node), STARTUP>16%(vl) |
| recursion/deeprec | 1095.8 | 2314.9 | 1967.0 | 1901.6 | 4269.8 | 2712.9 | 2734.9 | 2.11 | 0.54 | 0.54 | 0.64 | 0.64 | WIN | IDIOM-GAP-1.18x(opt), O3-GAP-1.22x |
| collections/map-i32 | 697.1 | 937.9 | 1102.9 | 1115.2 | 1906.4 | 638.1 | 624.1 | 1.35 | 0.49 | 0.45 | 0.33 | 0.33 | WIN | O3-REGRESSION-1.19x, OPT-LOSES-1.18x |
| recursion/ackermann | 500.1 | 901.8 | 952.0 | 911.6 | 2277.1 | 776.4 | 777.4 | 1.80 | 0.40 | 0.36 | 0.34 | 0.34 | WIN |  |
| collections/struct-field | 704.6 | 474.2 | 489.7 | 472.5 | 1221.2 | 511.1 | 515.9 | 0.67 | 0.39 | 0.45 | 0.42 | 0.42 | WIN |  |
| recursion/tailcall | 186.7 | 910.8 | 926.5 | 933.0 | 4654.7 | 765.3 | 792.6 | 4.88 | 0.20 | 0.16 | 0.16 | 0.17 | WIN |  |
| arrays/push-growth | 180.4 | 774.6 | 788.5 | 789.9 | 4313.4 | 1082.1 | 1032.1 | 4.29 | 0.18 | 0.18 | 0.25 | 0.24 | WIN |  |

## Hand-written WasmGC baseline (main.wat)

The same program as a hand-written `.wat` over VL's data representation, bounds checks kept. `VL / wat` on the same engine is the compiler's share of a gap; the remainder is the engine's. VL under V8 is the `-O` module; `wat` is run as written.

| benchmark | rust | node | vl wasmtime | wat wasmtime | VL/wat | V8←VL | wat V8 | VL/wat | V8 TF←VL | wat TF | VL/wat |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| arith/bitops | 461.0 | 488.1 | 489.2 | 467.7 | 1.05 | 513.0 | 573.6 | 0.89 | 519.1 | 495.6 | 1.05 |
| arith/f64-accum | 691.3 | 677.7 | 656.7 | 648.5 | 1.01 | 606.9 | 1095.0 | 0.55 | 705.4 | 678.3 | 1.04 |
| arrays/fill-sum | 208.4 | 917.9 | 1357.1 | 1151.4 | 1.18 | 642.2 | 1444.5 | 0.44 | 655.6 | 659.3 | 0.99 |
| arrays/matmul | 250.6 | 859.6 | 2326.9 | 1757.6 | 1.32 | 746.4 | 1852.6 | 0.40 | 776.3 | 816.8 | 0.95 |
| arrays/struct-soa | 209.9 | 860.8 | 1509.5 | 930.3 | 1.62 | 522.2 | 1049.8 | 0.50 | 492.3 | 603.0 | 0.82 |
| collections/struct-array-scan | 239.2 | 1691.5 | 1168.3 | 1121.5 | 1.04 | 449.3 | 1302.6 | 0.34 | 467.1 | 641.5 | 0.73 |
| strings/str-eq | 57.1 | 569.5 | 1277.9 | 1415.4 | 0.90 | 780.5 | 945.4 | 0.83 | 767.5 | 741.4 | 1.04 |

No `main.wat` (too large to hand-write): strings/json-parse, strings/json-render, and every bench not listed above.

## Extra VL spellings (opt.vl / toplevel.vl / globals.vl / ...)

A gap between `main.vl` and a hand-spelled variant is a **defect to file**, never a tip.

| benchmark | vl (idiomatic) | variant | variant ms | idiomatic/variant |
|---|--:|---|--:|--:|
| algorithms/lambda-hot | 347.5 | opt | 256.0 | 1.36 |
| arith/f64-accum | 656.7 | main_global | 649.1 | 1.01 |
| arith/i32-accum | 334.8 | opt | 237.4 | 1.41 |
| arith/i64-accum | 606.4 | main_global | 586.2 | 1.03 |
| arith/intdivmod | 747.3 | opt | 377.7 | 1.98 |
| arrays/fill-sum | 1357.1 | toplevel | 1451.7 | 0.93 |
| arrays/matmul | 2326.9 | opt | 2295.3 | 1.01 |
| arrays/push-known-size | 279.7 | opt | 230.3 | 1.21 |
| arrays/reverse-inplace | 1083.5 | toplevel | 1180.8 | 0.92 |
| arrays/sort-heap | 1014.5 | opt | 787.2 | 1.29 |
| collections/map-i32 | 937.9 | toplevel | 973.8 | 0.96 |
| collections/struct-array-scan | 1168.3 | opt | 747.9 | 1.56 |
| collections/struct-field | 474.2 | toplevel | 1239.7 | 0.38 |
| collections/word-freq | 911.8 | opt | 683.0 | 1.33 |
| recursion/deeprec | 2314.9 | opt | 1953.9 | 1.18 |
| recursion/flatcall | 2153.4 | opt | 2251.6 | 0.96 |
| recursion/tailcall | 910.8 | opt | 935.1 | 0.97 |
| strings/char-scan | 1913.1 | globals | 2338.4 | 0.82 |
| strings/slice-extract | 1616.1 | opt | 1517.0 | 1.07 |
| strings/str-eq | 1277.9 | opt | 2531.9 | 0.50 |
| strings/token-count | 1963.6 | globals | 2123.4 | 0.92 |

## Compile time (never inside an execution number)

| benchmark | vl build | vl build -O3 | rustc -O |
|---|--:|--:|--:|
| algorithms/binarytrees | 8.6 | 216.6 | 147.6 |
| algorithms/dispatch-table | 9.5 | 213.5 | 140.4 |
| algorithms/lambda-hot | 9.6 | 223.0 | 145.5 |
| algorithms/mandelbrot | 34.1 | 788.4 | 169.8 |
| algorithms/map-filter-reduce | 43.3 | 219.3 | 207.7 |
| algorithms/nbody | 65.9 | 225.2 | 207.3 |
| algorithms/spectralnorm | 7.9 | 215.8 | 190.3 |
| algorithms/value-call | 64.2 | 225.0 | 108.3 |
| arith/bitcount | 45.5 | 603.0 | 91.6 |
| arith/bitops | 7.3 | 596.6 | 91.1 |
| arith/convert | 23.9 | 233.6 | 92.6 |
| arith/f64-accum | 6.9 | 224.5 | 79.2 |
| arith/floatops | 8.6 | 622.9 | 87.9 |
| arith/i32-accum | 34.9 | 237.6 | 95.2 |
| arith/i64-accum | 6.7 | 229.1 | 93.7 |
| arith/intdivmod | 7.5 | 215.8 | 87.3 |
| arith/mixed-width | 7.2 | 645.9 | 90.1 |
| arrays/binsearch | 8.0 | 240.1 | 117.8 |
| arrays/fill-sum | 29.4 | 802.7 | 111.5 |
| arrays/matmul | 48.2 | 209.9 | 145.8 |
| arrays/push-growth | 7.4 | 223.9 | 114.0 |
| arrays/push-known-size | 11.8 | 714.5 | 90.8 |
| arrays/reverse-inplace | 24.4 | 725.2 | 117.9 |
| arrays/sort-heap | 25.4 | 777.6 | 131.7 |
| arrays/struct-aos | 24.5 | 708.0 | 111.3 |
| arrays/struct-soa | 7.3 | 730.5 | 112.7 |
| collections/live-set-churn | 7.2 | 206.8 | 116.5 |
| collections/map-i32 | 33.1 | 250.8 | 258.8 |
| collections/map-string | 7.4 | 273.3 | 278.5 |
| collections/record-sort | 25.0 | 919.9 | 235.5 |
| collections/set-ops | 65.5 | 221.3 | 307.2 |
| collections/struct-alloc | 23.8 | 593.6 | 105.6 |
| collections/struct-array-scan | 29.5 | 681.3 | 117.6 |
| collections/struct-field | 6.8 | 238.2 | 94.5 |
| collections/word-freq | 7.4 | 213.3 | 318.7 |
| recursion/ackermann | 27.2 | 211.2 | 87.8 |
| recursion/deeprec | 7.8 | 236.8 | 88.0 |
| recursion/fib | 7.0 | 206.5 | 82.7 |
| recursion/flatcall | 6.6 | 207.7 | 87.2 |
| recursion/flatcall-inlined | 7.3 | 217.3 | 85.0 |
| recursion/mutual | 7.3 | 211.1 | 100.6 |
| recursion/tailcall | 7.3 | 208.6 | 95.7 |
| recursion/treewalk | 6.6 | 213.5 | 111.5 |
| strings/char-scan | 32.8 | 251.8 | 127.9 |
| strings/f64-format | 8.8 | 214.9 | - |
| strings/int-format | 8.5 | 283.4 | 126.0 |
| strings/json-parse | 10.5 | 228.8 | - |
| strings/json-render | 9.3 | 230.1 | - |
| strings/keyword-match | 28.0 | 245.6 | 147.1 |
| strings/slice-extract | 13.9 | 244.5 | 141.9 |
| strings/str-build | 55.0 | 278.1 | - |
| strings/str-eq | 7.2 | 738.1 | 176.6 |
| strings/substr-search | 36.2 | 227.1 | 230.0 |
| strings/token-count | 7.5 | 791.3 | 146.7 |
| strings/utf8-decode | 11.6 | 295.2 | - |
| unions/arm-read | 8.8 | 236.2 | - |
| unions/arm-read-bound | 8.2 | 261.3 | - |
| unions/arm-read-wide | 7.8 | 774.1 | - |

## Failures

| benchmark | what | status | error |
|---|---|---|---|
| strings/f64-format | rust | ABSENT | `` |
| strings/json-parse | rust | ABSENT | `` |
| strings/json-render | rust | ABSENT | `` |
| strings/str-build | rust | ABSENT | `` |
| strings/utf8-decode | rust | ABSENT | `` |
| unions/arm-read | rust | ABSENT | `` |
| unions/arm-read-bound | rust | ABSENT | `` |
| unions/arm-read-wide | rust | ABSENT | `` |

## VOID benchmarks (excluded)

- **collections/id-table** — VL-only A/B with no Rust/JS/Python counterparts; run the two .vl files by hand as described in notes.
- **strings/concat-build** — ADVERSARIAL AUDIT: cross-language ratio is unusable. The Rust column measures NOTHING — min-of-7 pinned wall time is 4.6ms, BELOW the 6.8ms empty-Rust-program startup baseline. deno reads 56.0ms (34% launcher) and python3 71.5ms (17% launcher); VL reads 1730ms. No REPS value fixes this: work is linear in REPS for Rust/JS/Py but VL is O(n^2) in N and linear in REPS, so REPS x20 puts Rust at ~92ms (still under the 200ms floor) and VL at ~34s. The VL-INTERNAL finding survives and should still be reported: doubling N multiplies VL by ~3.5x (O(n^2)) while Rust/JS/Python stay ~1.6-1.9x (O(n)) — VL's

