# PR #14121's repair at d4845021: OK to merge (Opus 5.6)
Read b4bd940f and the merge d4845021 (remerge diff). Programs: tools/late-reviews/14121/repair/.
- The fault is gone: e1, e3, e4, e5, e8, e9, h0 answer right, and so do ten new recursive functions that fill lists, maps
  and records of lists (a01 to a10): mutual recursion, permutations, a parser, five empty lists that take each other's type.
  Results that do hold themselves (a04, a05) are still refused by name.
- The merge: `==` keeps the refusals of #14124 (functions, u8 beside i32, a literal out of range) and #14121's equality
  (hidden fields, null keys, unions, nominal elements): b01 to b06, c01 to c07. `m ?? { x, y }` beside a record with
  fewer fields is a union (b04, h2), T4.10.
- 134 earlier programs that batch 22's core runs: the 17 that differ are the PR's own changes (`==` and keys by all fields,
  numbers that meet), or the invalid module it had already (`readonly` elements in sets, k2 and like). `-O` agrees on 19.
- Not run here: rebuilds after the repair. The author's both-cores run covers them.
