## Type system (Track A)

- An un-annotated `const` holding only `null` has the type `null`, as `const x: null = null` does: `x!` is refused and its dead tests warn (D18724, D19706); a `null`-typed name written into a union or `string | null` position takes that destination's null.
