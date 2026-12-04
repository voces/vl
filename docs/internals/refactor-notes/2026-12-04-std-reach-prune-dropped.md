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

## `vl test` per-file cost: closed by measurement (coordinator ruling, 2026-12-04)

Taken on the master seed with `VL_FUEL=1`, `VL_PROFILE_GUEST` plus `VL_PROFILE_GUEST_FUEL=1`,
`scripts/perf/profile-phases.vl` and `VL_CHECK_COST=1`; `VL_COMPILE_CACHE_VERIFY` unset, because
its sampling re-runs one warm hit in four cold.

**The cold suite.** Cold `tests/vl` is about 48–52 CPU-s and warm about 12. So compiles, all
cache hits when warm, are about 75% of the cold suite.

**One std module's compile cost** above `print(1)`, which is 1.79M fuel; each figure includes
the module's imports:

| module | fuel | module | fuel | module | fuel |
| --- | ---: | --- | ---: | --- | ---: |
| `str` | 32M | `utf8` | 113M | `fs` | 190M |
| `fmt` | 102M | `args` | 115M | `json` | 194M |
| `test` | 136M | `env` | 192M | `process` | 205M |

**Where a compile goes.** Phase shares of compile fuel over 8 `tests/vl` files that spawn
nothing (2,055 fuel-weighted samples):

| phase | share |
| --- | ---: |
| `checkProgram` | 40.9% |
| `buildCodePayload` | 20.5% |
| emit passes | 14.2% |
| `elabPrepare` | 10.4% |
| `emitModule` | 3.0% |
| unattributed | 3.5% |
| parse | 2.8% |
| host fetch | 2.5% |
| rename | 1.3% |
| lex | 0.2% |

A file that imports `std:test` and uses nothing:
- costs 138.5M to build and 125.0M to check, in one check pass;
- spends 57% of its build in `checkProgram`.

**Ceilings, all against the 10% bar on the cold suite:**

| candidate | ceiling |
| --- | --- |
| a cross-file cache of std's front end (parse, rename, iface) | about 5% (6.8% × 0.75), and 0% in CI, where the gates compile cold |
| pruning unreached std declarations | −4.7%, measured (above) |
| inlining tiny leaf functions in the CI seed form (`-O -aimfs 4 -fimfs 0 -ocimfs 0` against `--no-inline=*`) | 0%: cold suite 47.2 against 47.2 CPU-s, fuel −0.5%, though it compiles the compiler back byte for byte |

**Why no single checker change qualifies.** `checkProgram` (about 31% of the suite) and
`buildCodePayload` (about 15%) are the only phases above the bar, and both profiles are flat:
- `nodeAt` 8.7% self;
- `__grow` 5%;
- the `tyHasTyVar` family about 4.5% inclusive;
- map operations 2–3% each.

The CI seed form, binaryen `-O` without inlining, is already about 6% faster on the cold suite
than the plain seed the local loop runs.
