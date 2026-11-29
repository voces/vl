# L2 S3.4d: the sets only the late decision tags, measured (lane CENSUS), 2026-11-29

`fnTagRedecide`'s last branch can go only when the check's fact retry (`ftTry`'s arrow-fact
attempt) reaches every set the late decision tags today: the precondition recorded in
`l2-inferred-interfaces-design.md` §8.1. This note measures that population and names its
mechanism. Design only, nothing built. The coordinator rules on the order against D17935.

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

## The proposal: record the composed fact

The coordinator prefers recording a fact where it means the same thing. It does here.
- A set-call row whose argument reads the caller's hole parameter, directly or through a
  binding that parameter seeds (`afSeedBind`, STORE B2b), is recorded as an edge from that
  parameter. That is `SetBind`'s `c` field, "the caller's parameter a handed-on argument reads",
  which already exists for the `BND_INST` edge.
- At each call that binds the caller's parameter to a set, the edge yields the same set-call
  row the direct spelling `fs[0](add)` would. So its facts are the facts the check already reads
  for that spelling, not a new kind.
- A caller that is itself called through a hole parameter composes again. That is a fixpoint
  over a finite edge set, and it stops when no new (call, set) pair appears.

The second family (122 sets through a container or binding) is expected to be the same edge,
with the set reaching the container through a seeded parameter. That is unverified. The first
build step ablates 10 of them before claiming it.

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
