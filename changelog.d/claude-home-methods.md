## Type system (Track A)

- **D18522 closed:** a list's or a string's std method needs no import (`xs.sorted(…)`, `s.split(",")`, `["a"].join("-")`); the home module is merged only when a call reaches it, so other programs compile byte-identically (#13025).
