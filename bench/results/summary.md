# VL cross-runtime benchmark results (PRELIMINARY)

Generated 2026-11-29T04:55:53 by `bench/run.sh`. **PRELIMINARY** — other work may have been on the
machine during this sweep. Re-run `bench/run.sh` on an idle box for authoritative numbers.

| | |
|---|---|
| reps per configuration | 5 (median reported; min/max in results.json) |
| cpu pinning | `taskset -c none` |
| rustc | rustc 1.97.0 (2d8144b78 2026-07-07) |
| deno | deno 2.9.6 (stable, release, x86_64-unknown-linux-gnu) |
| vl repo commit | eebe27fc8 |
| VL execution | prebuilt `.wasm` (`vl run x.wasm`); compile time is a separate column |
| ratios | computed on **startup-subtracted** times |

## Startup baseline (empty program)

| runtime | median ms |
|---|---|
| rust | 3.77 |
| vl | 5.02 |
| vl-run-src | 28.04 |
| deno | 17.73 |

`vl-run-src` is compile+run of an empty program in one process; `vl` is a prebuilt module.

## Noise floor

| runtime | bench | first median ms | repeat median ms | spread |
|---|---|---|---|---|
| vl | arith/i32-accum | 816.58 | 821.70 | 0.6% |
| rust | arith/i32-accum | 91.42 | 90.14 | 1.4% |
| deno | arith/i32-accum | 539.68 | 521.31 | 3.4% |

Within-configuration (max-min)/median across every measured run: p50 7.2%, p90 18.9%, p99 48.5%.

Outliers (a single sample >1.5x its own configuration's median): **5 of 1550 samples**, affecting 4 of 310 configurations. Almost every affected configuration has exactly ONE such sample, i.e. this is isolated interference from unrelated work on the box rather than broad noise — which is why the median of 5 absorbs it and why the `vl/deno(min)` column below should agree with `vl/deno`. Where they disagree, believe neither and re-run.

**Noise floor taken as 7.2%.** Differences smaller than this are not differences.

## Results

Times are medians in **ms**, startup-subtracted. `vl/rust` is HEADROOM, not a loss.

| benchmark | rust | vl | vl -O | vl -O3 | deno | V8←VL | vl/rust | vl/deno | vl/deno(min) | V8←VL/deno | verdict | flags |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|---|
| strings/str-eq | 73.8 | 1445.6 | 1568.2 | 1381.2 | 216.7 | 772.0 | 19.60 | 6.67 | 6.42 | 3.56 | PRIORITY-LOSS | RUST-GAP-20x, O-WORSE-THAN-O3-1.14x |
| strings/substr-search | 58.2 | 798.3 | 955.3 | 880.9 | 204.7 | 844.1 | 13.73 | 3.90 | 3.93 | 4.12 | PRIORITY-LOSS | RUST-GAP-14x, OPT-LOSES-1.10x |
| arrays/reverse-inplace | 237.7 | 2698.9 | 2674.0 | 2622.1 | 740.0 | 2428.2 | 11.35 | 3.65 | 3.70 | 3.28 | PRIORITY-LOSS | RUST-GAP-11x |
| arrays/matmul | 182.3 | 2340.2 | 2297.8 | 2338.3 | 873.9 | 1771.4 | 12.84 | 2.68 | 2.68 | 2.03 | PRIORITY-LOSS | RUST-GAP-13x |
| arrays/struct-soa | 155.1 | 1575.6 | 1620.7 | 1577.7 | 687.7 | 1002.0 | 10.16 | 2.29 | 2.36 | 1.46 | PRIORITY-LOSS | RUST-GAP-10x |
| collections/live-set-churn | 62.7 | 550.7 | 191.5 | 198.2 | 240.9 | 179.8 | 8.78 | 2.29 | 2.26 | 0.75 | PRIORITY-LOSS | O3-GAP-2.78x |
| arrays/fill-sum | 140.0 | 1432.0 | 1557.0 | 1534.5 | 635.5 | 1230.6 | 10.23 | 2.25 | 2.22 | 1.94 | PRIORITY-LOSS | RUST-GAP-10x, OPT-LOSES-1.07x |
| arrays/push-known-size | 69.3 | 339.2 | 343.1 | 343.5 | 210.6 | 189.0 | 4.89 | 1.61 | 1.71 | 0.90 | LOSS |  |
| collections/set-ops | 536.5 | 877.9 | 868.8 | 843.9 | 554.0 | 460.3 | 1.64 | 1.58 | 1.57 | 0.83 | LOSS |  |
| arith/i32-accum | 87.6 | 811.6 | 440.4 | 401.4 | 522.0 | 864.2 | 9.26 | 1.55 | 1.53 | 1.66 | LOSS | IDIOM-GAP-3.65x(opt), O3-GAP-2.02x |
| recursion/treewalk | 546.2 | 1294.2 | 2610.8 | 2869.5 | 859.2 | 1029.0 | 2.37 | 1.51 | 1.23 | 1.20 | LOSS | O3-REGRESSION-2.22x, OPT-LOSES-2.02x |
| algorithms/lambda-hot | 184.4 | 459.3 | 322.8 | 326.0 | 309.4 | 399.4 | 2.49 | 1.48 | 1.50 | 1.29 | LOSS | O3-GAP-1.41x |
| algorithms/spectralnorm | 1528.3 | 3668.8 | 3961.5 | 3286.9 | 2522.4 | 2767.6 | 2.40 | 1.45 | 1.50 | 1.10 | LOSS | O-WORSE-THAN-O3-1.21x |
| strings/int-format | 648.7 | 1640.7 | 1680.1 | 1597.8 | 1144.7 | 1501.9 | 2.53 | 1.43 | 1.43 | 1.31 | LOSS |  |
| arith/convert | 471.7 | 900.4 | 961.9 | 929.2 | 638.8 | 4226.3 | 1.91 | 1.41 | 1.44 | 6.62 | LOSS |  |
| arrays/sort-heap | 492.7 | 1121.2 | 797.5 | 758.7 | 809.3 | 537.5 | 2.28 | 1.39 | 1.38 | 0.66 | LOSS | O3-GAP-1.48x |
| collections/map-string | 723.3 | 1320.7 | 1312.3 | 1187.3 | 1013.9 | 717.7 | 1.83 | 1.30 | 1.21 | 0.71 | LOSS | O-WORSE-THAN-O3-1.11x |
| recursion/flatcall | 1517.0 | 2303.1 | 2204.5 | 2215.6 | 1838.6 | 2284.2 | 1.52 | 1.25 | 1.22 | 1.24 | LOSS |  |
| recursion/flatcall-inlined | 1533.7 | 2233.4 | 2232.9 | 2240.8 | 1850.4 | 2259.5 | 1.46 | 1.21 | 1.22 | 1.22 | PAR |  |
| recursion/mutual | 880.4 | 1241.1 | 1243.6 | 1241.4 | 1036.0 | 1066.6 | 1.41 | 1.20 | 1.20 | 1.03 | PAR |  |
| collections/struct-alloc | 1084.2 | 747.5 | 705.6 | 733.2 | 624.8 | 425.4 | 0.69 | 1.20 | 1.21 | 0.68 | PAR |  |
| algorithms/nbody | 2155.6 | 4530.5 | 4630.8 | 4407.5 | 3849.8 | 3088.3 | 2.10 | 1.18 | 1.20 | 0.80 | PAR |  |
| algorithms/dispatch-table | 252.2 | 617.7 | 459.6 | 452.2 | 559.2 | 983.4 | 2.45 | 1.10 | 1.11 | 1.76 | PAR | O3-GAP-1.37x |
| collections/struct-field | 708.6 | 1524.4 | 642.8 | 638.0 | 1413.5 | 797.5 | 2.15 | 1.08 | 1.07 | 0.56 | PAR | O3-GAP-2.39x |
| collections/word-freq | 338.4 | 1170.4 | 1150.2 | 1074.5 | 1088.5 | 668.9 | 3.46 | 1.08 | 0.99 | 0.61 | PAR | IDIOM-GAP-1.42x(opt) |
| arith/floatops | 754.4 | 571.1 | 577.4 | 570.1 | 534.8 | 769.6 | 0.76 | 1.07 | 1.09 | 1.44 | PAR |  |
| arith/intdivmod | 365.3 | 723.4 | 718.1 | 712.7 | 691.4 | 701.4 | 1.98 | 1.05 | 1.04 | 1.01 | PAR | IDIOM-GAP-2.00x(opt) |
| algorithms/mandelbrot | 4136.2 | 4743.1 | 4960.1 | 4262.5 | 4540.0 | 7513.3 | 1.15 | 1.04 | 1.07 | 1.65 | PAR | O-WORSE-THAN-O3-1.16x |
| arrays/struct-aos | 341.0 | 1186.5 | 1349.6 | 1317.8 | 1185.8 | 1149.6 | 3.48 | 1.00 | 1.03 | 0.97 | PAR | OPT-LOSES-1.11x |
| arith/bitops | 453.0 | 482.1 | 482.4 | 474.8 | 494.7 | 673.8 | 1.06 | 0.97 | 1.00 | 1.36 | PAR |  |
| arith/f64-accum | 842.3 | 828.3 | 824.1 | 832.2 | 851.5 | 1308.1 | 0.98 | 0.97 | 0.98 | 1.54 | PAR |  |
| arith/i64-accum | 177.7 | 842.0 | 390.1 | 467.4 | 899.7 | 1204.8 | 4.74 | 0.94 | 0.91 | 1.34 | PAR | O3-GAP-1.80x, O3-WORSE-THAN-O-1.20x |
| strings/char-scan | 440.4 | 2468.0 | 1824.4 | 1799.9 | 2700.5 | 2123.4 | 5.60 | 0.91 | 0.90 | 0.79 | PAR | IDIOM-GAP-1.18x(globals), O3-GAP-1.37x |
| strings/slice-extract | 479.4 | 1778.5 | 1955.6 | 1932.1 | 1946.7 | 2748.6 | 3.71 | 0.91 | 0.94 | 1.41 | PAR | OPT-LOSES-1.09x |
| algorithms/binarytrees | 6312.7 | 6193.3 | 6251.5 | 6233.4 | 6836.0 | 4130.1 | 0.98 | 0.91 | 1.15 | 0.60 | PAR |  |
| arrays/binsearch | 1381.3 | 1726.6 | 1844.5 | 1814.0 | 2112.1 | 1543.9 | 1.25 | 0.82 | 0.81 | 0.73 | PAR | OPT-LOSES-1.05x |
| arith/mixed-width | 280.2 | 321.1 | 722.8 | 754.5 | 398.5 | 763.5 | 1.15 | 0.81 | 0.81 | 1.92 | PAR | O3-REGRESSION-2.35x, OPT-LOSES-2.25x |
| recursion/ackermann | 2703.9 | 3761.2 | 3742.2 | 3874.7 | 5267.6 | 1271.9 | 1.39 | 0.71 | 0.72 | 0.24 | WIN |  |
| recursion/deeprec | 5750.2 | 6867.6 | 6684.5 | 6692.3 | 9853.2 | 1723.1 | 1.19 | 0.70 | 0.69 | 0.17 | WIN |  |
| algorithms/map-filter-reduce | 197.6 | 921.8 | 794.1 | 805.6 | 1388.6 | 690.5 | 4.67 | 0.66 | 0.62 | 0.50 | WIN |  |
| recursion/fib | 968.1 | 1552.6 | 1560.3 | 1517.1 | 2383.8 | 966.9 | 1.60 | 0.65 | 0.65 | 0.41 | WIN |  |
| arrays/push-growth | 173.6 | 834.1 | 793.6 | 785.1 | 1295.7 | 609.4 | 4.81 | 0.64 | 0.65 | 0.47 | WIN |  |
| strings/token-count | 473.4 | 2213.4 | 2114.4 | 2427.3 | 3717.3 | 2216.1 | 4.68 | 0.60 | 0.60 | 0.60 | WIN | O3-WORSE-THAN-O-1.15x |
| arith/bitcount | 348.1 | 240.9 | 287.6 | 270.3 | 491.7 | 293.0 | 0.69 | 0.49 | 0.50 | 0.60 | WIN | OPT-LOSES-1.12x |
| collections/struct-array-scan | 180.1 | 515.3 | 722.0 | 723.2 | 1124.7 | 641.3 | 2.86 | 0.46 | 0.53 | 0.57 | WIN | O3-REGRESSION-1.40x, OPT-LOSES-1.40x |
| collections/map-i32 | 543.5 | 618.7 | 691.9 | 702.1 | 1430.1 | 467.3 | 1.14 | 0.43 | 0.42 | 0.33 | WIN | OPT-LOSES-1.12x |
| recursion/tailcall | 185.6 | 935.2 | 937.2 | 951.2 | 9300.5 | 745.6 | 5.04 | 0.10 | 0.10 | 0.08 | WIN |  |

## Extra VL spellings (opt.vl / toplevel.vl / globals.vl / ...)

A gap between `main.vl` and a hand-spelled variant is a **defect to file**, never a tip.

| benchmark | vl (idiomatic) | variant | variant ms | idiomatic/variant |
|---|--:|---|--:|--:|
| algorithms/lambda-hot | 459.3 | opt | 434.7 | 1.06 |
| arith/f64-accum | 828.3 | main_global | 818.7 | 1.01 |
| arith/i32-accum | 811.6 | opt | 222.2 | 3.65 |
| arith/i64-accum | 842.0 | main_global | 841.7 | 1.00 |
| arith/intdivmod | 723.4 | opt | 361.1 | 2.00 |
| arrays/fill-sum | 1432.0 | toplevel | 1437.3 | 1.00 |
| arrays/matmul | 2340.2 | opt | 2260.9 | 1.04 |
| arrays/push-known-size | 339.2 | opt | 328.3 | 1.03 |
| arrays/reverse-inplace | 2698.9 | toplevel | 2817.2 | 0.96 |
| arrays/sort-heap | 1121.2 | opt | 1098.0 | 1.02 |
| collections/map-i32 | 618.7 | toplevel | 607.7 | 1.02 |
| collections/struct-array-scan | 515.3 | opt | 782.1 | 0.66 |
| collections/struct-field | 1524.4 | toplevel | 1628.0 | 0.94 |
| collections/word-freq | 1170.4 | opt | 826.5 | 1.42 |
| recursion/deeprec | 6867.6 | opt | 6772.5 | 1.01 |
| recursion/flatcall | 2303.1 | opt | 2259.8 | 1.02 |
| recursion/tailcall | 935.2 | opt | 926.8 | 1.01 |
| strings/char-scan | 2468.0 | globals | 2096.1 | 1.18 |
| strings/slice-extract | 1778.5 | opt | 1558.7 | 1.14 |
| strings/str-eq | 1445.6 | opt | 2948.3 | 0.49 |
| strings/token-count | 2213.4 | globals | 2009.9 | 1.10 |

## Compile time (never inside an execution number)

| benchmark | vl build | vl build -O3 | rustc -O |
|---|--:|--:|--:|
| algorithms/binarytrees | 80.1 | 730.8 | 148.1 |
| algorithms/dispatch-table | 27.1 | 445.5 | 155.7 |
| algorithms/lambda-hot | 25.7 | 437.1 | 148.7 |
| algorithms/mandelbrot | 25.8 | 488.7 | 169.4 |
| algorithms/map-filter-reduce | 39.9 | 475.6 | 238.1 |
| algorithms/nbody | 35.3 | 521.9 | 202.4 |
| algorithms/spectralnorm | 30.2 | 496.0 | 183.7 |
| arith/bitcount | 22.0 | 385.4 | 96.2 |
| arith/bitops | 23.4 | 385.4 | 97.5 |
| arith/convert | 23.3 | 381.5 | 102.0 |
| arith/f64-accum | 26.7 | 358.4 | 89.5 |
| arith/floatops | 22.8 | 386.3 | 109.6 |
| arith/i32-accum | 22.3 | 376.3 | 101.2 |
| arith/i64-accum | 23.2 | 358.7 | 97.3 |
| arith/intdivmod | 22.3 | 359.7 | 107.4 |
| arith/mixed-width | 21.1 | 363.7 | 93.3 |
| arrays/binsearch | 25.4 | 434.0 | 117.5 |
| arrays/fill-sum | 24.6 | 426.1 | 112.8 |
| arrays/matmul | 24.9 | 456.0 | 151.1 |
| arrays/push-growth | 24.2 | 427.3 | 116.5 |
| arrays/push-known-size | 25.7 | 482.6 | 107.9 |
| arrays/reverse-inplace | 24.8 | 439.8 | 122.2 |
| arrays/sort-heap | 27.2 | 450.7 | 151.4 |
| arrays/struct-aos | 25.2 | 419.0 | 124.4 |
| arrays/struct-soa | 24.3 | 451.1 | 134.6 |
| collections/live-set-churn | 74.4 | 673.4 | 116.8 |
| collections/map-i32 | 24.4 | 432.5 | 254.0 |
| collections/map-string | 76.2 | 701.2 | 266.4 |
| collections/set-ops | 73.2 | 751.3 | 313.4 |
| collections/struct-alloc | 26.2 | 382.3 | 101.8 |
| collections/struct-array-scan | 26.0 | 397.9 | 128.5 |
| collections/struct-field | 27.4 | 453.9 | 110.3 |
| collections/word-freq | 85.0 | 849.2 | 351.1 |
| recursion/ackermann | 24.6 | 407.2 | 105.3 |
| recursion/deeprec | 28.6 | 377.6 | 99.6 |
| recursion/fib | 25.1 | 418.0 | 102.7 |
| recursion/flatcall | 29.2 | 397.0 | 107.8 |
| recursion/flatcall-inlined | 26.0 | 400.3 | 128.4 |
| recursion/mutual | 33.8 | 405.6 | 103.7 |
| recursion/tailcall | 25.5 | 415.4 | 112.8 |
| recursion/treewalk | 30.5 | 486.3 | 125.1 |
| strings/char-scan | 32.2 | 460.3 | 151.2 |
| strings/int-format | 88.0 | 730.0 | 143.2 |
| strings/slice-extract | 37.6 | 465.7 | 168.1 |
| strings/str-eq | 27.4 | 545.0 | 186.7 |
| strings/substr-search | 27.6 | 508.9 | 202.3 |
| strings/token-count | 37.9 | 476.6 | 152.2 |

## Failures

None — every benchmark built and ran in every language.

## VOID benchmarks (excluded)

- **collections/id-table** — VL-only A/B with no Rust/JS/Python counterparts; run the three .vl files by hand as described in notes.
- **strings/concat-build** — ADVERSARIAL AUDIT: cross-language ratio is unusable. The Rust column measures NOTHING — min-of-7 pinned wall time is 4.6ms, BELOW the 6.8ms empty-Rust-program startup baseline. deno reads 56.0ms (34% launcher) and python3 71.5ms (17% launcher); VL reads 1730ms. No REPS value fixes this: work is linear in REPS for Rust/JS/Py but VL is O(n^2) in N and linear in REPS, so REPS x20 puts Rust at ~92ms (still under the 200ms floor) and VL at ~34s. The VL-INTERNAL finding survives and should still be reported: doubling N multiplies VL by ~3.5x (O(n^2)) while Rust/JS/Python stay ~1.6-1.9x (O(n)) — VL's

