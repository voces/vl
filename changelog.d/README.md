# changelog.d — pending CHANGELOG entries

A PR never edits `CHANGELOG.md`. It adds ONE new file here, `changelog.d/<branch>.md`,
the branch's name with each `/` as `-` (`claude/foo` writes `claude-foo.md`; the fold reads only
this folder's top level):

```
## Type system (Track A)

- **D12345 closed:** what now runs, in one line of at most 300 characters.
```

The first line is a `CHANGELOG.md` section heading, copied exactly; the rest is ONE `- ` bullet
line of at most 300 characters (the fold and `tests/vl-scripts/changelog_d.test.vl` refuse more; detail
goes in the PR body). A new file per PR means concurrent PRs never conflict on GitHub.

The orchestrator folds the queue in a docs PR: `vl run scripts/changelog-fold.vl` (from the
checkout root) moves each entry to the head of its section in file-name order, rewrites
`FOLDED` and deletes the entries; `-- --check` validates without writing. If a direct edit reaches master anyway, `-- --repin` accepts
`CHANGELOG.md` as it stands and re-pins it.
`tests/node/meta/changelog_d.ts` fails when `CHANGELOG.md` no longer matches `FOLDED`, which is
what a direct edit does.
