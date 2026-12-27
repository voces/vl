# Batch 20 (`claude/batch-1226b` at 331b306e): OK

Read: #14103's author's merge with batch 19 (2ccf743d, eight files) and the integrator's merge of
#14101 on top (79602cbc: imports in `calls`, `exprs`, `list_methods`, `maps`, `stmts`).

## The named risk: a core reader that takes a node or token from `../ast`

- Every function that `compiler/core/*.vl` imports from `../ast`, listed at 1ccef1fe (#14103's
  head, reviewed) and at the batch head: the only new one is `i32ToStr` in `std_table.vl`, which
  reads no node. The 23 readers that `tree.vl` exports (`nodeAt`, `nodeChildren`, `nodeTokOf`,
  `tokText`, …) come from `../ast` in `tree.vl` alone.
- In the #14101 merge, `maps.vl` drops `callHasTyArgs`, `callTyArgsOf`, `nodeAt` from its `../ast`
  import and takes them from `./tree`; `calls.vl` and `list_methods.vl` take `nodeAt`,
  `nodeChildren` from `./tree`. Only node types (`BinExpr`, `Call`, `Ident`, …) are left from `../ast`.
- `findings.vl` resolution: the batch's `says`, `unusedIn`, `isUnknown` with #14103's table by node
  (`note`, `has`, `isSame`) read as one piece; nothing keyed by text is left.
- Not in this batch, for batch 21: #14096's `late.vl` imports `nodeAt` and `nodeChildren` from
  `../ast` (told to its author).

## Run on the batch's compiler (r20, #14103's host)

- #14103's 9 edit scenarios (50 steps: check, run, bytes; cache carried over against a build from
  nothing): all equal. (`n1` step 1 "bytes differ" is a step that does not build in either.)
- The 288 repo folders of several files, cold, warm, after a comment before each of three modules
  and after it is taken out: all equal a build from nothing (178 run, 110 refused).
- #14101's 128 programs (tools/late-reviews/14101/): each answers as on 38e90571.
- 14,406 repo programs against #14101's own run: nothing lost, 49 newly right (batch 19's),
  the two declared T4.5 programs (D20894, D20895).
