## Codegen, memory & runtime (Track B)

- The native host moves to wasmtime `=52.0.0-rc.1`, whose copying collector grows its heap once a collection leaves it half full: `vl run`'s default GC heap drops from 256 MiB to 16 MiB, and `$VL_COMPILE_GC_GROW` and `$VL_GC_PEAK_FUEL` are deleted. D7660 closes.
