# The oracle's filed disagreements

One file per inventory row, `D<id>.txt`, read as the union of their lines
(`scripts/oracle/lists.ts`), so two changes filing different rows never edit one file. A row's
file goes when the row closes and its cells agree. Lines starting `#` are comments; the
`distilled`, `diff` and `recording` verdicts read the rest (tests/node/oracle_smoke.ts does not).

A line is one of:

- a filed cell or case name, one per line (a gen_typed pinned cell, `gt_s<seed>_<k>`, by its name);
- a filed refusal, `D<id>  <a fragment of the refusal's sentence>`. A compile that fails with it
  is REFUSED-FILED, counted per row; a trap or a wrong value never matches one;
- a filed wrong value, `D<id>  (emulated)`. The oracle reproduces the compiled reading
  (`emulating` in interp.ts); a disagreeing cell it explains is FILED-WRONG, on any seed;
- a gen_typed family rule, `typed <row> <class-regex> <key-regex> [<witness-regex>]`. A fresh
  nightly cell is named by its seed, so `minimise_typed.ts --gate` reduces it and matches its family
  key (class, then the compiler's trap site or message) and, where given, its minimised text; an
  unmatched family, or one whose row is closed, reds the nightly.
