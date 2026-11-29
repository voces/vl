# L2 S3.4d: the sets only the late decision tags, measured (lane CENSUS), 2026-11-29

`fnTagRedecide`'s last branch can go only when the check's fact retry (`ftTry`'s arrow-fact
attempt) reaches every set the late decision tags today: the precondition recorded in
`l2-inferred-interfaces-design.md` §8.1. This note measures that population and names its
mechanism. Design only, nothing built. The coordinator rules on the order against D17935.

## Correction

"untried" below was read from inside the late round, where `fnTagDecide` has already reset the
check's fact sets. So it means late-only and not open, split or refused, not "no arrow fact".
`2026-11-29-l2-untried-generic-and-path.md` gives the check-time classes:
- 95 sets fact-not-tried;
- 26 tried;
- 100 with no fact.

## The population

Probe: master `8860a4636`, built from one fixpoint seed, over all 9,570 `tests/cases` programs
(`vl run --batch`, 10,992 outputs). At every `fnTagRedecide` call it records each set the late
round tags that the check did not, classed by why the check's retry left it:

| class | sets | programs |
| --- | ---: | ---: |
| untried: the retry never saw it (no arrow fact names it, not a handed set) | 221 | 125 |
| open: an arrow fact exists, its argument types are open | 111 | 76 |
| split: the set's results split | 7 | 6 |
| outside or tried (the late decision overruling the check's facts) | 0 | 0 |

The untried sets, by the callee of the late (instance) calls through them:

| shape of the calls through the set | sets |
| --- | ---: |
| only a hole parameter's call inside an instance (`g(1, 2)` in `m1`) | 78 |
| only a container element, `const`/`let` binding or field holding the set | 122 |
| both | 21 |
| no late call (tagged as a leaf of another set's plan) | 7 |

COV-CLOS-3's 4 D17935 "freeze" programs join this population when filed. Whether the retry
below reaches them is measured on their names.

## The mechanism, on the witness

`scripts/silent-sweep/distilled/named/d15068_once2_first_let.vl`:

    function m1(g) { print(g(1, 2)) }
    function via(h) {
      let k = h
      const fs = [m1, m3]
      fs[0](k)
    }
    via(add)

- The arrow facts come from two sources: hole-call rows (`arrowRule`, a call through a hole
  callee parameter) and set-call rows (`arrowSetCallRows`, a call through a function set that
  hands an argument holding a set).
- `fs[0](k)` is a set call, but `arrowHandsSet` asks the argument's type at the check, and `k`
  types at `via`'s hole parameter there. The set `{add}` exists only per instance, once
  `via(add)` binds `h`.
- So no row composes the two edges: `via(add)` binds `h` to `{add}`, and `fs[0](k)` hands `h`
  on, through the binding `h` seeds, to `m1`'s `g`. With no fact, the retry never tries `{add}`,
  and the late decision is its only decider.

## The composed set-call edge reaches 5 of the 221

The witness's edge is a set call handing on the caller's hole parameter, directly or through a
binding the parameter seeds. A probe at `arrowSetCallRows` counts that edge, and it fires on the
witness (the control). Over the 125 programs with an untried set, it is present in 3 programs,
which hold 5 untried sets:
- `closures/forwarded-hole-fn-to-list-element-value-param.vl`
- `closures/hole-param-copy-handed-on-and-called.vl`
- `closures/written-let-seeded-by-hole-param-handed-through-list-call.vl`

So recording the composed fact is correct for its shape, but it is not the precondition's fix.

## The population is several mechanisms (ablation of 13)

- **Ten of the 122 container, binding and field sets.**
  - 7 are one mechanism: a hole call whose callee reads the function's own hole parameter, or a
    parameter holding a container, through a path. Examples are `xs[0]` of `xs = [a]`,
    `w = v = a`, `m.get("b")`, `r.f` and `v[i].f`. No hole-call row exists for such a callee,
    because `arrowRule` records a call through the parameter itself.
  - Of the other 3:
    - one composes that path with a container handed on (`call0([g], x)`);
    - one is a declared type parameter's value through a `let`;
    - one has no parameter at all (a top-level map read, then called).
- **Three of the 78 sets called only through a hole parameter.** None is the witness's edge:
  - a generic function value forwarded by name and called at two types;
  - a written `let` seeded by the parameter and reassigned;
  - a hole call on its own result (`g(g(x))`).

## What follows

- **The largest measured family is the path mechanism:** a hole call through an alias, element,
  map read or field of a hole parameter, 7 of 10 in the sample. Its fix records the hole-call
  row at the path: the fact a call through the parameter itself already gets, for the slot the
  path names. That is the next design to measure: the probe counts hole calls whose callee is
  such a path, over the 221.
- The composed edge (5 sets), generic function values at two types, reassigned written
  bindings and self-applied hole calls are each their own row, sized by the same probe.
- `fnTagRedecide`'s last branch goes only when every family has a check-time fact. This note
  claims none of them yet.

## The bar

- The retry reaches each set it claims: the probe's untried count falls, by family, and the
  sets it reaches are tagged by the check, not the late round.
- 0 runs → not-runs.
- `VL_INST_KEYS` and output movers are named. A set the check now tags where the late round did
  is expected to keep its instances.
- Codes 10, 20 and 40 stay 0.
- L2 within +1%.

## Order against D17935

The retry changes which sets reach the late round, and D17935 C changes how the late round marks
a set partial. The probe measures both on one seed. Whichever lands second re-runs it. C+ is
already measured against master, so it can go first.
