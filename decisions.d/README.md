# decisions.d — pending DECISIONS.md entries

A PR never edits `DECISIONS.md` (coordinator ruling, 2026-12-05). It adds ONE new file per
decision here, `decisions.d/<slug>.md`:

```
## Types & semantics

- **The decision, in bold** (who ruled, date). The rationale: why X over Y, in a few lines.
```

The first line is a `DECISIONS.md` `## ` section heading, copied exactly; the rest is the entry,
any length, and may use `###` sub-headings. A new file per decision means concurrent PRs never
conflict on GitHub. Cite it as you would a folded one, `DECISIONS.md, "Title"`.

The orchestrator folds the queue in a docs PR: `vl run scripts/changelog-fold.vl -- --set decisions`
(from the checkout root) appends each entry at the end of its section in file-name order, rewrites
`FOLDED` and deletes the entries; then `vl run scripts/spec-links.vl` links any spec citation of a
folded heading. `--check` validates without writing; `--repin` accepts `DECISIONS.md` as it stands.
`tests/node/meta/changelog_d.ts` fails when `DECISIONS.md` no longer matches `FOLDED`.
