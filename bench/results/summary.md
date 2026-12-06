# VL cross-runtime benchmark results (PRELIMINARY)

Generated 2026-12-06T00:30:09 by `bench/run.sh`. **PRELIMINARY** — other work may have been on the
machine during this sweep. Re-run `bench/run.sh` on an idle box for authoritative numbers.

| | |
|---|---|
| reps per configuration | 5 (median reported; min/max in results.json) |
| cpu pinning | `taskset -c 2-5` |
| rustc | rustc 1.97.0 (2d8144b78 2026-07-07) |
| deno | deno 2.9.6 (stable, release, x86_64-unknown-linux-gnu) |
| vl repo commit | 407fc91bb2 |
| VL execution | prebuilt `.wasm` (`vl run x.wasm`); compile time is a separate column |
| ratios | computed on **startup-subtracted** times |

## Startup baseline (empty program)

| runtime | median ms |
|---|---|
| rust | 3.84 |
| vl | 5.15 |
| vl-run-src | 5.11 |
| deno | 15.40 |

`vl-run-src` is compile+run of an empty program in one process; `vl` is a prebuilt module.

## Noise floor

| runtime | bench | first median ms | repeat median ms | spread |
|---|---|---|---|---|
| vl | arith/i32-accum | 290.68 | 266.62 | 8.3% |
| rust | arith/i32-accum | 80.95 | 77.41 | 4.4% |
| deno | arith/i32-accum | 484.24 | 476.75 | 1.5% |

Within-configuration (max-min)/median across every measured run: p50 9.2%, p90 35.4%, p99 88.0%.

Outliers (a single sample >1.5x its own configuration's median): **23 of 2060 samples**, affecting 22 of 412 configurations. Almost every affected configuration has exactly ONE such sample, i.e. this is isolated interference from unrelated work on the box rather than broad noise — which is why the median of 5 absorbs it and why the `vl/deno(min)` column below should agree with `vl/deno`. Where they disagree, believe neither and re-run.

**Noise floor taken as 9.2%.** Differences smaller than this are not differences.

## Results

Times are medians in **ms**, startup-subtracted. `vl/rust` is HEADROOM, not a loss.

| benchmark | rust | vl | vl -O | vl -O3 | deno | V8←VL | V8 TF←VL | vl/rust | vl/deno | vl/deno(min) | V8←VL/deno | V8 TF←VL/deno | verdict | flags |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|---|
| strings/str-eq | 73.7 | 1127.9 | 1146.0 | 1054.5 | 167.7 | 642.1 | 616.2 | 15.30 | 6.73 | 6.76 | 3.83 | 3.67 | PRIORITY-LOSS | RUST-GAP-15x |
| strings/json-render | - | 192.2 | 197.5 | 221.0 | 43.4 | 103.3 | 129.1 | - | 4.43 | 4.51 | 2.38 | 2.98 | PRIORITY-LOSS | O3-REGRESSION-1.15x, O3-WORSE-THAN-O-1.12x, STARTUP>26%(deno) |
| strings/substr-search | 50.2 | 649.1 | 669.3 | 657.5 | 173.3 | 618.6 | 286.9 | 12.92 | 3.75 | 4.00 | 3.57 | 1.66 | PRIORITY-LOSS | RUST-GAP-13x |
| strings/json-parse | - | 103.4 | 99.9 | 97.3 | 33.0 | 52.5 | 124.3 | - | 3.13 | 2.98 | 1.59 | 3.76 | PRIORITY-LOSS | STARTUP>31%(deno) |
| arrays/reverse-inplace | 232.1 | 1964.7 | 1958.5 | 2009.6 | 644.0 | 1695.0 | 525.4 | 8.47 | 3.05 | 2.99 | 2.63 | 0.82 | PRIORITY-LOSS |  |
| arrays/matmul | 176.4 | 1950.5 | 1937.0 | 1923.8 | 725.4 | 1549.6 | 621.6 | 11.06 | 2.69 | 2.69 | 2.14 | 0.86 | PRIORITY-LOSS | RUST-GAP-11x |
| strings/f64-format | - | 281.9 | 274.3 | 276.2 | 131.9 | 192.9 | 176.6 | - | 2.14 | 2.13 | 1.46 | 1.34 | PRIORITY-LOSS | STARTUP>10%(deno) |
| collections/set-ops | 580.7 | 976.3 | 774.3 | 710.5 | 485.2 | 450.4 | 375.1 | 1.68 | 2.01 | 1.62 | 0.93 | 0.77 | PRIORITY-LOSS | O3-GAP-1.37x |
| arrays/struct-soa | 252.5 | 1210.4 | 1236.0 | 1292.0 | 737.0 | 778.2 | 412.7 | 4.79 | 1.64 | 1.63 | 1.06 | 0.56 | LOSS |  |
| arrays/push-known-size | 69.2 | 296.8 | 309.3 | 306.7 | 181.9 | 163.8 | 168.5 | 4.29 | 1.63 | 1.66 | 0.90 | 0.93 | LOSS |  |
| strings/int-format | 526.6 | 1438.1 | 1373.5 | 1397.7 | 903.1 | 1246.4 | 691.5 | 2.73 | 1.59 | 1.51 | 1.38 | 0.77 | LOSS |  |
| arrays/fill-sum | 251.9 | 1089.3 | 1186.2 | 1208.6 | 688.1 | 827.3 | 639.5 | 4.32 | 1.58 | 1.62 | 1.20 | 0.93 | LOSS | OPT-LOSES-1.09x |
| collections/struct-alloc | 1048.6 | 810.1 | 663.9 | 662.4 | 546.0 | 395.7 | 405.9 | 0.77 | 1.48 | 1.26 | 0.72 | 0.74 | LOSS | O3-GAP-1.22x |
| arith/convert | 418.1 | 748.9 | 734.6 | 747.9 | 570.7 | 3572.1 | 949.9 | 1.79 | 1.31 | 1.33 | 6.26 | 1.66 | LOSS |  |
| arrays/sort-heap | 419.8 | 960.6 | 761.3 | 766.1 | 746.0 | 473.2 | 471.1 | 2.29 | 1.29 | 1.30 | 0.63 | 0.63 | LOSS | O3-GAP-1.25x |
| algorithms/nbody | 1740.5 | 3882.8 | 3979.1 | 3630.2 | 3111.9 | 2573.6 | 2558.5 | 2.23 | 1.25 | 1.23 | 0.83 | 0.82 | PAR |  |
| recursion/flatcall-inlined | 1244.6 | 1852.9 | 1842.1 | 1865.2 | 1511.6 | 1906.2 | 1580.5 | 1.49 | 1.23 | 1.22 | 1.26 | 1.05 | PAR |  |
| recursion/mutual | 734.4 | 1049.7 | 1073.9 | 1046.6 | 865.8 | 918.5 | 889.2 | 1.43 | 1.21 | 1.22 | 1.06 | 1.03 | PAR |  |
| algorithms/spectralnorm | 1280.6 | 2506.7 | 3278.2 | 2654.4 | 2130.1 | 2303.5 | 1650.9 | 1.96 | 1.18 | 1.15 | 1.08 | 0.78 | PAR | OPT-LOSES-1.06x, O-WORSE-THAN-O3-1.23x |
| recursion/treewalk | 650.9 | 953.4 | 1006.4 | 812.8 | 821.2 | 1085.7 | 895.2 | 1.46 | 1.16 | 1.07 | 1.32 | 1.09 | PAR | O3-GAP-1.17x, O-WORSE-THAN-O3-1.24x |
| recursion/flatcall | 1259.6 | 1829.6 | 1840.6 | 1864.4 | 1578.7 | 1865.6 | 1539.6 | 1.45 | 1.16 | 1.20 | 1.18 | 0.98 | PAR |  |
| algorithms/binarytrees | 5397.8 | 7267.0 | 7324.7 | 7235.5 | 6762.5 | 4705.5 | 5143.3 | 1.35 | 1.07 | 1.06 | 0.70 | 0.76 | PAR |  |
| strings/utf8-decode | - | 387.7 | 392.4 | 347.1 | 363.8 | 308.2 | 286.6 | - | 1.07 | 1.08 | 0.85 | 0.79 | PAR | O-WORSE-THAN-O3-1.13x |
| arith/floatops | 614.8 | 504.6 | 503.9 | 498.2 | 478.2 | 659.3 | 552.7 | 0.82 | 1.06 | 1.12 | 1.38 | 1.16 | PAR |  |
| algorithms/lambda-hot | 148.6 | 297.6 | 256.3 | 260.8 | 283.7 | 295.2 | 211.8 | 2.00 | 1.05 | 1.11 | 1.04 | 0.75 | PAR | IDIOM-GAP-1.40x(opt) |
| collections/word-freq | 273.0 | 848.1 | 922.5 | 872.7 | 835.2 | 501.7 | 430.2 | 3.11 | 1.02 | 1.02 | 0.60 | 0.52 | PAR | IDIOM-GAP-1.28x(opt) |
| algorithms/mandelbrot | 3223.7 | 3527.7 | 3386.6 | 3504.9 | 3474.4 | 4306.1 | 3544.6 | 1.09 | 1.02 | 1.01 | 1.24 | 1.02 | PAR |  |
| collections/map-string | 862.2 | 1416.0 | 1401.2 | 1042.7 | 1402.5 | 856.9 | 715.4 | 1.64 | 1.01 | 1.18 | 0.61 | 0.51 | PAR | O3-GAP-1.36x, O-WORSE-THAN-O3-1.34x |
| arith/bitops | 390.6 | 414.6 | 413.1 | 409.5 | 414.6 | 595.8 | 419.4 | 1.06 | 1.00 | 1.02 | 1.44 | 1.01 | PAR |  |
| arith/intdivmod | 316.3 | 619.5 | 643.6 | 614.5 | 629.2 | 766.2 | 626.0 | 1.96 | 0.98 | 1.00 | 1.22 | 0.99 | PAR | IDIOM-GAP-1.87x(opt) |
| arith/f64-accum | 574.1 | 558.3 | 551.5 | 548.1 | 574.7 | 659.3 | 564.2 | 0.97 | 0.97 | 0.98 | 1.15 | 0.98 | PAR |  |
| algorithms/dispatch-table | 195.2 | 435.9 | 371.9 | 370.7 | 468.0 | 678.7 | 268.8 | 2.23 | 0.93 | 0.98 | 1.45 | 0.57 | PAR | O3-GAP-1.18x |
| strings/char-scan | 317.4 | 1796.4 | 1454.4 | 1452.5 | 2050.3 | 1759.8 | 1170.7 | 5.66 | 0.88 | 0.89 | 0.86 | 0.57 | PAR | O3-GAP-1.24x |
| strings/slice-extract | 385.3 | 1457.8 | 1780.8 | 1821.5 | 1728.8 | 2242.6 | 1092.7 | 3.78 | 0.84 | 0.87 | 1.30 | 0.63 | PAR | O3-REGRESSION-1.25x, OPT-LOSES-1.22x |
| collections/live-set-churn | 56.0 | 214.9 | 178.9 | 202.4 | 268.8 | 169.6 | 120.9 | 3.84 | 0.80 | 0.96 | 0.63 | 0.45 | WIN | O3-WORSE-THAN-O-1.13x |
| arith/i64-accum | 151.7 | 551.8 | 300.1 | 453.4 | 746.8 | 901.3 | 279.4 | 3.64 | 0.74 | 0.71 | 1.21 | 0.37 | WIN | O3-GAP-1.22x, O3-WORSE-THAN-O-1.51x |
| arrays/binsearch | 1283.5 | 1962.9 | 1661.7 | 2529.8 | 2920.7 | 1818.1 | 1708.4 | 1.53 | 0.67 | 0.62 | 0.62 | 0.58 | WIN | O3-REGRESSION-1.29x, O3-WORSE-THAN-O-1.52x |
| arith/mixed-width | 221.7 | 211.0 | 337.8 | 288.1 | 323.0 | 300.3 | 231.2 | 0.95 | 0.65 | 0.65 | 0.93 | 0.72 | WIN | O3-REGRESSION-1.37x, OPT-LOSES-1.37x, O-WORSE-THAN-O3-1.17x |
| arrays/struct-aos | 312.2 | 1015.0 | 1335.7 | 1655.2 | 1586.6 | 1739.1 | 903.9 | 3.25 | 0.64 | 0.64 | 1.10 | 0.57 | WIN | O3-REGRESSION-1.63x, OPT-LOSES-1.32x, O3-WORSE-THAN-O-1.24x |
| arrays/push-growth | 137.4 | 785.8 | 799.8 | 711.7 | 1254.7 | 539.6 | 414.6 | 5.72 | 0.63 | 0.64 | 0.43 | 0.33 | WIN | O-WORSE-THAN-O3-1.12x |
| arith/i32-accum | 77.1 | 285.5 | 256.5 | 257.7 | 468.8 | 314.9 | 262.4 | 3.70 | 0.61 | 0.58 | 0.67 | 0.56 | WIN | IDIOM-GAP-1.46x(opt) |
| strings/token-count | 543.7 | 1802.2 | 1901.2 | 2021.7 | 2996.7 | 2113.1 | 861.4 | 3.31 | 0.60 | 0.62 | 0.71 | 0.29 | WIN | OPT-LOSES-1.05x |
| recursion/fib | 716.2 | 1115.1 | 1152.0 | 1164.0 | 1884.2 | 677.0 | 887.7 | 1.56 | 0.59 | 0.58 | 0.36 | 0.47 | WIN |  |
| collections/struct-array-scan | 148.4 | 758.6 | 765.4 | 634.5 | 1338.2 | 593.2 | 395.9 | 5.11 | 0.57 | 0.50 | 0.44 | 0.30 | WIN | O3-GAP-1.20x, O-WORSE-THAN-O3-1.21x |
| unions/arm-read-wide | - | 26.8 | 16.9 | 20.6 | 47.7 | 23.9 | 23.2 | - | 0.56 | 0.55 | 0.50 | 0.49 | WIN | O3-GAP-1.30x, O3-WORSE-THAN-O-1.22x, STARTUP>24%(deno), STARTUP>16%(vl) |
| arith/bitcount | 282.7 | 228.3 | 229.4 | 247.2 | 407.6 | 268.3 | 234.1 | 0.81 | 0.56 | 0.53 | 0.66 | 0.57 | WIN |  |
| strings/str-build | - | 40.9 | 42.3 | 39.1 | 80.7 | 31.9 | 45.6 | - | 0.51 | 0.50 | 0.40 | 0.57 | WIN | STARTUP>16%(deno), STARTUP>11%(vl) |
| algorithms/value-call | 258.5 | 470.0 | 394.6 | 255.9 | 936.5 | 754.2 | 305.7 | 1.82 | 0.50 | 0.48 | 0.81 | 0.33 | WIN | O3-GAP-1.84x, O-WORSE-THAN-O3-1.54x |
| algorithms/map-filter-reduce | 237.5 | 858.0 | 867.0 | 958.6 | 1791.3 | 695.5 | 657.1 | 3.61 | 0.48 | 0.51 | 0.39 | 0.37 | WIN | O3-WORSE-THAN-O-1.11x |
| recursion/deeprec | 945.1 | 1639.7 | 1675.5 | 1703.3 | 3725.4 | 826.0 | 813.1 | 1.73 | 0.44 | 0.45 | 0.22 | 0.22 | WIN |  |
| recursion/ackermann | 408.3 | 840.8 | 840.3 | 839.0 | 1946.9 | 383.4 | 630.8 | 2.06 | 0.43 | 0.44 | 0.20 | 0.32 | WIN |  |
| collections/struct-field | 597.2 | 430.8 | 558.9 | 546.2 | 1144.8 | 538.3 | 411.4 | 0.72 | 0.38 | 0.37 | 0.47 | 0.36 | WIN | O3-REGRESSION-1.27x, OPT-LOSES-1.27x |
| collections/map-i32 | 594.9 | 561.8 | 894.4 | 890.0 | 1640.5 | 558.6 | 406.5 | 0.94 | 0.34 | 0.40 | 0.34 | 0.25 | WIN | O3-REGRESSION-1.58x, OPT-LOSES-1.58x |
| unions/arm-read-bound | - | 17.2 | 13.2 | 18.5 | 54.6 | 27.9 | 28.5 | - | 0.31 | 0.32 | 0.51 | 0.52 | WIN | O3-WORSE-THAN-O-1.40x, STARTUP>22%(deno), STARTUP>23%(vl) |
| unions/arm-read | - | 14.0 | 12.6 | 16.9 | 57.4 | 24.0 | 28.1 | - | 0.24 | 0.20 | 0.42 | 0.49 | WIN | O3-REGRESSION-1.20x, O3-WORSE-THAN-O-1.33x, STARTUP>21%(deno), STARTUP>26%(vl) |
| recursion/tailcall | 159.0 | 802.2 | 760.1 | 788.4 | 3847.6 | 612.8 | 624.0 | 5.05 | 0.21 | 0.20 | 0.16 | 0.16 | WIN |  |

## Extra VL spellings (opt.vl / toplevel.vl / globals.vl / ...)

A gap between `main.vl` and a hand-spelled variant is a **defect to file**, never a tip.

| benchmark | vl (idiomatic) | variant | variant ms | idiomatic/variant |
|---|--:|---|--:|--:|
| algorithms/lambda-hot | 297.6 | opt | 213.2 | 1.40 |
| arith/f64-accum | 558.3 | main_global | 557.1 | 1.00 |
| arith/i32-accum | 285.5 | opt | 195.2 | 1.46 |
| arith/i64-accum | 551.8 | main_global | 594.8 | 0.93 |
| arith/intdivmod | 619.5 | opt | 331.9 | 1.87 |
| arrays/fill-sum | 1089.3 | toplevel | 1321.3 | 0.82 |
| arrays/matmul | 1950.5 | opt | 2067.4 | 0.94 |
| arrays/push-known-size | 296.8 | opt | 284.1 | 1.04 |
| arrays/reverse-inplace | 1964.7 | toplevel | 2161.9 | 0.91 |
| arrays/sort-heap | 960.6 | opt | 958.7 | 1.00 |
| collections/map-i32 | 561.8 | toplevel | 854.4 | 0.66 |
| collections/struct-array-scan | 758.6 | opt | 674.8 | 1.12 |
| collections/struct-field | 430.8 | toplevel | 1306.4 | 0.33 |
| collections/word-freq | 848.1 | opt | 661.7 | 1.28 |
| recursion/deeprec | 1639.7 | opt | 2001.8 | 0.82 |
| recursion/flatcall | 1829.6 | opt | 1902.4 | 0.96 |
| recursion/tailcall | 802.2 | opt | 801.2 | 1.00 |
| strings/char-scan | 1796.4 | globals | 1618.1 | 1.11 |
| strings/slice-extract | 1457.8 | opt | 1335.7 | 1.09 |
| strings/str-eq | 1127.9 | opt | 2202.5 | 0.51 |
| strings/token-count | 1802.2 | globals | 1832.7 | 0.98 |

## Compile time (never inside an execution number)

| benchmark | vl build | vl build -O3 | rustc -O |
|---|--:|--:|--:|
| algorithms/binarytrees | 17.8 | 189.9 | 163.0 |
| algorithms/dispatch-table | 6.4 | 213.3 | 178.0 |
| algorithms/lambda-hot | 5.8 | 523.8 | 147.5 |
| algorithms/mandelbrot | 22.8 | 616.8 | 176.3 |
| algorithms/map-filter-reduce | 6.2 | 231.9 | 185.1 |
| algorithms/nbody | 8.1 | 184.5 | 209.6 |
| algorithms/spectralnorm | 5.9 | 210.4 | 186.9 |
| algorithms/value-call | 35.7 | 249.5 | 102.9 |
| arith/bitcount | 6.0 | 527.3 | 100.7 |
| arith/bitops | 18.7 | 200.8 | 109.9 |
| arith/convert | 6.5 | 501.5 | 109.2 |
| arith/f64-accum | 5.6 | 187.6 | 124.5 |
| arith/floatops | 21.4 | 200.2 | 96.9 |
| arith/i32-accum | 5.5 | 473.2 | 107.2 |
| arith/i64-accum | 20.0 | 178.0 | 104.3 |
| arith/intdivmod | 5.5 | 166.5 | 95.2 |
| arith/mixed-width | 5.7 | 209.4 | 100.0 |
| arrays/binsearch | 22.5 | 198.9 | 109.2 |
| arrays/fill-sum | 6.5 | 168.0 | 128.2 |
| arrays/matmul | 5.1 | 184.4 | 142.0 |
| arrays/push-growth | 5.7 | 222.0 | 112.0 |
| arrays/push-known-size | 5.3 | 218.6 | 106.0 |
| arrays/reverse-inplace | 21.7 | 228.5 | 119.1 |
| arrays/sort-heap | 5.7 | 204.6 | 129.7 |
| arrays/struct-aos | 5.5 | 217.1 | 119.9 |
| arrays/struct-soa | 23.8 | 178.0 | 127.8 |
| collections/live-set-churn | 60.5 | 197.3 | 122.3 |
| collections/map-i32 | 6.7 | 559.5 | 240.2 |
| collections/map-string | 6.5 | 197.9 | 293.7 |
| collections/set-ops | 6.9 | 165.0 | 307.6 |
| collections/struct-alloc | 22.3 | 494.9 | 108.5 |
| collections/struct-array-scan | 16.8 | 165.1 | 107.7 |
| collections/struct-field | 21.1 | 163.2 | 99.9 |
| collections/word-freq | 5.9 | 172.0 | 282.8 |
| recursion/ackermann | 5.0 | 176.8 | 95.3 |
| recursion/deeprec | 19.2 | 218.5 | 102.9 |
| recursion/fib | 6.0 | 193.3 | 90.2 |
| recursion/flatcall | 21.1 | 513.0 | 114.5 |
| recursion/flatcall-inlined | 5.0 | 538.6 | 97.7 |
| recursion/mutual | 6.2 | 550.3 | 111.6 |
| recursion/tailcall | 19.4 | 191.5 | 105.3 |
| recursion/treewalk | 5.9 | 615.3 | 132.3 |
| strings/char-scan | 5.7 | 610.7 | 132.5 |
| strings/f64-format | 6.6 | 235.8 | - |
| strings/int-format | 7.3 | 197.8 | 132.8 |
| strings/json-parse | 7.3 | 181.1 | - |
| strings/json-render | 6.5 | 272.8 | - |
| strings/slice-extract | 21.4 | 217.4 | 141.6 |
| strings/str-build | 39.5 | 207.4 | - |
| strings/str-eq | 7.7 | 204.7 | 202.7 |
| strings/substr-search | 5.2 | 198.0 | 183.8 |
| strings/token-count | 5.3 | 201.9 | 247.9 |
| strings/utf8-decode | 16.1 | 256.5 | - |
| unions/arm-read | 5.6 | 232.2 | - |
| unions/arm-read-bound | 5.8 | 208.2 | - |
| unions/arm-read-wide | 5.1 | 205.7 | - |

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

