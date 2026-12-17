## Type system (Track A)

- A field walk's body can loop over a collection typed by the walk's field type (`for c in xs` with `xs: F[]`); each copy's loop has its own variables (D19746).
