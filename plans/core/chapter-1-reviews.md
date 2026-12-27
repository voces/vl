# Core chapter 1: silent wrong writes found, by review round

A silent wrong write is a write that leaves some name reading a value at a type it no longer has,
with no refusal and no guard. All are fixed, with a test for each.

| Round | On | Found |
|---|---|---|
| Third | f44fef78 | A run-time test can't see what storage erases (`1 | 2`, a brand); a view lost its mark one level down |
| Third, short | 5d140f4b | The mark for hidden fields was lost in a tagged union of containers, and through a function type |
| Fourth | 1a1c11a9 | `brokenBy` missed: list and map elements; a write by the value's own wider type; a brand of a record; a type two tests made |
| Fifth | c45e6fc6 | A part of a tested value put in a slot; a cast between a brand of a list and its base; a brand of a union |
| Sixth | 46ec3702 | A function inside a tested record; a brand of a flat record cast to its base |
| Seventh | 81897c3f | None. "Approve: under the contract in 'What the walk owes', I found no constructed witness for a silent break with `brokenBy` null, no layout missing from `given`, and no type or layout that depends on `values` or `kept`." |

Our own random tests found one more between the fourth and the fifth round: a type both written and
made by tests was asked only as the second.

The last round ran about 170,000 new random programs with functions at any depth. 61 of its checks were
flagged; the reviewer traced the shortest of each kind (two seeds) to errors in the fuzzer, and
didn't trace the rest.

What the next one would rest on: declared functions in a tested record. The logs can't see their
parameters, so the walk of chapter 2 has to log them (the page's Gaps).
