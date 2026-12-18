## Type system (Track A)

- A write on a path that leaves a loop by `break` or `continue` now meets the other paths at the loop's exit join, so an `is` test below the loop no longer reads a stale narrowing and traps.
