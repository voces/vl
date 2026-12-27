# Which function a name means: the rules `model.vl` holds

From docs/spec only. "Kind" is M5.1's class: a number, a string, a list, a map, a set, `boolean`, one declared record, one `new` type.

| Written | Candidates, in order | Refused when | Spec |
|---|---|---|---|
| `f(x)` | the innermost binding of the name: inner function or parameter, then the module's own, then imports | nothing has the name; only imports have it and there is more than one; the argument doesn't fit | S3.3, M5.1, M5.2 |
| `x.f(a)` | 1. a field; 2. a `self`-function in scope that takes `x`, or is of its kind; 3. one exported beside the type `x` was written with; 4. the built-in; 5. std's, for a list, a string or a number | the first one that takes `x`'s kind doesn't fit: the search never goes on past it; a union's members reach different functions | E11.4, E11.6, M5.4 |
| `a + b`, `a[i]` | for a number, a string or a list, the language's own; else a declared operator in scope of that kind, then one exported beside the named type | as above | E17.1 |
| `x.g` (getter) | the getter of `x`'s own `new` type, whatever is in scope | the type has none | E11.5 |
| `"\{x}"` | a declared record, `new` type or union: the `toString` in its own module, exported or not. Numbers, strings, `boolean`: std:fmt | anything else; a list, map or set even when named | L7.3a |
| `x.f()` where `x: T` has a bound | what `x.f()` finds where the generic function is called, never a function of the body's own module | no candidate where the generic is called | T9.2, E11.6 |
| `x.f()` where `x` has no written type, or a bare `T` | per instance, as if written with that instance's type, in the body's module | as `x.f(a)` | E11.6, T9.5 |

Also:
- A function whose first parameter isn't called `self` is never a method, `std:math`'s numeric intrinsics aside (E11.4).
- A `self` with no type, or a bare `T`, takes every receiver. `T[]` takes every list (M5.1).
- Fit is delivery: `i32` fits `f64`, a literal union fits `string`, a member fits its union. A `new` type fits only itself (T2.6, T10.2).
- An import brings what the module exports under the name, never its private functions (M1.1). A re-export is the same function (M4.5).
- What may never change an answer: the order of imports, a module nobody uses, a file split in two (M5.1, M7.1).

- A receiver takes every method whose `self` takes it as an argument, so a declared record also takes one for fewer fields. Of several, the one for its own type is called; with none, the call is refused (E11.6, M5.1 as PR #14107 has them).
- A function in scope that is no method, or that an inner function hides, doesn't stop the search (E11.4, S3.3).
- A module may export its own function and a re-export of one name for different kinds (M5.1).

These follow the choices settled in [open.md](open.md). Not drawn: a union of records without names, an `if` over two names, and a plain function beside an imported method.
