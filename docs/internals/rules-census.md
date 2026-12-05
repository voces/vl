# Working rules: census, triage and capability work

Part of the repo's working rules: binding, like `CLAUDE.md`, which points here (read it before grading, grouping or counting corpus cells, filing or closing a silent family, or narrowing a refusal).
Moved verbatim out of `CLAUDE.md` by a coordinator process ruling, 2026-12-04; the evidence behind
each rule is in [`working-rules-evidence.md`](working-rules-evidence.md), under the same headings.

## Census and the distilled corpus

* **The full census (`scripts/silent-sweep/census/`) is a DISCOVERY instrument, not a gate**: ~35
  min at `JOBS=4`, run deliberately and alone. **After any full sweep, re-distil** —
  `scripts/silent-sweep/distilled/redistil.vl`, then `regress.vl -- <seed> --write-baseline`.
* **Generated corpus files are ONE LINE PER CELL** (named-set coordinate JSON under `census/`);
  the distilled baseline and index are one file per cell (`baseline.d/`, `expected.d/`). Read and write them through `loadCells`/`dumpCells` in
  `scripts/lib/corpus.vl`, never a whole-file JSON parse. Add no field nothing reads.
* **Refuse a candidate on `runs → not-runs`, not on `loud → silent`.** Veto on: a `runs` cell lost,
  a new compiler trap, or a corpus module that stops building. Loud→silent is measured, named and
  recorded as a price. A lost `runs` cell may be accepted only when all four hold, argued in the
  row: it ran by coincidence of representation rather than by rule, the loss is a loud positioned
  diagnostic, the lost cells are named in `named/`, and what would buy them back is identified.
* **When a grid or a refused candidate names a set, the set goes in `named/`** (not a collapse, not
  the whole grid): commit the coordinate JSON under `scripts/silent-sweep/census/`, materialise with
  `census/mkset.vl`, add the cells to `distilled/named/`.
* Report `runs → not-runs` and `→ silent` explicitly, never histogram deltas. Re-grade a named set
  against a new seed rather than rebuilding its grid.

Why: [evidence](working-rules-evidence.md#gates).

## "Zero silent rows" is a claim about the INVENTORY, not about VL

**Name the population in the sentence.** "0 of 199 filed rows" and "3,704 of 7,021 corpus cells
run" are different facts; only a corpus figure is about VL. Why:
[evidence](working-rules-evidence.md#zero-silent).

## A NORMALISED MESSAGE IS NOT A TYPE, AND A MESSAGE IS NOT A SCOPE

* A normaliser keeps primitive widths' digits (`i64` is not `iN`); read the raw list, not the bucket.
* A refusal's sentence describes the arm that fired, not the feature. **Before believing a
  refusal's scope, run the plainest program the sentence forbids** — one row per member of any
  supported list it names. Narrowing the message is part of the fix, not a substitute for one.

Why: [evidence](working-rules-evidence.md#normalised-message).

## COUNT A POPULATION BY WHERE ITS CELLS CAME FROM, NOT BY THEIR MESSAGE

Group by originating grid before scheduling: `collections.Counter(k.split("_")[0] for k in cells)`
(cell ids carry their grid). Why: [evidence](working-rules-evidence.md#count-by-origin).

## A VALIDATOR SENTENCE IS NOT A MECHANISM — do not group silent cells by their message

**Let the ABLATION define the family, never the message**: delta-debug each cell to a minimal
witness (keep a line removed only while outcome *and* message hold), then remove one ingredient at
a time; that table is the family. **Cite the number you ABLATED**; a message count is labelled a
message count. Why: [evidence](working-rules-evidence.md#validator-sentence).

## A FIXTURE THAT ANNOTATES EVERY DESTINATION CANNOT SEE THE MISSING-ANNOTATION DEFECT

* **Write the un-annotated spelling of a fix's own witness before believing the fix.** A
  `redundant type annotation` hint agrees about the TYPE, not the REP.
* When a capability has a type PARAMETER, one position-matrix template leaves it open — a second
  template (`spread-into-generic-rest.matrix.vl` beside `spread-into-rest-parameter.matrix.vl`).

Why: [evidence](working-rules-evidence.md#fixture-annotates).

## A CAPABILITY GAP HAS A POSITION MATRIX — narrowing the checker first ships clause-1 bugs

* Order: **build the lowering, wire every delivery position, THEN narrow the gate.**
* Enumerate positions from the sibling's callers, then verify by RUNNING one program per position
  that prints a value proving the conversion happened.
* **`vl run scripts/capability-matrix.vl -- <template>` is the instrument — do not hand-write the
  grid.** A `matrix/*.matrix.vl` template grades all positions in both faces; `--before`/`--after`
  two seeds; non-zero on `runs → not-runs` or any `SILENT`; `--keep` leaves a red cell to file.

Why: [evidence](working-rules-evidence.md#capability-gap).

## Counting refusals

* Count refusal sites with `scripts/emit-refusal-sites.vl`, never a grep. Count MESSAGE LITERALS,
  never grep-matched lines. `scripts/capability-probes/live-sites.json` is the honest live count
  (`capability-probes.vl --live-sites`; `tests/vl-scripts/live_sites.test.vl` refuses a row with no probe).
* When the scoreboard's phrase list matters, re-derive it from the tree (`grep -hoE
  '"[^"]{12,}"' compiler/*.vl` against the current regex). Do NOT widen it to bare `unsupported` or
  `are not supported`; a phrase earns a place only if it admits the refused program was legal.

Why: [evidence](working-rules-evidence.md#goal-runs).
