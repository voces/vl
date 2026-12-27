# C153 plan, read against #13987 at 041ba4cd

## First pull request, `unit.vl`
- `rhsOf`: first the five `partCall`s (read, at, size, cut, append), then `irRhsWith(r, { omAt })`, then on the fresh answer: `RCall`'s number, and the map shape of `RMapSet`, `RMapEntryRead`, `RMapOp`, `RMapHelperOp` (`shapeAt`).
- The constant fields are safe to drop: every producer in compiler/core/ writes the same constants (`parts.vl`, `records.vl`, `strings.vl`, `code.vl`, `maps.vl`). No one in compiler/ changes `mrLayout`, `soHoles` or `caWb` in place.
- `irRhsWith` lacks six kinds, not five: cut, join, new, push-many, slice, print. Trap: `ir_loops.vl:runCost` reads its null as "this loop stays rolled", so today's output would change. `runCost` has to refuse the six itself. `ir_copy.vl:copyRereads` reads the null too.
- Third copy, not in the brief: `stepsIn` and `addSteps` in the same file rebuild each operation and statement to change one operand. The nodes are fresh from `nodeOf`, so they can set that operand in place. About 50 lines more.
- Bars: core tests row by row, the core's bytes for every program it takes, today's bytes over the corpus, core compile fuel within 1%.

## Second pull request, after CORE-2's next
As the brief says; look each function up by name then.
