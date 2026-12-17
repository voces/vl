# Member-call order (`member-call`)

[Architecture](README.md) › `member-call`

**Status:** partial

**Invariant.** A member call `x.f(…)` has one callee per site and receiver type: a field, a
`self`-function, or a built-in method, in the order of [expressions.md §E11.6](../spec/expressions.md#e11-6).
The checker decides it once; every later reader of that site, at that receiver type, reads the
checker's answer and never re-derives it from the spelling `f`.

## How it works

**One function answers the order.** `memberRungAt(site, recvTy, name)` (`compiler/check_demands.vl`)
returns `MC_RUNG_FIELD` when the receiver's type has a field `name`, 0 when a `self`-function the
site reaches admits the receiver, else `MC_RUNG_BUILTIN` when the type has a built-in method of
that name. No type has both a field and a built-in method (`memberRungOnTy` answers those two from
the type alone), so the only decision it adds is between a `self`-function and a built-in. Its 0 means a
`self`-function only where a built-in rung exists; at a receiver with no built-in rung (a union of
maps) a reader that must tell the two apart asks `selfFnAdmitsAt` itself. A union of maps' `get`,
`has`, `keys` and `values` stand at rung 3, read member by member at the type `lmCallRetTy` gives.
The checker (`lmCallAt`) and a hole's pin (`memberCallRetAt`) read all four, the instance's
re-check (`lmPinRead`) `get` and `has`, and the per-instance rewrite (`monoPinMemberCall`) `get`;
each takes the read only where `selfFnAdmitsAt` finds no rung-2 function.

**Admission.** Which candidates a call reaches is [`recv-lookup`](proposals/recv-lookup.md)'s
fact; this page adds the order among them and the built-in. `selfFnAdmitsAt` asks the candidates [expressions.md §E11.4](../spec/expressions.md#e11-4)
steps 1 and 2 name, in order: an overload set's candidates at the site, the declaration the binder
recorded for the spelling (`memberDeclOf`), and the receiver type's home module
(`typeBoundNameIn`). Each candidate is asked one question, `selfCandAdmits`: an un-annotated
`self` admits every receiver, and a declared one admits a receiver whose first-parameter class
(`ovRecvHeads`) its own class (`ovParamHead`, a bare type parameter's being every class) overlaps.
The class is the receiver-overloading machinery's, never assignability or the body's demands, so
an edit to a body never moves a call. The declared type is read from `declTyOf`, or, once the
checker's scopes have closed, from `selfDeclTy`, banked when the declaration is checked. Step 3
(a std home module, planned) is never asked: it ranks after the built-in.

**The checker's answer is the bank.** `memberRungAt` records each (site root, receiver type) answer
in `rungAtBank` the first time it is asked, and answers every later ask from it. The checker asks
first: at a concrete receiver in `checkMemberCallNode`, and at each pin of a generic body in
`ufcsRule`. The emitter's per-instance rewrite and IR build ask after the checker's scopes have
closed, so they take the checker's rung instead of recomputing one they could no longer compute.
At a concrete site the checker also banks `MC_RUNG_BUILTIN` or `MC_RUNG_SELF_FN` on the call
(`memberCallRungAdd`); the rewrite marks a type-parameter receiver's call
`MC_RUNG_PER_INSTANCE`.

**Then the call is a call.** Once the rung picks a `self`-function, the call's arguments, receiver
first, are delivered as the direct call's ([`call-bind`](proposals/call-bind.md)).

**Built-in facts are the built-in's.** A fact the language states about a built-in method (N3.5's
first `pop`, a `push`'s or `clear`'s effect on narrowings, the string or list result of `slice`)
belongs to the built-in, not to the spelling. Each reader that keys a fact on a spelling first asks
whether the built-in took the call: the checker's write and narrowing effects through
`callDeclFnIx` (a call the checker resolved to a `self`-function is that function's call, never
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
  `compiler/check_place_sig.vl:psCall`, `compiler/check_callee.vl:callDeclFnIx`,
  `compiler/emit_mono.vl:monoPinMemberCall` (the per-instance rewrite, and its union-of-maps `get`
  read), `compiler/check_overload.vl:ufcsNotMethodMsg` (a refusal names the shadowed built-in),
  `compiler/check_demands.vl:memberCallRetAt` (a member call's result at a hole's pin, read through
  `substHoleTyReal` at any receiver whose head is not a variable; banked as the rung is, except at
  an open receiver) and `compiler/check_demands.vl:memberCallTakes` (a pin's
  demand on a member-call callee: only the field rung is judged as a field read).
- **Gated sites** (each asks `memberCallTakesBuiltin` before lowering a spelling as its built-in,
  so the predicate is the one place an emit-side reader learns the rung):
  `compiler/ir_build.vl:methodRhs`, `compiler/ir_build.vl:stmtNode` (the statement-position `pop`,
  `clear` and map-store arms), `compiler/emit_classify.vl:exprIsStrMethod`,
  `compiler/emit_classify.vl:callIsArrSlice`, `compiler/emit_fn_scans.vl:exprIsStrIndexOf` and
  `compiler/emit_list_rep.vl:popRecvOf`.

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

## Prevents by construction

The same value calling different methods depending on its static type; an emitter or IR build that
lowers a call as the built-in while the checker typed it against a `self`-function (check-clean
invalid wasm); a narrowing kept across a shadowing function that writes the narrowed place.

## Status and gaps

Partial: the order is decided once and banked, and the readers above follow it.

- The emitter's other spelling-keyed arms (`memProp ==` in `emit_elab.vl`, `emit_mono.vl`,
  `emit_fn_scans.vl` and others) do not ask the rung. At a concrete site the rewrite has already
  made a `self`-function call a direct call before they run; at a per-instance call each must be
  routed through `memberCallTakesBuiltin` or, by construction, IR build must read the
  per-instance rewrite's direct call so no spelling reader sees a `Member` callee whose rung is
  not the built-in.
- `memberCallTakesBuiltin` answers "built-in" when it cannot read the instance's receiver type
  (`popRecvOf` passes no frame), deciding for itself instead of reading the bank.
- A receiver whose type holds a type variable at template level (`U[]` in `f<U>(x: U[])`) is
  resolved against the built-in in the template and refused where a generic `self` would take it.
- An un-annotated `self` takes every receiver, so its body's demands are checked against a
  receiver it was never meant for: `xs.pop()` with `function pop(self) { return self.x }` in scope
  is refused.
- A bound on the `self`-function's type parameters is not part of admission: a receiver the bound
  excludes still reaches the function, and the call is then refused by the bound check both
  spellings ask (`compiler/check_call_bounds.vl:checkBoundsAtCall`).
- A method bound's satisfaction asks a field or a `self`-function in scope, never this order's
  built-in rung, so a receiver's own built-in method does not meet a bound its call would.
- An un-annotated lambda parameter's member call is banked unpinnable (`ufcsSitePinnable` finds no
  constraint owner whose parameter it is), so it is not picked per instance as a declared
  function's is.
- A built-in method's result has two producers: the checker's `memberCall{Array,Map,String}Ty`
  arms at a concrete receiver, and `compiler/check_builtin_methods.vl:builtinSigOf` at a hole's pin
  (`memberCallRetAt`) and a pin's fit check. They agree on every method a hole reaches, and nothing
  checks it; removed by folding the arms' results into `builtinSigOf`, so the checker returns what
  the pin reads.
- The array, map and string arms each end in the same `self`-function tail (`ufcsCallTy`, then
  `ufcsMissRaise`, then the arm's own refusal): three copies a fourth receiver kind could miss;
  removed by one shared tail the arms call.
  A union of maps is the one receiver class whose result the two already share (`lmCallRetTy`).
- A union of maps' rung is decided by each reader (`lmCallAt`, `memberCallRetOf`,
  `monoPinMemberCall`), each asking `selfFnAdmitsAt` itself, and a pin's `keys` or `values` over
  one has no instance reader; removed by `memberRungAt` answering the built-in rung for a union of
  maps `lmCallRetTy` answers, so the rung-2 test is the bank's.
- `selfFnAdmitsAt` asks nothing of a receiver that holds a hole, though admission reads only its
  head's class: the checker takes the built-in there, and a hole's pin declines (leaves the result
  open) wherever a `self`-function of that name is reachable; removed by asking admission of the
  receiver's head.
- A pin's refusal of a member-call callee that reaches no member is worded as a field read
  ("no field"), where the body's own check says "no method".
- The write-effect shape of a spelling (`builtinMethodShape`) is added for a member call even when
  a `self`-function took it: an over-approximation, sound, that may end a narrowing the function
  does not touch.

## Detail

A function that takes a call and does not fit is refused, never handed back to the built-in, and
the refusal names it, where it is declared, and the built-in it shadows:

```vl
import { stdout } from "std:io"
function push(self: i32[], x: i32) { stdout.writeLine("fn") }
const s: string[] = []
s.push("a") // refused: no method 'push' for string[] — the free function `push` takes `self: i32[]`, declared at 1:1; it shadows the built-in `push` of string[] here, so rename it to reach the built-in
```
