## Infrastructure (Track F)

- **std:wasm step 4:** the "recorder" import kind and `wasmRecorded` (the distinct `i32`s a guest's imports received, ascending); the coverage instrument is ported to `scripts/fn-coverage.vl`, byte-identical to `fn-coverage.ts`; `--matrix` runs the VL, and the default population stays on the TypeScript, which costs less CPU there.
