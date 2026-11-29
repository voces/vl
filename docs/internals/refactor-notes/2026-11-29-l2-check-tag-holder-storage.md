# L2 S3.4d: a check-time tag is sound only where its holders' storage is decided at check (lane CENSUS), 2026-11-29

This follows `2026-11-29-l2-untried-generic-and-path.md`. The (c) retry visits every set an arrow
fact names. It was gated, measured over all of `tests/cases`, and stopped by the coordinator's
stopping rule. This note says what the losses share, whether the retry can test that, and the
route left. Design only, nothing built.

## The measurement

- Base: master with #10963 (`6ca5014d8`), which closed (c)'s earlier last loss, D17965.
- Candidate: the base plus gated (c). The gate excludes a set whose function writes a slot of a
  container a parameter seeds (`arrowSeededSlotWritten`, D17966), or whose seed binds are not
  all established.
- Population: 10,111 programs, graded by `vl run --batch`. The 38 programs a hung chunk left
  without output on either side were run one by one: 0 differ.

| outcome | programs |
| --- | ---: |
| runs → not-runs | 3 (2 invalid modules, 1 emit refusal) |
| not-runs → runs | 1 (`closures/set-of-split-results-held-as-closures-copy-repointed.vl`, D16747's refusal, now correct) |

The late-only sets on the candidate, by check-time class:

| class | candidate | master `3b693879f` |
| --- | ---: | ---: |
| fact-not-tried | 32 | 95 |
| tried | 29 | 26 |
| open | 111 | 111 |
| split | 7 | 7 |
| untried (no fact) | 99 | 100 |

The 125-program population of the earlier notes held none of the three losses.

## The losses, ablated

Each witness is the smallest program I found that keeps the outcome; the "still runs" list is the ablation.

1. **A nullable binding of the set's value.**
   `function popped(m) { const g = m.pop(); if g != null { print(g(3)) } }` and `popped([h1])`.
   - Under (c): an invalid module, the union box `{i32, anyref}` against an i32 id.
   - Still runs under (c): `m[0]`, `m.pop() ?? h1`, `h1` annotated, `m` annotated.
2. **A generic member converted to a closure at a declared generic function parameter, and
   called directly at another type.**
   `take(a) { print(run(a, 2)); print(a("ab").length) }`, `take(id)`, with
   `run<U>(f: (x: U) => U, u: U)`.
   - Under (c): an emit refusal ("a set's function converted to a closure needs the member's
     instance at the closure's signature").
   - Still runs under (c): `run` un-annotated, `f` at i32, both calls at one type.
3. **A write to the hole parameter itself.** `w1(a) { a = dbl; print(a(3)) }`.
   - Under (c): an invalid module.
   - Its non-generic spelling is already wrong on master: D17969 (prints `3` for `6`) and
     D17970 (the write alone is refused at check). (c) reaches one more spelling of it.

With D17966's slot store, that is four shapes:

| shape | the holder | what is decided after check |
| --- | --- | --- |
| D17966 | a seeded record or list slot | the slot's storage, once the store is seen |
| loss 3 | the hole parameter | the parameter's storage, once the write is seen |
| loss 1 | an `F \| null` binding | the union box's arm rep |
| loss 2 | a closure conversion at a generic parameter | the member's instance at the closure's signature |

## The property

**A check-time tag of set `s` is sound only if every holder of `s`'s values has its storage
decided at check.** A holder is any binding, parameter, slot, nullable box or conversion
destination a value of `s` can reach. A tag gives each member an id, and every holder must store
that id. A holder whose storage the elaboration decides later can choose a closure rep or a box
the id does not fit. Each loss is a holder of that kind.

The late decision is sound for these programs because it decides after the elaboration, when
every holder's storage is known. That is why it is the only decider for them today.

## Can the retry test it at check?

Not directly. A hole parameter's or binding's storage is an elaboration fact: the per-instance
storage rows (`VL_INST_KEYS`'s storage summary) are built after check. The check knows a holder
exists, not what it will store.

What the check can test is a sufficient condition: no holder of `s` is one whose storage the
elaboration decides. The gates were partial spellings of that condition, and each loss found
another. Spelling the condition in full means enumerating holder kinds:
- slot, parameter and binding writes;
- nullable reads;
- conversions;
- whatever a fifth program shows.

That is the open-ended list the stopping rule exists to refuse.

## The route: tag, verify after the elaboration, untag and re-run

I8-PREP's seeded round adds a monotone "never tag `s`" fact, with a clean re-run when a set is
untagged. That is the general route here:

1. The check tags `s` from its facts (the retry, ungated).
2. After the elaboration, the late round compares each holder's decided storage with the tag.
   The check is: every holder of a tagged `s` stores the set's id, or a rep the id converts to.
3. On a contradiction, `s` is marked never-tag and the check re-runs clean. The set is then the
   late decision's again, as it is today.

This is sound by construction: a tag survives only where every holder agrees with it. It needs
no list of holder kinds, because it reads the decided storage rather than predicting it. Its price
is a second check whenever a contradiction fires. That count should be measured over the
population before it is built. The four witnesses above are its controls.

## The backstop

`fnTagRedecide` returns 10 (a second decider), 20 (an arm missing) and 40 (a key the check's facts
lacked). A fourth code, **80: a holder's decided storage contradicts a check-time tag**, is the
verifying step above, made loud first.
- Without the re-run it turns each of the losses here into a CI fault, not an invalid module or
  a wrong value.
- With the re-run, it is the trigger.

Either way it is checked once, after the elaboration, from facts that exist then.

## The bar, for the route

- Each of the four witnesses runs, and its set ends decided by the late round, or by the check
  where the holders agree.
- 0 runs → not-runs over all of `tests/cases`, in both drain orders.
- Code 80 fires on the four witnesses before the re-run is added, and on nothing that runs today.
- The freeze census (D17956) does not rise.
- The count of re-runs is named.
- L2 is within +1%.
