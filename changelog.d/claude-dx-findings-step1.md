## Type system (Track A)

- **`prefer-match` reads the checked type (D19622 closed):** the hint moves from the lint to the checker and fires only where a `match` over the subject's type admits each literal, so an `f64`, nullable or char-literal chain is no longer advised; the checker's findings take their severity from one table, and the LSP shows them.
