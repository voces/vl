<!-- inventory-split: source docs/internals/silent-class-inventory.md -->

# Silent-class inventory — one file per row

`D<id>.md` per row; [`TEMPLATE.md`](TEMPLATE.md) is what a new one starts from.

## How to file a row

1. `vl run scripts/inventory/ls.vl -- --next` prints the lowest unclaimed id (starting at the
   `D20100` floor so closed ids are never reused) and skips any live range held in
   `reserved/` — CLAIM A BLOCK FIRST with `--reserve D<lo>-D<hi> <holder> [<note>]`, which creates
   `reserved/D<lo>-D<hi>.md` on demand and release it with `--release` when done. Two agents running
   `--next` one second apart get the same answer, so an unreserved id can be minted twice.
2. `cp TEMPLATE.md D<id>.md` and fill it in. The heading id must equal the file's stem;
   `vl test tests/vl-scripts/inventory_rows.test.vl` refuses two files claiming one id.
3. The status line is the FIRST `**bold**` line and must name an outcome from the grader's
   vocabulary — `TEMPLATE.md` lists all twelve. It is what `ls.vl --status` reports, so a
   title reading `[CLOSED …]` over a live status line is a contradiction it will show.
4. `Repro:` then a 4-space-indented program that is the row's OWN witness, never a
   paraphrase. `vl run scripts/check-filed-witnesses.vl -- --strict docs/internals/inventory`
   runs every open row's; `vl test tests/vl-scripts/inventory_rows.test.vl` checks the structure.
5. Closing a row deletes `D<id>.md`, keeping regression coverage in `tests/cases/` or `tests/vl/`.

## Which rows are open

    vl run scripts/inventory/ls.vl -- --status open      # the rows that do not run
    vl run scripts/inventory/ls.vl -- --status silent    # check-clean invalid wasm, wrong value
    vl run scripts/inventory/ls.vl -- --tail 10          # the most recently minted ids

## D-number reservations

Held on demand in `reserved/`, one file per active range, created by `ls.vl --reserve`
and deleted by `--release`: one home, and no shared list for two lanes to conflict on. A
reservation held in an agent's memory instead of a file does not stop another agent minting the
same id. Check the id against MASTER, not your branch.

<!-- inventory-split: relocated prose follows -->
