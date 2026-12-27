# Member-call order (`member-call`)

[Architecture](README.md) › `member-call`

**Status:** partial

**Invariant.** A member call `x.f(…)` has one callee per site and receiver type: a field, a
`self`-function, a built-in method or the home module's function, in the order of [expressions.md §E11.6](../spec/expressions.md#e11-6).
The checker decides it once; every later reader of that site, at that receiver type, reads the
checker's answer and never re-derives it from the spelling `f`.

## How it works

**One function answers the order.** `memberRungAt(site, recvTy, name)` (`compiler/check_demands.vl`)
returns `MC_RUNG_FIELD` when the receiver's type has a field `name`, 0 when a `self`-function the
site reaches admits the receiver, else `MC_RUNG_BUILTIN` when the type has a built-in method of
that name. No type has both a field and a built-in method (`memberRungOnTy` answers those two from
the type alone), so it adds two decisions: between a `self`-function and a built-in, and, where the type
has neither field nor built-in, whether what the scope names can take the receiver (0) or its module's
function does (`MC_RUNG_HOME`). Its 0 means a `self`-function only where a built-in rung exists; at a receiver with no built-in rung (a union of
maps) a reader that must tell the two apart asks `selfFnAdmitsAt` itself. A union of maps' `get`,
`has`, `keys` and `values` stand at rung 3, read member by member at the type `lmCallRetTy` gives.
The checker (`lmCallAt`) and a hole's pin (`memberCallRetAt`) read all four, the instance's
re-check (`lmPinRead`) `get` and `has`, and the per-instance rewrite (`monoPinMemberCall`) `get`;
each takes the read only where `selfFnAdmitsAt` finds no rung-2 function.

**Admission.** Which candidates a call reaches is `recv-lookup`'s
fact; this page adds the order among them and the built-in. `selfFnAdmitsAt` asks the candidates [expressions.md §E11.4](../spec/expressions.md#e11-4)
steps 1 and 2 name, in order: an overload set's candidates at the site, the declaration the binder
recorded for the spelling (`memberDeclOf`), and the receiver type's home module
(`typeBoundNameIn`). Each candidate is asked one question, `selfCandAdmits`: an un-annotated
`self` admits every receiver, and a declared one admits a receiver whose first-parameter class
(`ovRecvHeads`) its own class (`ovParamHead`, a bare type parameter's being every class) overlaps.
The class is the receiver-overloading machinery's, never assignability or the body's demands, so
an edit to a body never moves a call. The declared type is read from `declTyOf`, or, once the
checker's scopes have closed, from `selfDeclTy`, banked when the declaration is checked. Step 3
(a std home module) is asked last, and `memberRungAt` answers `MC_RUNG_HOME` where it takes a call past
what the scope names ([home-methods](home-methods.md)).

**The checker's answer is the bank.** `memberRungAt` records each (site root, receiver type) answer
with a built-in rung in `rungAtBank` the first time it is asked, and answers every later ask from it;
`MC_RUNG_HOME` is computed from declared types at each ask. With it,
`memberRungAt` records the home function as the site's pick at that receiver type (`ovInstNote`).
`monoPinMemberCall` asks at the pinned type, or at the elaboration's type when no pin names the
receiver, and reads the callee by `ovInstPickAt` at that same type, never from the scope's binding. The checker asks
first: at a concrete receiver in `checkMemberCallNode`, and at each pin of a generic body in
`ufcsRule`. The emitter's per-instance rewrite and IR build ask after the checker's scopes have
closed, so they take the checker's rung instead of recomputing one they could no longer compute.
At a concrete site the checker also banks `MC_RUNG_BUILTIN`, `MC_RUNG_SELF_FN` or `MC_RUNG_FIELD` on
the call (`memberCallRungAdd`); the rewrite marks a type-parameter receiver's call
`MC_RUNG_PER_INSTANCE`. A type-variable receiver's field rung is the last checked instance's, so
`memberCalleeFn` sets it aside.

**Then the call is a call.** Once the rung picks a `self`-function, the call's arguments, receiver
first, are delivered as the direct call's.

**Built-in facts are the built-in's.** A fact the language states about a built-in method (N3.5's
first `pop`, a `push`'s or `clear`'s effect on narrowings, the string or list result of `slice`)
belongs to the built-in, not to the spelling. Each reader that keys a fact on a spelling first asks
whether the built-in took the call: the checker's write and narrowing effects through
`memberCalleeFn` (a call the checker resolved to a `self`-function is that function's call, never
the intrinsic `-2`), and the emitter through `memberCallTakesBuiltin(callIx, fnIx)`
(`compiler/ir_member_rung.vl`), which reads the banked rung and, for a per-instance call,
`memberRungAt` at the instance's receiver type.

## Interface

- **Producers** (write the fact): `compiler/check_demands.vl:memberRungAt` (the order, banked),
  `compiler/check_fn_decl.vl:fnDeclCheckSelfParam` (each `self`-function's declared `self` type),
  `compiler/check_member_call.vl:checkMemberCallNode` (the concrete site's rung, `memberCallRungAdd`),
  `compiler/check_annot_resolve.vl:lmCallRetTy` (a union of maps' rung-3 result, which the
  checker and a pin share).
- **Readers** (consume it): `compiler/check_demands.vl:ufcsRule` (each pin's fit check),
  `compiler/check_place_sig.vl:psCall`, `compiler/check_callee.vl:memberCalleeFn` (the callee
  whose writes a call is charged with; at an open receiver whose type has a built-in of the name,
  `compiler/check_demands.vl:selfFnOpenAt` picks from every `self`-function that admits its class:
  one stands for each instance's pick, and several, or a binding assigned again, are an unknown callee),
  `compiler/check_guard.vl:guardCallPlace` (a call of a null-test function narrows only where it
  runs that function; an open receiver, `guardRecvOpen`, is read by the name alone),
  `compiler/emit_mono.vl:monoPinMemberCall` (the per-instance rewrite, and its union-of-maps `get`
  read), `compiler/emit_rewrite.vl:drwWalkMemberCall` (a concrete site's rewrite, under `?.` at the
  non-null receiver's rung), `compiler/check_overload.vl:ufcsNotMethodMsg` (a refusal names the shadowed built-in),
  `compiler/check_demands.vl:memberCallRetAt` (a member call's result at a hole's pin, read through
  `substHoleTyReal` at any receiver whose head is not a variable; banked as the rung is, except at
  an open receiver) and `compiler/check_demands.vl:memberCallTakes` (a pin's
  demand on a member-call callee: only the field rung is judged as a field read).
- **Gated sites** (each asks `memberCallTakesBuiltin` before lowering a spelling as its built-in,
  so the predicate is the one place an emit-side reader learns the rung):
  `compiler/ir_build.vl:methodRhs`, `compiler/ir_build.vl:listTakeOf` (`pop` and `get`),
  `compiler/ir_build.vl:stmtNode` (the statement-position `clear` and map-store arms), `compiler/emit_classify.vl:exprIsStrMethod`
  and `compiler/emit_classify.vl:callIsArrSlice`.

## Entry points

- `compiler/check_demands.vl:memberRungAt`: the rung of a site at a receiver type.
- `compiler/check_demands.vl:selfFnAdmitsAt`: whether a reachable `self`-function admits a receiver.
- `compiler/check_builtin_methods.vl:memberRungOnTy`: the type-only half (field, built-in).
- `compiler/ir_member_rung.vl:memberCallTakesBuiltin`: the emitter's question.
- `compiler/check_node_rules.vl:checkSelfFnReachable`: [expressions.md §E11.7](../spec/expressions.md#e11-7)'s
  refusal of a function every admitted receiver's field shadows.

## How it is checked

- `tests/cases/methods/self-fn-shadows-builtin-method.vl`: each built-in list, map, set, string,
  newtype and generic-list method shadowed by a `self`-function in scope.
- `tests/cases/methods/self-fn-admitting-receiver-wins-over-builtin.vl`,
  `tests/cases/generics/member-call-self-fn-wins-in-generic.vl` and
  `tests/cases/modules/member-call-imported-self-fn-per-instance/`: the same value takes the same
  callee whatever its static type, per instance, and through an import.
- `tests/cases/generics/error-member-call-pin-misfit.vl`: a pin the function does not admit takes
  the built-in, which must fit the body's use.
- `tests/cases/types/guard-function-narrows-only-its-own-calls.vl`: a null-test function narrows no
  call that runs a built-in, a field or another function of its name.

## Prevents by construction

The same value calling different methods depending on its static type; an emitter or IR build that
lowers a call as the built-in while the checker typed it against a `self`-function (check-clean
invalid wasm); a test narrowing by a function the call does not run, at a receiver
of known type; a narrowing kept across a shadowing function that writes the narrowed place.

## Status

Partial. The order is decided once and banked, and the readers above follow it; some emitter arms
keyed on a member's spelling do not ask the rung. `memberCalleeFn` still decides two parts itself: a
built-in by the receiver's type (`builtinMethodOn`), until every call it is asked of has a banked
rung, and the binder's declaration for a call with none, until a body is checked before its effects
are summarised. So a generic body's call is charged with the scope function's writes and not with
those of an instance's own method: after `f(xs)` whose body calls `x.reverse()`, a narrowing of `xs[0]`
is wrongly kept. The new core has no such gap. `drwWalkMemberCall` also reads the receiver's type for a field, until every call it
is asked of has a banked rung. `guardCallPlace` reads an open receiver's call by its name, as the
last guard registered under the name the call's module binds, until each instance answers for its own call.
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: member-call$" tests/cases/known`.

## Detail

A function that takes a call and does not fit is refused, never handed back to the built-in, and
the refusal names it, where it is declared, and the built-in it shadows:

```vl
function push(self: i32[], x: i32) { print("fn") }
const s: string[] = []
s.push("a") // refused: no method 'push' for string[] — the free function `push` takes `self: i32[]`, declared at 1:1; it shadows the built-in `push` of string[] here, so rename it to reach the built-in
```
