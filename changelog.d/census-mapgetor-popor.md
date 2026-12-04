## Codegen, memory & runtime (Track B)

- **IR: a start body holds an open type at the rep it is built at** (`irFnBuiltOnce`, `ibTyOpen`): `open temp type` and `shared member callee kid` 25 → 0 programs in the regen-9 population, 17 of them now fully claimed ([refactor-notes/2026-11-26-ir-start-body-open-type.md](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-26-ir-start-body-open-type.md)).
