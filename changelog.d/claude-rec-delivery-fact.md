## Type system (Track A)

- An existing record delivered to a record type that stores one of its kept fields differently (an `i32` field into an `f64` one, at any depth) is refused, as records.md T4.5 says; it was accepted at its own type and read the `i32` (D18498). A nested record that is only wider still takes its own type.
