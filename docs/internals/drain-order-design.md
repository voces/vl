# The elaboration's drain order: what it decides today, and the design to make it decide nothing

Status: design note for the coordinator's ruling, 2026-11-29, COV-CLOS-3. CENSUS reviews it.
Nothing is built. The row is [D17935](inventory/D17935.md).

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
- **M3** is its own row, [D17946](inventory/D17946.md), outside this design (coordinator ruling).
- One M1 program, `hole-fn-list-loop-in-hole-fn-at-two-value-types`, is its own row too,
  [D17948](inventory/D17948.md): round 1's `ftScan` refuses its set under one order, below the tag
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

**Design (C).** Two changes to that one loop; the guard and `ftWas` stay as they are.
- A call recorded only by uncalled instances is no instance's call, so it names no set partial.
  The test already ignores uncalled instances on the other side (`!elabKeyUncalled(kk)`); this
  makes the two sides agree.
- A partial call names every set an instance recorded it at, not the last one.

Both facts are now functions of the key set, which is the same under every order at each round.

**The removal fixpoint is withdrawn** (coordinator ruling). Measured, it converged two programs
that run today onto the refused side in both orders, and lost nine across tests/cases. The
variant without the partial test (B) lost the two the guard exists for.

**Measured (fixpoint seeds from `8860a4636`):**
- The 59, forward against reversed: the late tag rows differ in 1 (D17948), from 13. Behaviour
  differs in 7, the 6 of D17946 and D17948, each running forward.
- The ripple over tests/cases, both orders, and the census of programs where either change
  alters a note: in the PR.

**Termination.** C adds no state to the rounds: `fnTagRedecide` and its loop are master's, bounded
by `ELAB_TAG_ROUNDS` with its internal error.

## M2: closed by #10941

The witness, `tests/cases/functions/hole-handed-on-only-in-record-called-at-two-types.vl`, built an
invalid module under the reversed walk: two record literals interned at a fresh row `$10`, the same
shape as the row `$9` the shared instance takes. #10941 ("a row's identity is its storage") makes
both one row. On fixpoint seeds from `8860a4636` it validates and prints its pins under both
orders. The witness stays a `@run` case; the reversed walk stays a lane instrument
(`ELAB_SETTLE_REVERSED`), since gating it would build a second compiler per run.

## The bar for the build

- The M1 programs identical in behaviour under both orders, outside D17946 and D17948.
- Every module valid.
- 0 runs → not-runs over tests/cases, forward and reversed against today's forward.
- Late tags and demands, rep-fuzz, the mono grid, L2 within +1%.
