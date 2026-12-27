Rows of `switch-day.md` that belong to function values. The new core only; today's compiler doesn't change.

| Rule | Before | Now |
|---|---|---|
| T8.1 | a function in a variable took arguments by name | refused, for a `const` that holds a lambda too, also inside a function |
| E11.3a | `s(1, 2, 3)` ran and `s([1, 2, 3])` was refused, where `s` holds a function with a rest parameter | the other way round; `s()` gives an empty list |
| T11.2 | `typeof mode` was `string` where `const mode = "dark"` | it is `"dark"`; the same for whole numbers and booleans |
| T9.2, E11.6 | a bound's method had to be a function in scope | a field that holds a function meets it too |
| T1.4 | `call(() => print(5))` was refused for `call<T>(f: () => T): T` | `T` is `void` where every function met there gives nothing |

The message for an unmet bound now also names the field, as today's does.

**Accepted before and refused now** (each was a mistake that today's compiler refuses): arguments by name on a function value, spread-out arguments for a held rest parameter, and another value where `typeof` names a constant.

**Still refused by name:** `call<void>(f)` with the type written out, and a function with a rest parameter at a written type. Both are listed in `docs/architecture/core/functions.md`.

**Not changed:** `readonly typeof r` of a record is accepted, which T4.9 allows. The spec example that says otherwise (functions.md:2001) describes today's compiler.

**Checks**, on batch 38 (#14199 and #14200 on master with batch 37)
- Linked tests: 529 and 385 pass. Lint is clean.
- Both cores: 11,091 programs right, 68 not built, 232 refused, 67 wrong. Nothing that was right is lost, and 5 programs are newly right.
- The new core builds the compiler, and that compiler writes today's 8,057,865 bytes of `entry.vl`.
- `tests/vl/inst_value_keys.test.vl` passes with `VL_CORE=new` (6 of 6). C167 saw it fail before #14199.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

