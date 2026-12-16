## Type system (Track A)

- **`prefer-match` reads the checked type (D19622 closed):** the hint moves to the checker and fires only where a `match` over the subject's type admits each literal; checker findings take their severity from one table, and the LSP shows them.
