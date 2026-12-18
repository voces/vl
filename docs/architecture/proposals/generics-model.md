# Generics model: one body with type tables, or per-type copies (`generics-model`)

[Architecture](../README.md) › [Proposals](README.md) › `generics-model`

**Status:** planned, as a study. It builds nothing. It compares two models and asks for a ruling.
On a ruling either way the page is deleted and its reason moves to [`inst`](../inst/README.md)'s
page (lifecycle, [Proposals](README.md)). Its measurements are in the PR body that added it.

**Invariant (the recommended model).** A generic function's code at an instance is its template
lowered under the instance key. No compiled body takes a runtime description of a type, and every
T-dependent operation is lowered with T known. Two instances may share one body only when every
read their lowerings make returns equal results, with each callee compared after its own sharing
is decided.

## Prevents by construction

- A T-dependent operation whose runtime answer disagrees with the checker's answer at the
  instance. No table is built apart from the key, so none can drift from it.
- A second lowering of one IR operation (T open beside T known) whose two outputs must agree.
- Identity lost to boxing: no scalar is boxed at a generic boundary, and no function value is
  wrapped to change its calling convention for a generic body.

## The two models

- **Copies, finishing INST.** An instance is `(decl, TyId[])`, and its IR is built from the
  template under the substitution, with no clone. This is `inst`'s end state, where #11060 leaves
  only R4 open.
- **Tables, the Swift style.** One body per generic function takes a table per type parameter.
  Every T-dependent step is a call through the table. A per-type copy is the body with a known
  table, folded.

The owner ruled that implementation effort is not a criterion. The criteria are soundness by
construction, compile time and memory, generated-code speed, and inference quality.

### What a table must carry in VL

| T-dependent step | spec | table slot |
|---|---|---|
| arithmetic and comparison on a numeric T (opcode, wrap width, trap) | T1.2, [T9.7](../../spec/functions.md#t9-7) | one op per operator the body uses |
| `==`, hashing, Map/Set keys (SameValueZero at float leaves) | [T7.3](../../spec/records.md#t7-3) | eq, hash |
| interpolation and `print` of a T | L7.3 | format |
| a `T[]` element read or write (the backing array is a distinct wasm type per scalar T) | collections page | get, set and push, each boxing or unboxing |
| field reads of a width-generic record | [T9.2](../../spec/functions.md#t9-2) | a field accessor per read |
| `T.size` and field offsets of a flat T | T4.8 | size, offsets |
| type-bound members and overloads, picked by the checker type (`ovPickOf`) | [T9.7](../../spec/functions.md#t9-7) | a witness per member the body calls |
| a call through a T-typed function value | [T8.3](../../spec/functions.md#t8-3) | one boxed calling convention, or an adapter per call site |
| a shape function's type match and field walks | [T9.11](../../spec/functions.md#t9-11) to T9.13 (planned) | none: decided per instance |

VL's generics are instantiation-checked. [T9.1](../../spec/functions.md#t9-1) says "Each call is
checked at its own type arguments, and a body that is invalid at those arguments is refused at that
call". [T9.7](../../spec/functions.md#t9-7) infers a parameter's requirements from the body. So
the table layout would be the inferred requirement set, and each entry would hold a resolution the
checker made at the instance. Go builds its dictionaries the same way: it summarises from the body
what the dictionary must hold. A table model is therefore possible for VL. But its table is the
instance key's decisions carried at runtime, and an untaken shape-function arm still needs a
per-instance body.

### Is boxing invisible to the semantics?

A shared body holds a T value as `anyref`: a struct box for a scalar, the reference itself
otherwise.

- **`===` on numbers: invisible.** [E3.4](../../spec/expressions.md#e3-4) refuses `===` on scalars
  and `string`, even inside a generic body ("`i32` has none"). The obligation the shared body
  takes on is that it never uses `ref.eq` on a T unless the table says T is a reference.
- **T7.3 NaN keys: invisible if hashing goes through the table.** A map in a shared body hashes
  through the table's slots. Today the layout and probe are chosen by key kind
  (`mapKeyKindOfTy`), so this needs a key-generic map layout as a second map representation.
- **View identity (E3.4, T6.2): invisible only if the body reads the caller's own list.**
  Converting to a uniformly boxed `T[]` is a copy, and a copy breaks `===` to the source and
  aliasing writes. A shared body therefore reads the caller's list through get and set, boxing on
  every read.
- **Function identity (T8.3, T8.4): an obligation in both models.** T8.3 says a converted call
  "behaves exactly as a hand-written wrapper would, and the value is still the function itself".
  The copy model breaks this today: `fvaAdapt` wraps a converted value in a new lambda, so
  `g === f` prints `false`. The owed fix makes the conversion the class's, made at the call. A table model
  needs the same fix for its boxed-convention adapters. This is not a difference between the
  models, but the table model adds adapters at every generic boundary that takes a callback.
- **Flat types (T4.8): invisible.** `T.size` and the offsets become table slots.

Boxing can be made invisible. It costs two by-hand obligations that the copy model does not
have, held by every lowering of an operation on T: no `ref.eq` on a T, and hashing only through
the table. It also costs a second map layout.

## Replaces INST's path, or runs beside it?

It runs beside it. Generated-code speed requires the known-T lowering of every T-dependent
operation. A shared body costs 2.0 to 2.9× on node and 7.8 to 12.8× on wasmtime on three bench
kernels (PR body). The known-T lowering is INST's end state. The table model adds an open-T
lowering of each such operation, the table builder, the callback adapters and a key-generic map
layout. Its specialiser keeps a per-instance key, so the instance-key rows stay. Under CLAUDE.md's
"no parallel rewrite of a pass", that counts against it.

## Row families

Rows whose mechanism is choosing or keying a per-type copy fall into five families (counts in the
PR body). The table shows which model removes each one.

| family | cause | INST's end state | tables |
|---|---|---|---|
| mono clone, re-check | a second inference over a clone | removes it: no clone, no re-check | removes it only where nothing is specialised |
| template column read at an instance | a reader picks the wrong producer | removes it: one producer, the template's term at the key | no: the specialised copy reads the same terms |
| instance key split or merge | the key omits or adds a fact | partly: the key-merge class `inst` lists under "Prevents" | no: a wrong key becomes a wrong or shared table |
| per-instance function storage | storage decided per instance | no: FNREP (R4) removes it | no: it moves to adapter identity |
| instance not minted or reached | reach misses a demand | no | partly: the shared body always exists, but a copy still needs reach |

Copies are not the cause of these families. The cause is two producers of one fact. INST's
substitution removes the producer split. Tables remove the copy, but the facts return as table
contents.

## What it deletes

Nothing that INST's end state does not delete already: the clone and re-check
(`emit_mono.vl`), the elaboration's typing readers and `monoRecheckDepth`. Those go because an
instance is a substitution, not because of tables.

## Compile time and size: sharing equal bodies

This is the table model's one real advantage. On a generic-heavy program, copies cost several
times the fuel and bytes of one shared body (PR body). Inside the copy model, part of that comes
from sharing a body between instances whose lowerings read equal results. That is not a memo, as
[`std-body-reuse`](std-body-reuse.md)'s is: it merges two keys. So it changes that page's key
(from reads keyed by type to reads compared by result), and it is sound only on these conditions:

- **Every T-dependent read is in the transcript**: `ovPickOf`'s pick, union tags and members that
  share a representation, brand and `is` tests, `$al.` allocation entries. This needs
  std-body-reuse's accessor wall, which is still owed. Without it, sharing reopens the two classes
  `inst` prevents: a per-type pick run at the wrong type, and union members that share a runtime
  representation.
- **Callees are compared after their own sharing is decided**: a generic that calls itself, or
  `helper<T>`, at T.
- **`f<A> === f<B>`**: two shared instances are one function. T8.4 does not decide whether that is
  observable, so the spec needs a ruling first.
- **Distinct heap types are distinct**: same-layout records already share one heap type, so
  bodies that name different struct types do not share without erasure and casts. The PR body's
  count of equal bodies modulo type indices is therefore an upper bound.

## Recommendation

**Keep per-type copies as the only model, and finish INST.** The table model closes no row family
that INST leaves open. It adds a second lowering and two by-hand obligations. Its shared body is
2 to 13× slower on three kernels, so every hot generic would still be specialised. Inference is the
same in both models, because T9.1 and T9.7 put the instance's decisions in the table. Equal-body
sharing is worth taking for compile time and size, under the conditions above. It is a separate
proposal, and it waits on std-body-reuse's accessor wall.

## Open questions

1. **(coordinator)** Rule on the recommendation.
2. **(coordinator)** Should equal-body sharing get its own proposal, or a section of
   `std-body-reuse`? Either way it needs a census measurement first: the share of functions whose
   lowering reads equal results, with layout-twin types merged.
3. **(coordinator)** [T9.8](../../spec/functions.md#t9-8)'s `Why:` names "a uniform representation
   for exactly these generics" as the way to lift the polymorphic-recursion refusal. A ruling of
   copies as the only model must keep that path open (a narrow second lowering for those
   programs), or change that `Why:` with a spec-reviewer pass.
