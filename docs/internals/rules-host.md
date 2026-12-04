# Working rules: the native host

Part of the repo's working rules: binding, like `CLAUDE.md`, which points here (read it before building `scripts/vl-host`).
Moved verbatim out of `CLAUDE.md` by a coordinator process ruling, 2026-12-04; the evidence behind
each rule is in [`working-rules-evidence.md`](working-rules-evidence.md), under the same headings.

## AGENTS NEVER BUILD INTO THE SHARED CARGO TARGET

* `scripts/vl-host/target` is symlinked into every worktree. An agent editing `scripts/vl-host/src`
  builds with an ISOLATED `--target-dir`, then COPIES the binary over the worktree's own
  `scripts/vl-host/target/release/vl` (so `std/` resolves to the worktree's), probes that path, and
  restores the symlink when done. A binary left in scratch resolves no `std:`.
* The SHARED binary is rebuilt only as a coordinator step after the change MERGES, forcing it
  (`rm target/release/vl && touch src/main.rs`) and verifying BEHAVIORALLY, never by timestamp.

Why: [evidence](working-rules-evidence.md#shared-cargo).
