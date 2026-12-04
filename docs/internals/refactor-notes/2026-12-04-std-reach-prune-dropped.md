# Pruning unreached std declarations before the check: dropped (2026-12-04, IC-10)

**Coordinator ruling (2026-12-04): dropped.** A scratch prototype left a std module's
`function`, `type` and union declarations out of `modMergeRoots` unless kept code could name
them. The reach was a fixpoint over the words of every kept token and the import rows' locals.
The prototype kept every `let`/`const`, operator, non-declaration statement, the template
renderer and the entry's re-export targets.

It cut per-file compile fuel by 7–19%: `import toString from std:fmt` + `print(1)` went from
104.8M to 85.2M, and an unused `std:test` import from 138.5M to 111.2M. But the cold `tests/vl`
suite moved only from 52.4 to 50.0 CPU-s (−4.7%, three interleaved runs per seed,
`VL_NO_COMPILE_CACHE=1`), under the 10% bar. Most of a std import's cost is in the per-module
phases and in code std genuinely reaches (`std:test` reaches most of `std:fmt`).

It also failed two correctness bars:
- **Diagnostics moved.** One `vl test` changed: a near-miss hint lists its candidates from
  std's declarations.
- **The emitted bytes changed.** 801 → 944 bytes, because the string pool reads every literal
  type in `T.tys` (D18407).

The compiler imports no std, so L2 was untouched. A re-proposal needs a ceiling measured on the
cold suite, not per-file fuel.
