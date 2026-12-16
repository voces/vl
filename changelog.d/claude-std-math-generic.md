## Self-hosting & modules (Track H)

- **`std:math` is generic:** `sin`, `cos`, `atan2`, `hypot`, `exp`, `log`, `pow` and the rest take `f64` or `f32` under one name, computing natively at that width; the `F64`/`F32` names are gone, and writing one names the plain export.
