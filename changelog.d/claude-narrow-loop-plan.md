## Type system (Track A)

- A write in a loop body now meets the zero-trip path below the loop at the written value's instance, so an `is` test after `while`, `for` and `for … in` loops no longer folds on the entry's narrowing (D19837).
