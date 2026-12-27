# CORE-7b, both cores side by side and the driver

**State, 2026-12-25**
- Merged: PRs 13997 (the comparison), 14003 (`vl check` and `vl test`), 14014 (names and lines of traps). `vl build --dts` is on master through batch PR 14026; its own PR 14025 shows as closed, because its last commit, a merge of its base, was not in the batch. 14087 (the order of a start) is merged. 14097 (`vl check --std-exports`) is merged.
- Master 42b6cf6ef8 (2026-12-26): 10,679 of 11,438 programs that should run are right, 595 of 1,882 mistakes. No wrong output outside known.txt.
- 4,400 random programs on master d465e8f97c: one fault, cured by PR 14087. The generators write `Map<K, V>` now.
- 3,484 programs in one process, in two orders: the same diagnostics each time, in the order today's core gives them.

**Left**
- Building the compiler by the new core (A, B, C): 2 of the 5 modules tried are right. `vl check compiler/entry.vl` runs out of the 4 GB heap after 21 minutes, without a message about the source.
- 624 valid programs refused with an error: both-cores/refused.md.

**Commands**
- `vl run scripts/both-cores.vl -- --check --against both-cores/master.tsv`
- Everything else: both-cores/README.md. Status of the driver: plans/core/chapter-7-compiler.md, under the table of part 5.
