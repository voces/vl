# Record unions unboxed, with a hidden variant id: design, 2026-11-29

**Adopted (coordinator, 2026-11-29; owner delegated).** Record unions are
lowered unboxed: each member record carries a hidden `i32` variant id, and a
union value is the member's own reference. No language change; nominal syntax
stays off the table. This note is the design. Steps 1, 2, 2b and 3 (#10943, #10961, #11009, #10991), U1–U4
(#11093, #11119, #11166, #11183) and UNION (2) (#11425) have landed; lane UNION's U5–U9 plan is in
progress. The measurements
behind the ruling are
[tagged-variants-study-2026-11.md](tagged-variants-study-2026-11.md) (option
1′). Written by lane COV-IS.

## 1. Layout

**Where the id lives.** Field 0 of every record struct that is a member of some
union in the program (a whole-program fact: the build is closed-world, one
module). The record's own fields follow at 1…n. A record type that no union
contains keeps its layout unchanged, so the cost is paid only where a union can
hold the value.

**How ids are assigned: the existing global tag.** `assignTags`
(emit_collect.vl) already ranks every variant by its field-signature key
(`variantTagKey`, emit_variant_sig.vl, split by layout, D4056) and gives one tag
per signature, the same in every union that contains it
(union-registry-by-type.md §1: tags are global and position-independent). The
variant id IS that tag, moved from the box onto the record. No second numbering
is introduced.

**One record in several unions.** Nothing changes per union: the id is the
record's, not the union's, so `A` carries the same id in `A | B` and in `A | C`,
and widening `A | B` into `A | B | C` rewrites nothing (today it re-tags the
box: `emitWideRetagChain`). A struct still has exactly one supertype: every
member record subtypes one module-wide base `(sub (struct (field
i32)))`, and a
union of records is `(ref null $base)`.

**Non-record arms keep the box.** A union with a scalar, string, list, map or
function arm (the value boxes `$vbI32`…,
`refArrSlotTag`/`mapSlotTag`/`cloSigSlotTag` bands) keeps today's
`(struct i32 anyref)`. Phase 1 is all-record unions (plus `| null`, which is
`ref null`). A mixed union of records and others is phase 2, where the record
arms could be the payload unboxed and the others boxed; it is not designed here.

## 2. L2's frozen layouts

L2 freezes "an export's types and layouts" (l2-inferred-interfaces-design.md
§5), at step **S6**, when the interface hash includes exported types' shapes.
The id is not a type: the checker never sees it, and no `Iface` names it. What
the freeze would capture is the emitted layout, and that is decided by the
whole-program emitter, which today builds one module from all sources.

- **It can land before L2.** Nothing L2 freezes changes: an exported record's VL
  type is the same, and its field 0 is an emitter fact recomputed on every
  whole-program build.
- **What must not happen** is a module's emitted layout being cached and linked
  against another build's ids. That only arises with per-module code caching
  (incremental-compilation-design.md §S5, "interface hash"). When S5 caches
  emitted code per module, the id must be assigned at link time (whole-program,
  as now) or derived from the signature key itself (a stable hash of
  `variantTagKey`), so two builds agree without coordination. That is the
  constraint to hand S5, not a blocker for this work.

## 3. The paths it touches, and what retires

Inventory read off `compiler/` at `a4cacd68b` (counts are references, not
sites).

| path                                                            | today                                                                                                                                                                                                                          | after                                                                                                                                                                                | retires                                                                                                                                                                                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| box construction                                                | `uBoxIdx` 244 refs: wasmEmit.vl 193 (58 `struct.new`, 51 tag reads, 52 payload reads), emit_bytes.vl 20, emit_sections.vl 5, emit_collect/emit_state/ir_lower 4 each; IR `RToBox` (`boxTempIn`, ir_lower `boxOp`, `sinkClose`) | the member's `struct.new` writes the id in field 0; widening is a no-op                                                                                                              | for all-record unions: `holeBoxHead/Tail`, `emitRecCopyIntoMember`'s box step, `unionLetSinkClose`, `njReboxArm`, the IR's `RToBox`/`RBoxField`/`RBoxNarrow`/`RArmUnbox` record cases. The box itself stays for mixed unions |
| `is`                                                            | `boxTagIsTail`, `variantTagTail`, IR `RTest{teTag}` (`isVariantRow`, `tagChainTest`), payload via `narrowedVariantTail` (`struct.get $box 1` + `ref.cast`)                                                                     | `struct.get $base 0` compared to the id; the narrowed value is a `ref.cast` of the value itself; a multi-arm chain is a `br_table` on the id (the study's s2t: flat in arm position) | the payload load and the box half of `narrowedVariantTail` / `emitNarrowedArmUnboxTo`                                                                                                                                        |
| `match`                                                         | desugared to `is` chains (`desugarMatchAt`)                                                                                                                                                                                    | unchanged in the checker; the emitter may lower a chain over one subject to one `br_table`                                                                                           | nothing in the checker                                                                                                                                                                                                       |
| union `==`                                                      | `emitUnionBoxEqStagedX`: tag to tag, then `emitVariantArmEq` field by field                                                                                                                                                    | id to id, then the same field compare on the cast values                                                                                                                             | the box loads; the staged stash slots typed `(ref null $uBoxIdx)` for record unions                                                                                                                                          |
| rep layer                                                       | `RBox { rbArms }` for `URC_BOX` (`rtOfUnion`, emit_rep.vl)                                                                                                                                                                     | a new rep kind for an all-record union, `RRecUnion { arms }`, its wasm type `(ref null $base)`; `RBox` stays for mixed                                                               | rep-fuzz grows the kind (mandatory, CLAUDE.md gate 4)                                                                                                                                                                        |
| union-member instancing (COV-CALL, check_union_inst.vl, #10914) | gated on `RBox` arms all `RPrim` (`unionArmsStoreMembers`)                                                                                                                                                                     | unchanged for primitive members; D17899's aggregate members become cheaper: the instance's statically decided `is` reads the id or nothing                                           | nothing; D17899 simplifies                                                                                                                                                                                                   |
| adapters                                                        | retag chains between unions (`emitWideRetagChain`, `emitBoxAtomRetagMembers`, `emitMapRetagTail`, `emitAsUnionOpt`); T8.3 function adapters (`fvaAdapt`) never touch records                                                   | widening between all-record unions is identity                                                                                                                                       | the record cases of the retag chains                                                                                                                                                                                         |

**Built differently (coordinator, 2026-11-29):** no `RRecUnion` rep kind. Every union keeps the
`(ref null $uBox)` valtype; `$uBox` became the tag-only root that each id-carrying record subtypes,
so a record built at its arm's own heap is its own box and every other payload sits in `$uBoxP`.
That moves no rep-layer kind, leaves every tag read alone, and unboxes mixed unions' record arms
too.

## 4. Same-shape twins

`buildVariantTwins` (emit_union_atoms.vl) collapses members whose layouts are
identical onto one heap type, and `assignTags` gives two records with the same
field signature one tag. Two cases:

- **Same field names, same layout** (`{kind: "a", v: i32}` and
  `{kind: "b", v: i32}`): one VL signature by name, one heap type, told apart
  today by the literal field (`emitVariantDiscrimTest` reads `kind` after the
  box tag). Unboxed, the id written at each construction site is the variant's
  own (from the variant row, not the heap type), so `is A` is one id compare:
  the box tag was redundant, and the twin keeps its shared heap type (the
  study's s3, no cast at all).
- **Same field names, different field types**: today a hard emit refusal in
  `assignTags` ("cannot be discriminated — variants have the same field names
  but different field types"). With the id on the record, they are
  discriminable: each variant row gets its own id and its own heap type
  (different layouts), so the refusal retires. Whether the checker should still
  warn is a language question, left for the owner (coordinator, 2026-11-29)
  (`is` by shape stays ambiguous to a reader); the emitter no longer needs it.

**Outcome (2026-11-29, step 3):** tags stay per signature, so two arms nothing tells apart
would share an id; the refusal is kept as an internal invariant, since no check-clean program
reaches it (D15154).

## 5. The win on the compiler itself

The compiler is the largest population: `Node` (39 members), `Rhs` (128),
`IrNode` (23), `RepNode` (11), `Ty` (11), all all-record unions, with 18,272
`is <Type>` tests in `compiler/`. `P.nodes` is a `Node[]`, so every AST node is
a box plus its record. Its source is 16.7 MB (2.67 M words), so the self-compile
builds on the order of a few million `Node` values, plus the type arena and the
IR.

From the study's per-value numbers (60 → 28 bytes on V8; one allocation of two;
construction 1.6–1.9× on wasmtime; an `is` one dependent load shorter):

- **Peak live:** 32 bytes per live boxed value. At 3–5 M live AST nodes that is
  ~100–160 MB of the self-compile's 1.29 GB peak live (`self-compile-time.sh`,
  1,292,906 KiB): **an estimated 8–12%**.
- **Fuel:** guest fuel counts instructions; the box costs one `struct.new`
  (several instructions) per construction and one `struct.get` per `is` or field
  read through a narrowed union. Without a dynamic count of those sites this is
  an estimate of **1–3%** of the 109.8 G L2 fuel, not a measurement.

**Outcome (2026-11-29, D17955):** with every payload box built by `__box_new__`, a read of an
arm no heap subtypes is one `ref.cast`. Step 2's +1.30% L2 fuel is paid back: this step is
−1.43% per PR, and 29,201 `__box_payload__` calls in the compiler's module fall to 3,638.

Both numbers are order-of-magnitude, from source size and the harness: the
**allocation census** (adopted 2026-11-29, next in this lane's queue, closing
D17919) measures the self-compile's union-box count and bytes directly, and is
the number to gate on.

## 6. The proof plan

Per CLAUDE.md's gates, each step:

- **rep-fuzz** (`scripts/rep-fuzz-check.sh`): mandatory; the new `RRecUnion`
  kind joins the generator.
- **The union matrices** (`scripts/capability-probes/matrix/*union*`,
  `tagged-variants` harness): every cell in both faces, `--before`/`--after`
  fixpoint seeds, 0 `runs → not-runs`.
- **A runs-equal sweep**: `regress.vl` 0 losses, then the full census once (35
  min, alone) with a re-distil, since a rep change moves cells the distilled set
  may not hold.
- **The cost gates**: `self-compile-time.sh` (fuel, collections, peak live: the
  expected fall is the headline), `plumb-shape-cost.vl`, `seed-size.vl` (the
  module loses the box type and its helpers); each fall named and its baseline
  rewritten in the PR that earns it.
- **Steps**: (1) the `RRecUnion` rep and the base/id layout, construction only,
  `is` still through a compatibility read, byte-different but behaviour-equal;
  (2) `is`, `match` and `==` on the id; (3) retire the record-union box paths
  and the twin refusal; (4) the compiler's own unions, measured by the census
  before and after.
