# PR 14182 (CORE-4, part C): one log of ends, map walks counted as reads

Read at cb4d78511 (on master bfe55d03) by the second reviewer, Fable 5.2, 2026-12-26 18:38Z.

**Verdict: OK to merge.** It is meant to change no answer, and no answer changed: every program below prints or is
refused word for word as on a build of its base.

- **The change, read.** `Walk.log` holds what `parted` and `gave` held: `ahead` writes a row for every end
  (`NO_PART` rows are skipped by `lapsedAt`, as they were never pushed before), `wroteField` sets `gave` on the row
  it got back, and `gaveWithin` follows `prev`. `endAt` searches from the end and stops below the count; counts only
  rise and nothing shortens the log, so it finds the row that `find` found. A row with no `gave` answers false as a
  missing one did. In `code.vl`, `changing` now says no for the six walk steps wherever they stand, which the
  brackets in `mapLoop` said for the walk's own code alone; map equality and the views use the same steps and only
  read.
- **255 new programs** (gen.py, g/): a test of `xs[0]`, `m["k"]`, `r.f`, `xs.length` or `rs[0].f`, then one of
  twenty things with a map walk or a map comparison (a walk with one and two names, one that deletes, stores into
  another map, writes the tested place itself or through another name, inside a lambda, nested, with `break`, in a
  callee, over a union of two map types, over a set, `==` of two maps as a value and as a test, `keys`, `values`,
  `has`, `length`), then the read, after the walk, inside its body, and all of it inside a function. 142 run, 113
  are refused; base and head agree on all 255.
- **Earlier reviewer programs:** 94 of #14168, 309 of #14172 (typed field writes with calls and loops between,
  names twice on a path, lengths), 849 probes of CORE-4 under tools/core4/ and the author's w1 to w6: 1,258
  programs, the same words on both builds ("not built yet" and type errors alike).
- **Repo:** all 16,557 programs, base against head: no answer differs. 384 folders and `_aux` programs: the same.
- **Kept builds:** 30 steps of four edit sequences (typed writes, own lists, an inner function's variable), cached
  as fresh.
