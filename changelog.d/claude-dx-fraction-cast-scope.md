## Type system (Track A)

- **D19621 closed:** `fraction-exact-cast` reads value `if`/`match` arms and bindings (an initializer, or every assigned value, `x /= k` as `x = x / (k)`) from write-sites, decided once every function is checked; a call carries no fact, as diagnostics.md D3.1 now states.
