## Type system (Track A)

- **`fraction-exact-cast` warning:** `(x / 32.0) as! i32` warns at check time that a float quotient is whole only by chance, naming `floor`, `ceil`, `nearest` and `trunc`; the constant-misfit note names `nearest`, not `round` (D3.1).
