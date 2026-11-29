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
| M1 | a late tag decided from one round's partial instance set, then frozen | 13 | 3 |
| M2 | the same tag plans, applied in another sequence, intern a duplicate record row | 1 | 1 (invalid module) |
| M3 | mono refuses a handed-on bundle parameter | 6 | 6 |
| R | the same decisions; the type and function indices are permuted | 38 | 0 |

- **R** is acceptable (coordinator ruling). It is order-sensitive only in index assignment, and byte
  identity is not a gate.
- **M3** is its own row, [D17946](inventory/D17946.md), outside this design (coordinator ruling).

## M1: a late tag from one round's partial view, frozen

**Witness.** `scripts/silent-sweep/distilled/named/d15068_once2_first_let.vl`: `{add}` is held by
`let k = h` and consumed by `m1`/`m3`. Twelve more programs share the mechanism (D17935 lists them).

**The chain.**
1. After `elabRun`, `emit_sections` runs rounds: `elabMintFacts`, then `fnTagRedecide`, then
   `elabSettle` if the decision grew.
2. `elabMintFacts` marks a set partial (`mintSetPartialNote`, emit_elab.vl ~4930) where some
   instance of a function calling through it binds it to no set. It counts the instances that exist
   in that round.
3. The late planner refuses a set the check left a closure when it is partial (`ftPlan`:
   `ftLate && !i32ListHas(ftWas, s) && mintSetPartial(s)`). But a set an earlier round tagged is in
   `ftWas` and skips that test.

**The two orders.**
- **Forward:** the instance of `m1` that makes `{add}` partial is created only in round 2. Round 1
  tags `{add}`, round 2 notes it partial, and `ftWas` keeps the tag, so `m1` takes `(param i32)`.
- **Reversed:** the instance exists in round 1, so `{add}` is refused there and `m1` takes a closure
  record.

The final key set is the same in both orders. Only the round the instance first appears in differs.

**Design: a monotone removal fixpoint, committed once (coordinator direction).**
- The late rounds keep a candidate set, initially every set `ftTry` would tag.
- Each round computes the instance set under the current candidates and removes every candidate
  that set makes partial. A removed candidate never returns.
- No late tag is committed, and nothing is built at a late tag's rep, until a round removes nothing.
  Then the surviving candidates are tagged, once.
- It terminates in at most |candidates| rounds, since the set only shrinks.
- It is order-independent if each round's instance set is a function of the candidate set and the
  program. That is what the witness shows at convergence (the same final key set), and the build
  measures it on the 13.

**The open questions.**
1. *Can removing a candidate make another set non-partial?* Yes in principle: an instance that binds
   no set may exist only because a candidate's tag demanded it. The greatest fixpoint never re-adds
   a removed candidate, so it may refuse a set a different removal order would keep. That is a price
   (a set built as a closure where an id would do), never a wrong answer. The build counts such sets
   by comparing the fixpoint's tags with today's forward tags on the 13 and the corpus.
2. *Cost.* Each round is one `elabMintFacts` + `fnTagRedecide` + `elabSettle`. Today the rounds stop
   when the decision stops growing. The fixpoint adds at most one round per removed candidate. The
   build reports rounds per program on the 59 and the L2 self-compile (the gate is +1% per PR).
3. *`ftWas`'s exemption.* A set the CHECK tagged is decided from the arrow rule's facts before any
   instance exists, and later work (the check's plans applied each round) is built on it. It stays
   exempt: it is an earlier fact, not a late round's provisional view. Only sets a LATE round would
   tag enter the candidate set. The exemption for late-round tags, which is what freezes M1, goes.

**Where it lives.** Inside `fnTagRedecide` (the late rounds) and its caller's round loop in
`emit_sections`. That is S3.4d storage territory, so CENSUS reviews it.

## M2: a literal handed to a shared instance, interned at a duplicate row

**Witness.** `tests/cases/functions/hole-handed-on-only-in-record-called-at-two-types.vl`. Under the
reversed order it builds an invalid module: in `handQ`, "call param types must match".

**What is and is not order-dependent.** Probing each late commit (`ftTryWith` after `ftPlan`) shows
both orders commit the same plans for all five sets. Each is a singleton (`{6}`, `{66}`, `{99}`,
`{134}`, `{183}`) with no closure, store or map rows. The instance keys are identical too: one `cq`,
at `{f: (_) => _}`. Only the commit sequence differs (forward 0,3,1,2,4; reversed 0,3,4,2,1).

**The invalid module, from the two disassemblies** (dumped before validation):

    forward:   handQ: (return_call $cq (struct.new $9 (local.get $0)) (f64.const 2.5))
               cq:    (param $0 (ref $9)) ...        ;; $9 heads a family: (type $19 (sub $9 ...))
    reversed:  handQ: (return_call $cq (struct.new $10 (local.get $0)) (f64.const 2.5))
               cq:    (param $0 (ref $9)) ...
               (type $10 (struct (field (mut i32))))  ;; the same shape as $9, a separate nominal type

`callQ` builds `struct.new $10` too. One shared `cq` instance is built at row `$9`. In the reversed
order, `handQ`'s and `callQ`'s literals `{ f: g }` are interned at a fresh, structurally identical
row `$10` outside `$9`'s subtype family. Nothing re-homes them to the row the shared instance takes.

**So M2 is not in the tag decision.** It is the record-row choice for a literal delivered to a shared
instance's parameter. The row is decided by which literal or instance claims a shape first. And the
delivery, unlike a call whose stamps disagree, has no check that the literal's row is the
parameter's (or a subtype of it).

**Design.**
1. *Soundness first.* A record literal whose delivery is a parameter of an instance takes that
   parameter's row, the instance's own, not a row interned by first claim. Where the instance's row
   is not decided yet when the literal is built, the literal's row is decided at the instance (one
   writer: the instance's parameter row), and the literal reads it. This is the rule
   `frsRecordedRetCore` applies to results ("built at the record the calls mono routes to it are
   stamped at"), applied to parameters.
2. *A refusal where the rule can't hold.* A literal delivered to a parameter whose row is not a
   supertype of the literal's own is an `emitFail` naming both rows, never an invalid module.
3. *Determinism, on top.* A canonical visit order for the late commits (by the set's smallest member
   declaration node), only after 1 makes every order valid.

**The bar for M2.** The witness validates and prints as today under forward, reversed, canonical
and two random permutations of the late-commit sequence. The build adds the permutation as a second
debug constant.

**Where it lives.** The record-row decision for literals (the interning in collectAnonShapes /
`frsCallsBuiltRow` and their parameter twin), not `fnTagDecide`. I'd own it, CENSUS copied, since the
row decision is beside S3.4d's storage stage.

## The bar for the build

- The 14 M1 + M2 programs identical in behaviour under both orders, plus the M2 permutations.
- Every module valid.
- 0 runs → not-runs on the ripple.
- The VL_INST_KEYS identity diff limited to the M1 sets whose fixpoint decision changes, and
  counted.
- Late tags and demands, rep-fuzz, the mono grid, L2 within +1%.
