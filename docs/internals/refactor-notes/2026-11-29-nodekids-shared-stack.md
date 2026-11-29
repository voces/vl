# A shared child stack for the compiler's tree walks: measured, then shelved

COV-CALL lane, unit (c), 2026-11-29. The coordinator ruled it shelved; the code is on branch
`cov-call-kids-visitor` (76e1cd436) and is not merged.

## The lead
`nodeKidsOf` builds a fresh list on every call. The allocation census of the self-compile counts
15.3M list headers from it, 25% of all backings.

## What was built
- **The stack:** one shared child stack in `ast.vl`. `kidsOpen` / `kidsSpineOpen` /
  `kidsValueSpineOpen` push a node's children and return a base, and `kidsClose(base)` pops back
  to it.
- **The callers:** the 37 walkers a self-compile profile put under `nodeKidsOf` were rewritten to
  read the stack. Every `return` inside a loop closes it first.
- **Copies:** sites that only copied children into a work list use `nodeChildrenPush`.
- **Output:** the self-compile output is unchanged (`alloc-census.ts --self`: `sameOutput`).

## Measured
Self-compile, fixpoint seeds from base 1dc9fc15d.

**Allocation census:**

| | base | new |
| --- | ---: | ---: |
| list headers | 109.75M | 95.57M (−12.9%) |
| list backings | 63.57M | 45.71M (−28.1%) |
| all allocations | 255.97M | 223.93M (−12.5%) |
| allocated bytes | 6.76G | 6.46G (−4.5%) |

**Wall A/B,** 3 interleaved runs per seed, medians:

| seed | wall | user CPU | collections | peak live (KiB) | guest fuel |
| --- | --- | --- | --- | --- | --- |
| plain | 55.50 → 57.00 s | 49.38 → 49.43 s | 27 → 25 | 1,321,254 → 1,368,905 | +0.99% |
| `-O` | 54.23 → 55.40 s | 47.94 → 47.96 s | 24 → 22 | 1,318,723 → 1,320,172 | +1.04% |

- **L2 fuel:** +1.06% on the base, past the +1% per-PR tier.
- **Peak live on plain:** no stack leak; all 32 opens close on every return path. The rise is where
  the after-collection sample lands with fewer collections, since `-O` is flat.

## Why it does not pay
- **The fuel:** each child is now pushed and popped, and a Block's statements are copied onto the
  stack where `nodeKidsOf` returned the stored list.
- **The time:** the saved allocations are small and short-lived. A copying collector reclaims them
  almost free, so two fewer collections did not show in wall time.
- **A cursor for the Block arm** (the stored list plus an index) was not built. It moves the cost
  into a call per child read, so it could win back fuel but not wall time.

## The lesson
- **Fewer allocations and fewer collections did not buy wall time here.** "Fuel does not count the
  collector, so an allocation cut pays for a fuel rise" has to be measured in wall time on both
  seeds every time, never assumed.
- **A time-weighted guest profile is not a wall measurement.** One showed −12% samples, and the
  wall A/B did not reproduce it.
- **For comparison,** COV-IS's step 2 met the bar with a quiet-box wall of −10.9%.

## If it comes back
Re-measure on wall and RSS first. The case for it would be a heap near its cap, where the
backings matter, not time.
