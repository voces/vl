## Codegen, memory & runtime (Track B)

- **IR: a lambda's hole parameter is framed at the closure type its callers bind, and a captured hole argument is delivered at the call key's scalar through `irConvert`**: `parameter rep unsup` 12 → 0 units in the regen-9 population, all claimed ([refactor-notes/2026-11-26-ir-hole-param-closure.md](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-26-ir-hole-param-closure.md)).
