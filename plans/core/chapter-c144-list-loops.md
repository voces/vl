# C144: loops over lists, step 0 (from reading the code; nothing built yet)

## Where the gap comes from
- Today's compiler holds a list's backing and length in locals across a loop. It decides this while lowering
  (`ir_lower.vl:irLoopHoistOpen`), from the syntax tree: `wasmEmit.vl:loopHoistCands` walks the loop's
  source for anything that may resize a list (`hoistSafe*`), for the lists indexed (`hoistScan*`) and for writes
  to them (`*RebindsDecl`, `stmtAssignsProp`). A read finds its row by declaration and field (`liveHoistRow`).
- A unit has no syntax tree, so it opens no row and reads the header each turn.
- The several turns a test come from the IR (`ir_unroll.vl`), so a unit already gets those.

## What already answers the same question from the IR
`ir_bce.vl` decides whether a loop may resize a list or write a variable (`writesOnly`), and names a list by
variable, global or field path (`listKey`). It runs for today's code and for units.

## The wanted form
One pass after `irBce`: for each loop where `writesOnly` holds, every list read, store or length in it whose
key the loop doesn't write is held. The loop lists what it holds, and the read says which entry it uses. The
lowering opens the locals from that list, and the syntax walks above go.

## To settle first
- The walks accept some calls (`hoistSafeMemCall`, `hoistSafeLeafCall`); `writesOnly` must accept no fewer.
- Strings are held the same way today (three locals), except split views.
- A nullable list is not held: the header would be read above the null test.
- An enclosing loop's row is used by the loops inside it.
- First test: `cuts` in tests/vl/ir_unit.test.vl, a store whose value pushes onto the list it stores into.
