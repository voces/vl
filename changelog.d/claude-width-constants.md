## Self-hosting & modules (Track H)

- **std:math `PI`, `INFINITY`, `NAN` take their use's width:** each is an unannotated constant (E9.1), so an f32 use reads the f32 value; `PI_F32`, `INFINITY_F32` and `NAN_F32` are gone. **D19657 closed:** a non-finite literal `const` reads at f32, its NaN the canonical quiet one.
