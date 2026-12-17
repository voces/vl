## Type system (Track A)

- An existing record delivered to a record type that stores one of its kept fields differently (an `i32` field into an `f64` one, at any depth) is refused, as records.md T4.5 says; a nested record that is only wider still runs (D18498).
