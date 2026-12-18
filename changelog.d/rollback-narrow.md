## Type system (Track A)

- The check-run rollback gains two opt-in families, `RB_JOIN_TAIL` (join-tail tables, from the undo log and length marks) and `RB_NARROW` (the narrowing, flow and capture-row stacks, by length), which `checkMarkWith` takes and `checkRollback` cuts; no site names them yet.
