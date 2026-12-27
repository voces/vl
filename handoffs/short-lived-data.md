# Short-lived data: handoff (2026-12-27)
The study itself is a Claude Doc, "Short-lived data in vl programs".  (private to the old account). Counting tools: tools/short-lived-data/.
## Where it stands
- READY #14231 1829dbe9ffe24b28f53d8cfa1f2e938efb62f89e: full CI green, land-check says LAND-OK (2026-12-27 01:55Z); it only waits for the merge.
- vl PR #14231 (branch claude/project-thread-awo30s, label `full`) is the only open work. It changes three files in scripts/vl-host: the fork pin, the lock file and `CRANELIFT_PATCH`. Before CI: 11,369 oracle cases with 0 problems, host tests pass.
- If the copy loop has to go, pin 7012310 instead of 108b0d8 in Cargo.toml (three lines), run `cargo build` in scripts/vl-host for the lock file, and drop its line from the comment. No other change.
- Fork: `vl-52.0.0-rc.1` (7b3a0cc) is untouched and is what master pins. `vl-52.0.0-rc.1-gc-objects` adds three commits to it. Never touch `gc-array-elem-addr-no-loop-traps` or post upstream; Robert does that.
- After the merge: the host's sources changed, so machines need a new host (scripts/fetch-host.sh once published), and timings from before it don't compare.
## What is left, in the order I would do it (none started)
1. Lazy deletion tables in maps (below): about 6.5% of all bytes, estimated. Small to medium, and helps every engine. Prove it with inst2.vl counts and a random map program with deletes in the middle of walks.
2. A generational collector in the fork: about 9 s of the build, estimated from Node. Large. Needs a barrier on some 390 million reference stores (0.4 to 0.8 s). First read upstream issue 13231, which asks the same; I saw only a search summary of it. Robert may prefer to raise it upstream, or to wait for the native output plan.
3. Only if 2 is not built: free or reuse temporaries (at most 39% of bytes), then locals across calls (about 4% of time).
Don't retry: map lookups without the key string, linear memory as scratch, sizes in multiples of 16.
## The two wasmtime changes
- Fork branch voces/wasmtime `vl-52.0.0-rc.1-gc-objects`: 7012310 (12-byte header, 8-byte sizes), 108b0d8 (copy loop). vl PR #14231 moves the pin.
- Builds of entry.vl: 82 s before, 62-64 with both. With a 12-byte header and 16-byte sizes: 74 s, 39 collections against 33.
- v128 is aligned in its object only. Safe: compiled GC accesses never set `aligned`; loops time level. f64-format is level too (40 interleaved rounds); the 5-7% was noise.
- Tests: clone bytecodealliance/wasmtime at 452fe4fd (the commit the crates came from), copy the fork's src in, then `cargo test --test wast`, `-p wasmtime --lib`, `--test all -- gc::`, and again with RUSTFLAGS="--cfg gc_zeal". Needs the three test submodules and the wasm32 targets. gc/issue-13034.wast must use 1073741819.
## Lazy deletion tables in maps
compiler/ir_rep_store.vl (MF_* fields), ir_helper.vl, ir_unit_map.vl: `i32[]` live flags and `i64[]` sequences are made with the first entry; about 2.4 GB in a build of the compiler.
## Missing in vl, met while writing the tools
No way to read a guest's i64 exports through std:wasm except byte by byte; no typed literal suffix; no multi-line string literal. Speed was very good: 177 MB of WAT parsed and analysed in 6 s.
