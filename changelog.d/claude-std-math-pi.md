## CLI (Track C)

- **`std:math` quarter turns:** `sinPiF64`/`cosPiF64` and f32 twins compute sin(πx)/cos(πx), exact at every multiple of 1/2 (so `cosPiF64(0.5)` is `0`, where `cosF64(PI / 2.0)` is 6e-17), within 1 ulp elsewhere (#13025).
