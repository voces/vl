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
   A list, map, nullable or function type builds every record and union it leads to before itself
   (`compiler/emit_rep.vl:rtBuiltByParts`), so two equal parts of a type that recurs through one are one node.
   The tree is rebuilt per epoch, and a node id is never kept across a rebuild.
2. **The key is the type.** A post-monomorphization arena index already names the instance's
   types, so the rep's key is the type alone. A name or a node reaches a rep only by first
   resolving to its type (`repAt` in `ir_rep.vl`, through the instance reader). `never | null`
   folds to `null` where it is built (`mkJoinNullableTy`), since a second spelling of the null unit
   would make every reader of `null` answer twice; an instance's guarded read through a
   `never`-bound parameter is a dead arm, narrowed to `never`.
3. **The IR holds rep ids.** Each IR variable's rep is decided at its definition and never
   changes; a change of rep is an explicit `RDeliver` into a new variable. Function-value storage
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
   temporary from that one answer. A value pushed to a ref list is held as the list's backing stores
   it (`compiler/ir_lower.vl:rowElemValtype`).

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
- **Read rep** (the emitter's kind facts for a read): `compiler/emit_classify.vl:readRepOf`
  answers a name, field or element read as its storage kind (`readStoreAt`, `readStoreTyAt`)
  and the one conversion the checker's narrowing applies there (`readRepKinds`);
  `readHeldKind` names what a read holds where it is asked. A read's kind answer is its read
  rep's store and read halves, never a reader's own walk of the read's AST. `exprUnion`,
  `exprNulKind`, `exprString` and `exprIsLitAtom` project it. A name's store half is a `VKind`,
  which has no atom, so a name in an `i32` cell takes its atom bit from the checked rep
  (`readStoreHoldsAtom`). Beside it still answer: a slotless capture's binding
  (`capturedIsLitAtom`), `exprUnionIf` (joins), two `?.` rules, per-arm element reads
  (`luArmIndexBoxes`, `luArmIndexReads`), a value `if` or `??` whose join reps `nulstr`, which
  `exprString` counts as a string, and `nodeRepIs` for computed values. `structIndexOfExpr` and
  `exprVariantIndex` do not project it yet: function values have no read rep.
- **Heap of a storage kind**: `compiler/emit_bytes.vl:vkHeap` is the byte writer's one answer for
  the heap type a `VKind` refers to. The valtype, null, field-storage and list-slot writers
  (`fbValtype`, `fbValtypeNullable`, `fbRefNullOfKind`, `pushFieldStorage`, `spreadWrapIdx`) read it.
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
A `null` unit written at another null than its destination's. A classifier answering a read's
kind differently from the storage it reads: a string or atom routed at the other's valtype.
A cell's declared type, its null and its field storage naming different heaps for one kind.

## Status

Partial. The rep tree is the one producer for the IR; a record rep names its heap except in the
function-storage class, a box rep does not, and several paths turn a value into a valtype.
`compiler/ir_lower.vl:heldDescOf` reads a value's checked type before its rep's own, until every
local's type is its rep's.
Two answers stand beside `vkHeap`: `compiler/emit_bytes.vl:fieldCodeKind` repeats the list codes of
`compiler/emit_list_rep.vl:listRepOfFieldCode`, and `compiler/wasmEmit.vl:optChainLeafRefHeap`
names the list heaps of a `?.` leaf until it retires with that file.
Two equal parts of a type that recurs through no record or union, such as
`type F = (F[], F[]) => i32`, can be two nodes, as can two first built while a record of theirs
picks its union arm (`repNarrowArmOf`).
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: rep$" tests/cases/known`.
