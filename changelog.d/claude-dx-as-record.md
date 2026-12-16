## Type system (Track A)

- **`{ … } as T` names the annotation:** an `as` cast of a record literal to a record type says the literal takes its type from where it is bound (`const v: T = { … }`), through the producer the empty-array-literal cast already used (diagnostics.md D2.7, #13025).
