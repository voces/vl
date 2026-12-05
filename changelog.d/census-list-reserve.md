## Codegen, memory & runtime (Track B)

- **IR: the start body reserves a `[]` its pushes fill**, as legacy does: `list reserve outside a function` 7 → 0 programs in the regen-9 population, all 7 fully claimed ([refactor-notes/2026-11-26-ir-start-body-list-reserve.md](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/refactor-notes/2026-11-26-ir-start-body-list-reserve.md)).
