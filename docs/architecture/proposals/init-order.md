# Initialization order (`init-order`)

[Architecture](../README.md) › [Proposals](README.md) › `init-order`

**Status:** planned

**Invariant.** At every run point of top-level code, and of a function body for a captured
`let` with no initialiser, every global the run can touch is definitely assigned, or the check
refuses the program; the start function runs the top level in source order, except the
declarations one move plan, decided at check, places earlier.

## Prevents by construction

A read or write of a global before its initialiser ran passing the check: a run trap, or a
program whose acceptance depends on which calls a run takes. A guard that matches by name, so a
member `.k` guards a free function `k`, or that counts an assignment's target as a read.

## Interface

- **Producer, the touch set:** one more column of the effect summary
  (`compiler/check_effect_rows.vl`), filled by its bottom-up Tarjan walk over resolved callees: the
  globals a row's own body reads or writes, joined with every callee row's set and with the set of
  each function it names as a value; one set per SCC. Callees are the checker's resolutions of
  calls, operator sites, getter reads and member calls (`compiler/check_callee.vl`), never a
  spelling. Default arguments belong to the caller.
- **Producer, the check:** the definite-assignment walk of top-level code
  (`compiler/check_definite.vl`, `daTop*`) asks, at each run point, that the touch set of what it
  runs be inside the assigned set. Run points are calls; a function value escaping (passed,
  returned, stored anywhere but a `const` only called by name, whose calls are the run points);
  each top-level `extern` call, which runs every entry export; and the end of the top level, which
  runs every entry export. A function body's walk applies the same test to its captured
  no-initialiser `let`s. A refusal names the binding, its init point and the call chain.
- **Producer, the move plan:** where the check would refuse at `p` for global `g`, `g`'s
  declaration moves to before the top-level statement holding `p` if its initialiser's summary
  has no write to state it did not create, no host call and no unknown call; its own needs are
  met there, by moves of the same rule; and no statement between writes `g` or a `let` the
  initialiser reads. Moves are ordered by need, then source order. A failed move is the refusal.
- **Readers:** the emitter's start-function order (`compiler/emit_collect.vl:startStmtOrd`,
  `compiler/emit_collect.vl:globalStmtOrd`) reads the move plan and nothing else about order; the
  M6.2 cycle check reads the same touch sets across a cycle's modules.

## How it would be built

1. The touch-set column, replacing `compiler/check_touch_set.vl`'s separate reach walk; the
   effect rows already record each row's own global names.
2. The check, in the definite-assignment walk. The emitter's guard stays until step 4.
3. The move plan, read by the start function. A program's bytes change only when a move fires.
4. In the next change after step 3, delete `initGuardScan`'s emission half and `igSettle`,
   `__init_fail__`, the progress cell and per-binding bit (`gInitBitIdx`), and `cboxUnsetRead`'s
   trap.

Cross-module order needs nothing new: modules run dependency first and a cycle is refused
(M6.1), so a dependency cannot reach an importer's global except through a callback the
importer passes, which runs in the importer's time and is a run point there.

## Open questions

- Whether a host that re-enters an export from an import called during start (Wasmtime's
  `Caller::get_export`) needs more than "every top-level `extern` call runs every export".
