# A generator for function values and instances: design (lane 8, review §4.5)

Status: design, for the coordinator's ruling. Lane 8 of
`soundness-architecture-review-2026-11-30.md`. Not built.

## What it is for

The review's §4.5 gate: **`vl check` accepts ⇒ the program builds, runs, and prints what the
oracle prints**, over the space where C1 and C2 live (function values and instances). It finds a
defect's siblings before a row does, and it is the acceptance set FNREP (lane 2) and INST (lane 4)
are graded on.

## What exists, measured on master `62747f910`

- `scripts/oracle/gen_hof.ts`: 14 cases over generics, hole functions, function values, records,
  lists and maps of closures, and declaration order. `fuzz.sh --gen hof --seeds 4 --count 60` ran
  240 programs: **240 AGREE, 0 refused, 9.5 s wall, 7.8 s user**. It finds nothing today because
  its cases are each one fixed spelling. None of the window's F1 rows (D17997's grid, D18015,
  D18016, D18017, D17999, D18035, D18036, D18041) is reachable from it.
- `scripts/fuzzgen.vl` and `rep-fuzz-check.sh`: rep composition through data structures, with no
  function values written, captured or handed on.
- The oracle (`scripts/oracle/interp.ts`, `oracle.ts run`) is independent of the compiler and
  already classifies every outcome: AGREE, DISAGREE, UNSOUND, COMPILED-BAD,
  ORACLE-RUNS-REJECTED, REFUSED.

So the work is a new generator over the right axes, with gating on `fuzz.sh`'s existing verdicts.
There is no new oracle.

## The program space: a position matrix, not free generation

The defects in the window are a product of a few orthogonal choices about one function-holding
place. The generator enumerates that product, then samples compositions of it. Each program is
one place, plus the code that fills it and the code that reads it:

| axis | values |
| --- | --- |
| **holder** | un-annotated parameter `a` · `let b = a` copy · module `let` · record field · list element · map value |
| **members handed in** | one call · two calls, different members · three calls · the same member twice |
| **member kind** | hole (`hid`, `hdbl`) · generic (`gid<A>`) · closed (`(x: i32): i32`) · lambda literal · a closure capturing a local |
| **write** | none · direct `a = f` · from a capturing closure · from a closure nested two deep · from two closures · after the read (snapshot) · in value position `(a = f)` |
| **delivery** | direct call · binding · list element (index, `for`-in) · record field (one, two, nested) · map value · return · argument to a hole function (handed on) · `\| null` · a literal accumulator `let t = 0; t = t + a(3)` |
| **consumer** | one signature · two signatures (`f(3); f(2.5)`, per-call instances) · never called (inert, the stub) |
| **frame** | top level · in a function · in a function called twice |

The full product is about 6 × 4 × 5 × 7 × 12 × 3 × 3 ≈ 54,000 cells. Two filters cut it:
- a type filter, dropping combinations the design forbids (a closed `(i32)` member called at
  `f64`), decided by the same `at` lists `gen_hof.ts`'s library carries;
- a lint filter (unused bindings).

What's left is enumerated by **pairwise coverage**: every pair of axis values appears at least
once, about 600 programs. Random **composition** then stacks two places (a field of a list
element, a handed-on list of a captured cell) for depth.

Every program prints its values, so an outcome is a printed sequence, never `@log` alone.

## The oracle and the verdicts

`oracle.ts run` on each program (it already runs `gen_hof.ts`'s), compared with
`vl run --batch`. The gate counts:

- **Fail (soundness, never baselined):** DISAGREE, UNSOUND, COMPILED-BAD (a trap, invalid wasm
  or a wrong value where the oracle ran), or a compiler trap. Each one is a clause-1 find, which
  goes to the coordinator.
- **Ratchet (capability debt):** a program `vl check` accepts and emit then refuses. Today's
  D18035 and D18041 shapes land here. These are keyed by the program's axis tuple, in a
  committed baseline that may only shrink, with the same contract as `rep-fuzz-baseline.txt`:
  only a refusal may be baselined.
- **Counted (clause 2 at check):** ORACLE-RUNS-REJECTED, `vl check` refusing a program the oracle
  runs, reported per axis tuple and not gated. This is the list FNREP and L2 burn down. A
  generator whose share of these passes a ceiling fails, as `fuzz.sh` already does for its
  generators, so the generator can't drift into generating refusals.

The baseline key is the **axis tuple**, not a seed and index, so the same defect reached by two
seeds is one line, and a fix graduates every tuple it closes at once.

## Shrinking and filing

A failing program is reduced by the existing `fuzz-draft-rows.sh` path: delta-debug lines while
the verdict holds. Then one axis value at a time is swapped to its neighbour (field → list
element, two calls → one). That ablation table is the row's, so a clause-1 find arrives filed
with its class, per the class-not-witness direction.

## CPU budget

Measured cost on this box: about 33 ms of CPU per program (compile, run and oracle; 7.8 s user
over 240 programs in the hof run above).

| where | programs | CPU-s | |
| --- | --- | --- | --- |
| `gate.sh` | the pairwise set, fixed (about 600) | about 20 | 2% of the 1,100 CPU-s budget |
| nightly | a fresh seed of 20,000 compositions | about 660 | `fuzz-nightly.yml`, beside the rep fuzzer |
| on demand | the full filtered product | at most 1,800 (54,000 × 33 ms, before filtering) | before an FNREP step lands, as its acceptance set |

The pairwise set goes in `gate.sh` because it is cheap and deterministic. The compositions stay
nightly because their yield is in depth, not breadth.

## Build order (one PR each)

1. **The generator and its pairwise set**, report-only. It names today's failures by axis tuple.
   Any clause-1 found goes to the coordinator at once, and nothing is gated yet.
2. **The baseline and the gate row in `gate.sh`**, with the REJECT-only rule enforced as
   `rep-fuzz-check.sh` does.
3. **The nightly composition run.**
4. **The axes FNREP needs that this note does not list,** added as R1's shadow reports them.

## Open questions for the ruling

- **Emit refusals after a check accept:** should they fail the gate outright, or ratchet? This
  note proposes a ratchet. Failing outright would red the gate today on D18035's and D18041's
  shapes, which are parked by ruling.
- **One generator or two:** the pairwise enumerator is a different tool from `gen_hof.ts`'s
  random cases. This note proposes a new `scripts/oracle/gen_fnval.ts` beside it, sharing its
  library and `Rng`, rather than growing `gen_hof.ts`'s case switch.
