# PR 14023 (CORE-7a) at b78fc09f, first and third commits: OK to merge
Reader: Opus 5.6. The second commit is the other reviewer's.
- `memLowFoldFits`: the dropped test is implied, since `gLowMemUnused` is an i32.
- 592 repo files, base 9472360b against this head, plain and `-O --low-memory-unused` with wasm-opt replaced by a copy: 493 build on today's core, 61 on the new one, all with equal bytes. The option changes the output of 11 of 60 files with loads or stores.
