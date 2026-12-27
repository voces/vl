# Batches 1 to 3 as merged on master: programs that mix the PRs' ground

Master 4110a952 (with batch 4). Reviewer on Fable 5.2. Programs: `tools/late-reviews/master-mixes/`
(`rm.sh N|T file`: master's core, today's compiler). The merge commits were not read line by line: later PRs
have rewritten most of what they resolved, so the test is what master does now.

**One fault, of a valid program refused with a type error. No wrong answer, no accepted mistake.**

## A number written where a nominal number or null is wanted is refused (#14010 meeting #14018)

```vl
type Meters = new f64
const m: Meters | null = 1.5
let n: Meters | null = null
n = 2.5
const ms: (Meters | null)[] = [1.5, null]
function len(m: Meters | null): Meters { return if m == null { 0 } else { m * 2 } }
const a: Meters = len(1.5)
```

Today's compiler runs all of it. Master's core says "`m`: expected Meters | null, got 1.5" for each literal
(`b1.vl`, `b2.vl`). `const m: Meters = 1.5` is taken, and so is a `Meters` value or a nominal record literal where
`… | null` is wanted (`b3.vl`, `b4.vl` run as today's). So the literal's way into a nominal type is not asked when
the place may also be null. A refusal, but not one by name.

## Held

- Nominal numbers, strings and records with null (`b3`, `b4`): found and not found in a list, `??` with a nominal
  default, a `let` that a loop fills, a test that shows a nominal record: as today's.
- Lists that widen, shared records and string loops with null (`a2.vl`, 11 prints): a `readonly f64[]` view of
  an `i32[]` whose first element may be missing, a character found or not in a string loop, a record or null
  read at a wider field, a `let` that may be null filled in a loop over a shared list, a list of lengths or null:
  as today's.
- Mistakes at the call or the function (#14008) with null and nominal types (`e1` to `e15`): 14 mistakes are
  refused where today's refuses them (a null operand in an uncalled, an un-annotated and an exported function,
  two nominal types mixed, a field, an index, a length and a loop on a value that may be null, a nominal or
  null returned as its base). The 15th is valid and refused by name (`==` of a nominal or null with a number or
  null).
- #13990 as merged: not reached.
