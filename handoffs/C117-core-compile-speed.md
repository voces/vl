# The new core's own compile time and memory (2026-12-26 and 27, PRs #14207 and #14236)
`compiler/entry.vl` on wasmtime, one machine, no cache:

| | new core before | new core after | today's core |
|---|---|---|---|
| `vl build` | 153 s (51 collecting) | 77 to 81 s (18 to 19) | 51 s (6.5) |
| `vl check` | 95 s (18) | 48 s (9.5) | 31 s (4.4) |
| most held in the build | 1,160 MB | 955 MB | 1,011 MB |

## What it was
1. Every kept answer about types was dropped at each function's walk once one of them had asked `knownFits`, so nearly all were worked out again. `Kept` in `table.vl` holds the two kinds apart. This gave 60 of the 75 seconds.
2. A build held all finished bodies as records. It packs them after each module now, as a check did.
3. Names of indexes, keys of units, and small lists made millions of times.

## What is left (Node profile, 52 s; no function has more than 1.3 s of its own)
- Garbage collection, 11 s. 32 GB were made at the last count, before the bodies were packed. Largest makers then: `logPuts`, `intText`, `absorbed`, `shapeMembers`, `i32ToStr` in `ir_unit_store.vl`, `bumpCall`, 0.7 to 0.9 GB each.
- `nodeKidsOf` under `assignsIn`: a walk of the whole body for each variable. Keeping the assigned names for each root would end it (about 1 GB).
- Digests (`compress@std:hash`), 1.2 s.
- Held: the syntax tree 190 MB (both cores), what each function writes 46 MB, `said` 36, `asks` 30, `puts` 29, `Types.nodes` 43, `Types.index` 41, `Types.armGroups` 34. A map entry only for groups of more than one member would save most of the last, about a second. I left it.
- The largest shares are the walk itself (22 s of the 52) and making code (11 s), spread over many functions.

## Second part: less short-lived data (on the same PR, head 14ee0180)
Same source on both sides, with batch 39 in: 72.0 to 63.4 s, collections 47 to 37 (22.9 to 18.0 s), same bytes. Before the merge the bytes made went from 33.5 to 28.0 GB. This covers `logPuts`, `intText`, `absorbed`, `shapeMembers`, `i32ToStr`, `bumpCall` and the `assignsIn` walks named above.
What is left is a long tail, no function above 0.6 GB. Repairing single functions gives little from here.

## Third part: what a build holds at its end (PR #14236)
- `entry_tooling.vl` 1,709 to 1,140 MB at the peak, 79 to 64 collections, 133 to 125 s, same bytes. Measured with `VL_COMPILE_GC_BUDGET=3584M`. Compare times only on one machine, side by side.
- How it was found: a heap snapshot at the end (`vlcs.mjs` with `SNAP`), then `heap.mjs`, then the fields' names by their order in the type. It showed 161,000 instances where the walk ends with 40,000: `storage.vl:canHold` asks about every pair of a known function and a function type.
- Still held at the end, in MB: types 263, syntax trees of both cores' sources 239, finished code 236, the asks and notes of the walk (now dropped), modules 57. Not looked at: the difference between 4db9a12d and 37a0926a (1.5 against 1.83 GB), which the integrator asked about; the 57,000 instances explain most of what was there, but I did not compare the two commits.

## For the next person: work done again (tools/redo/README.md has the table and the tools)
In the order I would take them. None is started, but for the first, whose repair (`row-sums.diff`) is in the third part.
1. **Keys that hold a file's path.** The fuel of a check grows with the length of the path: "union in a list", 24 by 24, costs 31,000 fuel for each member and use by a relative path and 172,000 from a folder with a 111-character name. Likely `home.key` inside the keys of instances, asks and types (`record.vl:noteAsk`, `instanceOf`, `shapes.vl:typeKey`). A number for each module in the keys that live only in one run would end it. What a file or a saved record holds must keep the path, since numbers differ between builds. First because it touches every program.
2. **`storage.vl:logPuts`** notes every member's put of a union again in each function: 61% of a check that puts a union in a list. `hasAsked` stops repeats inside one log only.
3. **`values.vl:isAt` and `unions.vl:plainLayoutOf`** go through members times members for each argument, though only the two types decide. Keep the answer by the pair in `Types`, through `Kept` (`begin`, `keep`, `keptAt`), never a bare map.
4. **`==` on a union, and a shared field read of one** (`records.vl:readInBox`), are written out at each place: 1.1 MB of wasm for 40 comparisons. One helper per type, as `equals.vl` makes for records. It changes the bytes, so time it on V8 and wasmtime.
5. **The content key of types in a ring** (`shapes.vl`, `write` and `headText`) grows 4.7 times when the ring doubles.
Also there: `identity.diff`, for the thread on rebuilds: an empty line above a type makes every importer be walked again.

Tools: tools/core-compile-speed/ (`edits.py` compares builds after random edits with builds from nothing, 0.05 s a build: 17,500 builds, no difference). The older drivers tools/c152/reuse.vl and pairs.vl no longer compile.
