# Initialization order (`init-order`)

[Architecture](../README.md) › [Proposals](README.md) › `init-order`

**Status:** planned

**Invariant.** At every run point, every binding the run can touch is definitely assigned in the
start order, which is source order except the declarations one check-time move plan places
earlier; otherwise the check refuses.

## Prevents by construction

A read or write of a global, or of a captured local with no initialiser, before its initialiser
ran passing the check: a run trap, or acceptance that depends on which calls a run takes. A
run-time guard deciding by spelling what the checker resolved.

## Interface

- **Producer, the touch set:** columns of the effect summary ([`effects`](../effects.md) owns the
  write half; `compiler/check_effect_rows.vl` holds the rows), filled by its one bottom-up Tarjan
  walk. Per row, two sets of bindings keyed by resolved declaration, never by name: those read and
  those written (a mutation through a binding, `g.push(5)`, is a write). A row's sets join:
  - its own body's resolved reads and writes;
  - every callee row's sets, where a callee is any site→declaration reference recorded through
    `compiler/symbols.vl:siteDeclRecord`, the one site table ([`lazy-check`](lazy-check.md)):
    calls, binary and unary operators, getter reads, member calls, a template hole's renderer;
  - the body of every lambda and nested function the row creates, and every function it names as
    a value, as edges of the same graph, so a cycle through one is one SCC. Touch edges join only
    the touch sets; cost and the other facts close over call edges alone, so a cycle closed through
    a lambda or a function named as a value is no recursion. A call deferred inside such a
    component is charged when the component closes, by walking its caller once more.

  A top-level lambda literal is walked as a row. A local a local function or closure reads (a
  captured no-initialiser `let`, or a binding declared below a local function, S9.1) is a
  binding of the sets like a global, keyed by its declaration. The sets span a module import cycle's members
  (M6.2), since keys are declarations.
- **Producer, the check:** the definite-assignment walk (`compiler/check_definite.vl`, `daTop*` for
  the top level, the body walk for captured locals) asks, at each run point, that the run's touch
  set be assigned. Run points: a call or other site reference; a function value escaping (passed,
  returned, stored anywhere but a `const` only called by name, whose calls are then the run
  points); and the end of the top level, which runs every entry export. A run point whose summary
  reaches a user `extern` function also runs every entry export (host re-entry); `print` and
  other std host calls do not. A refusal names the binding, its init point and the call chain.
- **Producer, the move plan:** where the check would refuse at `p` for global `g`, `g`'s
  declaration moves to before the top-level statement holding `p` when its initialiser's summary
  has no write to state it did not create, no host call and no call of a function value; its own
  needs are met there, by moves of the same rule; and no statement between writes `g` or a `let`
  the initialiser reads, by the write set. Moves are ordered by need, then source order. A failed
  move is the refusal. Inside a function body the same plan moves a local declaration that a
  local function reads (S9.1) above the body statement holding the run point; the body's
  lowering reads it as the start order reads the top-level plan.
- **Readers:** the start order (`compiler/emit_state.vl:startStmtOrd`,
  `compiler/emit_state.vl:globalStmtOrd`), written by `compiler/emit_collect.vl:collectFns` from
  the move plan before `compiler/emit_mono.vl:monoFlowKeepIndex` inserts into it and before
  `compiler/emit_sections.vl` interleaves it into the per-module init windows; the M6.2 cycle
  check. [`global-reach`](../global-reach.md) decides which globals exist; this page decides when
  they run.

## How it would be built

1. **The touch set (built, but for the top-level lambda row).** The columns `touchRd` and
   `touchWr` of `compiler/check_effect_rows.vl`, filled by the effect walk with the edges above;
   `VL_TOUCH_SET=1` dumps them. The row for a top-level lambda literal comes with
   step 2, which walks the top level.
2. The check, in the definite-assignment walk. The emitter's guard stays until step 4.
3. The move plan, read by the start order. A program's bytes change only when a move fires.
4. In the next change after step 3, delete `initGuardScan`'s emission half and `igSettle`,
   `__init_fail__`, the progress cell and per-binding bit (`gInitBitIdx`), and `cboxUnsetRead`'s
   trap.

Across modules nothing else is needed: modules run dependency first (M6.1), so a dependency
reaches an importer's binding only through a callback the importer passes, which is a run point
in the importer's time.

## Open questions

- Whether a host that re-enters an export from inside an import called during start needs more
  than "a run reaching a user `extern` runs every export".
- A `const` the checker folds to its value is in no read set, since no read of it remains. S3.1
  exempts only a `const` initialised by a bare literal, and the folder also takes `const b = 2 + 3`;
  step 2 either widens S3.1's exception to every folded `const` or keeps the binding in the set.
