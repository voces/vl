# A join's tail is delivered through the join, once (`join-tail`)

[Architecture](../README.md) › [Proposals](README.md) › `join-tail`

**Status:** planned. Open row: [D19650](../../internals/inventory/D19650.md).

**Spec:** none new. The delivered value is unchanged; this is the checker's cost and record shape.

**Invariant.** A value `if` or `match` records its leaves once, when it is checked. A leaf's
join-delivered destination is a reference to its innermost join, and a reader follows the
references outward to the outermost join that delivers it. No walk of a join's tail descends into
an inner join's tail.

## Prevents by construction

Every join's check walks its whole value tail through every inner join, so a nest of depth d costs
about d²/2 visits per walker. That is linear-per-level, quadratic overall, and near-cubic where a
walker runs a second tail walk for each spine node. Today the walkers are:

- the leaf delivery stamp, `compiler/check_fit_rules.vl:recordLeafCtxTy` through `valueTailSplit`;
- the literal adoption walks, `compiler/check_num_adopt.vl:numLitAdoptJoin`, `numLitJoinSpineSync`
  and `numLitJoinKeepsTy`;
- `compiler/check_fit_rules.vl:adoptJoinArmIn`, `numInnerJoinsStamp`;
- `compiler/check_nj_join.vl:valueLitState`, through `compiler/ast.vl:tailLeavesWalk`.

A shortcut that skips an inner join's stamp is not exact. The stamp appends to logs an instance
folds (`compiler/check_elab_cap.vl:adoptCallPush`, `compiler/check_fit_rules.vl:boxWriteNote`), so
each of the d²/2 stamps is an observable entry. The shortcut was measured and parked: it made
statement nests linear (176M to 30M fuel at depth 400) with no corpus difference.

## Interface

- **`joinTail(j)`**: the join's direct tail: its leaves and its inner joins, computed once when
  `j` is checked, through block tails, parens and `else if` links (the rules `valueTailSplit` uses
  today, in one place).
- **Delivery**: a leaf's destination is `(join, t)`, written once by its innermost join.
  `nodeCtxTyIxOf(leaf)` follows the join's own destination outward while that join is itself a
  tail of an enclosing join.
- **Logs**: a join appends one term per log, for itself, at its own type. An instance folds a
  leaf's terms in nesting order, innermost first: the order today's stamps append in.
- **Summaries**: each walker that needs a fact about a join's leaves (a literal state, a width
  agreement, an adoption) reads a per-join summary composed from `joinTail(j)`'s leaves and its
  inner joins' summaries.

## How it would be built

1. **`joinTail` and the reference.** Build them, and switch `recordLeafCtxTy` and
   `nodeCtxTyIxOf` to them. Make the logs per join and fold them per instance. Gate: the corpus
   oracle, regress.vl, and the inst folds' cases.
2. **The summaries.** Move `valueLitState`, `adoptJoinArmIn`, `numInnerJoinsStamp` and the
   `numLitJoin*` walkers onto summaries, deleting their per-join walks and `tailLeavesWalk`'s
   callers.
3. **The guard.** Add scaling pairs for statement and value nests (`i32` and `f64`), each graded
   200 against 50.

Deletes: every per-walker traversal of a join's tail but `joinTail`'s own, so one traversal
remains where five walkers each run one today.
