# A list's and a string's std methods need no import (`home-methods`)

[Architecture](../README.md) › [Proposals](README.md) › `home-methods`

**Status:** planned. Raised by #13025 ("a prelude for the common collection and string methods").

**Spec:** [M5.3](../../spec/modules.md#m5-3) (no prelude), [M5.4](../../spec/modules.md#m5-4),
[E11.4](../../spec/expressions.md#e11-4) step 3 and [E11.6](../../spec/expressions.md#e11-6) (the
home rung), [STD1.1](../../spec/std.md#std1-1) to [STD1.3](../../spec/std.md#std1-3). Row: D18522.

**Invariant.** A method call `x.f(…)` on a list or a string that no field, name in scope or
built-in storage operation takes is looked up in the receiver's std home module, `std:array` or
`std:str`, by the same lookup a named type's declaring module gets ([`recv-lookup`](recv-lookup.md)).
A free name is never found that way.

## What the request asks, and what is already ruled

The request is a prelude: `sorted`, `concat`, `join`, `filled`, `includes`, `startsWith`, `split`
callable with no import. The owner's rulings of 2026-12-05 already answer it, and this proposal
adds no language rule:

- **No prelude for free names** (M5.3, its `Why:` line): `std:str` and `std:array` both export
  `lastIndexOf`, and `indexOf` and `includes` collide too once the string built-ins move to
  `std:str` (STD1.3), so a free-name prelude needs type-directed dispatch of a free call, which
  M5.1 refuses. `filled(3, 0)` keeps its import; the existing refusal names it.
- **The method spelling finds the home module** (E11.4 step 3, `[planned]`): `xs.sorted()`,
  `xs.concat(ys)`, `s.startsWith("a")`, `s.split(",")` run with no import. This is the part of the
  request that is owed, and it is D18522's capability.

So the work is to build E11.4 step 3, plus one std change below.

## What changes

- **Shadowing.** None new. The home rung is the last rung (E11.6 order: field, names in scope or
  a named type's module, built-in storage operation, home module). A home-module function never
  shadows a built-in storage operation, so no program's `push` or `length` changes meaning.
- **A user function of the same name.** A `self`-function in scope keeps the call whenever its
  declared `self` class overlaps the receiver's (E11.4 step 3); one of a disjoint class steps aside
  and the search continues. A function whose first parameter is not named `self` is not a method
  and never blocks or takes a method call. A free call `sorted(xs)` resolves to the name in scope
  or is refused, as today.
- **`join` on a `string[]`.** Its receiver is a list, so its home module is `std:array`, but `join`
  lives in `std:str`. `std:array` re-exports it (E11.4 counts re-exports), which needs the
  std-api-reviewer; no other `std:str` export takes a list `self`.
- **Seed size.** None measured to change: the compiler's own sources do not depend on the rung,
  and the new code is one more candidate source in `ufcsCalleeOf`'s home rung (`homeModuleOf`
  answers `std:array` / `std:str` for a list / string head). Generated code: none; DCE keeps only
  what is called, as with an import.
- **Compile time.** A program with a miss loads `std:array` or `std:str` (embedded, already
  parsed when any std module imports it). It is loaded only on a miss, never eagerly.
- **Diagnostics.** A method miss with no home-module candidate keeps its refusal; the
  `'f' is not imported` refusal for a list or a string receiver disappears with the rung.

## How it would be built

`homeModuleOf` (`compiler/check_getter_effects.vl`) gains a list and a string head, resolved to
the embedded `std:array` and `std:str` modules, loaded on demand by the driver; `ufcsCalleeOf`
reads it unchanged through `typeBoundNameIn`. The grading list is D18522's.

## Open questions

1. Confirm that no free-name prelude is wanted beyond the method spelling (M5.3 stands).
2. Confirm the `join` re-export from `std:array`.
