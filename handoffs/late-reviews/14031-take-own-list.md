# #14031, `core/reuse.vl:take` fills a list of its own: second review

Head aa1aa642 against master 90dddf83. Reviewer on Fable 5.2. Read only; nothing built.

**Verdict: OK to merge once CI is green. Neither caller can see what `take` added.**

- `reuse` passes the literal `[old]` and keeps no name for it.
- `reuseModule` passes `all`, the fresh result of `[had.start].concat(had.cells).concat(had.made)`, and never reads
  `all` after the call: what follows reads `had.made`, `had.asked`, `m.cells` and `run.all`. `concat` gives a new
  list, so `had.cells` and `had.made` were never the list written to. With `whole` true `take` also never reaches
  its one `olds.push` (the `whole || inside.has(…)` arm continues first), so nothing was added there before either.
- Inside `take` the copy has the same members in the same order, `inside` gets the same keys, and every later
  loop runs over `olds` as before, so `news[n]` still pairs with `olds[n]`.
- Cost: one copy of the list for each call, as long as the module's instances.
