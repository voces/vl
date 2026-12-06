# Working rules: probes, disassembly and instrumented seeds

Part of the repo's working rules: binding, like `CLAUDE.md`, which points here (read it before instrumenting the compiler, writing an emit probe, or reading wasm).
Moved verbatim out of `CLAUDE.md` by a coordinator process ruling, 2026-12-04; the evidence behind
each rule is in [`working-rules-evidence.md`](working-rules-evidence.md), under the same headings.

## Disassembly — `wasm-dis` is here, it is just not on `PATH`

**`./node_modules/.bin/wasm-dis`** (binaryen 130; worktrees symlink `node_modules`), beside
`wasm-opt`, `wasm-as`, `wasm-merge`, `wasm2js`. `which wasm-dis` finding nothing is not evidence of
absence. Disassembly is one of the four instruments a fix is graded on; do not substitute for it. Why: [evidence](working-rules-evidence.md#disassembly).

## An invalid module is kept with `--keep-invalid <path>`

The host validates a module inside the compile, so `--no-validate` does not get an engine-refused
module out. **`vl build --keep-invalid <path>`** (or `vl run --keep-invalid <path>`) writes the
refused module's bytes to `<path>` beside the usual error, for `wasm-dis` to read at the offset the
error names. Why: an invalid module whose IR passed the verifier (D18642) has to be read to name
the lowering op that wrote it, and nothing else gets the bytes out.

## AN `emitFail` PROBE IS SILENT ON A PROGRAM THAT COMPILES — validate against a FAILING control

**Never trust a probe until a control you KNOW should trigger it does.** `emitFail` records and keeps
emitting, so its control must be a program that already fails. `tErr` is the checker's channel and
never surfaces during emit; a byte marker measures the writer's current buffer, not reachability.
A compiler probe reports through `tErr` or `emitFail`, never `print`: the seed has no print imports,
so a print-based probe build fails to load and reads as an arm never reached.
Why: [evidence](working-rules-evidence.md#emitfail-probe).

## AN INSTRUMENTED COMPILER POISONS THE SEED, and it looks exactly like a real regression

A probe byte in the emitter propagates through `refresh-compiler.sh` into every later seed. Detect it
with `cmp` (not `ls -l`) and against a `git archive origin/master` build. **Recover by copying a
pristine `build/vl-compiler.wasm` over yours and re-running `refresh-compiler.sh`**; reverting the
source alone is not enough. Prefer a counter global or a distinctive `emitFail` to a byte marker.
Why: [evidence](working-rules-evidence.md#instrumented-compiler).
