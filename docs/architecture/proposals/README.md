# Proposals

[Architecture](../README.md) › Proposals

A proposal is the spec of a mechanism that is not built yet. It follows the level-1 page template
with status `planned`, saying what it would replace in "How it would be built", and an
"Open questions" section (the rulings it needs).

## Index

| id | the one fact |
|---|---|
| [`stackify`](stackify.md) | evaluation order is the order of `let`s; lowering reads a stack-carried mark |
| [`strict-anf`](strict-anf.md) | every operand a reader reads is an immediate, a temp bound in operand order, or a variable no later operand writes |
| [`built-ty`](built-ty.md) | a delivery converts between the built type's rep and the place type's rep |
| [`eq-plan`](eq-plan.md) | `==` is decided by one memoized plan the checker and the emitter both read |
| [`list-elem-fact`](list-elem-fact.md) | an unannotated empty list is built open and its first write fixes its element representation; `is K[]` reads the allocation |
| [`op-admission`](op-admission.md) | an operation is admitted by one structural relation over the type |
| [`place-sig`](place-sig.md) | each class of function-holding places, per instance, has one member set decided at check |
| [`views`](views.md) | a value stored at one row and read at another goes through a view, never a copy |
| [`deferred-read`](deferred-read.md) | a read that depends on a later fact is recorded with its assumption and judged again when the deciding scope closes |
| [`place-solve`](place-solve.md) | every un-annotated place is solved from all its writes before any reader |
| [`reach-writes`](reach-writes.md) | a read of a re-pointed binding sees only the writes that reach it |
| [`value-join`](value-join.md) | one covariant join for `??`, `if` and `match`; one rule for a literal against a union |
| [`assign`](assign.md) | whether a value may be delivered to a place is one relation over the type pair and freshness |
| [`narrow`](narrow.md) | every read of a place reads the one narrowing fact a test or a write produced |
| [`lazy-check`](lazy-check.md) | no check fact or emitted function comes from a dependency body the check skipped; a reference from kept code checks the body first |
| [`call-bind`](call-bind.md) | a call's binding of arguments to parameters is decided once at check; an omitted parameter is filled by the function the call reaches |
| [`is-width`](is-width.md) | record `is` holds of every arm assignable to the pattern, one set every reader asks |
| [`arm-lead`](arm-lead.md) | a record's row leads with every arm it is delivered at, boxed or bare |
| [`lower`](lower.md) | no record the parser built changes after the parse; every later change is a fresh record in a working slot or a column keyed by node |
| [`scope`](scope.md) | every name use resolves to one binding from the scope chain, the ambient names outermost |
| [`std-body-reuse`](std-body-reuse.md) | a function body is lowered once per (function, instance key, compiler version); a later compile reaching the same triple reads the stored lowering |
| [`std-syntax-cache`](std-syntax-cache.md) | a module's parse is kept across compiles, keyed by its source, flags and the compiler, ahead of step 7's read log |
| [`mod-check`](mod-check.md) | a module's check is a function of its source and what it reads from its imports; a compile reads a kept check under the same key instead of checking the module again |
| [`phase-life`](phase-life.md) | every compiler table is released at the entry of the phase after its last reading phase; a read after release traps |
| [`kind-columns`](kind-columns.md) | a side table written for one node kind is indexed by that kind's branded ordinal, minted only by its producer; a bare node ix is a compile error |
| [`recv-lookup`](recv-lookup.md) | a method call and an operator use find their declaration by one lookup |
| [`thin-host`](thin-host.md) | every decision of `vl` no seed-free path needs is made in the seed; the host performs `CMD_*` and decides nothing |
| [`io`](io.md) | every byte a program writes to or reads from a host stream passes through its one window, whose output is empty whenever the host has control |
| [`wasm-embed`](wasm-embed.md) | a program reaches a wasm guest only through `std:wasm`; a handle names at most one guest per run, and a guest's failure is a value |
| [`fn-param-key`](fn-param-key.md) | a key entry a function value binds is its solved type; its member set is one separate entry |
| [`member-at-signature`](member-at-signature.md) | every call through a decided class at signature `s` reaches each member at `s`, converted at the call, never at the delivery site |
| [`bundle-at-creation`](bundle-at-creation.md) | no place stores a per-signature record of a function value; a call at `sᵢ` reaches `sᵢ`'s entry of its class's one representation |
| [`join-tail`](join-tail.md) | a join's tail is delivered through the join, once; no tail walk descends into an inner join's tail |
| [`entry-env`](entry-env.md) | every address-taken unit is reached from the table only through its entry, which forwards the closure's environment and converts the result |
| [`write-sites`](write-sites.md) | every write to a place reaches every analysis that reads writes, through one enumeration of write sites and of the expressions that carry a value to them |
| [`built-reach`](built-reach.md) | a function slot is built and lowered only when a root or a built unit names it |
| [`shape-walk`](shape-walk.md) | a shape function compiles to ordinary `inst` instances: its type match is decided at the key, an untaken arm is dead there, and a field walk is one sub-key per field |
| [`field-defaults`](field-defaults.md) | a field's default is part of the record type's structure, read only by an object literal |
| [`findings`](findings.md) | a finding is decided once, by the phase that decides the fact its condition reads, and its severity is a function of its code |
| [`generics-model`](generics-model.md) | a generic is compiled per instance, as a substitution of its template; equal lowered bodies are shared, and no body takes a runtime type table (study) |

## Lifecycle

- **On acceptance** a proposal becomes a level-1 page (`docs/architecture/<id>/README.md` or
  `docs/architecture/<id>.md`) and gains a row in the architecture README; its file here is
  removed in the same change. Its status then moves to `partial` or `built` as the code lands.
- **On rejection** the proposal is deleted. A mechanism's reason lives in its page, so the reason
  goes in the page of the mechanism that stays; a language rule's goes in the spec rule's `Why:`
  line.

## Convention

An inventory row whose defect no mechanism owns proposes one here: the row names the missing
fact, and the proposal states it as an invariant with its producers, readers and what it
replaces. Bugs point at mechanisms; a proposal never lists bugs.
