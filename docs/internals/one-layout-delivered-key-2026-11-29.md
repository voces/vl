# One layout for a delivered-keyed call — design and ablation census, 2026-11-29

COV-UNION. Design only. Step 2 of per-instance typing (`per-instance-typing-census-2026-11-28.md`)
is parked on branch `cov-union-pi-key` (coordinator ruling, 2026-11-29). This note asks the question
the coordinator put:

> Can a delivered-keyed call's result take the same rep, and so the same layout and rows, as
> master's closure path, keyed per instance? If so, its consumers need no new arms.

## What step 2 built, and what it cost

On the branch:
- **The delivery:** the tag decision delivers a set's member to a maker's argument as its closure
  (`ftCloFieldHand`, replacing D16738's rung in `ftParamStored`).
- **The key:** the call's rep row keys the maker's instance at that closure (`cbaRowDelivered`).
- **One key per call:** one reader decides every call's key (`callInstKeyDelivered`,
  `callInstKeyBind`, `callInstKeyTyOf`). Every key writer reads it, and a call that reaches a
  second key is refused (`elabOneKeyAt`, `elabOneKeyCheck`).
- **Consumers:** they lower from the producer (`callTyAt`, `memberTyAt`).

It ran D17797's witness (`4` `4` `5.5`), k8 and the distinct `mk(inc)`/`mk(dbl)` pair. The proof was
red. Both seeds were fixpoint seeds of master `0304203b6`:
- **Cases:** 9960 run on master, 9939 on the branch. 22 went runs → not-runs.
- **Distilled corpus:** 230 behavioural classes stopped running.
- **Witnesses:** 6 moved from runs to emit reject.
- **Phase-state budget:** failed.
- **Self-compile fuel (L2):** +0.91% for the PR.

The reader is not landed alone: with no delivery, no row is ever delivered-keyed, so nothing would
exercise it (coordinator ruling).

## The census, grouped by ablation

**Method.** Three ablation seeds, each the step-2 tree with one change undone:
- **A:** `memberTyAt` removed;
- **B:** D16738's rung restored, so there is no delivery;
- **C:** the general keyed-result readers removed (`callTyAt`'s keyed arm, `callRetRepTy`'s keyed
  arm).

Every lost case and moved witness was graded under each of them.

**Counts by originating grid:**
- All 230 distilled classes come from one grid, `d3204` (`k.split("_")[0]`).
- By message, 216 say "member box" and 14 say "member nullable". That is a message count; the
  family below is the ablation's.

| family | ablation that restores it | cases | distilled | witnesses | failure kind |
| --- | --- | --- | --- | --- | --- |
| F1: a field read in a hole instance | A | 15 | 230 (`d3204`) | D3203, D3232, D3439, D12602, D14825 | a consumer reading the wrong fact |
| F2: a maker's keyed result read through a binding or a nested record | B | 5 | 0 | — | no row minted for the keyed result |
| F3: a record-adoption call keyed at its rep row | C | 2 | 0 | D17114 | a consumer reading the wrong fact |

The F1 cases:
- `closure-into-nullable-closure-positions`
- `is-remainder-field-closure-call-in-hole-body`
- `converted-delivery-site-positions`
- `discriminant-test-on-hole-field-narrows-at-pin`
- `generic-function-into-nullable-function-slot`
- `hole-field-else-arm-admitted-write-keeps-remainder`
- `hole-field-write-in-loop-lands-at-pin`
- `hole-field-write-lands-at-pin`
- `hole-guarded-call-through-nullable-field`
- `hole-guarded-member-read-through-nullable-field`
- `hole-guarded-numeric-call-with-no-closure-of-its-signature`
- `hole-guarded-string-call-with-no-closure-of-its-signature`
- `hole-optional-member-read-record-union`
- `is-test-at-storage-of-a-member-receiver`
- `hole-param-field-push-keeps-path-narrowing`

The F2 cases:
- `heap-kid-row-field`
- `heap-kid-row-ret`
- `hole-fn-param-into-returned-record`
- `hole-maker-called-twice-at-one-signature`
- `hole-maker-nested-literal-rows-positions`

The F3 cases:
- `hole-fn-nullable-result-of-a-maker-built-elsewhere`
- `hole-fn-nullable-result-of-a-maker-built-elsewhere-null-path`

The F3 message is "ref valtype with no interned shape".

### F1: `memberTyAt` applied to every receiver

**What it does.** `memberTyAt` (emit_capture_frames.vl) typed any field read off a receiver whose
emit type differs from its checker type.

**Why that breaks.** In a hole function's instance most receivers differ, for reasons that have
nothing to do with a delivered key: a narrowed box, a nullable field, an `is` remainder. Their
reads already lower from the facts that difference records, so the rewritten field type disagreed
with them ("member box", "member nullable", "method f").

**Part of the design.** It applies only to a receiver whose producer is a delivered-keyed call,
or a binding holding one, read through `callInstKeyDelivered`. Every F1 cell's receiver is
neither, so it is untouched.

### F2: the keyed result has no row

**The shape.** A maker whose set master leaves as a closure, read through a `const` or a nested
record: `const q = mk2(inc0); q.o.r.f(3)`, where `mk2` returns `{ o: { r: { f: f } }, n: 1 }`.

**On master.** D16738's rung keeps `inc0` a closure. The checker types the literal, its nested
records and `q` at closure records, and the rows exist.

**Under step 2.** The rung delivers, the set is tagged, and the checker types those nodes at the
set's id records. The keyed instance builds closure records. No row is minted for them, so the
reads refuse ("member record with no row").

This is a construction gap, and the one-layout answer closes it.

### F3: the general keyed-result readers

**The readers.** `callTyAt` and `callRetRepTy` answered "a keyed call's result is the
instance's" for every row `callBindRepKeyed` marks. That includes D15172's record-adoption rows.
There the instance is keyed at a wider record by design, while the call keeps its own type: the
caller reads the narrower record it delivered.

**What broke.** Reading the instance's result there broke D17114's bridge ("ref valtype with no
interned shape").

**Scope.** The rule holds for a delivered key, not for an adopted one. Under the one-layout
answer it needs no reader of its own (below).

## The answer: yes, one layout

A delivered-keyed call's result can take master's closure-path layout, keyed per instance.

**The values are the same.** At the maker's argument the delivery builds the member's closure
(`fnCloCoerceNote`, D14884's cloAt), the value master's closure path hands the same parameter. So
the instance keyed at that closure is master's closure-path instance of the maker: the same
parameter rep, the same literal record (`{f: (i32) => i32}`), the same result.

**The gap is what the checker types around it.** The difference is not in the value or the
instance. It is in the checker's types for the nodes around the call: its result, the bindings
holding it, and the records nested inside it. Under step 2 those keep the set's id records, while
the value is the closure record.

**The rule.** The closure-path layout is decided where the call is built: the record solve's
build of the maker's result (`callBuiltTy`, `recFnBuiltAtDst`) and the rows it mints (`litRepTyAt`,
`emit_collect`). Under a delivered key, the maker's result, and every record and binding the solve
already follows from it (`recHeldDecl`, nested literals), is built at the instance's result.

**Why no consumer changes.** That is one build fact, in the record solve, which owns builds
today. Every consumer then reads the rows and stamps master's closure path reads, because they are
the same rows. No consumer arm is new. `memberTyAt` and the keyed arms of `callTyAt` and
`callRetRepTy` are not needed:
- a field read off `q` reads `q`'s stamp, which is the closure record;
- F1 never sees a change, because no hole-instance receiver is delivered-keyed;
- F3 keeps its adopted reading, because an adoption is not a delivery.

What this changes:

| piece | under one layout |
| --- | --- |
| `callInstKeyDelivered` and its writers (the branch) | kept: the one key per call, which the build reads |
| `elabOneKeyAt` / `elabOneKeyCheck` | kept: the backstop |
| `memberTyAt` | deleted: consumers read the build's stamps |
| `callTyAt` / `callRetRepTy` keyed arms | deleted: the build stamps the call (`repStampKeyedCall` generalised into the record solve) |
| D16738's rung | deletes, see below |

## D16738's rung

**What it is.** The rung refuses to tag a set when a parameter of an un-annotated maker is stored
into a record field the solve builds with a closure: the field's row is a closure's, and the set's
id cannot stand there.

**Under one layout.** The delivery makes the value at that field a closure, so the field's row is
the closure row on both paths. The refusal has nothing left to protect. The rung deletes, and
`ftCloFieldHand` is its replacement, with no second predicate.

**The ordering.** The rung's deletion is the change that exposes F2, so it lands in the same PR as
the build rule, never before it.

## Order to build it

1. The record solve builds a delivered-keyed call's result, and what the solve follows from it,
   at the instance's result. Graded on F2's five cases and k8, with the rung still in place, so it
   moves nothing.
2. The rung deletes for `ftCloFieldHand`. Graded on D17797's witness and the `mk(inc)`/`mk(dbl)`
   pair.
3. The full census:
   - 9960 runs, and 0 lost in the distilled corpus;
   - an empty `VL_INST_KEYS` diff outside the delivered-keyed files;
   - rep-fuzz, phase state and self-compile fuel.

**Not addressed here:**
- [D17903](inventory/archive.md), a closure field stored into a set binding, refuses on master and
  under step 2 alike.
- [D17773](inventory/archive.md) needs an earlier slot fact (census).
