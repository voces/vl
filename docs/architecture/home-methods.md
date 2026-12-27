# A list's, a string's and a number's std methods need no import (`home-methods`)

[Architecture](README.md) › `home-methods`

**Status:** built

**Spec:** [M5.3](../spec/modules.md#m5-3) (no prelude), [M5.4](../spec/modules.md#m5-4),
[E11.4](../spec/expressions.md#e11-4) step 3 and [E11.6](../spec/expressions.md#e11-6) (the
home rung, already ruled and marked planned), [STD1.1](../spec/std.md#std1-1) to
[STD1.3](../spec/std.md#std1-3). It adds no language rule.

**Invariant.** A built-in head's home module is its STD1 module (`std:array` for a list, `std:str`
for a string, `std:math` for a number), and every reader of "the receiver type's module" gets that answer from one
producer, so a method call `x.f(…)` that no field, name in scope or built-in method takes is
looked up there by the same lookup a named type's declaring module gets. A free name is never
found that way.

## Prevents by construction

A built-in head's home method reachable through one reader of the home module and not another
(method call, operator, getter placement); a home-module function changing what a built-in method
or a name in scope means; a module set that differs between the checker's lookup and the merged
program it checks.

## Interface

- **Producer.** `compiler/check_getter_effects.vl:homeSpecOfHead` classifies a receiver's head (a
  list, a string, a number type or number literal, through `T | null` and a union of one home);
  the home modules are one list, `HOME_SPECS`, which `scripts/gen-std.vl` writes into
  `compiler/std_receivers.vl` and every reader indexes. `homeModuleFor(recv, name)`
  answers the named type's module when it exports `name`, else the head's home module. Every reader
  that has the method's name asks `homeModuleFor`; the rung tests of `check_demands.vl` ask it through
  `homeModuleAt`, which has the call.
- **Membership.** The driver's token scan (`compiler/driver.vl:modScan`) adds an
  injected edge to the `HOME_SPECS` module whose bit `check_builtin_names.vl:homeMaskOf` sets when a module spells a `.f(` whose `f` is a list or
  string `self`-export, or a number's intrinsic, in the generated receiver table (`compiler/std_receivers.vl`); the module
  gate arms on the same spelling (`cliHasHomeMethod`, which every host reaches through the seed's
  `srcNeedsModules`). The host fetches the module.
- **Which compile stands.** A program is compiled with its home edges followed exactly when a call
  uses a module only an edge names, so a program that uses none is the one it is without the edges,
  its diagnostics included. `homeModuleFor` files each home module a call finds, or would find, a
  method in (`ast.vl:ufcsHomeUse`). `driver.vl:homeSureMask` guesses from the tokens which compile to
  run first, and `homeGuessWrong` compares the guess with what the check filed: a wrong one compiles
  again the other way (`HOME_RERUN`), so the guess decides only the cost. The std modules are checked
  ahead of the rest, and what their own bodies filed is dropped (`ufcsHomeRest`). A call only the
  elaboration resolves turns the edges on after its error.
- **What an edge brings in.** A home module no written import reaches lends only what the program
  spells ([lazy-check](lazy-check.md)). Re-exports of a home module are home methods too
  (`scripts/gen-std.vl:homeReExportRows`). A spelled one injects an edge to its declaring module as
  well, so such a home module does not bring that module in itself (`driver.vl:modReachSet`); the
  generator refuses a home module that calls a name it re-exports.
- **Readers.** `compiler/check_member_call.vl:ufcsCalleeOf` through `typeBoundNameIn` (the method
  rung); for a number, `compiler/check_getter_effects.vl:homeIntrinsicOf`, which answers the
  numeric intrinsic `std:math` exports when it takes the receiver as its first operand (the
  receiver table's row for it, `compiler/check_builtin_names.vl:intrinsicRecvRow`), and the member call is
  lowered into that intrinsic's plain call, so every later reader, the emitter's included, reads
  an intrinsic call (the target is a lowering that mints the call per instance; today's in-place
  rewrite is under Status and gaps); `compiler/check_relate_core.vl:opDeclFor` (operators), `typeBoundSelfFnOf` and the rung
  tests in `compiler/check_demands.vl`, and getter placement in `compiler/check_program.vl`. All
  of them take the new answer; an operator on a list then searches `std:array`'s exports, which
  declare none.

## What changes for a program

- **Shadowing.** The home rung is the last (E11.6: field, names in scope or a named type's module,
  built-in method, home module). A home-module function never shadows a built-in method. A name both
  have is the built-in's in a call whose arguments the built-in takes, and the home module's in any
  other (`compiler/check_demands.vl:homeModuleAt`).
- **A user function of the same name.** A `self`-function in scope keeps the call when its declared
  `self` class overlaps the receiver's; one of a disjoint class steps aside (E11.4 step 3). A
  function in scope whose first parameter is not `self` keeps its refusal ("'sorted' is not a
  method — its first parameter is named `xs`"), rather than letting the call reach std past the
  user's own function: the refusal names the fix, and keeping it leaves the door open.
- **`join` on a `string[]`.** Its home module is `std:array`, but `join` lives in `std:str`;
  `std:array` re-exports it (E11.4 counts re-exports; one declaration, so not an M5.1 clash). It is
  the only `std:str` export with a list `self`.
- **A free call.** `filled(3, 0)` keeps its import and its refusal naming it (M5.3).

## Costs

- A program that calls only a string's built-in `indexOf`: the gate arms and the host fetches
  `std:array` (9.6M fuel at `vl check`, about 2M without the call); the output is the same bytes.
- A program that uses a home method checks once, for less than the same program with the import
  written costs (`tests/vl/check_cost.test.vl`), when the guess is right. A wrong guess costs both
  compiles, and the one with the edges is the larger for a small program. It is wrong for a call
  whose name is a built-in method's too (`.indexOf`, `.includes`) on a list the tokens do not show to
  be one, for a home call beside a function or field of its name, and for another module's method
  or a value held under a std name.
- A number's home (`std:math`): seed +216 bytes, self-compile +0.035% fuel. `x.sqrt()` with no
  import costs what `sqrt(x)` with its import costs (117.9M against 116.9M fuel at `vl check`).
  A program that spells an intrinsic's name as a method on another receiver (`"a".max()`) arms
  the gate and the host fetches `std:math`.

## Status and gaps

- The number rung's rewrite (`compiler/check_member_call.vl:homeIntrinsicCallTy`) writes the call
  node after the resolve-time lowering (`callFn`, `callArgs`; the arena-write budget names it).
  It runs on the receiver's final type, but on a generic body's template node: once a type
  parameter's receiver reaches the home rung, the first instance would decide for every instance.
  Today a `T` receiver takes a member demand instead and never reaches it. The step that removes
  the write is a lowering that mints the call per instance.
- A home method through `?.` (`s?.trim()`, `m?.sqrt()`) is refused for want of an import, on
  every home head: the optional call does not reach the home rung. It closes when `?.` lowers to
  a guarded member call, which then goes through the same rung.
- The host fetches and lexes `std:str` and `std:bytes` with `std:array`, also where the program
  spells no method they declare.
- `compiler/check_overload.vl:homeStepsAside` repeats the nominal class-disjointness test of
  `ufcsScopeStepsAside`; one body serving both a named head and a home head removes it.
