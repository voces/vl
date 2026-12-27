# Work the new core does twice (Robert's idea of 2026-12-27; PR #14226)
**The idea**: declare one thing of size M and use it in N places. The text grows by M + N, so fuel that grows by M * N was spent again at each place. Between runs, an edit that changes nothing for other files may walk only the edited file.

**In the repo**: `vl run scripts/both-cores.vl -- --repeats [--new TOOLING.wasm]` (about 20 s, 32 s in CI; part of `--check`, shard 1). Programs: scripts/lib/core-repeats.vl. Limits: scripts/both-cores/repeats.txt, batch 44's numbers plus 20%. It fails on the core before #14207 and before #14205.
- Red after a merge: some part of the batch redoes work per use; the message names the program. Repair it, or raise its line if the rise is accepted.
- A printed "can say less or go": a repair landed, so shrink or strike the line.
- Limits are for each unit of size at each use. Programs are built by a relative path, since fuel depends on path length (below).

**State of #14226**: merged 2026-12-27 01:40Z. Its description also lists the open causes and holds the row-sums diff, for a reader without this folder.

## Causes
| what | state |
|---|---|
| Kept type answers dropped at each function | repaired, #14207 (merged) |
| Nothing saved when argument types take turns; each function saved its own copy of types | repaired, #14205 (merged) |
| An empty line or comment above a type: every importer walked again (`core/identity.vl:typeDigests`) | repaired in #14230 (open), from tools/redo/identity.diff. Once it is in, strike "after an edit, a line above" from repeats.txt |
| Union `==`: `ir_unit_store.vl:lengthsTo` adds up all holes for each statement row. 40 `==` on 40 members: 51 s to build | **open**. tools/redo/row-sums.diff gives 7.8 s; same bytes on three programs, no full test run |
| Union `==` written out in full at each place (1.1 MB of wasm for those 40) | open; a helper for each type |
| A shared field of a union written out at each read (`core/records.vl:readInBox`) | open |
| Each member noted again in each function (`core/storage.vl:logPuts`): union in a list, union tested | open |
| Members times members for each argument (`core/values.vl:isAt`, `core/unions.vl:plainLayoutOf`) | open; the two types alone decide it |
| Overloads asked one by one at each call (`core/calls.vl:methodOf`, `core/overloads.vl:takersOf`) | open |
| Record `==` (`core/exprs.vl:valued`), literal unions, `core/opens.vl:openSets` | open, small |
| Types in a ring: the content key (`core/shapes.vl`, `write`) grows 4.7 times when the ring doubles | open; not in repeats.txt, which measures uses and not size alone |
| Fuel grows with the length of a file's path: "union in a list, module" 30,872 by relative path, 82,858 from an ordinary checkout, 171,756 from a 111-character folder | open; probably keys that hold a module's path, not traced |

The open ones were sent to the thread "Make the new core compile faster" ((old thread)). I haven't heard that it took any. First pick: row-sums.diff, small and the largest gain.

**Tools**: tools/redo/ (README.md there). `within.vl`, `between.vl`, `size.vl`, `prof.sh`; the .tsv files are of batch 42. They build by full path, so compare their numbers only from one folder.
