## CLI (Track C)

- `vl run --profile[=<out>]` writes a Firefox-profiler JSON of the program (wasmtime's guest profiler) with compile and run times, GC collections and peak live set; `--profile=perf` and `=jitdump` write maps for Linux `perf` (`docs/cli.md`, `docs/guide/costs.md`).
