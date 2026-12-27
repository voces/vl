# Scripts audit (2026-12-24, master a6358d74, PR #13995)

scripts/ held 74,825 lines of vl; 70,779 after #13995.

| Group | Lines after | What runs it | Verdict |
|---|---:|---|---|
| Capability matrix templates (836) | 39,611 | Nightly, 8 shards | Goes at the switch (chapter-7-compiler.md, "What runs twice"). C71 has cut it already |
| Matrix grader: capability-matrix, -shard, lib/probe-grade | 2,164 | Nightly; tests +1,087 | Goes with it |
| Audits of today's core: emitter-state-audit, phase-life, phase-release, phase-state-census, late-demands, registration-census, emit-refusal-sites, arch-ratchets, arch-ratchets-check, ir-debt | 6,862 | Gate rows; registration-census nightly; phase-life/-release only by hand and in the local self-compile row | Goes at the switch, except the ratchet rows about kept files |
| Self-lint, budgets, dead exports | 5,108 | lint-self and dead-export rows | Keep. Some rules only fit today's core: go through them at the switch |
| Corpus oracle, spec checks, shared instance, engine parity | 4,385 | Gate rows, CI | Keep |
| Compile and output cost, profilers | 3,619 | bench fuel, plumb-shape and L2 rows; profilers by hand (profiling-the-compiler.md) | Keep |
| Seed, fixpoint, fuel record | 2,499 | CI, release | Keep |
| Rep fuzzer (fuzzgen, fuzz-vl, fuzz-sweep, rep-fuzz-check; fuzz-nightly.sh besides) | 2,468 | Gate row, nightly | Keep; see below |
| land-check, ready-check, preflight, caps, merge-cells | 1,740 | Integrator and workers | Keep |
| Other: gen-std, fault-inject, tool-index, fn, common, counts, no-python | 2,323 | Host, CI, workers, supervisor | Keep |

## Left, smallest first
- fuzz-nightly.sh (243, bash) could fold into fuzz-sweep.vl, its only caller: about -130. Not done: it decides whether Nightly is red.
- The profilers share a loader already; merging the three rankers saves under 100.
- oracle/typed_coverage.ts stays: it notices when an edit to gen_typed.ts stops reaching a kind of program.
- gate-rows.txt says the parse-image row runs in a "Sweep workflow"; .github/workflows has none, so only gate.sh runs it. Adding it to CI or dropping it needs gate.sh or .github/ (owner-locked).

## Method
- std:math: 89 constants changed one at a time, every second long constant of std/math.vl. The old grid is in tools/std-math/ (README there).
- Text edits used Python: vl still has no quick exact multi-line replace in a file.
