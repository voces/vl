# C169: tools for the editor on the new core
SEED is a compiler built from `compiler/entry_tooling.vl`; LIST a file with one path per line; SHARD is `i/n`. Run from the repo, with a refreshed `build/vl-compiler.wasm` for today's side.
- `sweep3.ts SEED LIST OUT SHARD`: declarations, colors, fields, references and inlay hints of each file, new core against today's. `member missing` in the middle of a word is today's own fault (places of other modules).
- `ren3.ts SEED LIST OUT SHARD`: renames names of each file with both and compares the edits. Slow: about 5 minutes for a quarter of 750 files.
- `keys.ts SEED LIST SHARD 1`: the answers after an edit against a full check of the edited text. `MS` limits the time.
- `speed.ts SEED FILE KEYS`: milliseconds per question after a key. It sets VL_CORE=new itself.
- `hint2.ts SEED FILE`, `occ.ts SEED FILE LINE COL`: one file, both cores. `open.ts SEED FILE [old]`: a first and a second check.
- `traps.sh SEED LIST OUT`: files on which `vl type` stops.
- `asnew.sh SEED TESTS...`: today's editor tests on the new core; it swaps build/vl-compiler.wasm while it runs, so run nothing else then.
