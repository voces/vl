## Type system (Track A)

- **`prefer-filled` hint:** an empty list filled by `for _ in 0 until n { xs.push(v) }`, `v` a literal, is hinted toward `filled(n, v)` from `std:array` (diagnostics.md D3.1).
