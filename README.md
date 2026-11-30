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

## gen_inst (COV-CLOS-3, #11095)

`gen_inst/gen_inst_census.tsv`: one row per `gen_inst.ts --set all` tuple (15,792). Columns: the oracle
verdict, build exit code, keys, open framed keys, and pairs per census group. The verdicts and the
census groups come from ONE seed (header). Readings:

- verdicts 14,532 AGREE, 1,260 DISAGREE (all D18073, `union=width`), as on master `24bc9c38d`.
- census groups hit: A3 (4,386 cells, 19,905 pairs), B1 (288 / 1,152), C3 (84 / 192). No cell
  reaches A1, C2, C5, C6 or C7, and no cell has an open framed key: the matrix does not yet exercise
  the template facts subst cannot express (a hole function value as the argument, a literal beside
  `T`, `is` narrowing over a `T`-typed list, a valued `if` joining `T[]` with `K[]`).
- 441 cells do not parse (`fieldread` over `string`/`nom`/`f64`/`wider` with `null`: a stray
  `else` line) and are graded AGREE ("checker refused; oracle faulted"). They test nothing.
