# The elaboration's drain order: what it decides today, and the design to make it decide nothing

Status: built, 2026-11-29, COV-CLOS-3; the coordinator ruled the design (C, below), CENSUS
reviewed it. The row is [D17935](inventory/archive.md).

## The instrument

`ELAB_SETTLE_REVERSED` (emit_elab.vl, a build constant, off) walks each `elabSettle(k0)`'s keys
last first.

When `elabSettle(k0)` runs, every key in `[k0, len)` was enqueued by a walk that had already
finished, and none of them enqueued another. So reversing them permutes siblings and cousins only,
never a creator and the key it created. A program whose output moves under the reversal has a
decision that depends on which of two unrelated keys is walked first.

The real order is deterministic, so no build today depends on the instrument. It shows decisions
that are not functions of the program.

## The 59, classified

Over the step-2 ripple set (26,426 programs), the reversal moves 59 programs' bytes or instance
keys. The step-2 demand is inert on all 59 (they move with the demand off). They were classified by
probing `fnTagRedecide`'s late rounds (each `ftTry`'s outcome, in sequence) under both orders.

| class | mechanism | count | prints today, fails reversed |
| --- | --- | ---: | ---: |
| M1 | the late partial guard read an order-dependent fact | 13 | 3 |
| M2 | two literals interned at a duplicate record row (closed by #10941) | 1 | 1 (invalid module) |
| M3 | mono refuses a handed-on bundle parameter | 6 | 6 |
| R | the same decisions; the type and function indices are permuted | 38 | 0 |

- **R** is acceptable (coordinator ruling). It is order-sensitive only in index assignment, and byte
  identity is not a gate.
- **M3** is its own row, [D17946](inventory/archive.md), outside this design (coordinator ruling).
- One M1 program, `hole-fn-list-loop-in-hole-fn-at-two-value-types`, is its own row too,
  [D17948](inventory/archive.md): round 1's `ftScan` refuses its set under one order, below the tag
  decision (coordinator ruling).

## M1: the partial guard read an order-dependent fact

**Witness.** `tests/cases/closures/written-let-seeded-by-hole-param-handed-through-list-call.vl`
prints today and refuses under the reversed walk ("cannot take the generic function `add` as a
value"); `forwarded-hole-fn-to-list-element-value-param.vl` is its twin.

**The guard.** `ftPlan` refuses a late set that `mintSetPartial` names, unless an earlier round
tagged it (`ftWas`). `elabMintFacts` names a set partial when an instance of function `d` calls
through a parameter at set `s` while another, called, instance of `d` binds that parameter to no
set (emit_elab `elabMintFacts`, the loop over `elabMintCalls`). The guard is real: without it two
programs that run today stop (`hole-and-closed-function-handed-to-one-slot-through-a-list-runs`,
`hole-param-passed-on-at-one-type-called-directly-at-another`, measured over tests/cases), because
one body would be asked to hold the set's id and a closure in the same parameter.

**What moved with the order** (a probe at every `mintSetPartialNote` site naming the keys):
1. Round 1 mints the same keys in both orders, among them `same(g = (f64, f64) => f64)`, called,
   and `same(g = (_, _) => _)`, never called (`elabKeyUncalled`). Only the reversed walk records a
   call through `{add, mul}` in the uncalled one; against the called one that names the set
   partial in round 1, so it is refused. The forward walk records it only under the tag, in round
   2, where `ftWas` exempts it.
2. A call two instances record at different sets keeps one: `elabMintSets[c]`, the last instance
   walked. The partial note read that slot, so `s2` was named under one order and `s0` under the
   other (`list-element-handed-to-hole-at-two-types`, `hole-fn-arg-through-hole-callee`); each
   instance's own set is already in `elabCallInstSets`.

**Design (C), the coordinator's ruling.** Two changes to that one loop, plus an order for the
late tries. The guard and `ftWas` stay as they are.
- A call recorded only by uncalled instances of a NAMED function is no instance's call, so it names
  no set partial. The test already ignores uncalled instances on the other side
  (`!elabKeyUncalled(kk)`). A lambda's instance is called through a binding, which no call row
  records, so a lambda key never counts as uncalled. Without that restriction C lost 6 programs,
  all lambdas held in a `let`.
- A partial call names every set an instance recorded it at, not the last one.
- The late decision tries the sets it reaches through mint rows in the order of each set's smallest
  member declaration, not the order the elaboration walked the instances.

Both facts are now functions of the key set, which is the same under every order at each round.

**Measured** (fixpoint seeds from `8860a4636`; the sweep is `scripts/sweep.vl` over its 32,046
programs, cases, distilled and inventory witnesses):
- Forward, master against C: 0 runs → not-runs, 0 output movers, 10 bytes-only movers.
- Reversed: C runs every program master's reversed walk runs, plus
  `forwarded-hole-fn-to-list-element-value-param` and `written-let-seeded-…`. What C's reversed
  walk still loses is D17946's six, D17948, and D17951.
- The 59, forward against reversed: the late tag rows differ in 0, from 13.
- Frozen decisions (a late tag kept by `ftWas` over a set a later round finds partial; census
  over cases and distilled, both orders): master 20 programs, C 4, the same 4 under both orders,
  each running and matching its pins. They are row D17956. `late-demands.vl --check` lists them.
- L2 self-compile fuel: +0.02% per PR.

**Termination.** C adds no state to the rounds: `fnTagRedecide` and its loop are master's, bounded
by `ELAB_TAG_ROUNDS` with its internal error.

### Rejected alternatives

- **A removal fixpoint** (a late set found partial is removed for good, rounds until no removal).
  It converged two programs that run today onto the refused side in both orders, where the closure
  path refuses them, and lost nine across tests/cases. Withdrawn by the coordinator.
- **B, no partial test for late sets.** It lost the two programs the guard exists for:
  `hole-and-closed-function-handed-to-one-slot-through-a-list-runs` and
  `hole-param-passed-on-at-one-type-called-directly-at-another`.
- **C+, withdrawing a late tag whose skipped set a later round finds partial.** A round's applied
  tag leaves mono state the withdrawal cannot undo. Withdrawn,
  `hof-param-handed-fn-choice-and-lambda-at-two-calls` refuses with "monomorphize: a function
  delivered to a declared function type has no instance there". A future withdrawal must first
  say what removes that state. D17956 records the alternative: decide the set before any round tags
  it.

## M2: closed by #10941

The witness, `tests/cases/functions/hole-handed-on-only-in-record-called-at-two-types.vl`, built an
invalid module under the reversed walk: two record literals interned at a fresh row `$10`, the same
shape as the row `$9` the shared instance takes. #10941 ("a row's identity is its storage") makes
both one row. On fixpoint seeds from `8860a4636` it validates and prints its pins under both
orders. The witness stays a `@run` case. The reversed walk is not a per-PR gate, since that would
build a second compiler per run. It is the `drain-order` leg of the nightly and dispatched sweep
(`scripts/sweep.md`), which reports every behaviour difference against the forward walk.

## The bar for the build

- The M1 programs identical in behaviour under both orders, outside D17946 and D17948.
- Every module valid.
- 0 runs → not-runs over tests/cases, forward and reversed against today's forward.
- Late tags and demands, rep-fuzz, the mono grid, L2 within +1%.
