# Architecture review of `ir_share.vl` (#14166), after the merge, and of #14175 (2026-12-26)

By the `architecture-reviewer` agent, read-only, at 811a15ff. Programs and outputs were in the author's container.

**#14166: PER-ROW at review, repaired in #14175 (82503889).** `unitMake` offered the body with shared locals
and `unitOffer` alone, for kept code, the body without. A build after an edit of the caller then wrote other
bytes than a fresh one: 59 of 61 generated pairs, equal but for local numbers, and all 18 that were run printed
the same. Repair: sharing works on copies of the lists it changes, and `unitCode` puts the originals back.
Tests: `tests/vl/ir_unit/store.vl` (an offered function whose locals share), `unit.vl` (its own variables are
back after `unitCode`), `scripts/lib/core-records.vl` (an edit of only the caller).

**#14175: by construction, with deviations.**
- An `extern` was named `extern tick` in the refusal of a build that may import nothing: repaired.
- `pbOpenMoved` listed the tables that a cut leaves alone: replaced by a rule with no list.
- A read in a loop that a pass wrote out keeps its statement's place: a gap, in walk.md. Not a regression.

What held: about 730 generated programs against today's core with no wrong value, 11 programs on host needs,
27 shapes of element reads, long texts at plain and `-O`.
