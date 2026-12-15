## Type system (Track A)

- `T.m` on a type that is no record, such as `FileKind.Dir` on a union of string literals, now says `FileKind` names a type and which literal to write (`"dir"`) instead of a flat-layout refusal (diagnostics.md D2.7, #13025 V-005).
