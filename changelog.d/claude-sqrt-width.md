## Type system (Track A)

- **D19643 closed:** `sqrt`, `floor`, `ceil`, `trunc`, `nearest` and `copysign` over a generic operand compute at the width each instance gives: an `f32` instance stays `f32`, an integer one widens to `f64`.
