# #14064 (C152): types that grow without end, judged on the finished calls (60ad171a2d on batch 10 f43b66dc)

**Verdict (15:10Z, 12-25): OK to merge.** No program that today's compiler runs is refused, and a kept build never takes a result that a fresh one refuses. Read by the second reviewer on Fable 5.2.

Built 60ad171a (g64) and compared with batch 10 (b10). Programs: tools/late-reviews/14064/ (g1 to g23, scn/c1 to c7).

## What was run
- **23 hand programs** on today's compiler, the base and the head: growth that ends by a type test after 2, 3, 4 and 6 steps; nesting written out through six calls of one function; a function that walks down a nested list or record; two functions that grow and shrink in turn; arguments that swap places; a recursive record type handed through four depths of list and record; folds inside folds.
  Against the base: three valid programs newly run and are right (g3: three steps that end; g10: one function called at six types written out; g5: six nested calls, where the base trapped the compiler). Nothing that today's compiler runs is refused. Endless growth is refused as before (g14, g15, g17), now at the same call whichever comes first.
- **Kept builds,** seven sequences, 35 steps through the cache folder: a callee in another module starts and stops growing its argument (c1, c2); the order of two calls of `depth` changes, and the test's depth changes in the exporter (c3, c4); the tests' `relay` in a module of its own (c5); the growth runs through a module that is kept while only the importer or an unrelated module changes (c6, c7). Cached equals fresh at every step, the refusals included.
- **Repo programs,** 14,406 single files: every output equals batch 10's.

## Note (not blocking)
`growth.vl:grows` also ends the walk when one call is reached from itself 100 times at any types (`DEEP`). A function that walks down a list nested 101 deep, so at types that shrink, is refused with the words for growth ("binds one of its types to a type built from itself"); the base ran it and printed 101 (g21.vl; 40 deep still runs, g22). Today's compiler refuses both, so nothing a user has is lost. If the stop is kept, it should count only steps that don't shrink, or say "not built yet".

Growth that ends by a type test after four or more steps (g1, g4) is refused before and after, as the linked test says.
