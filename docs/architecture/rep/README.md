# Representation (`rep`)

[Architecture](../README.md) › `rep`

**Status:** partial

**Invariant.** Representation is decided from the rep alone: a rep names the heap its value is
held at, so one function over an exhaustive `RepNode` match gives every value's wasm valtype, and
the verifier checks every move and every declared slot against it. A function leaf's storage is
its set's, fixed before any rep reads it.

## How it works

A rep is how a value of a checked instance type is laid out in wasm. It is decided once per type
and read everywhere a value is built, moved or declared.

1. **The rep tree.** `RepNode` (`emit_rep.vl`) is the closed set: a primitive, an atom, a list, a
   map, a box, a closure, a record, a nullable, no value (`never` and `void`), a raw helper heap,
   and `RUnsup` for a type with no rep. `repNodeOfTy` builds a type's node on first ask, recursively
   over its parts, with a per-type cycle breaker, and hash-conses it, so one structure is one id.
   The tree is rebuilt per epoch, and a node id is never kept across a rebuild.
2. **The key is the type.** A post-monomorphization arena index already names the instance's
   types, so the rep's key is the type alone. A name or a node reaches a rep only by first
   resolving to its type (`repAt` in `ir_rep.vl`, through the instance reader). `never | null`
   folds to `null` where it is built (`mkJoinNullableTy`), since a second spelling of the null unit
   would make every reader of `null` answer twice; an instance's guarded read through a
   `never`-bound parameter is a dead arm, narrowed to `never`.
3. **The IR holds rep ids.** Each IR variable's rep is decided at its definition and never
   changes; a change of rep is an explicit `RCoerce` into a new variable. Function-value storage
   is decided by its own mechanism ([fnrep](../fnrep/README.md)) and enters here as the slot's rep.
4. **Rep to valtype.** A record or box rep names the heap its value is held at, so rows on
   different heaps have different reps. A record node's key holds, beside its field nodes, the
   facts of its own field types that those nodes do not show and that the canonical identity the
   twin tables merge heaps by keeps (`compiler/emit_rep.vl:rtRecHeapKey`): a literal set's member
   count (a numeric set at the field itself folds to its base) and a map's key type, through list,
   nullable, map-key, map-value and union layers. A nested record's own node holds its facts, so the
   key and the field nodes together refine every heap the twin tables assign: struct
   rows share a heap only at one heap identity, and variant arms at one canonical identity and one
   field layout, while one union's tag-mates and a rolled and an unrolled spelling of one arm share
   a heap at two identities. A record with no row of its own that is narrower than one union arm
   takes that arm's node (`compiler/emit_rep.vl:repNarrowArmOf`). So, outside the class the gaps
   name, two types with one rep share one heap. Two reps on one heap are allowed, and a delivery
   between them is a retag that writes no bytes, admitted on that heap by one check
   (`compiler/ir.vl:recordRetag`): plain pairs whose fields lower alike by name, and variant pairs
   with the same field names and nodes, a `null` unit standing over its nullable. A `null`-unit
   value carries no null of its own, so where it is asked at the unit and its destination has a null
   of its own (a box's tag, a string's, an atom's or a bool's sentinel), it is written at that
   destination's null (`compiler/ir_build.vl:nullUnitRepAt`). One exhaustive
   match over `RepNode` maps every rep to its valtype, and the lowering declares every slot and
   temporary from that one answer.

   > Why: the key is the type's own, computed when the node is minted, rather than a twin table's
   > answer, which exists only after collect and, for a fold of one union's arms, depends on the
   > union. A key coarser than the heap would let one node stand for two heaps, so a reader of the
   > node would take whichever type minted it first. It keys only the facts the field nodes lack,
   > not the whole canonical identity, because that identity also tells a function type from the
   > id a tagged set is stored as, which the field nodes already say alike.
5. **The verifier.** `irVerify` checks closed reps, rep agreement on every definition, assignment
   and declared slot against that one answer (reference valtypes by `valtypeFits`, heap subtyping
   included), and types against reps. A unit that breaks a rule is an internal compiler error at
   that unit (`verifyIce`), never a fallback.

## Interface

- **Producers** (write the fact): `compiler/emit_rep.vl:repNodeOfTy` (the rep tree),
  `compiler/ir_rep.vl:repAt` (a node's rep in the function being built).
- **Readers** (consume it): `compiler/ir_lower.vl:valtypeOf` (valtypes),
  `compiler/ir_lower.vl:repLocalValtype` (a declared local), `compiler/ir_verify.vl:irVerify` (the
  checks), `compiler/ir_rep.vl:placeRepAt` (a destination's rep: the row's field kid, deferred to
  [`fnrep`](../fnrep/README.md) where the place can hold a function).
- **Row identity readers**: `compiler/record_rows.vl:recordRowClassOf` answers a record's class
  as its interned row id (`repRowId`, or `compiler/emit_rep.vl:repRowIdRelaid` for a record the
  union literal re-lay touches), never a spelling.

## Entry points

- `compiler/emit_rep.vl:RepNode`: the closed set of reps.
- `compiler/emit_rep.vl:repNodeOfTy`: builds and hash-conses a type's rep node.
- `compiler/ir_rep.vl:repAt`: the rep the IR builder reads for a node.
- `compiler/ir_lower.vl:valtypeOf`: a scalar rep's valtype.
- `compiler/ir_verify.vl:irVerify`: checks reps and their agreement on every unit.

## How it is checked

- `compiler/ir_verify.vl:irVerify` (rules on closed reps, rep agreement and types against reps),
  run on every unit after its last IR pass; `compiler/ir_build.vl:verifyIce` turns a break into an
  internal error at the unit.
- `compiler/emit_rep.vl:repRecordHeapCheck`, asked by every `compiler/ir.vl:recHeapOf`: two record
  types that share a node and are stored on two heaps, outside the function-storage class, fail
  the compile as an internal error. It fires only where a program shares such a node, not when a
  heap-fact arm is added, and it does not look inside a record that holds a function.
- `scripts/rep-fuzz-check.vl` (a gate row): rep-composition fuzz, with only loud refusals
  baselineable.

## Prevents by construction

A value written at one valtype and declared or read at another, which surfaces as an invalid
module or a silent re-read on the way. A reader of a hash-consed record node answering another type's heap.
A `null` unit written at another null than its destination's.

## Status and gaps

Partial: the rep tree is the one producer for the IR, but a record rep names its heap except in the
function-storage class below, a box rep does not, and several paths turn a value into a valtype.

- Legacy: a reference rep's valtype comes from the `VKind` ladder with a slot, and readers that
  speak `VKind` read a projected descriptor (`compiler/ir_verify_facts.vl:refRepValtype`,
  `compiler/emit_bytes.vl:fbValtype`, `compiler/emit_rep.vl:repOfTy`); removed by B1b.
- The heap facts (`compiler/emit_rep.vl:rtFieldHeapFacts`) are a second rendering of the canonical
  identity's equivalence (`repIdGo`), kept alike by hand. A drift fails the compile only where a
  program shares the node on two heaps outside the function-storage class
  (`repRecordHeapCheck`), not when the arm is added; inside a record that holds a function, a drift
  in a non-function field's literals or map key is not seen.
- `repIdGo` folds a tagged set's function to its stored `i32` per storage key
  (`repKeyStoresTaggedFn`), apart from the rep tree's fold (`rtGo`); its shadow string
  (`repKeyGo`) does not fold it, and `canon`, which a struct slot's lookup still keys by, does not.
- Legacy: the verifier compares valtypes only for the rep pairs the builder noted, not for every
  move (`compiler/ir_verify_facts.vl:irNoteVerifyFacts`); removed by B1b.
- Legacy: a built-at type stamped beside a node's checked type is a second producer of the type a
  rep is taken from; removed by B1b.
- Legacy: a value `if`'s blocktype is taken from the checker node's join plan
  (`compiler/emit_plan_if_join.vl:ifRefJoinOf`, `ifJoinPlanOf`) before the out's rep, which decides
  it (`compiler/ir_lower.vl:repLocalValtype`) only where the plan names none, and nothing checks
  that the two agree off the plan path; removed when `valuedIfOpen` opens every join at its out's rep.
- Legacy: rep classifiers in `emit_*.vl` and `wasmEmit.vl` (`VKind` ladders, name- and frame-keyed
  predicates) answer for many sites and the IR builder asks them, measured by
  `scripts/rep-classifier-census.vl`; removed by the TOTAL ratchets.
- Record types apart only inside a function-typed field (how it is stored, the `i32` id the
  check-time tag decision writes for a tagged set, FNREP R4's legacy, or a literal set or map key in
  its signature) share a node and can sit on two heaps; the row beside the value names the heap
  (`irVarRow`, `irVarHeapOf`), and a hole record is filled per unit
  (`compiler/ir.vl:irRecHeapNote`). Removed with R4's tag decision.
- List types whose ref-list wrappers differ (a map element's key type, for one) share a list node;
  the type beside the value names the wrapper (`compiler/ir_verify_facts.vl:rlSlotKeyed`, read by
  `refRepValtypeAt`, `compiler/ir_lower.vl:repLocalValtype` and `lwRepHeap`), the node's own type
  only where none is given: the verifier's noted valtype and `repStoresAs`
  (`compiler/ir_verify_facts.vl:refRepValtype`), a module cell's decided valtype
  (`compiler/ir_lower.vl:cellDecidedValtype`) and a helper local (`helperValtype`). Removed when
  the list node names its wrapper.
- A record with no row of its own that is stored at a declared record's struct row keeps a node of
  its own; its storage row is read beside it (`compiler/emit_rep.vl:askRecordRowTy`, and a map
  value's through `rtMapValTy`), because that row is not final when the node is minted and nothing
  rebuilds the tree when it moves, as the shape index's generation does for an arm.
- A union arm folded onto a tag-mate's heap whose record type also has a struct row on another
  heap is one type on two heaps; the row beside the value names the heap.
- A box rep does not name its heap; the union row beside it does.
- A list node does not name the element its backing stores where an instance's backing is
  narrower than its type's (a hole list slot): `compiler/ir_build.vl:mfBackElemTy` re-derives it
  from legacy predicates for `.map`/`.filter`, a `null[]` backing's `boolean | null` sentinel is
  read as the bottom ref (`compiler/ir_lower_ref.vl:mfLoopTail`), and a kept `null` is written as
  that sentinel beside `nulSentinelElem`. Removed when the list node names its backing element.
- The lowering chooses a valtype per temporary through several arms (`tempRepValtype` and
  siblings) rather than one function of the rep.
- A declared slot's valtype is not compared with its variable's rep valtype; the lowering converts
  or re-reads on the way.

## Detail

Planned level-2 topics (pages arrive when the matching docs/internals pages move here):
- rep-nodes: from `docs/internals/rep-descriptor-campaign.md`
- classifiers-legacy: from `docs/internals/per-rep-ladder-audit.md` and `docs/internals/registry-by-type-id.md`
