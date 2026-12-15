# A list's and a string's std methods need no import (`home-methods`)

[Architecture](../README.md) › [Proposals](README.md) › `home-methods`

**Status:** planned

**Spec:** [M5.3](../../spec/modules.md#m5-3) (no prelude), [M5.4](../../spec/modules.md#m5-4),
[E11.4](../../spec/expressions.md#e11-4) step 3 and [E11.6](../../spec/expressions.md#e11-6) (the
home rung, already ruled and marked planned), [STD1.1](../../spec/std.md#std1-1) to
[STD1.3](../../spec/std.md#std1-3). It adds no language rule.

**Invariant.** A built-in head's home module is its STD1 module (`std:array` for a list, `std:str`
for a string), and every reader of "the receiver type's module" gets that answer from one
producer, so a method call `x.f(…)` that no field, name in scope or built-in method takes is
looked up there by the same lookup a named type's declaring module gets. A free name is never
found that way.

## Prevents by construction

A list's or a string's method reachable through one reader of the home module and not another
(method call, operator, getter placement); a home-module function changing what a built-in method
or a name in scope means; a module set that differs between the checker's lookup and the merged
program it checks.

## Interface

- **Producer.** `compiler/check_getter_effects.vl:homeModuleOf`, today keyed on the declared name
  a receiver type was written through, gains one arm keyed on the type head: a list or a string
  answers its STD1 module.
- **Membership.** The module set is fixed before merge (`compiler/driver.vl:modRewriteAll` banks
  scopes and overload sets over a fixed module order), and a miss is known only at check. So the
  driver adds `std:array` or `std:str` before merge when the program spells a `.f(` whose `f` is a
  list or string `self`-export in the generated receiver table (`compiler/std_receivers.vl`,
  `stdRecvName`, which already serves the missing-import hint). The scan over-approximates: an
  added module that no call reaches costs parse and check time, nothing in the output.
- **Readers.** `compiler/check_member_call.vl:ufcsCalleeOf` through `typeBoundNameIn` (the method
  rung), `compiler/check_relate_core.vl:opDeclFor` (operators), `typeBoundSelfFnOf` and the rung
  tests in `compiler/check_demands.vl`, and getter placement in `compiler/check_program.vl`. All
  of them take the new answer; an operator on a list then searches `std:array`'s exports, which
  declare none.

## What changes for a program

- **Shadowing.** The home rung is the last (E11.6: field, names in scope or a named type's module,
  built-in method, home module). A home-module function never shadows a built-in method.
- **A user function of the same name.** A `self`-function in scope keeps the call when its declared
  `self` class overlaps the receiver's; one of a disjoint class steps aside (E11.4 step 3). A
  function in scope whose first parameter is not `self` keeps today's refusal ("'sorted' is not a
  method — its first parameter is named `xs`"), rather than letting the call reach std past the
  user's own function: the refusal names the fix, and keeping it leaves the door open.
- **`join` on a `string[]`.** Its home module is `std:array`, but `join` lives in `std:str`;
  `std:array` re-exports it (E11.4 counts re-exports; one declaration, so not an M5.1 clash). It is
  the only `std:str` export with a list `self`.
- **A free call.** `filled(3, 0)` keeps its import and its refusal naming it (M5.3).
- **Seed size.** The new arm and the pre-merge scan are new compiler code, so the seed grows by
  them; to be measured on the PR. Generated code does not change: DCE keeps only what is called.
- **Compile time.** Only a program the scan matches loads the module (measured: `vl check` of a
  small program 0.02 s without the two imports, 0.04 s with both).

## How it would be built

The `homeModuleOf` arm and the driver's pre-merge scan above, in one PR, graded on the open row
for this rung (its grading list: a name in scope still wins, a free call stays refused, a
re-export is found, numbers, booleans, maps and sets find nothing new, an un-annotated `self` in
scope keeps the call, a disjoint `self` in scope steps aside). The `join` re-export is a `std:array`
change and goes to the std-api-reviewer.

## Open questions

1. Confirm that no free-name prelude is wanted beyond the method spelling (M5.3 stands).
2. Confirm the `join` re-export from `std:array`.
3. Confirm that a non-`self` function of the name in scope keeps the refusal.
