## Type system (Track A)

- **Postfix `x!`:** a checked non-null assertion (spec E8.8) typed without `null` that traps with `! at <line>:<col>: null`; a dead `!` is the warning `dead-non-null-assertion`, and `x! is O` stays refused.
