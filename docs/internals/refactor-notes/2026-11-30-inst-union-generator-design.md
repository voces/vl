# A generator for generic instances and union delivery: design (lane 8, step 4; review §4.5)

Status: approved by the coordinator (2026-11-30); step (1) built as `scripts/oracle/gen_inst.ts`. It is the second matrix the review's §4.5
names, beside `gen_fnval.ts` (function values), and the acceptance set for INST I2/I3 (lane 4) and
UNION U2 (lane 5). The contract, the oracle, the report and the gate are `fnval-check.sh`'s.

## What it is for

Clause 1 over the space where C2 lives: **three producers of a node's instance type**. In this
space a generic or hole function is instanced at several types, and its value reaches a union's
place and is read back through `is` or `match`. Like the fnval window, every defect here is a
place where two producers disagree about one node's type. They differ by instance, by arm, or by
which of two same-shaped records is meant.

What exists, and what it misses:
- `scripts/fuzzgen.vl` composes union payload reps (80 union spellings). It never instances a
  generic at a second type, and never narrows with `is` or `match` at a delivery position.
- `gen_hof.ts` and `gen_fnval.ts` instance generics only as function values.
- `gen_data.ts` has 4 union or generic spellings in all.

## The program space

One generic place, the type it is instanced at, the union it reaches, and the test that reads it:

| axis | values |
| --- | --- |
| **generic** | declared `<T>` (`function id<T>(x: T): T`) · hole (`function id(x)`) · generic over a list (`<T>(xs: T[]): T`) · hole over a list, called with `[]` (the unwritten-list default) · generic record maker (`<T>(x: T): { v: T }`) |
| **instances** | one type · two types · three types · the same type twice |
| **instance type** | `i32` · `i64` · `f64` · `string` · a record `{ a: i32 }` · its width twin `{ a: i32, b: string }` · a nominal twin (`type P = { a: i32 }` beside `type Q = { a: i32 }`) |
| **union** | `T \| null` · `i32 \| string` · a record width union `{ a } \| { a, b }` · a nominal-twin union `P \| Q` · a three-arm union |
| **delivery** | direct argument · binding · parameter · return · record field · list element (index and `for`-in) · map value · `if` arm join · literal accumulator |
| **test** | `is` on the arm · `match` over the arms · `== null` narrowing · field read after narrowing · none (print the whole value) |
| **frame** | top level · in a function · in a function called at two keys |

The type filter drops what the design forbids: an `is` on a type the union does not hold, or a
field read on an arm without the field. Coverage is pairwise for the gate (an expected ~100
programs, as fnval's pairwise is 97), the full filtered product on demand, and random compositions
nightly (a union of unions, a generic over a union). Every program prints.

**Nominal twins matter.** Two declared record types of one shape are one rep and two types. A
union of them, or an `is` between them, is exactly the place a structural producer and a nominal
one disagree. The axis gives one instance-type value and one union value to it.

## The oracle, the verdicts and the gate

As `fnval-check.sh`, with one script per generator family (`inst-check.sh` sharing the report):
- **Fail and never baseline:** MISMATCH, TRAP, INVALID-WASM.
- **Ratchet:** REJECT, as `CLASS<TAB>tuple` in a may-only-fall baseline.
- **Cap:** CHECK, a check refusal of a program the oracle runs.
- **Track:** a filed clause-1 cell lives in `known/D<id>.txt`, its row's file.

The oracle must narrow as the language does, so the first build PR adds what the oracle lacks:
`is` and `match` on record width and on nominal twins. It runs the controls first and reports any
`SKIP` population before a verdict is believed.

## CPU budget

`gen_fnval.ts` measures about 10 ms of CPU per program on this box.

| where | programs | CPU-s |
| --- | --- | --- |
| `gate.sh` | the pairwise set, ~100 | ~2 |
| nightly | the full filtered product, plus compositions from a fresh seed | ~300 |

## Build order (one PR each)

1. **The generator and its pairwise set**, report-only, plus the oracle's narrowing additions.
   Every clause-1 find goes to the coordinator at once, with the shrunk program and its ablation.
2. **The gate row** with its REJECT baseline, `known/` entries for what step 1 filed, and the
   CI step.
3. **The nightly leg**, beside fnval's.

When it is up, the coordinator's routing applies: COV-CALL, COV-IS and INST-P4 hear of it, and
the acceptance sets for I2/I3 and U2 are read off its tuples.

## Rulings (coordinator, 2026-11-30)

- **A separate `gen_inst.ts`**, sharing fnval's pairwise cover (`pairwiseBy`) and report
  (`fnval_report.ts --gen inst`): its places are values of an instance type, a different domain,
  and the joint product is too large.
- **Width arms follow the three-tier ruling** (DECISIONS.md, D17977), not plain structure: inside
  a union, the exact-shape arm, else the arm of the static type the value was delivered at, else
  the first width-conforming arm in declared order; outside a union, `is` is exact fit; a nominal
  (`new`) type never width-conforms. The expected answers come from the oracle, and `redeliver`
  (`const y: W = x` before the union) is a delivery value for tier 2.

## As built (step 1)

- `P | N` with `N = new { a: i32 }` is refused by the design (a newtype is erased to its base, so
  `is` cannot tell them apart), so the nominal union is `N | string`. A nominal value is built at
  its name (`const n: N = { a: a }`), not with `as`.
- 15,792 legal tuples; the pairwise set is 58. The first pairwise run found D18073: a value whose
  static type names no arm takes the widest conforming arm, not the first in declared order.

## As built (step 2)

- **Coverage of INST's census groups** (coordinator ruling: at least one cell per group, read with
  INST-P4's `classify.py`). The first build reached A3, B1 and C3 only. Seven `generic` values now
  reach the template facts substitution cannot express:

  | value | group | shape |
  | --- | --- | --- |
  | `gfnval` | A1 | a hole function value argument, `g((a) => a, L)` |
  | `glitw` | C2 | `const l = [x, 7]` in a `<T>` function, read back |
  | `glitneg` | C5 | the same in a hole function, negated (D18078 at `f64`) |
  | `gjoin` | C6 | `match k { 0 => ys, _ => xs }` over `T[]` and `string[]` |
  | `gnarrow` | C7 | `v is string[]` over a hole list handed an unwritten `[]` |
  | `gempty`, `gemptymap` | — | an unwritten `[]` or `Map()` beside an annotated twin (D18037's class) |

  The pairwise set (83 cells) reaches A1 in 8 cells, C2 in 5, C5 in 3, C6 in 3 and C7 in 7.
- **Template rules learned:**
  - `<T>(xs: T[])` with `xs is string[]` is check-refused at the instance, so C7 is the hole form.
  - `gjoin`'s value is `T | string`, so it has no re-delivery at the instance type.
  - `gemptymap` reads by index, because a method key is D18079.
- **The gate row** `inst generator`: `fnval-check.sh --gen inst --gate` against its own baseline,
  `scripts/oracle/inst-baseline.txt`.
