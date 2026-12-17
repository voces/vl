## Type system (Track A)

- `for field f: F in T { … }` runs once per field of the instance's record (T9.12), with `f.name`, `f.index` and `x.[f]` per copy; a non-record type or a function field is refused, and D18835, D19746 and D19753 hold the rest.
