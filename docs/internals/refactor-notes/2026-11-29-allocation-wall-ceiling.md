# Compiler allocation is not a wall-time lever at the current heap: item 15 closed

START-2 lane, review item 15, 2026-11-29. This closes the allocation family as measured; the
coordinator ruled the close. The two fixes tried before this are
`2026-11-29-nodekids-shared-stack.md` and `2026-11-29-nodekids-presize.md`. Neither moved wall time.

## The question
Map internals are 18.5% of list-backing bytes (`allocation-census-2026-11.md`, "List backings by
site"). Most of the 3.79M maps in a self-compile are reset maps, rebuilt for each function:
`irFnNew` 884K, `stageLeadOf` 390K, `clIndexReset` 381K, `ibReset` 273K, `cboxFrameReset` 254K.
Before building a capacity hint or clear-in-place, we measured what the collector can give back
at most.

## The ceiling
The same seed (master fixpoint, b451cd693) self-compiling under copying at three first-heap
sizes, interleaved. Round 1 is dropped: its 1G and 4G runs paid an engine recompile, so their
user CPU exceeded wall. The figures are rounds 2–5.

| first heap | collections | wall median (runs) | wall spread | user median | peak live (KiB) | maxrss (KiB) |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| 1G | 21 | 52.37 s (52.27, 49.20, 52.46, 53.41) | 4.21 s | 47.0 s | 1,269,086 | ≈4,266,800 |
| 2G | 19 | 49.91 s (47.69, 50.66, 49.16, 53.10) | 5.41 s | 45.0 s | 1,269,193 | ≈4,266,800 |
| 4G | 9 | 48.89 s (49.54, 46.76, 51.02, 48.24) | 4.26 s | 43.7 s | 1,273,389 | ≈4,266,800 |

- **About 0.1–0.13 s per collection.** Going from 19 to 9 collections saves 1.0 s of wall and
  1.3 s of user CPU.
- **All 19 collections are about 2–2.5 s of a 50 s compile.** That is about 5%.
  `profiling-the-compiler.md` ("the collector's share") estimated 0.27 s per collection from two
  heaps on an earlier master. Either figure puts the ceiling of this family well under the noise.
- **Removing every map byte would save about 0.3 s.** Map internals are about 12% of all
  allocated bytes, so 12% of the collector's share. Clear-in-place saves less: a reset map is a
  struct, two list headers and a 16- or 32-slot index.
- **maxrss is the same at every first heap,** about 4.27 GB. The heap grows to the same size
  wherever it starts. A 4G first heap does not cost resident memory, but its −1 s is also inside
  the noise, so `self-compile-gc.sh` is unchanged.

## The noise floor
The wall spread at one setting is 4.2–5.4 s on about 50 s, about 10%. A single run, or a
comparison of medians, cannot read a wall effect under about 10%. Every allocation candidate in
this family has a ceiling well under that.

## The method that can still read a smaller effect
Use interleaved pairs on one seed pair:
- run base then candidate, back to back, for each round;
- report the sign of each pair's difference, and the median paired delta;
- treat "faster in every pair" as the readable claim (COV-IS's #10991 did this).

The coordinator's process ruling on this is in `profiling-the-compiler.md` §Guards.

## If it comes back
Re-open this family only if one of these holds:
- the heap nears its cap, where live bytes rather than time are the cost;
- the collector's share rises well past 5%. Re-measure it first with the three-heap table above.
