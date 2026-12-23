# Record layout (`records`)

[Architecture](../README.md) › `records`

**Status:** partial

**Invariant.** A record's layout is the field row `rowFieldOrder` decides, its lead arm's fields
first and then by name; a wider record stands where a narrower one is expected only as a WasmGC
prefix subtype of that row or through a reader specialised to its own row; a delivery never makes
an observable copy: a record with another alias is never copied, so every alias sees every write,
and only a fresh value may be copied into the destination's row.

> Why: a fresh value has no other name, so copying it to change its layout cannot be seen; a copy
> of a shared record would hide one name's writes from the others.

## How it works

The fact is a struct row: a heap type, a field order and a storage code per field. It is decided
in the emitter's collect passes from checked record types, and the checker guarantees no delivery
asks for a copy of a record another name can reach.

1. **One row per record type and storage.** `collectS` (`emit_collect.vl`) fills the struct table
   from declared records, and the shape interner (`emit_shape_intern.vl`) adds rows for inline
   and nested record types as they are met. A row is keyed by the record type and its field
   storage codes, never by a spelling: an inline-spelled record and its structurally equal
   declared twin share a row, and a record whose function field holds a tagged set is a second
   row of its type. Two separately declared records of one layout keep their own rows, linked as
   layout twins that share one heap type. Two records of one structural type are one type, a brand aside, so a value of
   one is accepted wherever the other is expected, and they share one heap type or that delivery
   would be invalid wasm; a heap type's name is a WasmGC need, not semantics. A tagged function
   field keys a row by the `i32` id it is stored as, never by the function set it holds, so records
   that differ only in their set groups are one row and one wasm type. Otherwise one instance
   serving two set members would build a value at one twin and return or receive it at the other, an
   invalid module; so nothing reads a function set off a row.
2. **Field order.** `rowFieldOrder` lays fields out by name. A row whose type leads with a union
   arm puts that arm's fields first, in the arm's order, and the rest by name after them, so the
   arm is a prefix of the row.
3. **Lookup by type.** `structIndexOfTy` finds a type's row and `recordHeapOfTy` its heap. A row
   or arm is recorded at the type's own index, a brand's included; a brand with none of its own
   is erased to its base. A union arm is a reference to its record's row, not a second
   layout ([union-arms](../union-arms/README.md)): each arm's record is interned at its own row
   when the unions are collected, so a record of its type met later finds that row. An unadopted record literal is stored at the one
   declared record it is narrower than and stores alike, decided by one checker query
   (`recNarrowRecordOf`), not by emitter field-name scans that agreed only by coincidence. A numeric
   widening or a nullable field changes what a read computes, so such a literal keeps its own row. A
   declaration elsewhere can move a literal off that record, which is action at a distance.
4. **Width as a prefix subtype.** `buildStructSupers` declares, for every row, the longest
   proper-prefix row in the module as its WasmGC supertype, so a record whose fields begin with
   another's (same names, same storage, same order) is a valid value of the narrower heap
   (`recordHeapSubOf`). A union arm takes a wider record the same way: the same reference, cast
   by the arm's tag. A struct type nothing subtypes is emitted `sub final`, because a cast or test
   against a non-final type cannot be one exact type-id compare.
5. **Width by specialisation.** Where the extra fields do not sort last, no prefix exists. A
   record-typed parameter is checked as a row variable bounded by its declared record and
   instantiated per concrete row, and a declared binding or return fed only that record takes the
   record's own type, at any depth. A storage that would hold two layouts is refused.
6. **No copy on delivery.** The checker queues every delivery and join that could widen an
   existing record and judges them once per pass (`recRunPending`). An existing record delivered
   where the destination stores a field differently (`fieldStorageEq`) is refused, with the
   copy-it-yourself fix named; a fresh literal, a list literal and its elements at any depth included,
   is built at its destination's row (`compiler/ir_build.vl:freshRouteOf`). A fresh literal keeps
   its extra fields (spec T4.3, T4.6): one with fields its destination lacks is built at the
   destination's fields and storage plus its own extras (`compiler/check_rec_drop.vl:recDropKeptTy`),
   and width (items 4 and 5) delivers that record: the width and slot rounds run again after the
   literal round (`compiler/check_pins.vl:checkProgramResumed`). Where that delivery's re-check
   refuses, the binding adopts at the destination alone and drops the extras, an open gap. A fresh call
   result is copied field by field into the destination's row: at the same field set with
   different storage by `compiler/check_fit_rules.vl:recSitesLandAt` (its storage test is
   `compiler/check_fit_rules.vl:recCopyNarrows`), and at another row, width included, by
   `compiler/ir_build.vl:recFreshConvert`, where `compiler/check_fn_tag.vl:ftValueConvertKind`
   decides how the copy is lowered. A call lands on a wider row by such a copy only where nothing
   else can hold the record it hands back. Once every delivery is settled,
   `compiler/check_program.vl:recHeldCopiesRefuse` asks `compiler/check_rec_fresh.vl:recCallHeld`
   of each call recorded to copy, and refuses a held one as a named record is refused. The
   question follows the record by the recorded consumer of each use (`cwIxUp`): what the function
   returns, through bindings, joins, parts, arguments and callbacks, and every other use of a
   name it is bound to. Where the index records none, a break's value follows its loop, a
   labelled block's last expression follows the block, and an earlier statement or a loop body's
   last is dropped. A store, a capture, a second evaluation or a form the walk does not model
   counts as a holder, so a doubt is a refusal. So does any other use inside the literal the call
   is a part of, before the call or after it. The walk errs toward refusal on a closure that dies
   with its maker, on a list or record whose maker moves a part within it (a sort, a swap, a
   store back), returns an element read out of it, or pushes a name it later re-points, and on a
   built-in method of a receiver with no annotation. A function whose one call lands on a row is
   built there; a call joined into a list built at another row is copied, under the same
   question. So every delivery of a record another name can reach moves the same reference.
7. **The IR.** A record is built by `RMakeRec` at a row. A record variable names its struct row,
   its rep is that row's, and it lives on that row's heap. Scalar replacement (`irRecSroa`, every
   rung) splits a record only where its identity cannot be observed: every use is a field read, a
   field store or a copy into another such name. Each field of any rep a local holds
   (`heldInLocal`; a record field splits as a nested literal) moves into a local of its own,
   declared at the field's rep. Each field local is set where the literal stood. A record with a
   field local of a reference rep, which has no default, is split only where every use of every
   member lies after the literal in its body or in a body nested there, so the set dominates
   each read structurally; a scalar local starts at zero and needs no such set. The builder's re-read
   tables keyed by syntax node are the record's other readers: the loop prologue re-reads a
   receiver through `irReadVar` and `irReadField`, and through `irReadElem` and `irReadOpt`,
   whose entries name the field read's temp, not the record. `irReadAgain` and `irReadBoxed`
   hold reads of globals, captures, boxes and nullables, never a record member, and the temps
   `irSkipBase` and `irPushRecv` consume are kept out of every class. The split re-points each
   field re-read at the field's local and drops every `irReadVar` entry that names a member, so a
   re-read it did not re-point declines instead of reading an unset local; `ir-verify` rule 4
   refuses any re-read left naming a variable nothing writes.

A `flat` record is an ordinary record to the emitter. Its declared byte layout (declaration order,
no padding) applies only to linear-memory row views, and the checker folds its constants before
emission.

A `flat` type is a brand over its record (`nwFlatNames`), identified by its declaration: the
nominal test keeps two declarations apart whatever their fields, and lets a flat brand alone reach
an unbranded record type. Every brand reader asks one predicate family: `brandReaches` (delivery),
`brandsApart` (equality and narrowing) and `newBrandName` (where only a `new` brand refuses a plain
shape); a reader comparing brand names directly reintroduces `new` semantics for flat. Only an
identity reader reads `nomNameOfTy` alone: a key, a render (`tyEq`), a getter's or `self`'s
dispatch, a record kept as declared (`nullForNeverFields`), where a flat brand is its own type. A fresh
record adopts the brand (`nomLitAdopts`), and its layout constants are keyed by it (`flatDeclOfTy`),
so a value's layout is its declaration's.

## Interface

- **Producers** (write the fact): `compiler/emit_collect.vl:collectS` (the struct table),
  `compiler/emit_shape_intern.vl:internShapeDeepTy` (rows for inline and nested records),
  `compiler/emit_plan_arm_lead.vl:rowFieldOrder` (field order),
  `compiler/emit_sections.vl:buildStructSupers` (prefix supertypes),
  `compiler/emit_rep.vl:repRowId` (a row's identity, its storage; `repRowIdSame` compares it);
  `compiler/check_top_level.vl` (a flat declaration's brand, `nwFlatNames`);
  for a fresh copy, `compiler/check_fit_rules.vl:recSitesLandAt` (where one may land),
  `compiler/check_rec_fresh.vl:recCallHeld` (whether something else holds the record),
  `compiler/check_fit_rules.vl:callBuildsFreshList` (whether a call's list is new) and
  `compiler/check_fn_tag.vl:ftValueConvertKind` (the lowering).
- **Readers** (consume it): `compiler/emit_atom_kinds.vl:structIndexOfTy` (a type's row),
  `compiler/emit_shape_intern.vl:recordHeapOfTy` and `compiler/emit_shape_intern.vl:recordHeapSubOf`
  (heap and subtyping), `compiler/ir.vl:RMakeRec` (construction),
  `compiler/check_ty_relate.vl:fieldStorageEq` (the checker's storage question),
  `compiler/check_emit_queries.vl:nominalRootDeclAt` (the declared record a shape names; it walks
  `compiler/check_nj_join.vl:rootTypeDeclAts`, the root type declarations indexed per statement
  list and arena epoch), `compiler/ir_build.vl:recFreshConvert` (the copy),
  `compiler/check_types.vl:brandReaches`/`brandsApart`/`newBrandName` and `compiler/check_annot_resolve.vl:flatDeclOfTy` (a
  flat brand and its layout).

## Entry points

- `compiler/emit_collect.vl:collectS`: collects the struct rows and runs the shape passes.
- `compiler/emit_plan_arm_lead.vl:rowFieldOrder`: the layout order of a row's fields.
- `compiler/emit_atom_kinds.vl:structIndexOfTy`: finds a record type's row.
- `compiler/emit_sections.vl:buildStructSupers`: declares each row's longest prefix row its supertype.
- `compiler/emit_shape_intern.vl:recordHeapSubOf`: whether one record's heap is a declared supertype of another's.
- `compiler/check_program.vl:recRunPending`: judges every queued record delivery, refusing a widening copy.
- `compiler/check_program.vl:recHeldCopiesRefuse`: refuses a recorded copy of a call's result that
  `compiler/check_rec_fresh.vl:recCallHeld` finds something else can hold.
- `compiler/check_ty_relate.vl:fieldStorageEq`: whether two records store every field alike.
- `compiler/check_fit_rules.vl:recSitesLandAt`: whether a fresh call result's sites may land at
  another storage of the same fields; `compiler/check_fit_rules.vl:recCopyNarrows` is its storage test.

## How it is checked

- `compiler/ir_verify.vl:varRowsWhy` (inside `compiler/ir_verify.vl:irVerify`): every record
  variable's rep is its row's (or its nullable) and it is built on its row's heap.
- WasmGC validation of the emitted module: a wider record passed where a narrower heap is expected
  fails to validate unless the type section declares that heap its supertype.
- Pinned programs that write through one alias and read through another:
  `tests/cases/records/wider-record-write-value-in-each-position.vl`,
  `tests/cases/records/union-arm-subtype-stored-at-prefix.vl`,
  `tests/cases/records/wider-record-into-narrower-parameter-positions.vl`.
- Pinned makers called twice, whose result is refused where it is held and copied where it is not:
  `tests/cases/records/error-held-maker-result-delivered-wider.vl`,
  `tests/cases/records/error-held-maker-result-through-identity.vl`,
  `tests/cases/records/unheld-maker-result-copied-wider.vl`.

## Prevents by construction

A write through one name of a record that another name for the same record does not see. A
scalar-replaced record whose field local is read where no set dominates it, or re-read through a
side table that still names the record. Two records apart only in how a function leaf is stored (a
tagged set's `i32` id or a closure), at any depth, sharing one struct row or ref-list slot. Two
`flat` declarations of one field set taken for one type, so a layout constant read through a join
names whichever declaration came first.

## Status

Partial. Every record has one row, width is a prefix subtype or a per-row specialisation, and no
delivery copies a record another name can reach. The producers of a fresh copy still answer apart:
`recCallHeld` for a call's record and `callBuildsFreshList` for its list at check, and
`ftValueConvertKind` at emit. They become one when `callBuildsFreshList` reads `recCallHeld` and
the emitter lowers every list copy it accepts.
The open defects are the known cases that name this mechanism:
`grep -rl "^// Mechanism: records$" tests/cases/known`.
