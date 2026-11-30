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

`gen_inst/gen_inst_census.tsv`: one row per `gen_inst.ts --set all` tuple (15,792), on the fixed
generator (60d84ed72). Columns: the oracle verdict, build exit code, keys, open framed keys, and
pairs per census group. Verdicts and census groups come from ONE seed (header: master 69cc3a36c).

- verdicts 14,532 AGREE, 1,260 DISAGREE (all D18073, `union=width`); every cell builds.
- census groups hit: A3 (4,512 cells, 20,697 pairs), B1 (288 / 1,152), C3 (96 / 216). No cell
  reaches A1, C2, C5, C6 or C7, and no cell has an open framed key: those axes are PR (2)'s.
- The first version (generator 8618f794c) had 441 cells that did not parse and were graded AGREE;
  fixed there as GEN-FAULT.
