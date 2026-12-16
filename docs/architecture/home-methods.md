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
  answers the named type's module when it exports `name`, else the head's home module, and notes a
  miss when that module is held. Every reader that has the method's name asks `homeModuleFor`.
- **Membership.** The driver's token scan (`compiler/driver.vl:modScan`, `modHomeMask`) adds an
  injected edge to the `HOME_SPECS` module whose bit `modHomeMask` sets when a module spells a `.f(` whose `f` is a list or
  string `self`-export, or a number's intrinsic, in the generated receiver table (`compiler/std_receivers.vl`); the module
  gate arms on the same spelling in both copies (`cliHasHomeMethod`, which the JS hosts reach
  through the seed's `srcNeedsModules`, and the native host's `has_home_method`, names from
  `scripts/gen-std.vl`). The host fetches the module, but the graph
  follows the edge only under `modHomeForce`: a compile first checks without it, and when a method
  call on a list or a string misses a name the held module exports (`homeModuleFor`, which sets
  `ufcsHomeMissed`), `modCompileHome` compiles again with the home modules merged. Re-exports of a
  home module are home methods too (`scripts/gen-std.vl:homeReExportRows`). A program whose
  calls never reach a home module merges nothing it did not import, so its output is the output
  it had before this mechanism.
- **Readers.** `compiler/check_member_call.vl:ufcsCalleeOf` through `typeBoundNameIn` (the method
  rung); for a number, `compiler/check_getter_effects.vl:homeIntrinsicOf`, which answers the
  numeric intrinsic `std:math` exports when it takes the receiver as its first operand (the
  receiver table's row for it, `compiler/std_exports.vl:stdRecvRowOf`), and the member call is
  lowered into that intrinsic's plain call, so every later reader, the emitter's included, reads
  an intrinsic call (the target is a lowering that mints the call per instance; today's in-place
  rewrite is under Status and gaps); `compiler/check_relate_core.vl:opDeclFor` (operators), `typeBoundSelfFnOf` and the rung
  tests in `compiler/check_demands.vl`, and getter placement in `compiler/check_program.vl`. All
  of them take the new answer; an operator on a list then searches `std:array`'s exports, which
  declare none.

## What changes for a program

- **Shadowing.** The home rung is the last (E11.6: field, names in scope or a named type's module,
  built-in method, home module). A home-module function never shadows a built-in method.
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

- Seed: +4,553 bytes (0.056%) for the scan, the classifier, the producer and the rerun.
- A program that calls only a string's built-in `indexOf`: the gate arms and the host fetches
  `std:array` (about 6.5M fuel at `vl check` over a 2M-fuel program); nothing is merged.
- A program that uses a home method checks twice; the second check costs what the same program
  with the import written costs.
- Self-compile: +0.098% fuel.
- A number's home (`std:math`): seed +216 bytes, self-compile +0.035% fuel. `x.sqrt()` with no
  import costs what `sqrt(x)` with its import costs (117.9M against 116.9M fuel at `vl check`).
  A program that spells an intrinsic's name as a method on another receiver (`"a".max()`) arms
  the gate and the host fetches `std:math` (1.9M to 10.5M fuel); nothing is merged.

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
- The first, held check is whole: a large program that uses one home method pays its check
  twice. A check that stops at the first home miss would halve that.
- `compiler/check_overload.vl:homeStepsAside` repeats the nominal class-disjointness test of
  `ufcsScopeStepsAside`; one body serving both a named head and a home head removes it.
