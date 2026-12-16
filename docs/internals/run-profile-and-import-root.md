# `vl run --profile` and an import root for scratch scripts

Neither is built. `--profile` is the HOST lane's; the import root is parked, its spelling ruled
`root:lib/x` (coordinator, 2026-12-15), consistent with the `std:` scheme.

## `vl run --profile`
- Today: `$VL_PROFILE_GUEST=<out.json>` samples only the COMPILER seed's store (main.rs "the sampling
  guest profiler"); the user program runs on a second, plain engine, so `vl run` profiles its compile,
  not the program. `$VL_FUEL=1` prints `[fuel] program: <n>`, one total.
- Proposal: `vl run --profile[=<out.json>]` arms the same epoch sampler on the PROGRAM's engine and
  store instead of the seed's (a GuestProfiler carries one engine's modules, so it is either/or). With
  no path it prints a flat top-20 by self and total samples to stderr, frames named from the emitted
  module's name section (`vl build` already writes one under `--names`; `--profile` forces it).
  `=<path>` writes the Firefox-profiler JSON as today. Program output is unchanged.
- Owner: host (thin-host: the decision "which store to sample" is a CLI flag, no seed decision).
  Cost: off unless asked; epoch interruption only on the profiled engine.
- Open: fuel-weighted samples (`VL_PROFILE_GUEST_FUEL`) for determinism in CI vs wall time for users.

## An import root for scratch scripts
- Today: a specifier is `./`/`../` relative or `std:` (M3; absolute refused). A scratch script in
  /tmp that wants `scripts/lib/common.vl` must spell `../../home/.../scripts/lib/common`; the host
  already computes a module's project root (`module_root_of`, sentinels deno.json/package.json/.git).
- Proposal: one root-relative specifier form, `"root:lib/common"`, resolved against the importing
  module's project root; `vl run|check|build --root <dir>` (or `VL_ROOT`) supplies the root for a
  file under no sentinel. A `scheme:` prefix matches M3's Why (a scheme names where a module comes
  from), keeps `/abs` refused, and needs no search path (one candidate, so no shadowing order).
- Needs: a spec rule in modules.md M3 (spec-reviewer) and the LSP's moduleGraph to resolve the
  same form.
