# Where the new core's own compile time and memory go
Paths inside the scripts name one checkout (`/tmp/p/shp`) and scratch folder (`/tmp/p/fa`); change them first.
- `mk.sh OUT.wasm`: the tooling compiler of the checkout, with function names (2.5 minutes).
- `t.sh TOOL ENTRY OUT`: one build on wasmtime, with seconds spent collecting, collections and live bytes (needs a host with `VL_GC_STATS`).
- `small.sh TOOL...`: the same few small and middle builds with several compilers, best of five.
- `prof.py PROFILE N [names]`: own and inclusive time by function from `node --cpu-prof` of `tools/compiler-on-js/vlc.mjs`.
- `ai.sh TOOL ENTRY`: which functions make the memory. `inst.py` adds a counter to every allocation of the compiler's wasm; `vlci.mjs` runs it.
- `vlcs.mjs` with `SNAP=file`: a heap snapshot at the end. Near the peak: `node --max-old-space-size=1050 --heapsnapshot-near-heap-limit=1`. Read it with `tools/c161/heap.mjs`, then `fl.py REPORT Type=index` gives fields their VL names.

Bytes made matter as much as bytes held: a collection copies what is held, and comes each (2 GB - held) made.
