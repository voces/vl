## Type system (Track A)

- **`fraction-exact-cast` warning:** `(x / 32.0) as! i32` warns at check time that a float quotient is whole only by chance, naming `floor(…)`, `nearest(…)` and `trunc(…)`; the constant-misfit refusal now names `nearest`, VL's spelling, not `round` (diagnostics.md D3.1).
