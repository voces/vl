## `std:map`

- **Which clause admits it.** `std-design.md` D2 (a): collections are the language's own story,
  and `std:map` is in D2's initial inventory. The motivating ask is the user project of #13025
  ("map update-in-place"), whose counting and grouping loops spell `m[k] = (m[k] ?? init) + …`
  with the key written twice. Unblocked by D18054 (a type-parameter map key admitted at the
  template).
- **The name and its semantics.** `update` stores `f(init)` when the key is absent and `f` of the
  stored value otherwise: Swift's `dict[k, default: init]` mutated in place and Rust's
  `*m.entry(k).or_insert(init) = …`. Java's and Kotlin's `merge(k, v, fn)` store `v` unchanged when
  absent, which is why that name was not taken; TC39's upsert proposal settled on
  `getOrInsert`/`getOrInsertComputed`, which insert without transforming and are not here (no
  consumer). `std:hash`'s `update(self: Sha256, …)` shares the name; STD3.1 dispatches by receiver.
  A missing import gets no "not imported" hint (D19641).
- **`Map<K, V>`, not `{[K]: V}`.** The two spell one type (records.md T7.1); the parameter is
  spelled `Map<K, V>` because a `{[K]: V}` parameter at two key reps in one program is refused at
  emit (D19639).
- **A nullable `V`.** `self[key] ?? init` cannot tell a stored `null` from an absent key; the export
  comment says so rather than adding a `has` probe, which would hash the key a third time.
