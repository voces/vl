## Type system (Track A)

- A type match or test on a field walk's name runs, decided per field: `match F { i32 => x.[f]  _ => 0 }` is the taken arm's value at each field, and a record walk's field value may match too (functions.md T9.12).
