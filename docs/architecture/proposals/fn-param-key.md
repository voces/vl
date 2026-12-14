# A function value's key entry is its type (`fn-param-key`)

[Architecture](../README.md) › [Proposals](README.md) › `fn-param-key`

**Status:** partial. A tagged set a root call hands keys at the bind row's closed arrow, carrying the
set, whether the set holds a declared generic or the arrow takes or returns a function. The key
carries no storage entry: FNREP decides storage from the parameter's class, whose demand builds each
member at each call key ([`fnrep`](../fnrep/README.md)).
A value call, at the root or inside an instance, keys a tagged set at the closed arrow its parameter
types bind, carrying the set its argument hands on (`fn_param_key.vl:elabValCallSetSolvedIn`, read
by `elabArgSetTy`).
A set held in a list or record that a root call hands keys at its argument's held-set type
(`elabCallArgSetTy` through `elabCkHeldSetTy`), one producer (`fn_param_key.vl:elabHeldSetBind`) the
demand and the hole-row drain both read; the other root keying paths (`elabHoleRowBindKey`, the
drain's short-row fallback, the deferred nested-row path, the check's shadow key) do not yet, and
the drain adds no name its hole row lacks where the demand does. The held-set read finds a
parameter's argument through `fpkArgOfParam` (a self-function call's receiver, a named argument),
and a method call notes its pins as that call's; the other readers of a row's call are still
positional (`elabCallSetSrc`, `elabCallBindSets`, `elabPinsUnheld`, `elabStorageEntries`), removed
when they read the one binding [`call-bind`](call-bind.md)'s column states. Stating it inside
`elabCallSetSolved` re-keys `elabSetArgBind`'s exit and the shadow key, which other readers still
read at the row type; it moves there when those readers read this producer.
An untagged set and a direct call inside an instance still key at the argument's own type. A hole
row whose call is -1 still keys at the closed signature, which step 3 removes once measured (Open
questions). The set has two records
today: the type's set (`elabFnSetTy`) and `ekBindSetTy`, which takes the type's set wherever no
producer states one. A binding at a set's rep whose type names no set is still a gap where no
encloser key states its argument's set. An argument read with no instance joins the encloser keys
that exist when its row drains; a key minted later is not joined, which a dependent re-note (each
new key of the encloser noting into the rows that read it, as `elabKidSetsNote` does for a nested
key) removes. A `.map`/`.filter` callback states its receiver's set only where the receiver
is a name (`elabArgSetSrc`) and the callback is noted with it (`elabCbNote`); a derived receiver
(`xs.slice(1).map(f)`), a callback keyed at the element's build (`emit_elab.vl:elabCbAtBuild`) and
the other list methods still key at the element's own type, removed when each callback enqueue
reads `instCbSrc`. The callback readers name `.map` and `.filter` only, each on its own
(`emit_elab.vl:elabArgConvReach`, `ir_build.vl:mfCallbackCloTy`, `inst_built_row.vl:instCbSrc`);
removed when one table from a built-in list method to its callback signature, or the argument's
ordinary edge to the std method's declared parameter, serves all three. A nested key's inherited set is a copy of its parent's, joined again on each
change (`elabKidSetsCopy`, `elabKidSetsNote`); removed when every reader of `elabBindSetOf` for an
inherited binding reads the declaring ancestor's key, as `elabArgSetSrc` does. A per-encloser key
of a nested lambda (`emit_elab.vl:elabNestedPerEncl`) still copies every set its encloser's key
states (`elabKeySetsCopy`), removed by the same step. A binding annotated
with a closed signature does not count its calls as its initialiser's (`elabBindingCalls`), so a set
handed on through one (`const keep: Sig = f; keep(g)`) is a gap until the annotated delivery
states its place's class (`setOf`). A binding's class is noted only at the plain instance and read
whatever `from` is, which relies on its declaration having one elaboration instance; a binding of
an instanced function (one with a hole parameter, or nested in a generic) states none, removed when
the note is keyed by place instance and read at `from`'s key. The class is stated only where an
interned set holds it exactly and that set is tagged, and only at an arrow (a nullable read states
none); an untagged class stays unstated because the direct-call and value-call keys
(`elabArgSetTy`) do not read the class and key at the argument's own type, so stating it at a hole
row alone would split siblings. All three are removed when `elabArgSetTy` reads `fnTagBindSetOf`
and the note interns the class it reads.
A binding's stated set has several producers today, tried in turn or joined: the argument's checked
type, its leaf set (`elabArgSetTy`), its place class (`fnTagBindSetOf`), the declaring ancestor's
key (`elabBindSetOf`), the encloser join (`instEnclSetHook`), the binding's own type
(`instKeySrcOwn`), the larger of two notes (`elabBindSetNote`), a parent's copy
(`elabKidSetsCopy`, `elabKidSetsNote`, `elabKeySetsCopy`), `elabKeySetsJoin`, the hole row's
binding calls (`elabHoleRowSetSrc`) and the callback's receiver (`cbOf`). Removed when place-sig's `setOf`, noted per place instance and read at `from`'s
key, is the one producer, after place-sig's two builds are one, each link deleted as it does.
A one-member set whose member has no one signature keys its instance with the member's identity
where the keyed declaration's body calls through a value, read from the syntax: an identifier
callee naming no declaration (`emit_elab.vl:elabCalledMemberKey`, `elabBodyCallsValue`), against
this page's invariant; its gate `elabNoOneSig` is a second statement of
`compiler/check_fn_tag_sig.vl:ftNoOneSig` that differs from it. Removed when the member is carried
as the set entry; until FNREP R4-6 the gate reads `ftNoOneSig`.

**Spec:** [T9](../../spec/functions.md#t9) (a generic body's node types are its template's under the
instance's binding) and [T8](../../spec/functions.md#t8) (a function value's type is its signature);
no new rule.

**Invariant.** Every instance key entry a function value binds (a hole parameter, or a type
parameter that alone annotates one) is the type the call's bind row solves for it, never the
argument's identity; a binding whose argument holds a set in a list or record takes that argument's
held-set type (`elabHeldSetBind`). The key carries no storage. Every instance of one declaration states, for each
binding that holds a function, the same set or the same ambiguity (`elabBindSetOf`); an instance
stating none where a sibling states one is a gap (`emit_elab.vl:elabKeyGap`).

## Prevents by construction

A substitution reader reading `_` at a call through a function-typed parameter, or at the nodes of
the function handed to it, because the key spells the parameter by the argument's own open type
where the call's type is closed. A node of one instance read at a set's rep with no set while its
sibling's is read at the set (a set gap), from a producer that minted the key without the fact its
argument or its parent held.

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
  `elabDrainHoleRows`, `elabDemandFrom`), and so does the check's shadow key. A key's stated set for
  a binding (`ekBindSetTy`) is the set its argument hands (target: place-sig `setOf` at `from`'s key;
  the chain below is the Status gap): the argument's type where it names one,
  else the tagged set the decision made the read a leaf of (`elabArgSetSrc` through
  `elabArgSetTy`), else, for a read of a binding, the set its place class holds exactly at the
  instance `from` holds (place-sig `setOf`, noted at the set-call rows:
  `compiler/check_place_sig.vl:psBindSetNote`, read through
  `compiler/check_elab_cap.vl:fnTagBindSetOf` at the read's type), else the binding's own type where it names a set and no producer states one
  (`inst_built_row.vl:instKeySrcOwn`, applied once where a key's bindings are completed); an
  argument read where no instance holds the call (a hole row whose `from` is -1) states the join of
  the sets its declaring encloser's keys state (`inst_built_row.vl:instEnclSet`, through
  `emit_elab.vl:elabArgSetSrc`): the larger of two nested sets, -2 where neither holds the other,
  and none where a key binding it at a function type states none, whose own fact no sibling's
  fills (two sets share one signature). It sits behind a hook beside `instKeySrcOwn` because the
  legacy emit files may only shrink. A `.map` or `.filter` callback keyed at its receiver's element
  states, for each binding whose own type names no set, the type its receiver's stated element
  binds to the callback's parameter (`inst_built_row.vl:instCbSrc`: `elabArgSetSrc` in the
  instance noting it, walked by `bindGenWalk`; the receiver is recorded beside the callback,
  `compiler/check_elab_cap.vl:elabCbR`), behind `inst_built_row_state.vl:cbOf` for the same
  reason. A hole row pinned at a call that does not call the
  declaration joins its binding calls by equality (`elabHoleRowSetSrc`), so nested sets go
  ambiguous there until one join serves all three. A declaration's binding calls include those
  through an un-annotated binding no write re-points that it initialises, an alias or the binding
  a lambda initialises (`compiler/check_write_scan.vl:elabBindingCalls`). A nested key states, for
  every binding it inherits (one its own declaration does not declare), the set its parent states:
  joined in when it is minted (`emit_elab.vl:elabKidSetsCopy`) and again each time the parent's
  set changes after it, a widening or an ambiguity included (`emit_elab.vl:elabKidSetsNote`), by
  one test (`elabInheritsBind`).
- **Readers:** the instance's substitution binds the parameter at
  `compiler/check_elab_cap.vl:elabFnSetTyMint` of the type and its set: closed, and carrying
  the set every legacy storage reader (`compiler/check_fn_tag_facts.vl:fnTagTyIsTagged` and its
  readers in mono and the classifiers) reads off the type. Mono's argument coercion
  (`compiler/emit_mono.vl:monoCoerceAtValueParams`) coerces a function value only at a parameter
  type that carries no tagged set; at one that does, the argument keeps the set's storage. Mono's
  frame reads the key attached to the call (`compiler/emit_mono.vl:monoMakeInstanceGo` through
  `elabWalkKeyOf`). The check's shadow key (`compiler/check_inst_keys.vl:ikKeyIn`) keys alike.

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
2. The substitution binds the parameter at `elabFnSetTyMint(type, set)`.
3. Expected, and measured first (the open question): a hole row whose call is -1 mints no key for
   a declaration a call bind row keys; an open-type instance no call reaches after this is deleted,
   not kept.
4. A storage mismatch that remains once the key is closed, and is not clause 1, is filed under the
   function-storage family (F4c) against FNREP R4. A clause-1 one is fixed here, at the
   substitution, never by a reader's fallback.
Every parameter this closes moves into fnrep's IR decision, which `held-keyed` no longer exempts for
it; `scripts/fnrep-flip-check.sh` reads that.

Acceptance: the I3 census's open-key pairs for this fact read the closed type at the call and at
the handed function's nodes; no program's printed output moves.

## Open questions

- A hole row whose call is -1 joins the set over every call that binds the declaration, and is
  ambiguous where two calls disagree: whether such a row keys at all (step 3 says it does not),
  measured on the corpus.
