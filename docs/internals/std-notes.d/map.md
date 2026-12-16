## `std:map`

- **Which clause admits it.** `std-design.md` D2 (c), a library a named consumer needs: the user
  project of #13025 ("map update-in-place"), whose counting and grouping loops spell
  `m[k] = (m[k] ?? init) + …` with the key written twice. Unblocked by D18054 (a type-parameter
  map key admitted at the template).
- **The name.** `update`, as Kotlin's `merge`/`compute` family and TC39's upsert proposal settle on
  one call that reads, transforms and writes; `getOrInsert` (insert only) answers a different
  question and is not here.
- **`Map<K, V>`, not `{[K]: V}`.** The two spell one type (records.md T7.1); the parameter is
  spelled `Map<K, V>` because a `{[K]: V}` parameter at two key reps in one program is refused at
  emit (D19639).
- **A nullable `V`.** `self[key] ?? init` cannot tell a stored `null` from an absent key; the header
  says so rather than adding a `has` probe, which would hash the key a third time.
