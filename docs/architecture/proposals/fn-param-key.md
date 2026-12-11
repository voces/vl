# A function value's key entry is its type (`fn-param-key`)

[Architecture](../README.md) › [Proposals](README.md) › `fn-param-key`

**Status:** partial. A tagged set a root call hands keys at the bind row's closed arrow beside its
`$fs.<i>` entry, whether the set holds a declared generic or the arrow takes or returns a function.
A value call, at the root or inside an instance, keys a tagged set at the closed arrow its parameter
types bind, carrying the set its argument hands on (`fn_param_key.vl:elabValCallSetSolvedIn`, read
by `elabArgSetTy`).
An untagged set and a direct call inside an instance still key at the argument's own type. A call can
also key at the closed signature with no `$fs` entry: the hole row whose call is -1 (step 4). The set has three records today: the type's set
(`elabFnSetTy`), `$fs`, and `ekBindSetTy`.

**Spec:** [T9](../../spec/functions.md#t9) (a generic body's node types are its template's under the
instance's binding) and [T8](../../spec/functions.md#t8) (a function value's type is its signature);
no new rule.

**Invariant.** Every instance key entry a function value binds (a hole parameter, or a type
parameter that alone annotates one) is the type the call's bind row solves for it, never the
argument's identity, and the member set legacy storage is decided from is one separate entry beside
it, so two calls with one type and different member sets key apart.

## Prevents by construction

A substitution reader reading `_` at a call through a function-typed parameter, or at the nodes of
the function handed to it, because the key spells the parameter by the argument's own open type
where the call's type is closed; and two calls whose member sets differ merging into one instance
once the entry is the type.

## Interface

- **Producer of the type entry:** the call's bind row, which the check writes at the type it solves
  (`compiler/check_calls.vl:pinHoleLambdaVals` for a lambda argument,
  `compiler/check_demands.vl:instGenFnHolePins` for a named one, both recorded by
  `compiler/check_bind_rows.vl:callBindNote`). For a called parameter it is the closed arrow; a
  parameter the body never calls, or hands back, takes the type its row or its destination gives.
  `compiler/fn_param_key.vl:elabCallSetSolved` puts that row's type (`elabRowTys`), carrying the set,
  in place of a set-typed binding. A value call mints the same entry
  (`emit_elab.vl:elabSetCallRows` → `elabValCallSetSolvedIn`), at the arrow its parameter types bind
  and the set its argument hands on: one reader, `elabArgSetTy`, for it and a direct call (a function
  the late decision made an id, else the argument's type at the instance, else its checked type). Every root keying path calls it (`elabSetArgBind`'s exit,
  `elabDrainHoleRows`, `elabDemandFrom`), and so does the check's shadow key.
- **Producer of the set entry:** `compiler/fn_param_key.vl:elabFsEntries`, under `elabEnqueueAt`,
  reading the set the type entry carries, or the re-keyed instance's own entry. The entry is
  `$fs.<i>` for parameter `<i>`, spelled by the set's function ids (`elabFnIdsStr`), never parsed
  back; a parameter with a `$fs` entry is spelled by its type alone (`elabFsBound`). The target is
  one record of a key's member set: `elabBindSetOf` reads `$fs`, and `ekBindSetTy` is derived
  from it (an open question). Inside an instance, a call's set entry for a binding is the set the
  caller's substitution binds for the type variable the argument's checked type is
  (`compiler/emit_elab.vl:elabArgSetSrc`, reading `elabBindSetOf`); a parameter is the case where
  the binding is the parameter.
- **Readers:** the instance's substitution binds the parameter at
  `compiler/check_elab_cap.vl:elabFnSetTyMint` of the type and the `$fs` set: closed, and carrying
  the set every legacy storage reader (`compiler/check_fn_tag_facts.vl:fnTagTyIsTagged` and its
  readers in mono and the classifiers) reads off the type. Mono's argument coercion
  (`compiler/emit_mono.vl:monoCoerceAtValueParams`) coerces a function value only at a parameter
  type that carries no tagged set; at one that does, the argument keeps the set's storage. Mono's
  frame reads the key attached to the call (`compiler/emit_mono.vl:monoMakeInstanceGo` through
  `elabWalkKeyOf`). The check's shadow key (`compiler/check_inst_keys.vl:ikKeyIn`) gains the same
  `$fs` entry, so the census compares like with like.

## How it would be built

1. One function, `compiler/fn_param_key.vl:elabCallSetSolved`, rewrites each binding of a root call
   that holds a tagged set to the type the call's bind row solves (`elabRowTys`), carrying the
   set. `elabSetArgBind`'s exit, the root hole row pinned at the call (`elabDrainHoleRows`) and
   mono's demand at it (`elabDemandFrom`) all call it, as does the check's shadow key, so a call
   has one key. No branch is edited alone and no arm is added, in `emit_elab.vl` or in mono's
   frame choice or any storage reader. Two bindings keep the argument's own type until FNREP
   R4, each because a closed type would move storage the key cannot yet record:
   - an untagged set, whose storage is a closure at a signature its binding decides (closing it
     refuses a generic function handed at two types through one type parameter);
   - a direct call inside an instance, whose row's types are relative to the template, so it hands
     on its caller's binding, closed there or not. It goes when `elabCallSetSolved` reads the row
     substituted at the instance, so a direct and a value call to one member key alike.

   An arrow taking or returning a function needs no set entry for its inner positions: a function
   handed there is an argument of the call through the parameter, and that call keys its own
   binding; a function it returns is that call's result, whose storage the call's arms decide. So
   the outer key decides only the top-level set. A declared generic in the set is then called
   through the parameter at that closed arrow, so its instance binds its type parameters where its
   signature meets the arrow, never at the unbound default: one binding
   (`compiler/check_assignable.vl:genSigBindsAt`), read where the call is checked
   (`compiler/check_calls.vl:elabUnboundCallNote`) and where a value is delivered at a closed type
   (`compiler/check_assignable.vl:fvaValueRowAt`).
2. `elabEnqueueAt` mints `$fs.<i>` (`elabFsEntries`) for a parameter bound to a closed function
   type, from that type's set, or from the binding's own entry when an instance is re-keyed; an
   open binding spells its set's ids itself. A parameter with a `$fs` entry is spelled by its
   type alone (`elabFsBound`), so the set appears once in a key.
3. The substitution binds the parameter at `elabFnSetTyMint(type, set)`.
4. Expected, and measured first (the open question): a hole row whose call is -1 mints no key for
   a declaration a call bind row keys; an open-type instance no call reaches after this is deleted,
   not kept.
5. A storage mismatch that remains once the key is closed, and is not clause 1, is filed under the
   function-storage family (F4c) against FNREP R4. A clause-1 one is fixed here, at the
   substitution, never by a reader's fallback.
6. With the code, in place: the L2 design's "storage versus type identity" paragraph says the key
   carries the member set legacy storage is decided from as its `$fs.<i>` entry beside the
   parameter's type; `compiler/arrow_sites.vl`'s header says the parameter's entry is the closed
   arrow the call binds and storage is the key's `$fs.<i>` entry beside it, FNREP's until R4; inst's
   and fnrep's gaps name the entry as legacy, removed by FNREP R4, and R4's list in the FNREP
   design gains it.
7. FNREP R4 deletes the `$fs.<i>` entry and the set in the substitution: there a generic
   instance's parameters read the decided storage by slot and position, and calls merged into one
   instance join into one parameter class, which one storage serves.

`$fs` takes its member set from [`place-sig`](place-sig.md)'s set once that switches, and splits
emit instances more finely than `place-sig`'s instance; a `place-sig` reader keyed by the instance
joins the set over its `$fs` splits. Every parameter this closes moves into fnrep's IR decision,
which `held-keyed` no longer exempts for it; `scripts/fnrep-flip-check.sh` reads that.

Acceptance: the I3 census's open-key pairs for this fact read the closed type at the call and at
the handed function's nodes; no program's printed output moves.

## Open questions

- `ekBindSetTy` stays the record `elabBindSetOf` reads: it also holds sets nested in a list or a
  record and the ambiguous -2, which `$fs` (a top-level set's key spelling) does not. Whether it
  is derived from `$fs` before R4 deletes both.

- `ekBindSetTy` records a set only on the instance whose declaration declares the variable, not on
  the children that inherit it in their substitution, so `elabArgSetSrc` walks to the declarer
  (`elabDeclaresTyVar`) and `elabSetTwin` reads -1 for an inherited name. Removed by carrying the
  set with the inherited binding (`elabEnqueue`), or by FNREP R4.

- A hole row whose call is -1 joins the set over every call that binds the declaration, and is
  ambiguous where two calls disagree: whether such a row keys at all once every call key carries
  its own `$fs` (step 4 says it does not), measured on the corpus.
