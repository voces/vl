# C117, PR 3a: records passed and returned as their fields, for units (`-O` only)

Second version, after an architecture review (2026-12-24) that built hand-made units through a patched copy: three wrong answers, two compiler traps and no way to link in the first version. Nothing built yet. Today's pass: `ir_rec_value.vl:recValuePlan`, page `record-fields.md`.

## Rule
Under `-O`, after every function of a module is ready and before any is lowered, one plan answers each signature once (`recValueParam`, `recValueResult`). The body, its callers and the function type read that answer. The plan and its scan of writes read one record of facts, `RecFacts`, which each producer fills; neither asks who built a function.

## Two pull requests
**A. Facts first, no change in output.** `RecFacts` replaces every checker question in `ir_rec_value.vl` and `ir_rec_writes.vl`:

| Field | Holds | Asked today in |
|---|---|---|
| `rfOpen` | functions whose every call is direct | `isOpen` |
| `rfExports` | exported functions | `recWritesNote` |
| `rfImports` | calls below this index go to the host (0 for checked code, which has `RCallHost`) | new |
| `rfUp` | heap to the heap it extends | `rootOf`, `recHasKin` |
| `rfPlaces` | record rep to the heap slot of each field; none keeps it whole | `slotsNow` (also read by `copyFields` and `remade`) |
| `rfRow` | record rep to its struct row, -1 for a unit | `remade` |
| `rfCells` | module variables that may be split; none for a unit | `noteCell` |

**A as built (PR #13990):** `rfPlaces` holds both the slots and the struct row (`RecPlace`), so there is no `rfRow`; `rfImports` waits for B; `ir_rec_facts.vl:recFactsOf` fills it for checked code; a raw `call` already counts as a call and a write in `irRhsEffect`.

`irRecValuePlan` fills it. Proof: byte-identical `-O` builds over the corpus.

**B. The door.** `unitsPlan(store, all: { puFn: IrFn, puNeeds: UnitNeeds }[]): string` in `ir_unit_store.vl`.
1. Exactly one unit for every index from `umImports` up; else an error, never "leave everything whole".
2. For each: the key and `notListed` on the function as made (so needs always describe the signature before the plan), then `unitReady`.
3. Fill `RecFacts`: `UnitModule` gains `umExports`. A function is open where it is not exported, not in `umSlots`, not named by an `rlSlot` and not `umIntText`. The producer claims nothing the door can't work out.
4. The plan, then the verifier on each rewritten body.
5. `unitSig(at)`: the parameter and result reps, for the function type.
6. `unitMake` on a planned unit lowers and names holes only. In an `-O` module it refuses one the plan hasn't seen.

`-O` code never enters `usKept`, and `unitKept` answers null at `-O`; the `O` in the key stays. `unFields` and `unFlat` leave `UnitNeeds`, with their rows on the page and in `ir_unit_store.test.vl`.

## What the scan must learn for units
Found by running, whole against split:

| Program | Whole | First version |
|---|---|---|
| a host function compares two results of `id(r)` | 1 | 0 |
| `ref.eq` on the same two | 1 | 0 |
| raw `struct.set` through another name | 9 | 5 |
| a field of a record local set on one path only | null trap | 0 |

- A call of an import crosses the boundary: `crosses` on its arguments' and result's reps. `crosses` also follows a map's key.
- One exhaustive `match` over `RawOp` and one over the raw effects, beside `irRhsEffect`: `struct.set` touches its heap; `ref.eq` marks both operands' heaps as compared, or everything where a rep names no record; the rest write no field. Marking "writes anything" alone does nothing unless the heap is touched too, and marking every raw operation would switch the plan off for any program that walks a map.
- `canSplit` requires a unit's record local to be set before every read.
- `unitReady` refuses a record literal whose layout isn't the rep's order.

## Tests
1. `ir_unit.test.vl`: each program above; a parameter read by field, handed on through two functions, written by a callee, called through a function value; a result taken apart and one kept whole; a ring of tail calls; a subtype written through its parent; a loop over a list held in a record parameter whose callee pushes to it; two reps on one heap, one split and one written; an import that returns the record it was given.
2. Random modules, 2,000 on both engines, against the same module built plain. The generator has an import that compares, `ref.eq`, raw `struct.set`, a retag with a write through the parent, a record in a global, a local set on one path, and functions with several callers. The plan must split something in at least half of the modules, or the run fails.
3. Planted faults, each of which must fail: ignore host calls, ignore `ref.eq`, "writes anything" without touching, position for index, one unit left out, ignore kin, ignore exports.
4. Refusals: a missing unit, a duplicate, a unit made before the plan, a second plan. Orders: a plain module after an `-O` one in one store, and a checked compile after a unit module.

## Bars
A: output identical, at most +60 lines. B: c2 record parameter and result through hand-built units within 10% of today at `-O`; at most +200 outside tests, stop at +300. Self-compile allocations and nesting (`scaling_shape`) measured before the pull request, not after.

## Who uses it
Stop 1 measures plain and `-O` (after-a1.md). The core passes `umOptimized: false` today, so CORE-3 has to turn it on and call `unitsPlan`; until then both rows can only go through hand-built units.

## Functions
All of `ir_rec_value.vl`, `ir_rec_writes.vl`, `ir_rec_sig.vl`; `ir_build.vl:irRecValuePlan`; `ir_unit.vl:UnitModule`, `unitReady`, `unitCode`; `ir_unit_store.vl:unitMake`, `unitKept`, `UnitNeeds`, `keyText`, `notListed`; `core/unit.vl:needsOf` (two dropped fields) and its `unitsOpen` call (`umExports`), with CORE-3.

## Integrator's answer (2026-12-24 18:45Z)
Stop 1 still measures `-O`. A is cleared once #13984 merges; no review if the corpus is byte-identical plain and `-O`. B: a second architecture review of this version while A is in CI, then cleared. `ir_unit_store.vl` is CORE-2's until its next pull request merges: keep B's code in functions of its own, and edit `unitKept`, `UnitNeeds` and `keyText` last.


## Third version of B: what the second review changed (2026-12-24, reviewer built and ran modules; its driver is /tmp/rv2/drv.vl)
Verdict: build with these changes. They win over anything above that differs.
- **Exits to the host are one rule, in one place.** Everything the host can reach crosses: arguments and results of an import, called directly or, where a slot names an import, through any `RCallRef`; exported functions' signatures; exported globals' reps. `umExports` lists functions and globals. The page forbids exporting the table. (Ran: a slot import and two exported globals gave wrong answers.)
- **`crosses` on a raw rep** touches its heap where that is one of the module's own types, and everything for an abstract heap. It follows a map's key as well; that part also reaches checked programs, so the byte comparison runs again.
- **Set before every read:** `ir_inline.vl:setFirst` answers it, once per variable in `bodyOf`. `ir_rec_sroa.vl`'s `webVar` lacks the test today (a plain build gives 0 where a null trap is due), so units get it there too.
- **The planned `IrFn` is kept per index** and compared by identity; the door refuses one that is already `irReady`; a plan that fails counts as the module's one plan.
- **Kin** comes from the supertypes in every own type's entry. **Places** go through one function shared with `ir_rec_facts.vl`, and the heap entry must have exactly the rep's fields.
- **Dropped:** the refusal of a literal's layout, the `rlSlot` test, the verifier step (`unitCode` verifies), `O` in the key, a separate source for `unitSig` (read it off the rewritten `IrFn`).
- **Tests changed:** `ir_unit_store.test.vl` and `ir_unit_const.test.vl` set `-O` at random and need changing. The parent write goes through `ref.cast`; two reps on one heap differ in content. New ones: a closure with a record parameter handed to an import, an imported global holding a record, an export at a raw rep, a record as the key of a map given to an import. The random generator gets slot imports, raw-rep imports and exported globals.
- **Pages:** `ir-unit.md`'s invariant says that at `-O` a unit's code depends on every unit of the module; `record-fields.md` lists the exits.
