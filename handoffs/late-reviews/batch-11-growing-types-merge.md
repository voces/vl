# Batch 11 (#14068, `claude/batch-1225m` at 53065201): the hand-made `growth.vl:fitsIn`, where #14064 meets #14061

**Verdict: reads right, OK.**

- `fitsIn` compares `shapeOf` of both types and stops only at a knot. The 23 programs of #14064's review and seven
  new ones (`tools/late-reviews/14064/g1.vl` to `g23.vl`, `tools/late-reviews/batch-11/g24.vl` to `g30.vl`: named
  types that hold themselves through a list, a map, a nullable field and a union; two named types of one shape; a
  name for a type that grows at each call) give on batch 11 what #14064 gave alone, with two changes, both right:
  `g21.vl` (a recursion 101 deep whose type shrinks) now runs and prints 101, as today's compiler does; `g27.vl` is
  now refused as a growing type, and today's compiler refuses it too. No program that today's compiler runs is
  refused.
- Kept builds: #14064's seven edit sequences and #14063's three (50 steps together) give on batch 11 the same
  check result and output from a kept cache as from nothing.
- Repo programs, batch 11 against batch 10: none lost (see `14066-faster-loops.md` for the counts).
