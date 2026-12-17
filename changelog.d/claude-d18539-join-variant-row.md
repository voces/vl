## Type system (Track A)

- A value `if` or `match` typed as a union member's record (`{a}` with `P | W` in scope) opens at that member's row, so a wider member's arm fits; it emitted an invalid module (D18539).
