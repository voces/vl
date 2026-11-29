# Fuel charged for allocation: measured, then dropped

START-2 lane, task 2 of the deterministic-gate ruling, 2026-11-29. The coordinator ruled the
close. The bar was stated before the runs: one calibration of `fuel' = fuel + a·count + k·bytes`
must predict held-out wall deltas inside their paired noise band, with the right per-pair sign.
It does not, so the experiment closes as "fuel plus the allocation rows is the gate; no blended
charge". No flag shipped. The harness lived in the scratchpad; nothing here is in the tree.

## Identifying `a` and `k` on controlled programs
Nine synthetic programs share one loop: 16M iterations of 12 arithmetic steps. Each varies one
thing:
- **allocation count** at a fixed size: 0, 1M, 4M and 16M 8-byte records, escaping through a
  list slot so scalar replacement keeps them;
- **bytes** at a fixed 1M allocations: 16 B, 256 B and 4 KB arrays;
- **a live set:** records, or 256 B arrays, kept alive in a 1M-slot ring.

Master's fixpoint (acff6a830) built them. Fuel and the census were read once, and wall was taken
over 11 interleaved rounds.

**A free fit is not identifiable.** Allocation code is itself fuel, so `fuel` and `count` move
together across the family. The fuel coefficient absorbed the allocation cost, and `a` came out
negative (−10 ns).

**The fuel coefficient fixed from the 30 benchmarks that allocate fewer than 1,000 objects** (both seeds, 60
points) gives 0.056 ns per fuel unit, with a residual SD of 0.197 s on runs of about a second.
The fit then gives:
- **a ≈ 9.1 ns per allocation**;
- **k ≈ 0.13 ns per field byte**.

It fits the six non-live programs to within 0.02 s, except b256 (+0.07 s).

**The live-set programs are missed by 4 to 12 times:**

| program | collections | measured | predicted |
| --- | ---: | ---: | ---: |
| live, 7.1M records, 1M kept | 5 | 0.683 s | 0.212 s |
| live256, 5.1M allocations, 1M × 256 B kept | 20 | 2.685 s | 0.221 s |

Their cost is collections times the live set copied. Neither the allocation count nor the bytes
allocated sees it.

## The held-out test
The two benchmarks whose allocation moved between seeds aeea20f8c and acff6a830, sized to run
about a second each, over 5 interleaved pairs (new − old):

| benchmark | measured median | paired band | fuel alone | fuel + allocation | verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| collections/live-set-churn | −0.374 s | −0.475 to −0.336 | −0.003 s | −0.600 s | out of band, sign right |
| collections/struct-field | −0.308 s | −0.401 to −0.273 | −0.193 s | −0.193 s | out of band, sign right |

- **live-set-churn:** 56.3M allocations became 50K. The charge over-predicts the saving by 60%.
- **struct-field:** has no allocation delta (4 allocations became 0). Its fuel fell 40% and its
  wall 67%, so the miss is fuel's own conversion to time. The cost of a fuel unit is not one
  number. Across those near-zero-allocation benchmarks it spans about 0.05 to 0.40 ns, an 8× range set
  by instruction mix and memory access.
- **The self-compile pair** was not run. Neither benchmark could pass the bar, so a third point
  could not change the verdict.

## Why it cannot work as a single charge
- **Fuel's time per unit varies about 8× between programs.** A fixed `a` and `k` laid on top
  inherit that error.
- **Collection cost follows the live set copied, not the allocation.** A program that keeps what
  it allocates pays many times what one that drops it pays, for the same count and bytes.
- **The deterministic rows already report the inputs separately:** fuel, allocation count and
  bytes, collections, and peak live. A blended number would hide which one moved.

## What stands
- **The per-PR gates stay as they are:** fuel plus the allocation rows (`self-compile-time.sh`,
  `bench-fuel.vl`).
- **Whether an allocation change is kept** is decided by paired, interleaved wall runs.
- **A blended charge could come back** only with a per-program fuel-to-time model, plus a term
  for the live set copied per collection, and would have to clear the same held-out bar.
