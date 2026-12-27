# A list's, a string's and a number's std methods need no import (`home-methods`)

[Architecture](README.md) › `home-methods`

**Status:** partial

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
  that has the method's name asks `homeModuleFor`.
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
  built-in method, home module). `std:array` and `std:str` export no name that a built-in method of
  their type has (`scripts/gen-std.vl:refuseHidden` refuses one), and numbers have no built-in
  methods.
- **A name in scope.** Only a `self`-function whose declared `self` can take the receiver's kind
  keeps the call. Past anything else the scope names (a function for another kind, a set of them, a
  function without `self`, a parameter, a constant) the home module takes it. One test says so,
  `compiler/check_demands.vl:scopeStepsAside`, and `memberRungAt` answers `MC_RUNG_HOME`, which the
  call itself, each instance of a generic body and the emitter read. A name with no home method keeps
  its refusal ("'size' is not a method — its first parameter is named `xs`").
- **A `new` type over a string or a list.** It is a kind of its own (E11.6), and `self: string` does
  not accept it, so `n.indexOf(x)` on a `new string` is refused as `n.trim()` is. It keeps the
  built-in methods of its base.
- **`join` on a `string[]`.** Its home module is `std:array`, but `join` lives in `std:str`;
  `std:array` re-exports it (E11.4 counts re-exports; one declaration, so not an M5.1 clash). It is
  the only `std:str` export with a list `self`.
- **A free call.** `filled(3, 0)` keeps its import and its refusal naming it (M5.3).

## Costs

- `indexOf` and `includes` are both a list's and a string's, so a call of either brings in
  `std:array` and `std:str`: `vl check` of `print("banana".indexOf("n"))` takes 13.3M fuel, and
  `print("banana")` 1.7M.
- A program that uses a home method checks once, for less than the same program with the import
  written costs (`tests/vl/check_cost.test.vl`), when the guess is right. A wrong guess costs both
  compiles, and the one with the edges is the larger for a small program. It is wrong for a home call beside a function or field of its name, and for another module's method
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
- A number's home method through `?.` (`m?.sqrt()`) is refused: the rewrite above takes a plain member
  callee only. A list's or a string's (`s?.trim()`) reaches the home rung where the receiver's type
  is written. On a receiver whose type is a type parameter or is inferred, it is refused, or, beside a
  `self`-function for another kind and at a receiver that can't be null, fails to build. Both go when
  `?.` lowers to a guarded member call.
- Beside a `self`-function for another kind, a generic body's call on a record field, an element, a
  loop variable or a closure's parameter is refused ("cannot pick it per instance").
- A `self`-function for an inline record (`self: { x: i32 }`) keeps a string's or a list's call and is
  refused: `ovParamHead` reads an undeclared shape as any kind.
- A constant, a function without `self` or a set of `self`-functions for other kinds that shares a
  number method's name (`const max`) keeps `x.max(y)` refused, and a generic body's number instance is
  not picked past a `self`-function for another kind: `homeIntrinsicOf` is asked only where the scope names nothing or a
  `self`-function for another kind.
- At a value of a named type, a constant or a function without `self` in scope still keeps the call from
  the type's own module (`scopeStepsAside` lets it by for a list and a string only).
- The host fetches and lexes `std:str` and `std:bytes` with `std:array`, also where the program
  spells no method they declare.
- `compiler/check_overload.vl:homeStepsAside` repeats the nominal class-disjointness test of
  `ufcsScopeStepsAside`; one body serving both a named head and a home head removes it.
