# The oracle's filed disagreements

One file per inventory row, `D<id>.txt`, read as the union of their lines
(`scripts/oracle/lists.ts`), so two changes filing different rows never edit one file. A row's
file goes when the row closes and its cells agree. Lines starting `#` are comments; the
`distilled`, `diff` and `recording` verdicts read the rest (tests/oracle_smoke_test.ts does not).

A line is one of:

- a filed cell or case name, one per line (the hof cells are from
  `fuzz.sh --seeds 10 --count 100 --gen hof`);
- a filed refusal, `D<id>  <a fragment of the refusal's sentence>`. A compile that fails with it
  is REFUSED-FILED, counted per row; a trap or a wrong value never matches one;
- a filed wrong value, `D<id>  (emulated)`. The oracle reproduces the compiled reading
  (`emulating` in interp.ts); a disagreeing cell it explains is FILED-WRONG, on any seed;
- a fnval shape rule, `fnval <row> <CLASS> <n> <cell-regex> [<message-regex>]`. The fnval
  composed cells (`fc_<seed>_<i>-<tuple>`, `fnval-check.sh --compose`) are named by their seed, so
  each filed family states its shape, as narrow as its measured cells allow; `n` is the cells it
  matched at its last reading (seed 4242, 2,000 compositions). The nightly fails a rule matching
  past max(2n, n + 4), and a composed clause-1 cell no rule matches, to be filed and given a rule.
