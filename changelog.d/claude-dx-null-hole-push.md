## Type system (Track A)

- A never-written `let x = null` pushed or set into an empty container, then followed by a concrete value, types the container (and `x`) as `T | null`, where the later value was read back as `null` (D19717).
