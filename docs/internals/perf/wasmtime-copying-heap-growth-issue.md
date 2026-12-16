# wasmtime's copying collector grew only when a request could not fit (fixed in wasmtime 52)

Before wasmtime 52, wasmtime grew a `Collector::Copying` heap only when a collection freed less than the pending
allocation. Its grow-or-collect test (`should_collect_first`, `store/gc.rs`) compared the last live
size against half the whole heap, while the copying collector allocates in one semispace, so a
long-lived live set settled on the smallest heap whose semispace barely held it and was re-copied at
every collection. wasmtime 52 grows once a collection leaves the heap half full
(bytecodealliance/wasmtime#15207, #15324). VL took 52 in #13032 and deleted the seed's host-side
workaround (`SeedGcHeadroom`); 52's figures on the repro below are in `gc-heap-policy-2026-09.md`
beside this file.

### Repro (stock CLI)

`repro.wat`: 200,000 linked cells held in a global for the whole run, then 20,000,000 short-lived
cells.

```wat
(module
  (rec (type $cell (struct (field i32) (field (ref null $cell)))))
  (global $sum (export "sum") (mut i32) (i32.const 0))
  (global $keep (mut (ref null $cell)) (ref.null $cell))
  (func $main
    (local $i i32)
    (local $s i32)
    (local $t (ref null $cell))
    (local.set $i (i32.const 0))
    (loop $live
      (global.set $keep (struct.new $cell (local.get $i) (global.get $keep)))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $live (i32.lt_u (local.get $i) (i32.const 200000))))
    (local.set $i (i32.const 0))
    (loop $churn
      (local.set $t (struct.new $cell (local.get $i) (ref.null $cell)))
      (local.set $s (i32.add (local.get $s) (struct.get $cell 0 (local.get $t))))
      (local.set $i (i32.add (local.get $i) (i32.const 1)))
      (br_if $churn (i32.lt_u (local.get $i) (i32.const 20000000))))
    (global.set $sum (local.get $s)))
  (start $main))
```

```sh
for h in 0 16777216 67108864 268435456; do
  WASMTIME_LOG=wasmtime=trace wasmtime run -W gc=y,function-references=y \
    -O gc-heap-initial-size=$h repro.wat 2>&1 | grep -c "Begin copying collection"
  /usr/bin/time -f "%U s  %M KB" wasmtime run -W gc=y,function-references=y \
    -O gc-heap-initial-size=$h repro.wat
done
```

wasmtime 49.0.0 (17830bd3c), x86-64 Linux:

| `gc-heap-initial-size` | collections | user CPU | max RSS |
| --- | --- | --- | --- |
| 0 (default) | 337 | 1.14 s | 31 MB |
| 16 MiB | 321 | 1.09 s | 31 MB |
| 64 MiB | 23 | 0.13 s | 80 MB |
| 256 MiB | 5 | 0.10 s | 277 MB |

The last collection at the default reports the state the heap settled in:

```
============ End GC ===========
     GC heap capacity = 0x01000000 bytes
post-GC live-set size = 0x0061a810 bytes
  GC heap utilization = 38.15%
```

The trace calls this 38% utilization. But the copying collector can only use 8 MiB of that heap at a
time, and the live set fills 76% of it.

A real program hits the same case: an x86 decoder holding a 5.6 MB table for its run collects 943
times per pass from a 0 initial size and 89 times from 64 MiB. Removing the held table (walking
the data instead) cut its runtime by ~20%, and raising the initial heap to 256 MiB cut it by 21%.
