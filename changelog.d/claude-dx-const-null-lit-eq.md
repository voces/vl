## Type system (Track A)

- A literal compare under an `if` over an un-annotated binding to `null` (`const x = null; if x == 1 { … }`) checks and runs instead of trapping the checker (D19704).
