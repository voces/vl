# Presizing `nodeKidsOf`'s Call and FuncDecl lists: measured, then shelved

START-2 lane, review item 15, 2026-11-29. Shelved under the coordinator's rule: an allocation fix
ships only if quiet-box wall time falls. The code is on branch `start2-nodekids-presize`
(55f6a6106) and is not merged.

## The lead
`allocation-census-2026-11.md` ("List backings by site") puts growth copies at 54.5% of backing
bytes. `nodeKidsOf`'s Call and FuncDecl arms push into an empty list, so a call with four or more
arguments, or a function with three or more parameters, grows its list from 4 to 8.

## What was built
Both arms allocate the list at its final length (`__array_new__(n + 1)` and `(np + 2)`) and fill it
by index. Nothing else changed.

## Measured
Self-compile from base b451cd693, 3 interleaved runs per seed, quiet box, medians.

| seed | wall | user CPU | collections | peak live (KiB) | guest fuel |
| --- | --- | --- | --- | --- | --- |
| plain | 54.17 → 54.56 s | 48.05 → 47.98 s | 19 → 18 | 1,268,933 → 1,287,323 | −0.05% |
| `-O` | 52.16 → 52.90 s | 45.92 → 46.66 s | 19 → 18 | 1,269,808 → 1,305,769 | −0.05% |

- Wall runs (s): base-plain 52.57, 56.06, 54.17; new-plain 54.56, 55.87, 52.65; base-`-O` 52.69,
  52.16, 50.49; new-`-O` 54.46, 52.90, 49.68. The spread within an arm (up to 4.8 s) is larger than
  any difference between arms.
- All four compilers emit master's fixpoint byte-identical, and the new compiler builds master's
  compiler byte-identical.

## Why it does not pay
- **Too little is saved.** Only lists past the first backing grow, and a grow copies four slots.
  Fuel falls 0.05%.
- **The collector already makes it cheap.** The saved backings are small and die young, so one
  fewer collection does not show in wall time. This is the same result as
  `2026-11-29-nodekids-shared-stack.md`.

## If it comes back
Re-measure wall on both seeds. It may matter where most lists sit past the first backing; the
census says most `nodeKidsOf` lists do not.
