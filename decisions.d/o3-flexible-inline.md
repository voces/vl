## `wasm-opt` runs on at most four threads (2026-09-24) — plumb compile perf, D2311

### -O3 adds binaryen flexible inline size 40 (coordinator ruled, 2026-12-05) — PERF-4

The release profile (`-O3`, `compiler/opt_scan.vl:RELEASE_PASSES`) passes binaryen
`--flexible-inline-max-function-size 40`; `-O` is unchanged.

- Why `-O3` takes it: `-O3` is the speed profile. Measured on the 56 benchmarks at `-O3`: guest
  fuel falls on five (json-parse −2.16%, json-render −0.97%, f64-format −0.54%, map-string −0.41%,
  set-ops −0.33%) and moves on no other, json-parse's wall time falls about 14%, and module size
  rises 1.38% in total (json-parse +3.7%). The speed profile accepts that size.
- Why not `-O`: binaryen honours the flexible size only at optimize level 3, so under `-O` the flag
  changes no byte (measured: identical modules, every bench 0.00%).
- It reverses with one line.

**Ruled by** the coordinator (2026-12-05). The owner may overrule.
