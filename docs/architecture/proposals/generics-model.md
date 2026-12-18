# Generics model: one body with type tables, or per-type copies (`generics-model`)

[Architecture](../README.md) › [Proposals](README.md) › `generics-model`

**Status:** proposed, as a study. It recommends keeping per-type copies as the model
([`inst`](../inst/README.md)'s end state), and adding sharing of identical lowered bodies as the
size and compile-time optimisation. On a ruling either way this page is deleted and its reason
moves to `inst`'s page (lifecycle, [Proposals](README.md)).

**The question.** Should VL compile generics in the Swift style: one compiled body per generic
function, taking a type table per type parameter, with per-type copies only as an optimisation
derived from that body? Or should it keep per-type copies as the only model, with INST's end state:
an instance is `(decl, TyId[])` and its IR is built from the template under that substitution, with
no clone? The owner ruled that implementation effort is not a criterion. The criteria are soundness
by construction, compile time and memory, generated-code speed, and inference quality.

**The one fact under each model.**

- **Copies (INST):** a node's type, rep and lowering at an instance are the template's terms
  evaluated at the instance key. The key is known at compile time, and every T-dependent decision
  is made there.
- **Tables (Swift):** a node's T-dependent operation is a call through the table that the caller
  passes. The table is built from the type argument at the call site. A copy is the body with a
  known table, folded.

## The Swift model, as VL would need it

A body that is shared across T can do nothing T-dependent itself. In VL, the T-dependent steps are
set by the spec, and each one is a slot the table must carry.

| T-dependent step | spec | table slot |
|---|---|---|
| arithmetic and comparison on a numeric T: opcode, wrap width, trap | [T1.2](../../spec/types.md), [T9.7](../../spec/functions.md#t9-7) | one op closure per operator the body uses |
| `==`, hashing, Map/Set keys (SameValueZero at float leaves) | [E3.2](../../spec/expressions.md), [T7.3](../../spec/records.md#t7-3) | eq, hash |
| interpolation and `print` of a T | L7.3 | format |
| reading and writing a `T[]` element (the backing array is a distinct wasm type per scalar T) | collections page | get, set, push, each boxing or unboxing |
| field reads of a width-generic record | [T9.2](../../spec/functions.md#t9-2), records page | a field accessor per field read |
| type-bound members and overloads, picked by the checker type ([`inst`](../inst/README.md) "the key", `ov_pick`) | [T9.7](../../spec/functions.md#t9-7) | a witness per member the body calls |
| calls through a T-typed function value (today keyed by called class, `~f.<i>`) | [T9.14](../../spec/functions.md#t9-14) | a uniform calling convention, or a thunk |
| shape functions' type match and field walks | [T9.11](../../spec/functions.md#t9-11)–T9.13 (planned) | none: decided per instance at compile time |

Two spec facts limit what a shared body can be.

- **VL generics are instantiation-checked, not parametric.** [T9.1](../../spec/functions.md#t9-1)
  says "Each call is checked at its own type arguments, and a body that is invalid at those
  arguments is refused at that call". [T9.7](../../spec/functions.md#t9-7) infers a parameter's
  requirements from the body, as Zig's `anytype` does. A table model must therefore turn the
  inferred requirement set into a table layout. Every overload or member resolution the checker
  made at an instance becomes a table entry. The table is then the instance key's decisions
  carried at runtime. Swift and Rust can share bodies because their bodies are checked once,
  against declared protocols or traits.
- **Shape functions are compile-time.** A type match's untaken arm "is not part of the body at
  that call" (T9.1, T9.11). A body that holds one cannot be shared across arms, so those stay
  per-instance in both models.

## Is boxing invisible to the semantics?

A shared body handles a T value in one representation, `anyref`: a struct box for a scalar, the
reference itself for a heap value.

- **`===` on numbers: invisible.** `===` is reference identity and is refused on scalars and
  `string` ([E3.4](../../spec/expressions.md#e3-4)), so a box's identity cannot be observed. The
  table's eq must implement `==`. The body must never use `ref.eq` on a T unless the table says T
  is a reference type. That rule is one more obligation for each lowering of an operator on T.
- **T7.3 NaN keys: invisible if hashing goes through the table.** SameValueZero is a fact about
  eq and hash at float leaves, not about the box. A map in a shared body hashes through the
  table's slots. Today it hashes through a struct and probe chosen by the key kind
  (`mapKeyKindOfTy`), so a shared body needs a key-generic map layout as a second map
  representation.
- **View identity (E3.4, T6.2): visible unless the body reads the caller's own list.** A
  `readonly` view is `===` to its source, and writes through an alias are seen. A shared body
  therefore cannot take a uniformly boxed `T[]`: converting to one is a copy and breaks both
  properties. It has to read the caller's list through the table's get/set, which box on every
  read and unbox on every write. That is the cost measured in (c).
- **Function identity ([T8.3](../../spec/functions.md#t8-3), [T8.4](../../spec/functions.md#t8-4)):
  visible.** A function keeps `===` through every conversion. A shared body calls a T-typed or
  `(x: T) => U` callback in the boxed convention. Handing it `(x: i32) => i32` needs a
  reabstraction thunk, a new closure, and the callback could then return through the body as a
  T value that is not `===` to the original. Swift can do this because it has no identity on
  closures. VL would need either thunks interned per function and signature, which is a new
  global table with its own identity proof, or one boxed calling convention for every function
  value, which taxes non-generic code too.
- **Flat types ([T4.8](../../spec/records.md)): invisible but costly.** A flat record has a
  declared layout and is identified by its declaration. In a shared body it is a reference like any
  record, but `P.size` and the field offsets become table slots.

So boxing can be made invisible, but only by three new obligations that the copy model does not
have: no `ref.eq` on a T, map hashing only through tables, and function identity across thunks.
Each one is a soundness rule held by every lowering of an operator on T, not by construction.

## Measurements

All of these were taken on master `1f4b3f4795`, on the cloud box (4 cores). The scratch programs
were deleted afterwards. Each block is the instrument's output.

### (a) Inventory rows whose mechanism is choosing or keying a per-type copy

Population: the open rows, the refutation pins (status "runs today and must keep running") and
the rows closed since 2026-11-30, in both inventories. Rows were classed by keyword over the
title, the status line and the Mechanism section (scratch script). A hand check of 30 random hits
found about 60% clearly per-type-copy and about 75% if borderline cases count, so read the
"strong" counts as an upper bound.

```
population Counter({'closed-since': 949, 'open': 643, 'open-pin': 598})
== strong
open 643 PTC 139
   {'mono clone/recheck': 49, 'instance-key split/merge': 43, 'per-instance fn storage': 37, 'instance not minted/reach': 32, 'template column read at instance': 15}
open-pin 598 PTC 134
closed-since 949 PTC 191
   {'per-instance fn storage': 68, 'mono clone/recheck': 65, 'instance-key split/merge': 55, 'template column read at instance': 32, 'instance not minted/reach': 37}
crosstab family (PTC by pop)
  F2 {'open': 53, 'open-pin': 27, 'closed-since': 90} of {'open': 117, 'open-pin': 58, 'closed-since': 248}
  F1b {'open': 17, 'open-pin': 5, 'closed-since': 30} of {'open': 53, 'open-pin': 31, 'closed-since': 117}
  F1c {'open': 15, 'open-pin': 8, 'closed-since': 20} of {'open': 46, 'open-pin': 20, 'closed-since': 48}
```

About 85 to 140 open rows and 115 to 190 rows closed since 2026-11-30, about 15 to 20% of each
population, sit in five families. Here is what each family's cause is, and which model removes it:

| family | cause | removed by INST's end state | removed by tables |
|---|---|---|---|
| mono clone / re-check | a second inference over a clone | yes: no clone, no re-check | yes, but only where the body is not specialised; a copy derived from the body is mono again |
| template column read at an instance | a reader picks the wrong producer | yes: one producer, `subst(templateTy, key)` | no: the specialised copy reads the same terms |
| instance key split / merge | the key omits or adds a fact | no | no: the same fact becomes a table that is wrong or shared |
| per-instance function storage | storage is decided per instance (F1) | by FNREP (R4), not by the copy model | no: a shared body needs one calling convention and moves the rows to thunk identity |
| instance not minted / not reached | the reach misses a demand | no | partly: a shared body is always present, but a specialised copy still needs reach |

These are mostly "two producers of one fact" rows (the 2026-11-30 review's C2), and copies are
not their cause. INST's substitution removes the producer split. Tables would remove the copy,
but the same facts come back as table contents, so the key families stay.

### (b) Cost of mono and inst in the self-compile

The self-compile of `compiler/entry.vl` with a `--names` seed, `VL_FUEL=1 VL_GC_STATS=1
VL_PROFILE_GUEST_FUEL=1 VL_COMPILE_GC_HEAP=2G`, process-tree peak RSS sampled:

```
[fuel] guest: 191341006911
vl: compile gc collections: 21, peak live after a collection: 1419623 KiB, live at compile end: 1224882 KiB
real	1m58.023s   user	2m51.002s
peakRSS_kB=5347764
```

`scripts/perf/profile-phases.vl -- p.json --fuel 191341006911 --weighted` (the build's five largest rows):

```
| 5 checkProgram (MERGED) | 57056 | 44.49% | 92.3% | 78.03G |
| 5e elabPrepare (build only) | 7378 | 5.75% | — | 13.25G |
| 6a emit passes (runEmitPasses) | 9638 | 7.52% | — | 15.74G |
| 6b code payload (buildCodePayload) | 43956 | 34.28% | — | 64.55G |
| 6c emitModule, other | 4813 | 3.75% | — | 10.28G |
```

Samples grouped by the source file of each frame. "mono" is `emit_mono*` and `mono_*`. "elab" is
`emit_elab*`, `elab_*` and `check_elab_cap*`. "inst" is `inst_*`, `check_inst_keys`,
`check_canon_*`, `emit_inst_key`, `emit_ty_canon`, `check_union_inst` and `ov_pick`. INCL counts a
sample once if any frame on its stack is in the group:

```
SELF elab                      6.71G   3.51%
SELF inst                      2.34G   1.22%
SELF mono                      1.00G   0.52%
INCL any(mono|elab|inst)      23.46G  12.26%
INCL elab                     16.39G   8.56%
INCL inst                      4.96G   2.59%
INCL mono                      2.99G   1.56%
```

The compiler declares no `<T>` function, and its `--names` build holds no duplicate instance
names. So this 12% is the instance machinery running over an almost monomorphic program, not the
cost of copies. `emit_elab` also holds function storage, which is not per-type. Tables would not
remove it either: the machinery is the elaboration and the second checking producer, and
INST's end state deletes those. Peak memory is not attributable by file at this size. The live
set is 1.42 GiB, and [`phase-life`](phase-life.md) owns it (`docs/internals/arch-perf-2026-12.md` §3).

**Per-copy cost on a generic-heavy program.** A scratch generator wrote 12 generics (`rev`,
`keep`, `mapTo`, `repeat` and others, three taking a callback), all called at K record types. The
control is the same program with every caller at one type:

```
K=16 fuel guest: 1044410642 | peak live after a collection: 9074 KiB | user=0.422 | bytes=29581 funcs=323
K=64 fuel guest: 5609067745 | peak live after a collection: 41911 KiB | user=2.018 | bytes=123113 funcs=1283
CONTROL(one type) K=16 fuel guest: 480633078 | peak live after a collection: 0 KiB | user=0.218 | bytes=12855 funcs=173
CONTROL(one type) K=64 fuel guest: 1933956239 | peak live after a collection: 19069 KiB | user=0.773 | bytes=47273 funcs=653
```

At 64 types the copies cost 2.9× the fuel, 2.6× the bytes and 2.2× the peak live set. The marginal
fuel per type rises from about 35M at K=16 to about 57M at K=64, so the cost per copy is
superlinear. Then the 1,283 functions of the K=64 module were compared after `wasm-dis`, with
each function's own name dropped:

```
funcs 1283 exact 1283 mod type ids 87 mod all names 87
```

They are 87 distinct bodies that differ only in which type index they name. Most of the cost of
copies is therefore bodies whose lowering does not depend on T, beyond a type index whose layout
is shared. Sharing those bodies needs no type table and no boxing.

### (c) Runtime cost of boxing at a generic boundary under wasm GC

Three hand-written WasmGC kernels, one file each with both variants (64, 93 and 73 lines). Each
copies the shape of an existing bench and prints the bench's expected output in both variants.
The specialised variant is VL's representation. The generic variant is one shared body: elements
are read and written through a type table (`call_ref` to get, set and the operator, a struct box
per scalar), and callbacks take boxes, as a reabstraction thunk would hand them. Each reading is
CPU seconds (user + sys), the minimum of 3 runs. Node is 22; `nodeTF` is `--no-liftoff`, as in
`bench/run.sh`.

```
fs mode=0 wasmtime=1.354 node=1.003 nodeTF=0.71      # fill-sum, specialised
fs mode=1 wasmtime=13.021 node=1.98 nodeTF=3.06      # fill-sum, generic sum<T>
hp mode=0 wasmtime=1.052 node=0.803 nodeTF=0.711     # sort-heap, specialised
hp mode=1 wasmtime=13.473 node=2.343 nodeTF=3.546    # sort-heap, generic heapsort<T>
mf mode=0 wasmtime=0.309 node=0.429 nodeTF=0.287     # map-filter-reduce A, specialised
mf mode=1 wasmtime=2.409 node=0.861 nodeTF=0.57      # map-filter-reduce A, generic
```

A shared body costs 7.8 to 12.8× on wasmtime, 2.0 to 2.9× on node, and 2.0 to 5.0× under
TurboFan without Liftoff's call feedback. Wasmtime neither inlines `call_ref` nor removes the box
allocation. V8 inlines the table's slots only with the feedback that Liftoff collects. Under the
table model, the specialisation that is "only an optimisation" is therefore what decides whether
VL loses to JS, which the bench README counts as a defect. Every hot generic call would have to be
specialised, which is today's model with a second lowering beside it.

## Replaces INST's path, or runs beside it?

It runs beside it. The table model needs a lowering of every T-dependent IR op with T open, as
a table call. Generated-code speed (c) requires a lowering of the same op with T known, as the
concrete op. The known-T lowering is exactly INST's end state: build the IR from the template
under the key. So the table model is INST plus a second lowering for each T-dependent op, plus the
table builder, plus the thunks, plus a key-generic map layout. Its specialiser is also a
per-instance key, so the key families in (a) remain. This counts against it under the
"Generalise first: no parallel rewrite of a pass" direction (CLAUDE.md).

## What it deletes

Nothing that INST's end state does not delete already: the clone and re-check
(`emit_mono.vl`, 28,788 lines), the elaboration's typing readers and `monoRecheckDepth`. Those go
because the instance is a substitution, not because of tables. The table model could also drop
instances of cold bodies, which is the compile-time and size win in (b). But identical-body sharing
(below) gets most of that win without the second lowering.

## Recommendation

**Keep per-type copies as the only semantic and lowering model, and finish INST: an instance is
`(decl, TyId[])` and its IR is built from the template under the key.**

- **Soundness by construction.** The copy model keeps one lowering per op with every T fact
  known. Tables would add three by-hand obligations: no `ref.eq` on a T, hashing only through the
  table, and function identity across thunks. Of these, T8.4 identity has no construction under
  thunks. The copy model leaves no family open that the table model would close (a).
- **Generated code.** A shared body costs 2 to 13× (c). Swift and Go pay this cost and then fight
  it with specialisation, and that specialisation is VL's current model.
- **Inference quality.** T9.1 and T9.7 make VL's generics instantiation-checked, so a body's
  meaning can depend on T. A table model either keeps that (and the table is the instance's
  resolved decisions) or restricts sharing to bodies whose requirements are a declared protocol.
  The second is a narrower language.
- **Compile time and memory** are the table model's one real advantage: copies cost 2.9× the fuel
  at 64 types (b). Take that inside the copy model. Two instances whose lowered bodies are equal
  share one body. The equality is the lowering's own read transcript, the key
  [`std-body-reuse`](std-body-reuse.md) already proposes, reading reps rather than `TyId`s. In
  (b), 1,283 functions are 87 bodies modulo type indices. It is a memo of the one producer, so it
  is sound by construction. It needs no runtime tables and no boxing, and specialised code keeps
  its speed. Go's GC-shape stenciling is the prior art for sharing by representation; this
  proposal is that, without Go's dictionaries.

## Open questions

1. **(coordinator)** Rule on the recommendation. If it is accepted, the reason above moves to
   `inst`'s page as a `Why:`, and this page is deleted.
2. **(coordinator)** Should identical-body sharing extend `std-body-reuse`'s key, or be its own
   proposal? It needs a measurement on the census: the share of functions that equal another
   modulo type indices, with the layout-twin types merged.
3. **(coordinator)** [T9.8](../../spec/functions.md#t9-8)'s `Why:` names "a uniform representation
   for exactly these generics" as the way to lift the polymorphic-recursion refusal. That is the
   only place where a shared, boxed body is required rather than optional. It would be a second
   lowering for a small set of programs. This page does not propose it. If it is wanted, it is a
   spec change and needs spec-reviewer.
