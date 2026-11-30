# INST P4 census data (not for merge)

Measured at master `296145af` with the instrument on `inst-p4-ty-census` (#11090), pass 3 (every tag).

- `groups.jsonl`: one printed (node, instance) pair per line, with its group, program, line, kind,
  declaration, key and the four answers (`gen` template, `sub` subst, `elab` record, `mono` clone).
- `programs.tsv`: group, program, pair count.
- `classify.py`: the classifier that maps `[tyat] ... row` lines to groups (`mech(d)`).
  `python3 classify.py <raw rows file> <out.json>`; raw rows = the stderr `[tyat]` lines of
  `VL_TY_CENSUS=1 vl build` over the corpus (doc §Reproducing). Open-ness of a rendered type is a
  string test (`_` or a single capital, optionally with one digit); keep it fixed across seeds so
  counts compare.
