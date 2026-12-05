## `std:base64`

- **`b64Char`/`b64Val` are a ladder rather than a table** because they invert each other
  exactly, and two tables that must agree is one more thing to get wrong. `std:json`'s
  `namedEscape`/`simpleEscape` pair follows the same rule.
- **`u8[]` is outside the generic surface** — not a `T[]`, so no `map`/`indexOf`/`sorted`;
  the loops are written out for that. `encodeBase64` fills ONE code-point buffer and calls
  `fromCodePoints` once, because `out = out + c` is O(n²).
- **The failure channel is `u8[] | Base64Error`, not `u8[] | null`.** A blob is
  machine-produced, so an offset locates a truncated transfer or a stray newline, and the
  four kinds call for different fixes — the "failure with information the caller needs" case
  `error-handling-design.md` spends `T | E` on, where `parseF64` answers `f64 | null` because
  a float literal has one way to be wrong. `kind` keeps the type structurally DISTINCT from
  `ParseError` as well.
