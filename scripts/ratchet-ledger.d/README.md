# Ratchet ledger entries, one file per change

`scripts/arch-ratchets-check.vl` grades every architecture and phase-state ratchet against the same count at the
change's base (its merge-base with its base branch: master, or a stacked PR's parent; a master
push, its first parent). A row that **fell**
needs nothing. A row that **rose** fails unless a file this change adds here names it:

    scripts/ratchet-ledger.d/<branch>.txt

one line per risen row, tab-separated. `scripts/fnrep-holds-check.vl` grades the FNREP holds the
same way, as rows `fnrep-holds:<reason>`; each check reads only its own rows' lines.

    row<TAB>+delta<TAB>plan step<TAB>+added/-deleted<TAB>mechanism (what it retires)

`+delta` is the exact rise against the base. `compiler-lines` takes no entry: its rows are a report
(owner, 2026-12-08). An entry for a total (`phase-hidden`) covers its per-file `<total>:<file>` rows; a file row that rose while its total did
not is named by its own row. `legacy-emit-lines` accepts only an `ir wiring` or `transitional` entry
(`docs/internals/rules-ratchets.md`); otherwise it may only fall. An entry whose
row did not rise by its delta fails too. Each file is the change's own, so two changes never edit
one line (coordinator ruling, 2026-12-05). The orchestrator folds merged entries into
`scripts/compiler-lines-ledger.txt` with `scripts/ratchet-ledger-fold.vl`; a lane never folds.

`tests/vl-scripts/spec_examples.test.vl` grades the count of marked examples (`// diverges:`) in
`docs/spec` the same way, as the row `spec-diverges`, in the same five columns: a mark may be added
only for a rule that has a Status line and a filed row. A fall needs nothing. The row `spec-sketch` caps the same test's
`vl sketch` fences (exempt fragments) the same way.
