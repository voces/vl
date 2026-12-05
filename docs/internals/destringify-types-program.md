# Destringify types — program plan

Status: **CLOSED** (CHANGELOG.md, "Destringify types — the programme is CLOSED"); "How to
verify" below is its standing check. Started 2026-07-24. Supersedes the ad-hoc "rep adoption" slices
(#1009–#1077), which destringified type *resolution*; this program destringifies type
*representation*.

## Terminal condition (checkable, not aspirational)

> No type-name string is used as a **key** or to make a **structural decision**.
> Strings survive only for (a) human-facing rendering — diagnostics, hover, `--json`; and
> (b) genuine **nominal identity** lookup, i.e. a declared name → its arena type.

Everything else keys on an arena type index (`T.tys`) or on `repCanonKey`.

Two consequences worth stating, because they are the ones people get wrong:

- `tyToStr` is **not** a target. 160 uses, almost all diagnostics. It stays.
- `structIndexByName("Cat")` is **not** a target. A declared name *is* the identity; that
  lookup is correct by construction. The target is only where a type's *structure* is
  re-derived from a rendering.

## Why this is worth doing (the evidence)

Every bug family this codebase has fought for months is one defect wearing different hats:
a type gets rendered to text, the text is compared or used as a key, and two structurally
identical types render differently (or two different types render the same).

- `$fnsig` twin functypes — three producers must agree character-for-character; when they
  don't, iso-recursively distinct types and a runtime cast failure.
- The same-fieldset twin family (#978/#996/#1041 and every `shapeFieldTypeCompat`
  refutation arm accreted to patch it) — all retired once resolution went structural.
- #1069: `emitIs` compared `#anon0` against `{foo:string}` with `==` and silently answered
  NO. **Outside** the resolver layer entirely — proof the disease is not confined to the
  area we had been working.

## The current state, measured

`slotCanonKey` is the tell — the function at the heart of every arena-based fix:

```vl
function slotCanonKey(si: i32): string {
  const nm = sNames[si]              // a STRING
  let di = cUserTypes[nm] ?? -1      // parse it back into a type
  ...
  return repCanonKey(di)             // ...then compute the structural key
}
```

The table is a table of *names*; the arena is a resolver layered over it. Resolution is
structural, storage is not.

Type-name-keyed tables (12 of the 34 `string[]` tables in `emit_state`):

| table | refs | layer |
|---|---|---|
| `sNames` | 93 | struct rows |
| `rlElemName` | 84 | ref-list slots |
| `mvValName` | 49 | map-value slots |
| `uVariants` | 49 | union variants |
| `sFieldElemName` | 39 | struct field element types |
| `unNames` | 38 | union names |
| `uFieldElemName` | 25 | variant field element types |
| `cloSigKeys` | 24 | `$fnsig` keys |
| `fRetRArrElem` | 20 | fn return ref-array element |
| `unMemberSet` | 17 | union member sets |
| `sAnonCanon` | 12 | anon-row canon keys |
| `gaeBases` / `gaeParams` | 14 | generic-alias expansion |

## Phases

Each phase is run-diff gated (#1019 discipline: byte-identity is not the gate once
behaviour can change), and each ships independently.

### D0 — arena-index sidecars (foundation, byte-identical, no consumer)

Record, at **intern time**, the arena type index each row denotes:
`sTyIx[]` ∥ `sNames`, `rlElemTyIx[]` ∥ `rlElemName`, `mvValTyIx[]` ∥ `mvValName`,
`unTyIx[]` ∥ `unNames`.

At intern time the minting node is in scope, so this **also covers the rows whose name does
not resolve** — the `#anon` literal rows that `slotCanonKey` currently falls back to
`sAnonCanon` for. Unconsumed → byte-identical. Mirrors #1009 (`nodeRepTyIx`) and #1022
(`sAnonCanon`), both of which shipped byte-identical and then unlocked their consumers.

### D1 — `slotCanonKey` reads the sidecar — SHIPPED, and the plan above was wrong

Landed as: the sidecar owns the rows **a name cannot resolve** (the `#anon` literal shapes),
and `sAnonCanon` is deleted. `slotCanonKey` no longer consults any key-string table.

**The sketch above — "becomes `repCanonKey(sTyIx[si])`", i.e. authoritative over the whole
function — is refuted.** Ahead of the name path it fails 5 suite cases (nullable-struct list
fields, variant reflist fields). The recorded index is the type as of **intern** time; the
name path re-resolves at **query** time; and for name-resolvable rows those disagree once the
arena mutates (`holeMemberTy` grows a hole's shape in place and bumps `tyMutEpoch`). This is
the same shape as the phase-0 probe's 141 benign divergences — a recorded arena type and a
resolver's answer are **not interchangeable by default**.

**Consequence for the later phases, which assumed otherwise:** an arena-index key is only a
drop-in replacement for a name key where the type cannot mutate after recording. Before D2/D3
make an index authoritative, either (a) re-record on mutation, (b) record a *canon key* rather
than an index where the value must be stable, or (c) prove the family is mutation-free. Pick
one deliberately per slice; do not assume.

### D2 — the computed-name interning layer — ATTEMPTED, and it refuted the plan

`rlInternName` / `rlSlotByName` / `mvCanonValName` mint a canonical name by string surgery
and key a slot on the resulting text. The plan said: those canonicalisations exist to make
two spellings of one rep collide, which is `repCanonKey`'s job, so re-key on the canon key
and the helpers delete themselves.

**Measured — half right, and the wrong half matters.**

- *Additive* probe (canon-key consult LAST, after every existing text fallback):
  corpus **byte-identical**, suite green. So on the corpus the canon key never contradicts
  the string surgery.
- *Replacement* (delete the surgery, keep exact-match + canon key): **4 suite failures** —
  `atom-2d-array`, `closure-value-2d-scalar-array-result`,
  `closure-value-2d-nulstring-array-result`, `nested-array-closure-result`.

The cause is not a gap in the canon key; it is a **category error in the plan**.
`rlCanonElemName` folds `boolean[]` and a litunion `K[]` to `i32[]`, and `(string|null)[]`
to `string[]`. Those are **structurally distinct types that share one WasmGC wrapper** —
`i32[]`, `boolean[]` and `K[]` all ride the `lTypeIdx` i32-list backing. The surgery encodes
**rep equivalence**. `repCanonKey` is a canonical key for the **arena type**, so it keeps
them apart — correctly as a type key, wrongly as a slot key.

**The correction, which applies to D3 as well:** the slot layers are keyed on
REPRESENTATION, not on type. Destringifying them needs a **rep key** — a structural
type→rep fold (i32-backed leaves → the i32-list wrapper, string-backed → the string-list
wrapper, litunion → its boxed atom) — not `repCanonKey`. Building `repElemKey(ty)` is the
real D2, and it is a genuine piece of design rather than a re-keying. Until it exists, the
string surgery is *load-bearing* and must stay.

This is the second time this program's plan has been corrected by measurement (see D1). The
pattern is the same both times: an arena artifact that looks like a drop-in for a name key
is answering a subtly different question.

**SHIPPED — `repElemKey(ty)`, the rep key.** Built as the correction prescribed: a structural
type→rep fold in `emit_rep`, and `rlInternName` / `rlSlotByName` re-keyed on it (the deleted
`rlCanonElemName` string-surgery *key*). The fold, arm by arm:

- an i32-backed leaf array (`i32[]` / `boolean[]` / litunion `K[]` / `(boolean|null)[]` /
  `(K|null)[]` — `tyIsI32LeafElem`) → one `$rlI32L` token; a string-backed leaf array
  (`string[]` / `(string|null)[]`) → one `$rlStrL` token (the shared `lTypeIdx` / `$mkListIdx`
  wrappers);
- a MIXED union softens its litunion atoms to `string` (`repCanonKeyGo`'s arm, same niche
  guard) — `K0|i64 ≡ string|i64`;
- **a DECLARED struct keys on its nominal slot** (`repSlotOfTyDecl`), so declared twins
  `type A={v:i32}` / `type B={v:i32}` stay in distinct ref-list slots
  (`structural-twin-reflist-dedup.vl`); an **inline** shape is expanded structurally — its
  arena index is minted fresh per spelling, so an index key would disagree between the intern
  and the lookup (fuzz `(K0 | {w:i32})[] | string` proved it). This nominal/structural split
  is the piece the "just use `repCanonKey`" plan missed on the *struct* end, exactly as the
  array folds are the piece it missed on the *list* end.

Method (the D1/D2 discipline): an **additive probe** first — `rlSlotByName` computed both the
text answer and the `repElemKey` answer on every lookup and reported disagreements; **zero**
over the corpus + **50,400** fuzz programs (seeds 1–14 × depths 4–6 × {plain, `--declared`} ×
300) was the precondition for the replacement. Corpus stays **byte-identical**; the four
reverted-D2 tests pass.

One residual, scoped honestly: the string surgery survives as `rlElemStoredName` for the
element's stored *name* (not its key). Downstream name-consumers that have not yet been
destringified — the `is`-narrowing emit's litunion classifier, `mapValNameOf`,
`structIdxOfElemName` — still read `rlElemName` and need the emit-canonical spelling (a raw
`K0|{w:i32}` makes the `is`-emit pick the union-variant path and fail). The *key* is
destringified; retiring the *name* column is D5's job, once those consumers move to the arena.

### D3 — the `$fnsig` layer — SHIPPED (#1081)

`sigKeyOfTy(funcTyIx)` walks the arena `TyFunc` spine, classifying each leaf with the same
`annParamKind`/`annRetKind` the string path used — byte-identical to
`annSigKey(tyToEmitName(funcTyIx))` by construction, so structural decisions come from the arena.
Replaced `cloCallSigKey`'s two `nodeTyName → annSigKey` sites. `annSigKey`/`unionArmSigKey` stay
for the string-only callers (union-arm spellings, the annotation path) — D5 residuals. Corpus
byte-identical; additive probe 0 disagreements; fuzz A/B identical.

#### D3 (original sketch)

`cloSigKeyExt` / `annSigKey` / `cloSigKeys`. Three producers must agree on the key text; the
`repSigSlotTokOfKind`→`repStructSlotRep` canon (#1019) already fixed the slot-digit half.
Re-key on the arena signature. **ABI-affecting** — run-diff, not byte-identity, and the
corpus + fuzz A/B are the gate.

### D-UNION — the union MEMBER-SET layer (`unMemberSet`) — foundation + batch 1 SHIPPED

`unionMemberSetOf(name)` hands out a pipe-joined member STRING and ~21 consumers then
`splitUnionAtoms` it and re-classify each atom **by its rendered text**
(`nameIsMap(atom)`, `nameIsClosureArray(atom)`, `valueAtomKind(atom) == 11`,
`strContains(refArrElemName(atom), "=>")`). That per-atom classification-by-render is the
disease; an atom that is a **declared variant name** feeding `variantIndexOf` is nominal
identity and is *not*.

**Foundation (byte-identical, no consumer).** `unMemTys[]` ∥ `unMemTyStart`/`unMemTyCount`,
parallel to `unNames`: each row's ARENA member type indices, recorded at all three
registration sites (`registerValueUnionName`, `registerInlineUnion`, `collectU`) by
resolving each member atom nominally (`cUserTypes`) then through the checker's annotation
grammar (`resolveAnnot`). Pad-on-push like `recordSTyIx`, so a missed site self-heals to
"uncovered" and its consumers keep the legacy name path.

**ABI note.** The union box-tag scheme depends on member ORDER (`unVarStart`/`unVarCount`
slice `uVariants`; `markValueUnionAtoms` mints value boxes in order). The recorder stores
one index per `splitUnionAtoms` atom **in atom order**, and every consumer indexes the
member slice in lock-step with the atom array (guarded by a `length` equality check), so no
structural iteration can reorder anything.

**Batch 1 — six consumers migrated**, each answering an "is there an arm of shape X"
question structurally: `unionMapArmName` / `unionHasMapArm` (`TyMap`),
`unionHasClosureArrayArm` (`TyArray` over `TyFunc`), `unionHasClosureArm` +
`unionClosureArmName` (`TyFunc`), `unionHasMapArrayArm` (`TyArray` over `TyMap`),
`calleeIsUnionElemFieldClosure` (`TyArray` whose element structure REACHES a `TyFunc` — the
arena dual of the deliberately-conservative `strContains(elem, "=>")` arm test). Two of the
name path's guards fall out for free: `nameIsMapMemberUnion`'s exclusion (a map-member union
is a `TyUnion`, never a `TyMap`, however it renders) and `nameIsClosureArray`'s
nullable-element exclusion (a `TyNullable` element is not a `TyFunc`).

Method: an **additive probe** on all six, comparing the name path's first-match member INDEX
with the arena path's, **plus a `-misalign` and a `-uncov` marker on every path** so an
uncovered row cannot masquerade as agreement. **Sabotage-verified per site** — inverting a
probe's comparison must make it fire. Three sites (`MapArm`, `CloArm`, `CloArmNm`) fire on
the corpus; `CloArr` (6) and `MapArrArm` (4) needed a per-site inversion because the marker
aborts the emit and a hotter probe fired first; `calleeIsUnionElemFieldClosure` fired on
**nothing in the corpus** — a classifier with no test coverage at all, now covered by
`tests/cases/unions/union-array-arm-elem-closure-field-map-call.vl`.

**Batch 2 — the `unionArmPath*` family's five callers migrated.** The deferred question
was whether the field codes the walk consults (5 ref-list, 14 closure, 15 nested-struct,
16 union-box, 19 map, 22 nullable-closure) encode *structure* or *lowerability* — the
latter being the phase-3-arm-4 (#935) case no structural re-keying can replace. **Measured:
structure, for these five questions.** The codes as a whole ARE lowering decisions (code 5
vs 4/6/25/26/27 is which WasmGC wrapper the list rides), but every leaf test the walk
performs factors through the element/field *type*, so the answers come straight off the
arena spine and **no arena→field-code bridge is needed**:

| the walk's test | the arena's answer |
|---|---|
| `code != 15` mid hop | the field is a `TyObj` (or a `TyNullable` over one) — anything else has no field to follow |
| `code == 19` leaf | the field is a `TyMap` (a nullable map is code 29, so the leaf is deliberately NOT peeled) |
| `code == 5 && nameIsMap(elem)` | a `TyArray` over a `TyMap` |
| `code == 5 && annArrowAt(peelGroupParens(elem)) >= 0` | a `TyArray` over a `TyFunc` (a nullable-closure element is a `TyNullable`, excluded on both sides) |
| `code == 14 \|\| code == 22` | a `TyFunc`, bare or under one `TyNullable` |
| `code == 16 && unionHasClosureArm(elem)` | a `TyUnion` with a `TyFunc` member |

One shared walk (`tyArmPathLeaf`) plus five leaf predicates replaces the per-caller
`structIndexByName` / `variantIndexOf` re-resolution; `unionStructArmMapListElemIndex`'s
indexed-root hop drops `nameIsRefArray(arm)` + `refArrElemName(arm)` for `tyArmElem` (a
`TyArray` arm's element). Migrated callers: `unionStructArmMapFieldMember`,
`unionStructArmMapListElemIndex`, `identRebindUnionArmClosureField`,
`calleeIsUnionArmClosureMember`, `calleeIsUnionArmCloArrayIndex`. The `unionArmPath*`
functions stay as the uncovered-row fallback.

Method: an additive probe on all five, comparing the name answer with the arena answer per
atom, with `-uncov`/`-misalign` markers so an uncovered row cannot masquerade as agreement.
**0 disagreements** over the corpus + **50,400** fuzz programs; corpus **byte-identical**.
**Sabotage-verified per site** — MapArm 13, MapList 3, Clo 3, HasClo 1 corpus programs.
`calleeIsUnionArmCloArrayIndex` fired on **nothing** in the corpus even under a per-site
inversion: its own dedicated case (`variant-closure-array-field.vl`) no longer reaches it,
because `exprIsClosure` resolves `t0.f[0]` first when the union local comes from a call or a
literal. The FUZZER reached it (6 of 50,400, `--declared` and plain), and that shape is now
pinned as `tests/cases/unions/union-box-field-arm-closure-array-index-call.vl` — the union
must arrive as a **union-BOX FIELD read** (`const t0 = v.f`) for the conservative classifier
to be consulted at all.

**Batch 3 — the `mark*` REGISTRATION functions and the `*ArmSlot` resolvers, six of nine
migrated, two REFUTED, one measured DEAD.** This is the batch that touches the box-tag
**ABI**: `markValueUnionAtoms` mints the per-rep value boxes in ATOM order, so it consumes
the (atom-order-aligned) `unMemTys` slice in lock-step behind the length guard and the loop's
shape is untouched. Migrated:

| site | was | now |
|---|---|---|
| `markValueUnionAtoms` | `valueAtomKind(atom)` + `nameIsLitUnionType(atom)` | `unMemAtomKind(m)` + `tyIsLitUnion(m)` |
| `markRefArrayArms` | `valueAtomKind(a) < 0 && nameIsArray(a)` | `unMemIsRefElemArray(m)` |
| `markMapUnionArms` | `nameIsMap(a)` | `unMemIsMap(m)` |
| `unionHasMapArmSlot` | `nameIsMap(a)` | `unMemIsMap(m)` |
| `unionListElemMapFieldMember` | `nameIsRefArray(a)` + elem-struct field code 19 | `tyArmPathIsMap(tyArmElem(m), [f])` |
| `unionRefArrayArmSlotForMapElem` | that gate + `nameIsMap(refArrElemName(a))` | `unMemIsMapArray(m)` |

Two new arena predicates carry it. `unMemAtomKind` is `valueAtomKind`'s structural dual in
the same code space and the same test ORDER (a `TyPrim` answers on its own `primName`; the
i32-backed leaf array is asked FIRST, ahead of the per-width `f64`/`i64`/`f32` lists and the
string-backed leaf, mirroring `valueAtomKind`'s litunion-array arm sitting ahead of them).
`unMemIsRefElemArray` is the D2 reading of "ref array": a `TyArray` whose element does **not**
ride a scalar-leaf list backing (`tyIsI32LeafElem` / `tyIsStrLeafElem`, now exported from
`emit_rep`, plus the three numeric widths). **Only the arm-SHAPE test moves.** Every slot
comparison stays where it is — `rlSlotByName` is already `repElemKey`-keyed (D2) and
`mvCanonRepOf` is already canonical, and a slot is a REP question, not a type question.

**REFUTED: `nameIsRefArray` is not a shape predicate.** `unionHasRefArrayArmSlot` and
`unionNestedArrayArmSlot` were migrated to `unMemIsRefElemArray`, swept clean over the corpus,
and then the **fuzz probe found 2 disagreements in 50,400 programs** (seed 7 d6 plain, seed 13
d6 `--declared`) — both the shape `(i32,i32,i32) => {f: i32}[] | f64`. `nameIsRefArray` is a
strict SUBSET of "a `TyArray` over a non-scalar leaf": it *also* requires the element to be
NAMEABLE by the reflist layer (`structIndexByName` / `shapeElemDeclaredStructIdx` /
`variantIndexOf` / the `unNames` scan), which is **intern state, not structure**. An
inline-shape element array reached only through a closure result is structurally a ref array
whose spelling never interned a struct row, so the name path says NO and `refArrElemName`
answers `""`. With the arena predicate the slot compare degenerates to
`rlSlotByName("") == -1`, which MATCHES a caller's `slot` of -1 and would box under a tag no
producer interned. Both witnesses are loud rejects today, so nothing broke — and both sites
are back on the name path. **The same predicate is exact at `markRefArrayArms`**, whose gate
is `nameIsArray` (spelling only, no intern state); that one stays migrated. This is the D1/D2
lesson wearing a third hat: check *which* question the site is asking, and note that "the
corpus swept clean" was not enough here — only the fuzz leg found it.

**`unionHasCollapsedStringMapArm` is deliberately NOT migrated — it is DEAD.** A sabotage
that fails the compile whenever the function is *entered at all* fires on **0** of the 1,234
corpus programs and **0** of 50,400 fuzz programs; its own dedicated fixture
(`map-closure-return-map-member-union.vl`) reaches `unionHasMapArmSlot` and matches there, so
the collapsed-arm fall-through behind it never runs. Six hand-written attempts at the shape
(`{[string]: K0}` into a `{[string]: string} | X` in binding / arg / return / element
position) also failed to reach it — they mis-narrow *before* the box site, a pre-existing
silent-mismatch family unrelated to this program. With no reachable shape there is nothing to
sabotage-verify against, so migrating it would ship unmeasured; it stays on the name path.
(Its `mapValNameOf(a) == "string"` verdict is not a candidate in any case: it asks about the
checker's RENDER of a litunion map value — the very information the arena keeps and the name
loses.)

Method: an additive probe on all nine sites (both answers computed, the NAME answer kept, a
sticky `emitFail` marker on disagreement) — **0 disagreements** over the corpus (1,234 files,
including `std/` and the compiler's own source) for every site, and **0 over 50,400 fuzz
programs for the six shipped sites** (the only 2 fuzz disagreements were the refuted
`nameIsRefArray` pair above). Sabotage-verified per site, gated on the arena leg actually
having run: `markValueUnionAtoms` 433 · `markRefArrayArms` 433 · `markMapUnionArms` 433 ·
`unionHasMapArmSlot` 25 · `unionHasRefArrayArmSlot` 19 · `unionNestedArrayArmSlot` 4 ·
`unionRefArrayArmSlotForMapElem` 1 · `unionListElemMapFieldMember` 2 ·
`unionHasCollapsedStringMapArm` **0** (the dead one above). Corpus **byte-identical** and
run-identical, 66-case battery 0 diffs — so the ABI/order invariant held.

**The gate channel was sabotage-verified too**, and it found a blind spot worth recording.
Swapping `unMemAtomKind`'s i64/f32 list kinds reddens it (3 byte-diffs + 1 build failure);
declining struct-element arrays in `unMemIsRefElemArray` reddens it hard (11 build failures,
via `markRefArrayArms`).
But **breaking `unionListElemMapFieldMember`'s arena leg outright produces ZERO corpus diffs**
— that classifier is a narrowing-blind frame-scratch *over*-reservation, and on the corpus
something else already reserves what it would. Its migration therefore rests on the probe's
answer-equality (2 corpus programs + fuzz), not on the output gate: the D-RET lesson (a green
A/B is not evidence for what the channel cannot express) applies to a *consumer* here, not
just to a generator.

**Still string-classified (the rest of the layer, honest scope).**
`unionRefArrayArmSlotForElemAtom` (atom-EQUALITY against a rendered element set),
`unionClosureArrElemUnion` (returns an element NAME the name-keyed reflist layer consumes),
`unionHasRefArrayArmSlot` / `unionNestedArrayArmSlot` (refuted, above — they need a predicate
that fuses shape with reflist intern state, which is D5's territory, not a shape dual), and
`unionHasCollapsedStringMapArm` (dead, above). `emitUnionCoerce`'s atom ladder moved in batch
4, below; its ALIAS EXPANSION (`unionMemberSetOf` at the head of the function) deliberately
did not — it hands a member-set STRING to the arms further down that still classify text, and
retiring it is the same job as retiring the name column itself (D5).

**Correct as-is, deliberately untouched:** `unionMemberCount(unionMemberSetOf(…)) > 1` (a
count), `structUnionNullCmpName` (`unionHasAtom(set, "null")` + a non-null count — `null` is
a keyword, not a rendered shape), `setNarrowFromCondElse` / `currentStructNarrowSetOf`
(narrow-SET algebra over the narrowing table, whose keys are member-set strings by design).

**Batch 4 — the union-BOX ABI (`emitUnionCoerce`'s atom ladder and the tag selectors
around it) — SHIPPED.** The highest-risk consumer batch: these predicates do not ask "is
there an arm of shape X", they decide **which tag a value is boxed under**, so a wrong
answer is a silent wrong answer at the matching `is` (or a cast trap), not a loud reject.

**Every path enumerated first**, because that is what the two earlier parks in this program
were caused by not doing. The layer is `unionHasAtom(set, <atom>)` — `splitUnionAtoms` the
member set, compare each atom to a FIXED keyword — reached from **16 decision sites** (28
calls), fifteen in `wasmEmit.vl` and one in `emit_classify`:

| tag | site | the decision |
|---|---|---|
| `UCI` | `emitUnionCoerce` | a bare int boxes `i64` when the union has no `i32` arm but an `i64` one |
| `EQA` | `unionEqAtomOf` | the same i32/i64 choice for the CONCRETE side of a union `==` |
| `UCF` | `emitUnionCoerce` | a float literal boxes `f32` when the only float arm is `f32` |
| `UCL` | `emitUnionCoerce` | an int-element list adopts the union's `i64[]`/`f64[]`/`f32[]` arm (+ `pendingListKind`) |
| `UCLF` | `emitUnionCoerce` | the list twin of `UCF` |
| `ULAE` | `emitUnionListLitViaRefArm` | the union's OWN value-atom list arm wins over the ref-arm route |
| `ULA0` | `emitUnionListLitViaRefArm` | an empty `[]` — route only when NO value-atom list arm could claim it |
| `EQH` | `emitUnionConcreteEq` | the other operand's rep has an arm (else statically unequal) |
| `EQS` | `emitUnionUnionEq` | both sides carry `string` (the `!aUsed` loud reject) |
| `LII` / `LIH` | `emitUnionLitIs` | the literal's rep atom, and whether an arm carries it |
| `SFN` | `emitOmittedFieldNull` | a code-16 field omits to `null` only when `null` is a member |
| `MVN` | `emitMapGetOr` | a boxed map value carrying `null` takes the null-TAG `??` path |
| `CUN`/`KUN`/`MUN` | `emitCoalesce` | the ident / call / union-field `??` null-tag paths |

`unMemHasAtom(name, atom)` is the structural dual, tri-state (1 / 0 / **-1 uncovered**), and
`unionHasAtomTy` is the ladder-faithful wrapper: the arena decides where the row is covered,
the member-NAME scan is the untouched fall-through.

**`EQA` is in the batch because a read/write PAIR must not straddle two legs.**
`unionEqAtomOf` is the concrete side's atom classifier — the read-side mirror of
`emitUnionCoerce`'s `UCI` arm, running the identical `!has("i32") && has("i64")` test — and
its answer is handed straight to `EQH`. Migrating the write side (`UCI`) and leaving the read
side on the name path would mean that on any input where the two legs ever disagreed, a value
would be BOXED under one tag and COMPARED under another: a silent wrong `==`. Nothing in the
corpus or the fuzz corpus makes them disagree, so this is a latent asymmetry rather than a
live bug — but introducing one deliberately is exactly the class of defect this program
exists to remove, so both halves move together.

**Which axis each site is on, decided before the swap.**
- **D2 (type vs REP) — all 16, and the answer is "keep it a TYPE test".** The tempting reuse
  is `unMemAtomKind` (already in the tree, batch 3). It is **wrong here**: it folds `i32[]`,
  `boolean[]` and a litunion `K[]` onto one kind (they share the `lTypeIdx` i32-list
  backing), and these callers turn the atom into `scalarTagOf(atom)`. A fold would hand back
  a tag no producer interned for the value. So `unMemHasAtom` is deliberately EXACT: a
  `TyPrim` with the atom's own `primName`, and for `X[]` a `TyArray` over exactly that
  `TyPrim`. A `(i32 | null)[]` element (`TyNullable`) and a litunion element (`TyUnion`)
  answer NO on both paths, as they must. This is the D2 lesson run in the opposite
  direction from #1094's: there the existing keys were too COARSE, here the tempting one is.
- **D1 (timing).** `unMemTys` records an INDEX at registration and every read re-derives from
  `T.tys[m]` at query time, so an in-place arena mutation (`holeMemberTy`) moves both legs
  together — the property D1's refutation showed a frozen key does not have.
- **D3′ (structure vs intern state) — audited, and the sentinel is clean.** The failure mode
  in #1093's refutation was a degenerate `-1` matching a caller's `-1`. Here the arena leg's
  miss value is a tri-state `-1` consumed only by `unionHasAtomTy`, which turns it into "use
  the name path"; no caller ever sees it. The predicate carries **no** intern state (unlike
  `nameIsRefArray`): it reads the arena and nothing else.

**Method + measurements.** Additive probe at all 16 sites at once (both answers computed, the
NAME answer KEPT, an **accumulating** tag set reported once at the end of `emitProgram`):
**0 disagreements** over the 1,265-file corpus (`tests/cases` + `std/` + the compiler's own
source) and **0** over **25,200** fuzz programs (seeds 1–14 × depths 4–6 × {plain,
`--declared`} × 300). Coverage came from the **inverted** build, never from the probe's own
report channel (method note 7). Corpus **byte-identical** AND run-identical (status +
stdout); 66-case battery 0 diffs; fuzz A/B identical (2,248 shape lines both sides);
self-compile wall clock 1,309 ms → 1,320 ms (min of 7 interleaved rounds).

**Sabotage-verified per site**, one all-sites inversion, gated on the arena leg having
actually answered so "fired" means the MIGRATED leg ran — corpus / fuzz programs:
`UCI` 137/1229 · `UCF` 58/1443 · `MVN` 23/436 · `ULAE` 17/385 · `UCL` 12/210 · `CUN` 12/0 ·
`UCLF` 4/83 · `EQS` 4/0 · `LII` 3/0 · `LIH` 3/0 · `ULA0` 2/0 · `MUN` 2/0 · `KUN` 2/0 ·
`EQH` 2/0 · `EQA` 2/0 · `SFN` 1/0. **No site had zero coverage**, so none was left unmigrated
for want of evidence — the fuzzer reaches only the six `emitUnionCoerce`/map shapes, and the
corpus carries the other ten.

**Gate-channel sabotage, per site.** An arena leg whose verdict is INVERTED exactly where it
answers (every other migrated site left correct) reddens the corpus A/B for **15 of the 16**:
`UCI` 133 byte + 116 run-status + 14 stdout · `UCF` 58 + 56 + 1 · `MVN` 11 byte + 12 build +
15 run · `CUN` 12 build + 12 run · `ULAE` 8 + 2 build + 8 run + 2 stdout · `UCL` 3 + 3 build +
3 run + 3 stdout · `UCLF` 1 + 3 build + 3 run + 1 stdout · `LII` 3 + 2 stdout + 1 run ·
`LIH` 3 + 2 stdout + 1 run · `EQH` 2 + 2 stdout · `EQA` 2 + 2 stdout · `KUN`/`MUN` 2 build +
2 run each · `ULA0` 1 + 1 run · `SFN` 1 build + 1 run. All 15 `wasmEmit` sites inverted at
once: **153 BYTEDIFF + 33 build-status**, **166 run-status + 14 stdout**.
**`EQS` produces ZERO corpus diffs when deliberately broken** — its condition is
`… && … && !aUsed`, and on the whole corpus `aUsed` is already true wherever it is reached,
so the union tests cannot change the outcome. Stated plainly: **the probe (4 corpus firings,
0 disagreements) is that site's only gate.** The risk it carries is bounded — a wrong answer
there can only add or drop a *loud reject* (`union string == but array type not collected`),
never mis-tag a box.

**Sidecar lifetime (method note 7).** `unMemTyStart`/`unMemTyCount`/`unMemTys` are now emptied
at the **top of `emitProgram`**, not only in `collectU`, for the reason D-MAPVAL paid four
trapping suite cases to learn: the rows are `T.tys` indices and a fresh program re-mints the
arena. Gated with a **shared-instance** run (`vl run --batch`, 307 union/struct/map/object/
array programs in ONE compiler instance): 307/307 outputs, 0 errors, 0 traps, 0 diffs vs
master. Measured honestly: removing the new reset leaves the 1,949-case suite and that batch
**green**, so on today's surface `collectU` does run first and the reset is a *precaution* —
but the sidecar's correctness should not rest on collect-pass ordering.

**Still on the name path after batch 4 (12 raw `unionHasAtom` calls).** `emitUnionUnionEq`'s
cross-union arm scan (`unionHasAtom(rname, lAtoms[ai])` — atom EQUALITY between two rendered
member sets, whose result is then fed BACK as `scalarTagOf(arms[k])`; its dual needs a
type-equality join, not an atom test), the eleven narrowing/classification readers in
`emit_classify` (`nulRefMapValInnerOf`, `mvUnionIsScalarNull`, `retNullableUnion`, … — the
narrowing layer, not the box ABI), and `emit_collect`'s inferred-return null test.
`exprIsUnionStrEq`'s two `"string"` tests stay too, deliberately: that is the string-scratch
FRAME reservation, and it pairs with the cross-union arm scan above — both halves of *that*
pair are on the name path, which is the same "do not straddle two legs" argument `EQA` is in
the batch for, applied in the other direction.

### D-UNION-SET — the member SET stops being a string (the set ADT) — SHIPPED

Batches 1–4 moved what the consumers ASK of each member onto the arena. They left the
**set itself** a string: `unMemberSet[u]` is a pipe-joined member list, and every
operation on it — membership (`unionHasAtom`, substring search), subtraction
(`removeAtomFrom`, string surgery, ~2.2% of a self-compile), cardinality
(`unionMemberCount`/`nonNullMemberCountOf`, a re-count), iteration (`splitUnionAtoms`,
a re-split) — serialized to that string and parsed it back. A union does not need to be
a string: `Cat|Dog` can be a data structure.

**The representation: a member REFERENCE list, plus sets as (row, mask).**
`recordUnMemTys` already split each row's set once at registration to record the arena
member types; it now records, in the same pass and the same atom order, three more
columns parallel to `unMemTys` — `unMemAtoms` (the member's VERBATIM spelling),
`unMemAtomIds` (that spelling interned after `peelGroupParens` — the identity two member
references are compared by) and `unMemKinds` (0 the `null` keyword · 1 NOMINAL, a
declared name `cUserTypes` resolved · 2 a scalar `TyPrim` · 3 a composite · -1
unresolved). **That is the only place a member set is ever split.**

A SET is then a subset of one row: `msSetRow[s]` plus a bitmask of 32-bit words (`msSetWords` from `msSetWordAt[s]`, any width) over the
row's members **in the row's recorded order**. So membership is a kind test or a bit
test, subtraction clears bit `i`, cardinality is a bit count, and iteration walks
the row's members. Sets are interned per row (`msRowChain`/`msSetNext`), and each is
RENDERED once (`msSetText`) by joining the surviving members' verbatim spellings — which
is byte-identical to the string surgery's output, because those spellings ARE the
substrings the joined set was built from. (Rendering the recorded arena types instead
would not be: the arena's render of a declared `S` is the structural `{v: i32}` — the
D5-final lesson about using the right renderer, in the one place where getting it wrong
would silently re-key a narrowing table.)

**The ABI is safe by construction, not by care.** The box-tag scheme depends on member
ORDER; the mask is defined *over* the recorded order and no operation re-derives it, so
no structural iteration can reorder anything. `msSetOfText` — the bridge for a consumer
still holding a string — matches ONLY a row whose recorded member set IS that exact
string, so the members it hands back are provably the atoms `splitUnionAtoms` would
produce, in the same order. An ALIAS name (`N`, not `A|B`) is declined deliberately: the
legacy operations treat it as a one-atom set and expanding it would change answers.

**33 consumers migrated in `emit_classify`, in three families**, each ladder-faithful
(the structural leg answers, the string path is the untouched fall-through):
subtraction `removeAtomFromSet` (9 — the `is`/`!= null` complement narrowing, both the
`setNarrowFromCond` and `setNarrowFromCondElse` halves, the assignment narrowing, the
`??` atom classifier), `null`-membership `unionSetHasNull` (8), non-null cardinality
`unionSetNonNullCount` (1), and ITERATION `msMemberAtomsOf` (15 — every
`unionMemberSetOf`-derived `splitUnionAtoms`, including one hidden behind a **rebound
local** (`let un = …; un = ums`) that an expression-shaped grep misses, method note 9).

**Two sites measured 0-coverage and were NOT migrated** (method note 6):
`mvUnionIsScalarNull`'s subtraction tail (the fall-through of the `mvValUnionScalarNullAt`
arena chokepoint AND of a 2-member gate) and `pushPostGuardNarrow`'s RHS null test —
0 firings on 1,269 corpus files and 0 on 25,200 fuzz programs. Both keep the string path.

**Method + measurements.** Additive probe at all 35 candidate sites at once (both answers
computed, the OLD one kept, an accumulating tag set reported once at the end of
`emitProgram`): **0 disagreements** over the 1,269-file corpus and **0** over **25,200**
fuzz programs. Coverage came from a SEPARATE inverted build (method note 7) — per site,
corpus/fuzz programs where the structural leg answered: `R7` 213/2544 · `R5` 82/1873 ·
`I2` 61/673 · `R3` 39/1200 · `I4` 31/112 · `I10` 30/542 · `I9` 26/701 · `H3` 25/886 ·
`H1` 24/883 · `H4` 23/236 · `I8` 20/286 · `R2` 17/100 · `H5` 15/170 · `N1` 15/170 ·
`H9` 14/0 · `R4` 13/170 · `H8` 10/0 · `I14` 10/36 · `H6` 8/0 · `I1` 7/86 · `R6` 6/20 ·
`I6` 6/20 · `I5` 5/4 · `I15` 4/35 · `H2` 4/26 · `R10` 3/0 · `I12` 3/30 · `R9` 2/0 ·
`I3` 2/0 · `R8` 1/0 · `I7` 1/0 · `I11` 1/0 · `I13` 1/6. Corpus **byte-identical AND
run-identical**; 66-case battery 0 diffs; fuzz A/B identical (2,248 shape lines both
sides); shared-instance `vl run --batch` 605 programs in ONE instance, 649 outputs,
0 traps, 0 diffs. Self-compile wall clock 1,345 ms → 1,344 ms (min of 9 interleaved
rounds) — this slice buys the REPRESENTATION, not yet the time: the memoized
`removeAtomFrom` is still the fall-through and the text→set bridge costs the map probe
its memo used to. The time comes when the narrowing table holds set IDS instead of
strings, which is the next slice and is what the ADT exists to enable.

**Gate-channel sabotage, per site** (the structural leg's ANSWER perturbed exactly where
it answers, A/B'd against the migrated compiler over that site's own reaching set):
all-sites inversion reddens the corpus **103 BYTEDIFF + 23 build-status + 88 run-status +
19 stdout**. Per site (byte/build/run): `R3` 37/2/39 · `I9` 26/0/26 · `R5` 14/0/13 ·
`H9` 13/1/3 · `H8` 10/0/1 · `R7` 10/17/27 · `I14` 5/2/6 (+1 stdout) · `R4` 0/9/9 ·
`R6` 1/2/3 · `H5` 1/1/2 · `H6` 1/0/1 · `R8`/`R9`/`R10` 1/0/1 each · `H1` 0/1/1 ·
`H3` 0/1/1. **Seventeen sites produce ZERO output diffs when deliberately broken** —
`R2`, `H2`, `H4`, `N1` and every `I` site except `I9`/`I14`. That is not a gap in the
migration, it is the batch-3 finding again (method note 4): those consumers are
narrowing-blind PRE-PASS classifiers whose answers are conservative frame-scratch
over-reservations — `unionMapArmName`'s reversed-and-truncated member list still produced
byte-identical output on all 62 files that reach it, because something else already
reserves what it would. For those sites the carrying evidence is the probe's
answer-equality, and the probe is exhaustive there: the `I` family compares the WHOLE
atom array element-wise against the very `splitUnionAtoms` it replaces.

**Sidecar lifetime, measured rather than asserted.** The member columns and the set pool
are emptied at the top of `emitProgram`, the pool is generation-stamped (a set id that
outlives its program reads as uncovered), and `recordUnMemTys` self-heals if it observes
`unMemTys` reset behind it (`collectU`). Honest finding: **none of the three is
load-bearing on today's surface.** Removing the `emitProgram` reset, or the self-heal, or
both, leaves the 605-program shared-instance batch byte- and output-identical — and a
control marker shows why the leg cannot see it: with both mechanisms removed, a marker on
"the columns are out of sync at a query" fires on **0** of the 249 batch programs that
reach the query, while an unconditional control marker at the same spot fires on 249. So
`vl run --batch` does not in fact retain these module-level columns across programs. The
mechanisms stay because a sidecar's correctness should not rest on pass ordering (method
note 7) — but the shared-instance leg is weaker evidence for that class than it looks.

**The two "irreducible" name fallbacks, revisited.** Both exist because "the composite
nominal string lives nowhere in the arena".

- **`registerInferRetNominalUnion` (#1057) — the parse RETIRES, measured.** Its decision
  is `splitUnionAtoms(nm).length >= 2` over a name the compiler had just BUILT
  (`structUnionRetName` joins `nominalNameOfObj` over `t.uMembers`; the niche arms join a
  fixed two). The member count is therefore a property of the arena type the name was
  joined from, and `retMemCountOf` (the union/nullable spine's leaf count) now records it
  alongside the name as `inferRetMemCount` / `inferRetMemCountAt` — **this slice lands
  that producer** (foundation-style: byte-identical, no consumer). The consumer half was
  built and measured too: with `registerInferRetNominalUnion` deciding on the recorded
  count and the split kept only as the unrecorded-row fall-through, the corpus is
  **byte- and run-identical over 1,269 files**, a probe comparing the two verdicts finds
  **0 disagreements**, and an inverted build shows the decision is reached with a recorded
  count on **389** corpus programs. It is a two-line diff in `emit_collect.vl`, held as a
  hand-off because that file is being edited concurrently. What does NOT retire is the
  registration itself: the row is keyed by the composite NAME, which is nominal identity
  and legitimately a string.
- **`registerCollapsedUnionName` (#1055) — NOT reachable from this structure, and here is
  precisely why.** Its subject is a spelling that is *not a registered union row* — the
  fallback is what registers it — so a pool built over registered rows declines it by
  construction. The information it needs is how many members the SOURCE spelled *before*
  `resolveAnnot`'s `sameVariantTy` deduped them away, which exists only inside the
  checker's annotation resolution. The #1057 recipe transfers exactly (record the count
  where the members are still in hand, do not re-split the name), but the recording site
  is `resolveAnnot`'s union arm and the sidecar is per-ANNOTATION-NODE, not per-union-row:
  a different piece of work, not this one wearing a hat.

**Still string-shaped after this slice** (honest scope): `removeAtomFrom` /
`unionHasAtom` / `nonNullMemberCountOf` / `splitUnionAtoms` themselves (`emit_base` /
`typecheck` — the fall-through implementations, plus the `unionMemberCount` name-COUNT
callers), the 4 `removeAtomFrom` + 1 `unionHasAtom` sites in `wasmEmit.vl` and the 1 in
`emit_collect.vl` (both files concurrently edited — the migration is one call rename each,
`removeAtomFromSet` / `unionSetHasNull` are exported and ready), the `splitUnionAtoms`
sites whose argument is a bare type NAME rather than a member set, and the narrowing TABLE
itself, which still stores rendered set strings. (The narrowing table is done in D-NARROW
below — and it did NOT turn this into a time win: the parses it removes are ~3% of a
self-compile, so a 12-23% cut of them is around 0.5%, under the measurement floor.)

### D-RET — the inferred-return value-union VERDICT (`valueUnionRetName`) — SHIPPED

`valueUnionRetName` built the emitter-format union name (`collectRetAtoms` renders every
leaf with `tyToStr`, joined on `|`) and then asked `isValueUnionName` to **re-parse the
string it had just built** — construct-a-name-then-classify-the-text, on every inferred
return in the program. It was also the compiler's single largest string cost: 8.4% self
plus 8.2% of all samples inside its `__str_concat__` calls (18.1% inclusive) on a
self-compile profile.

`tyIsValueUnion(er)` is the structural dual: `collectRetAtomKinds` walks the same
union/nullable spine `collectRetAtoms` walks and pushes each leaf's ATOM KIND
(`retAtomKindOf` — `valueAtomKind` over a primitive's own `primName`, or the list-atom
kind of a prim-element array; `6` for the nullable slot), and `valueUnionFromAtomKinds` is
`isValueUnionName`'s verdict over that kind sequence. The verdict now comes first and the
name is built only when the answer is yes — as the emitter's name-keyed tables' key, which
is the only thing it was ever for. The returned string is unchanged.

Why the join is transparent (the piece that makes the mirror exact): behind
`retAtomsCheap`, every admitted leaf renders to a single top-level atom — no `|`, no `=>`,
balanced groupers — so the built name's `splitUnionAtoms` atoms are exactly the walk's
leaves, in order. A composite leaf (which could render a `|`) is declined before either
path runs. The two arms that must consult a name are the ones where the *name* is the
identity: a primitive's `primName`, and `nameIsLitUnionType` for a prim-spelled list
element (`valueAtomKind` tries its litunion-array arm ahead of `f64[]`/`string[]`/`i64[]`/
`f32[]`, so the dual must ask the same question in the same order).

Method: additive probe (compute both, keep using the old answer, `tErr` on disagreement in
either direction) — **0 disagreements** over the 1,299-file corpus + battery and 25,200
fuzz programs. Sabotage-verified by inverting the predicate: it fires on 1,208 of 1,299
corpus files, with both directions witnessed (`old=yes new=no` on `i32|string` / `i32|null`,
`old=no new=yes` on a plain `i32` return). Corpus + battery A/B: **byte-identical** wasm,
identical run status/stdout; fuzz A/B shapes identical. Measured after: `valueUnionRetName`
0.0% self, 0.01% inclusive; total `__str_concat__` self 11.9% → 5.2%; profile samples
−15.8%.

The sibling `litUnionArrayValueUnionRetName` gets a structural **pre-decline** only
(`tyUnionHasLitUnionArrayMember` — no litunion-array member, no name to build). Its atoms
come from `tyToEmitName`, whose alias-preserving grammar flattens nested unions into a
member name, so the atom-level dual of THAT renderer is a separate piece of design (the D2
lesson: a different renderer asks a different question); its rendered `hasLitArr` stays the
verdict.

### D-CLASSIFY — the name-CLASSIFIER layer (batch 1 SHIPPED)

The diffuse leg: ~9% of a self-compile's self-time sits in functions that PARSE a rendered
type name character by character (`splitUnionAtoms`, `nameIsRefArray`, `refArrElemName`,
`nameIsI32Array`, `nameIsMap`, `annArrowAt`, …). No single hotspot — the cost is the
*drivers* that call them, and the hottest family is the `letIs*` BINDING classifiers, which
re-parse a `let`'s annotation rendering on every ladder rung, per binding, per query.

**The seam already existed.** `vtKindOfType` (the value/composite-position ladder) has
consulted `repOfNode` FIRST since the repOf strangler landed: where the checker's arena
covers an annotation's shape, the descriptor decides the rep and the name ladder is skipped.
That leg is now `annRepKindOf(tyNodeIx) : VKind | null` — `null` = "the arena does not decide
this shape; keep your name ladder" — and the binding classifiers consult the SAME one, so
"what rep does this annotation have" has a single structural answer.

**Batch 1 — seven binding classifiers migrated**: `letIsArray` (`"list"`), `letIsRefArray`
(`"reflist"`), `letIsStringArray` (`"strlist"` / `"reflist"`-rejects), `letIsF32Array`,
`letIsI64Array`, `letIsF64Array`, `letIsMap` (`"map"`). Each keeps its ladder SHAPE exactly:
the arena replaces the name PREDICATES in place (accepts and authoritative rejects alike) and
the fall-through to the initializer path is untouched, so a covered annotation never changes
which arm answers — only how that arm computes. Three name tests fall out for free:
`nameIsStringArray`'s `(string|null)[]` fold and `nameIsI32Array`'s `boolean[]`/litunion
folds are the arena's list arms, and `nameIsMap`'s `nameIsMapMemberUnion` exclusion is just
"a map-member union is a `TyUnion`, not a `TyMap`". `isUName` stays a name lookup — a
declared union NAME is nominal identity, not a structural re-derivation.

Method (the D1/D2 discipline): an **additive probe** computing both answers at all seven
sites with a sticky `emitFail` marker on disagreement — **0** over the corpus (1,234 cases),
**0** over **50,400** fuzz programs (seeds 1–14 × depths 4–6 × {plain, `--declared`} × 300),
0 on the compiler's own source. **Sabotage-verified per site**, gated on the annotation
actually being arena-covered so "the site fired" means the MIGRATED leg ran: 247–572 corpus
programs per site (`letIsArray` 247 · `letIsRefArray` 477 · `letIsStringArray` 478 ·
`letIsF32Array` 468 · `letIsI64Array` 467 · `letIsF64Array` 474 · `letIsMap` 572) — unlike
D-UNION's batches, no site had a coverage gap to pin. Corpus **byte-identical** and
run-identical; fuzz A/B identical findings.

**Measured** (8 guest profiles per side, self-compile): classifier self-time **7.4% → 4.6%**;
the `letIs*` drivers **2.12% → 0.04%** combined. Wall-clock self-compile on identical source,
9 interleaved runs: min **1.276s → 1.234s**.

**What remains in this layer.** The residual classifier time is now driven by
`parenUnionArrElemName` (1.3%) and `valueAtomKind` (0.8%) — the union-element-list and
union-atom families, i.e. the D-UNION arc, not the binding ladder. The composite name tests
(`nameIsI32ListArray` / `nameIsMapArray` / `nameIsLitUnionArray`) are now called almost
exclusively from those, and `tyAnnRefListKind` / `tyAnnRefListSlot` / `paramRefArray` (~0.2%
each) are the next annotation-keyed sites — the same `annRepKindOf` seam applies to them.
The other `letIs*` members (`letIsStruct`, `letIsUnion`, `letIsNulRefArray`, …) do not appear
in the driver profile at all (< 0.05%) and were left alone.

### D4 — residual structural decisions made by rendering

The ~10 sites that decide structure by comparing rendered text
(`tyToStr(t.nInner) == "string"`, `tyToEmitName(x) != ""` used as a representability probe).
Replace with arena predicates. `tyEq` (typecheck.vl) is the model — it already decides
render-equality *structurally, without building the strings*.

### D5 (enabler) — the struct/variant FIELD-ELEMENT layer — SHIPPED

`sFieldElemName` (a field's element/target type NAME) was the **input to every slot
resolver** the field layer consults — `rlSlotByName`, `structIndexByName`,
`mvSlotOfValNameFind`, `emitUnionCoerce`. The name column cannot retire while it is the
only way to ask *"which slot does this field's element type use?"*, so this slice builds
the arena answer and moves the ref-list and nested-struct consumers onto it.

**Sidecars (byte-identical, no consumer).** `sFieldElemTyIx[]` ∥ `sFieldElemName` and
`uFieldElemTyIx[]` ∥ `uFieldElemName` — the arena type each recorded element/target name
denotes, resolved ONCE at intern time (`recordSFieldElemTyIx` / `recordUFieldElemTyIx` →
`fieldElemTyIxOfName`: nominal `cUserTypes` first, then `resolveAnnot`). Recorded at all
**14** `push` sites (12 in `internInlineShape`/`internShapeAs`/`collectGenAliasShapes`,
2 in `collectS`/`collectAnonShapes`; 2 more for the variant table). Pad-on-push like
`recordSTyIx`, so a missed site self-heals to -1 and every consumer falls through to the
name path. A synthetic `#anonN` element name resolves through neither path and records
-1 — the honest "uncovered", and (see the coverage gap below) the reason two consumers
had no coverage at all.

**Arena-input resolvers.**
- `rlSlotOfTy(ty)` — the ref-list layer is ALREADY keyed on `repElemKey` (D2), so this
  is a lookup, not new design: it answers `rlSlotByName`'s first two rungs (the
  exact-stored-name fast path, and the `repElemKeyOfName` rescan that resolves the name
  back to a type to compute exactly this key) straight from the type. The THIRD rung —
  the struct-twin NAME fallback — has no arena input and is deliberately not reproduced;
  the caller keeps its name path for the -1 answer. That is D1 leg C's **ladder-faithful**
  shape: the arena replaces the predicate in place, the fall-through is untouched.
- `structIndexOfTy(ty)` — `structIndexByName`'s twin, scanning the D0 `sTyIx` sidecar
  with the same first-match-wins order. Chokepointed as `sFieldTgtStructIdx(si, fi)` /
  `uFieldTgtStructIdx(vi, fi)` (arena leg, then the recorded name).

**Migrated — 14 consumers.** Ref-list slot: `sFieldRefSlot`, `variantFieldRefSlot`
(**RL**, **VRL**). Code-15 nested-struct target: the field default's `ref.null $S`
(**SI-DEF**), the literal seed (**SI-LIT**) and its variant twin (**VSI-LIT**), the
struct-eq recursion (**SI-EQ**), the type section (**SI-TYS**, **VSI-TYS**), the
closure-field scan (**SI-CLO**), the optional chain (**SI-OPT**), `structIndexOfExpr`'s
member arm (**SI-MEM**) and its narrowed-variant arm (**VSI-NAR**), and
`variantFieldLayoutEq`'s two twin probes (**VSI-TWA/TWB**).

**Deliberately NOT migrated, with reasons.**
- `structIndexOfExpr`'s **un-narrowed variant** arm — the arena twin exists and is used
  everywhere else, but this arm fired on **zero** corpus files and **zero** of 50,400
  fuzz programs under a per-site sabotage build. A declared variant *rejects*
  nested-struct fields and an inline-shape arm resolves through `structIndexOfExpr`'s
  struct leg first, so the arm looks unreachable on today's surface. Unverifiable ⇒
  unmigrated.
- The **map-value** consumers (`mvSlotOfValNameFind` ×4, `mvShapeOfValName` ×2) — the
  layer is PARKED (`mvValName` has several resolution paths and an earlier single-site
  probe under-covered); an arena entry point there is its own slice.
- `emitUnionCoerce`'s code-16 field name and `unionHasAtom(elem, "null")` — the union
  **boxing ABI**, the D-UNION residue.
- `ensureRefElem` / `rlInternName` — INTERN sites, which still need the emit-canonical
  stored *name* (`rlElemStoredName`, the D2 residual).
- `emit_mono`'s `sFieldElemNameAt` — it returns a type NAME as a mono key; nominal
  identity, correct as-is. Same for `sFieldUnionName` / `variantFieldElemName` readers.

**Method + measurements.** Additive probe at all 14 sites (compute both, KEEP the name
answer, marker on disagreement), gated on the arena leg actually answering so "fired"
means the MIGRATED leg ran: **0 disagreements** over the 1,236-file corpus + the 66-case
battery and **50,400** fuzz programs (seeds 1–14 × depths 4–6 × {plain, `--declared`} ×
300). Corpus **byte-identical** and run-identical (status + stdout); battery 0 diffs;
fuzz A/B findings identical (2,248 shape lines both sides).

**Sabotage-verified per site.** The marker ACCUMULATES a tag set and reports once at the
end of `emitProgram` rather than aborting at the first hit, so an all-sites inversion
reports every site reached instead of only the first — the limitation D-UNION's batches
worked around with one build per site. Per-site corpus counts: SI-TYS 79 · SI-LIT 69 ·
RL 63 · SI-MEM 62 · SI-CLO 19 · VSI-TYS 13 · VSI-NAR 12 · VRL 12 · VSI-LIT 8 · VSI-TWB 3
· VSI-TWA 3 · SI-OPT 2 · SI-EQ 1 · SI-DEF 1. Cross-checked against isolated single-tag
builds for the two rarest.

**Coverage gap found and pinned.** `SI-DEF` (the omitted-nullable-nested-struct-field
null) and `SI-EQ` (the struct-equality recursion) fired on **nothing** in the corpus.
The cause is not that the code is dead — it is that `objects/equality.vl` compares
`{pos: {x: 1}}` literals, whose nested rows are synthetic `#anonN` shapes the sidecar
records as -1, so the migrated leg was never consulted. It took an **annotated** nested
field. Pinned as `tests/cases/objects/declared-nested-struct-field-equality.vl` and
`declared-nested-struct-field-omitted.vl`; both now fire (1 file each).

**Gate-channel sabotage.** A deliberately-wrong compiler — both arena legs returning an
in-range but OFF-BY-ONE slot/row wherever they answer (and only there, so the break is
exactly as narrow as the migrated legs) — produced **53 BYTEDIFF + 29 build-status** and
**78 run-status + 1 stdout** diffs on the corpus, and the fuzz leg failed hard (the
generator no longer compiles). Both gate channels are live for this slice; the D-RET
"green A/B over a shape the generator cannot produce" trap does not apply here.

**Residual name readers (the honest D5 picture).** `sFieldElemName` is NOT retirable yet.
Its remaining non-diagnostic readers, by family: the **map-value** layer
(`mvSlotOfValNameFind` in `wasmEmit` ×4 and `emit_sections`; `mvShapeOfValName` ×2 and
`ensureRefElem` in `emit_collect`), the **union-box ABI** (`emitUnionCoerce` ×2,
`unionHasAtom(…, "null")`, `sFieldUnionName`), the **litunion classifiers**
(`sFieldIsLitUnion` / `sFieldIsLitUnionArray` — `nameIsLitUnionType` /
`nameIsLitUnionArray` over the recorded name), the **row-dedup comparators**
(`annShapeIndexOf`'s `en != bi`, `collectNestedFieldShapes`' scanner,
`shapeFieldTypeCompat`'s two `sFieldElemName` reads in `emit_rep`), the `unionArmPath*`
walkers' threaded `elem` local (5 sites), and `emit_mono`'s nominal mono key. Each is a
distinct question; none is answered by the field-element slot resolvers this slice moved.
(The litunion classifiers and `structFieldCodesEq`'s row resolution moved in D-LITUNION,
below; `annShapeIndexOf` and `shapeFieldTypeCompat` are measured-and-deferred there.)

### D-LITUNION — the litunion FIELD classifiers + the row-dedup comparators — SHIPPED

Two families that re-derived structure from a recorded field-element NAME, among the last
non-diagnostic readers of `sFieldElemName` / `uFieldElemName`.

**Migrated — 5 sites, all on the D2 (type vs REP) axis for the classifiers and the D5
chokepoint pattern for the comparator.** "Is this field ATOM-repped?" is a *rep* question,
and the D5 sidecars already record the arena type each recorded element name denotes, so
the answer is a structural test, not a re-classification of a rendering:

| tag | site | was | now |
|---|---|---|---|
| LU-S | `sFieldIsLitUnion` | `nameIsLitUnionType(sFieldElemNameAt(si,fi))` | `tyIsLitUnion(sFieldElemTyIxAt(si,fi))` |
| LU-SA | `sFieldIsLitUnionArray` | `nameIsLitUnionArray(…)` | `tyIsLitUnionArray(…)` |
| LU-V | `variantFieldIsLitUnion` (new chokepoint for `emitVariantStruct`'s code-0 arm + `exprIsLitAtom`'s narrowed-variant member read) | `nameIsLitUnionType(variantFieldElemName(vi,fj))` | `tyIsLitUnion(uFieldElemTyIxAt(vi,fj))` |
| LU-VA | `variantFieldIsLitUnionArray` (+ `emitVariantStruct`'s code-4 arm routed through it) | `nameIsLitUnionArray(…)` | `tyIsLitUnionArray(…)` |
| RD-ROW | `structFieldCodesEq`'s code-15 referenced-row resolution | `repStructRowByName(ea)` / `(eb)` | `repStructRowByTy(repFieldElemTyIx(…))`, name for the -1 |

One new arena predicate carries the array half: `tyIsLitUnionArray` — a `TyArray` whose
element `tyIsLitUnion`. It needs neither of the name predicate's two peels (a grouping paren
is not a type; exactly one array hop is taken), and the exclusions line up on both sides: a
2-D `K[][]` (element is itself a `TyArray`), a `(K | null)[]` and a `("a"|"b"|null)[]` (a
`TyNullable` element / member) all answer NO on both paths. Every site keeps the
**ladder-faithful** shape (D1 leg C): the arena replaces the predicate in place, the
fall-through to the recorded name is untouched, so an uncovered row (-1 — a plain field's ""
element, or an `#anonN` spelling) answers exactly as before.

**What deliberately does NOT move in `structFieldCodesEq`: the `ea != eb` trigger.** Equal
recorded names are a *sufficient* identity fast path. Swapping it for arena-index equality
would newly MERGE rows whose element spelling the struct table cannot name — struct/reflist
**intern state**, not structure — which is the D3′ refutation's exact shape. The probe
measured that swap too (tag `RD-EQ`, 7 corpus programs, 0 disagreements); it is left
unmigrated on the argument, not on the measurement.

**Deliberately NOT migrated, with reasons.**
- `annShapeIndexOf`'s `en != bi` element compare and its two #974 atom-vs-plain arms
  (`AS-EN` 18 / `AS-L0` 1 / `AS-L4` **0** corpus programs under sabotage): the query side is
  an annotation TEXT with **no recorded arena index**. The only arena input is `resolveAnnot`
  at query time, which MINTS arena types *inside the interning scan* — D1's timing axis at its
  worst, and it perturbs `tyMutEpoch` mid-intern. Probed with the non-minting nominal lookup
  only: 0 disagreements, but that leg covers 18 of the 144+ reached rows, and these arms are
  the #974 ABI split where a wrong answer is invalid wasm.
- `shapeFieldTypeCompat`'s `want == 0` / `want == 4` atom-identity arms (`SC0`/`SC4`) —
  **UNVERIFIABLE, 0 firings.** The `elemTy` plumbing was built and reverted. A reach-marker
  build shows the `want == 0` arm IS entered (29 corpus files) but its recorded `elem` is
  **""** on every single reach — 0 of 1,265 corpus files and 0 of 25,200 fuzz programs ever
  hand it a non-empty recorded element name, so the arena leg could never run; `want == 4` is
  not reached at all. Nothing to sabotage-verify against ⇒ left on the name path.
- `emit_collect`'s three `sFieldElemName[sfi]` reads (`mvShapeOfValName` ×2, `ensureRefElem`)
  — the map-value layer and an INTERN site needing the emit-canonical stored name (the D2
  residual). Out of scope, per D5.

**Method + measurements.** Additive probe at all 11 candidate sites at once, with the
**accumulating** marker (a tag set reported once at the end of `emitProgram`, not a sticky
first-hit abort): **0 disagreements** over the 1,265-file corpus (`tests/cases` + `std/` + the
compiler's own source) and **25,200** fuzz programs (seeds 1–14 × depths 4–6 × {plain,
`--declared`} × 300; shape output identical to master, 2,248 lines both sides). *A probe
lesson worth recording:* the first probe build also carried `?` "uncovered" coverage markers,
which — sharing the `emitFail` report channel — silently **aborted** 241 corpus builds and
5× the fuzz findings. A coverage marker that rides the failure channel is not additive; the
counts came from the inverted build instead.

**Sabotage-verified per site**, gated on the arena leg having actually answered, corpus
counts: `LU-S` 29 · `AS-EN` 18 · `RD-EQ` 7 · `LU-V` 4 · `LU-SA` 3 · `RD-ROW` 2 · `LU-VA` 1 ·
`AS-L0` 1 · `AS-L4` 0 · `SC0` 0 · `SC4` 0.

**Gate-channel sabotage.** A deliberately-wrong compiler — every migrated arena leg inverted
(and the row leg returning an in-range OFF-BY-ONE row), only where it answers — produced
**34 BYTEDIFF + 33 run-status** diffs on the corpus. `RD-ROW` was sabotaged **alone** as well,
because a row-resolution divergence could plausibly be invisible: it reddens on its own
(1 BYTEDIFF + 1 run-status, `structs/structural-twin-heap-dedup.vl`). Both gate channels are
live for every migrated site here; the D-RET blind-spot trap does not apply.

Corpus **byte-identical** and run-identical (1,265 files), 66-case battery 0 diffs, fuzz A/B
identical. The #974 atom-vs-plain row split (`types/atom-vs-plain-field-twin-rows.vl`) is
byte-identical under the migration — it lives in `annShapeIndexOf`, which this slice
deliberately left alone.

### D-MAPVAL — the map-VALUE slot layer (`mvValName`) — SHIPPED

The layer that had been parked TWICE: `mvValName` is the mv table's key, and a
single-site probe on `mvSlotOfValNameFind` once swept the corpus with 0 disagreements
and then FAILED sabotage verification — the load-bearing path was elsewhere. The
unblocking tool is D5's **accumulating marker** (a tag SET reported once at the end of
`emitProgram` instead of a sticky first-failure abort), which lets one all-sites
inversion report every site reached.

**Every resolution path in the layer, enumerated first.** Five `mvValName[i] == name`
scans, three shared inputs:

| path | where | miss answer |
|---|---|---|
| `mvShapeOfValName` | emit_classify — the INTERNER (find-or-mint) | mints a new row |
| `mvSlotOfValNameFind` | emit_classify — the loud find | `emitFail` |
| `mvSlotOfMapValNameOrMono` | emit_classify — the mono-tolerant find | `-3` |
| `mapAnnShape` | emit_classify — the annotation's map shape | `-1` |
| `mvSlotByValNameOr` | emit_collect — the element-heap resolver | `-1` |

plus two things that are *not* separate resolvers and are covered transitively:
`mvCanonValName` (the key CANONICALISER the first three run their input through — the
D2 shape, string surgery encoding rep equivalence) and `ensureRefElem` (an INTERN entry
point whose kind-3 arm calls `mvShapeOfValName` for its side effect and discards the
answer — it makes no slot decision of its own). The nine field consumers D5 listed as
residuals (`mvSlotOfValNameFind` ×4 in `wasmEmit`, ×2 in `emit_sections`, ×3 in
`emit_classify`) are all callers of these five, so migrating the resolvers in place
covers them without threading a type through each site.

**`repMvValKey(ty)` — the layer's rep key.** Neither of the two existing keys works,
and the reasons are the D2 lesson from both ends:

- NOT `repElemKey`. The ref-list layer folds every shared-wrapper leaf list to one
  token (`i32[]` / `boolean[]` / litunion `K[]` → `$rlI32L`). The mv table does not:
  each spelling interns its OWN row, and the layout dedup happens later and separately
  (`mvTwin` / `mvCanonRepOf`). Folding here would hand a caller a row whose recorded
  NAME is a different spelling.
- NOT `repCanonKey`. It expands a declared struct structurally, so `{[string]: A}` and
  `{[string]: B}` (declared twins) would collapse — yet they are distinct mv rows with
  distinct `mvValStructIdx`. A declared struct keys on its NOMINAL slot
  (`repSlotOfTyDecl`); only an inline shape expands.

The single fold it *does* perform is `mvCanonValName`'s: a litunion member of a MIXED
union keys `"string"`, same niche guard. **Strictness is the safe direction** — a key
finer than name-equality makes the resolver DECLINE (the caller falls through to its
name scan); a coarser one would hand back another row's slot.

**Sidecar.** `mvValTyIx[]` ∥ `mvValName`, recorded at intern time
(`recordMvValTyIx` → `fieldElemTyIxOfName`), pad-on-push. Both sides of a comparison
compute `repMvValKey` at QUERY time from the recorded INDEX — never a key frozen at
intern time — so an in-place arena mutation moves both together (the D1 hazard).

**A per-PROGRAM reset the name column never needed.** The sidecar's rows are indices
into `T.tys`, which a fresh program REBUILDS; the name column is merely stale text, so
`collectA`'s reset was late enough for it and is not for the sidecar. A compiler
instance that lowers several programs (`cases_wasm_test.ts` shares one) let program
N-1's rows answer a query issued before `collectA` — a stale index into a rebuilt
arena, and 4 suite cases trapped `array element access out of bounds`. `mvValTyIx` is
now emptied at the top of `emitProgram`, ahead of every collect pass, so that window
resolves to "uncovered" and every consumer keeps its name path. **The corpus A/B could
not see this**: `vl build` gives each file a fresh instance, so the corpus and the fuzz
leg were both green while the shared-instance suite was red. A third gate channel —
the suite's shared-instance driver — is the only one that expresses it.

**Method + measurements.** Additive probe at all five sites (compute both, KEEP the
name answer, accumulating marker), gated on the arena leg actually answering so
"fired" means the MIGRATED leg ran: **0 disagreements** over the 1,265-file corpus
(`tests/cases` + `std/` + the compiler's own source), **0** over **25,200** fuzz
programs (seeds 1–14 × depths 4–6 × {plain, `--declared`} × 300), and **0** over the
1,949-case suite under the probe seed. Corpus **byte-identical** and run-identical;
66-case battery 0 diffs; fuzz A/B identical (2,248 shape lines both sides);
self-compile wall clock unchanged (min 951 ms vs 952 ms over 7 interleaved rounds).

**Sabotage-verified per site**, one all-sites inversion, 137 corpus files reached:
`SHAPE` 133 · `MONO` 68 · `ANN` 52 · `FIND` 36 · `OR` 23. No site had a coverage gap,
so none was left unmigrated for want of evidence.

**Gate-channel sabotage, per site.** An arena leg answering an in-range but OFF-BY-ONE
slot — broken only where the migrated leg answers — reddens the corpus A/B for *every*
one of the five independently: SHAPE 32 build-status + 17 byte-diffs / 47 run-status +
1 stdout · FIND 2 + 11 / 12 · MONO 14 + 11 / 24 · ANN 11 + 9 / 20 · OR 1 + 15 / 15.
Unlike batch 3's `unionListElemMapFieldMember`, no site here rests on the probe alone.

**What remains in the layer.** The mv table's NAME column is not retirable: the *key*
is structural now, but `mvValName[slot]` is still READ as a type name by
`emitUnionBoxArg` / `refArrElemName` / `unionHasAtom` in `wasmEmit`, by
`nulRefMapValInnerOf` / `mvUnionIsScalarNull` / `repNameCanonKey` in `emit_classify`,
and `mvValKindOfName` still classifies the value by its spelling. Those are the D5
`sFieldElemName` situation one layer over: each is a distinct question, and none is
answered by the slot resolvers this slice moved. `mvCanonValName` also survives as the
stored-name canonicaliser (the `rlElemStoredName` residual's twin) even though it is no
longer the key. (**Update — D5-final (b), below:** every one of those readers except the
`emitUnionBoxArg` name ARGUMENT, the `nameIsRefArray` write guard and the name PRODUCERS
now answers from `mvValTyIx`, with the name path as the fall-through.)

### D5-final (a) — the ref-list ELEMENT-NAME readers (`rlElemName`) — SHIPPED

D2 destringified the ref-list slot **key** (`repElemKey`) and left the **name** column
standing for its readers — "the *key* is destringified; retiring the *name* column is
D5's job, once those consumers move to the arena". This slice moves the readers that
recover **structure** by string surgery on the stored element name. It deliberately does
**not** try to delete the column: names as strings are fine, deriving structure from a
rendering is not.

**Every reader enumerated first** (the discipline two earlier parks in this program were
caused by skipping). 30 call sites in four files read `rlElemName[slot]`; they split
five ways:

| family | the surgery | sites |
|---|---|---|
| **A** inner slot of a nested/nullable ref-array element | `rlSlotByName(refArrElemName(rlElemName[s]))` | 8 |
| **B** struct row of a struct element | `structIdxOfElemName(rlElemName[s])` (+ one `structIndexByName` after a manual `\| null` peel) | 9 |
| **C** is the element a nullable niche | `nullablePartOf(rlElemName[s]) != ""` | 4 |
| **F** the closure element's `$fnsig` | strip grouping parens, `annSigKey` the rendered signature | 1 |
| **not this slice** | the map-VALUE slot of a map element (`mapValNameOf` → `mvSlot*`, 6 sites), the concrete-VARIANT index of an element name (3), `rlSlotByName`'s own struct-twin rung, and the ~11 sites that simply **return** `rlElemName[slot]` as a name to a name consumer | — |

**Sidecar.** `rlElemTyIx[]` ∥ `rlElemName` — the arena type each slot's **stored**
spelling denotes (`fieldElemTyIxOfName`, recorded once at `rlInternName`'s push;
pad-on-push, -1 = uncovered). The *stored* name is resolved, not the raw one:
`rlElemStoredName` may re-spell (`boolean[]` → `i32[]`), and the stored spelling is what
every reader sees. Emptied at the **top of `emitProgram`** as well as in `collectA`
(method note 7): `collectU`/`collectS` run before `collectA`, and a stale `T.tys` index
traps where a stale name is merely wrong text.

**Five chokepoints, all ladder-faithful (D1 leg C — the arena replaces the predicate in
place, the fall-through is untouched):** `rlElemInnerSlot` (A: peel `TyNullable`, take
`TyArray.aElem`, `rlSlotOfTy` — the layer's own `repElemKey` lookup), `rlElemStructRow`
and `rlElemLitStructRow` (B: peel the niche, `structIndexOfTy`), `rlElemIsNulNiche`
(C: `T.tys[..] is TyNullable`), `rlElemCloSigKey` (F: `sigKeyOfTy` off the `TyFunc`
spine, D3's key). **16 of the 22 candidate call sites migrated.**

**Which axis each family is on, decided before the swap.**
- **D1 (timing).** The sidecar stores an INDEX and every read re-derives from `T.tys[ix]`
  at query time, so an in-place arena mutation (`holeMemberTy`) moves both legs together
  — the property D1's refutation showed a frozen key does not have.
- **D2 (type vs REP).** Family A's answer is a ref-list SLOT, which is a rep question —
  so it goes through `rlSlotOfTy`/`repElemKey`, the key the layer is already interned on,
  never `repCanonKey`. Families B/C/F are type questions (a struct ROW, a niche, a
  functype), and they stay exact.
- **D3′ (structure vs intern state).** Every arena leg's miss value is consumed only by
  its own chokepoint, which turns it into "use the name path"; no caller ever sees it. In
  particular `rlSlotByName` misses with -1 and A's arena leg *also* returns -1 on a miss —
  but the -1 is swallowed by the chokepoint before any slot comparison, so the degenerate
  `-1 == -1` collision that refuted `nameIsRefArray` in D-UNION batch 3 cannot arise.

**Read/write pairing (#1095's lesson), and it decided the batch boundary.** The families
each contain both halves of a pair, and both halves move together:
`mAssignTypeIndices`'s `rlSig` + `rlElemHeap` (A-SIG9/A-HEAP9, B-SIG/B-HEAP) DECIDE which
WasmGC heap a slot's element gets — the **write** — while `emitArr` / `refElemValueCtx` /
the indexed-store / `.push` sites (A-LIT9, A-CTX9, B-LIT, B-ST, B-PUSH) **read** the same
resolution to build and store elements, and `structListPopGetElem` / the nullable-index
classifier (B-POP, C-IDX) read it back out. Sizing a heap under one resolution and filling
it under another is exactly the defect this program exists to remove.

**Method + measurements.** Foundation (sidecar, no consumer) **byte-identical** over the
1,265-file corpus. Additive probe at all 19 candidate tags at once (compute both, KEEP the
name answer, an **accumulating** tag set reported once at the end of `emitProgram` — never
a first-hit abort, and coverage never on the failure channel, method note 7):
**0 disagreements** over the corpus and over **25,200** fuzz programs (seeds 1–14 ×
depths 4–6 × {plain, `--declared`} × 300; the probe build is itself corpus-byte-identical,
so it really was additive). Migrated: corpus **byte-identical** and run-identical, 66-case
battery 0 diffs, fuzz A/B identical (2,248 shape lines both sides).

**Shared-instance gate** (the only channel that sees a sidecar-lifetime bug): 601
array/struct/union/map/object/closure/type programs through **ONE** `vl run --batch`
compiler instance per side — 645 outputs each, **0 traps, 0 diffs** vs master.

**Sabotage-verified per site**, gated on the arena leg having actually answered so
"fired" means the MIGRATED leg ran — corpus files: `B-SIG` 155 · `B-HEAP` 155 ·
`C-IDX` 120 · `B-LIT` 110 · `F-SIG` 50 · `A-SIG9` 35 · `A-HEAP9` 35 · `B-PUSH` 31 ·
`A-LIT9` 24 · `C-FOR` 8 · `A-NRA` 7 · `B-ST` 3 · `B-POP` 2 · `A-FOR` 2 · `A-CTX9` 2 ·
`B-AN` 1.

**Three sites are NOT migrated here — `rlSlotsLayoutTwin`'s kind-9 arm and its struct
tail** (`A-TW9`, `B-TWS`, `C-TW`). A *reach* marker — one that fires on merely ENTERING
the chokepoint, covered or not — fires on **0 of 1,265** corpus files and **0 of 25,200**
fuzz programs for all three, so at this slice they are unverifiable and keep the
element-NAME path. (The reachability study below later *constructed* the reachers and
migrated them; the 0-firing measurement was a property of the sampled surface, not a
proof of deadness.)

**Gate-channel sabotage, per site.** An arena leg answering an in-range but OFF-BY-ONE
slot/row (C inverted, F key-mangled) — broken only where that site's migrated leg answers,
every other site left correct — reddens the corpus A/B for **15 of the 16**:
`C-IDX` 104 byte + 16 build / 16 run · `B-HEAP` 76 byte / 75 run · `A-HEAP9` 34 / 34 ·
`A-LIT9` 21 + 3 build / 24 · `B-PUSH` 19 build / 19 · `B-SIG` 18 byte / 13 ·
`B-LIT` 15 + 23 build / 38 · `C-FOR` 6 + 2 build / 2 · `A-NRA` 2 + 5 build / 7 ·
`F-SIG` 3 + 26 build / 29 · `A-SIG9` 1 + 32 build / 33 · `A-CTX9` 2 / 2 ·
`A-FOR` 1 + 1 build / 2 · `B-ST` 1 build / 1 · `B-POP` 1 build / 1. All at once:
**76 BYTEDIFF + 108 build-status**, **146 run-status**.
**`B-AN` produces ZERO corpus diffs when deliberately broken** — including when its arena
leg is broken to `-1` outright. Its one reaching program is
`tests/cases/intrinsics/array-new-ref-elems.vl`, whose `__array_new__` struct fill the
NATIVE emitter rejects downstream for unrelated reasons (the case is host-corpus only), so
the element struct row it computes never reaches the output. Stated plainly: **the probe
(1 corpus firing, 0 disagreements) is that site's only gate.**

**What still reads `rlElemName` after this slice, and why.** The **map-VALUE** family
(`mapValNameOf(rlElemName[..])` → `mvSlotOfMapValNameOrMono`/`mvSlotByValNameOr`, 6 sites
in `rlSlotsLayoutTwin` / `compositionMapReadSlot` / `mAssignTypeIndices`) — an arena entry
exists (`mvSlotOfTy`, D-MAPVAL) but the callers' miss values are **tri-state and
overloaded** (`-1` means "mono map, rides the shared struct", `-3` "uninterned"), so an
arena `-1` would be read as "mono": the D3′ sentinel collision, and untangling it is its
own slice. The concrete-**VARIANT** index of an element name (3 sites) — the variant table
has no arena sidecar yet, so there is no `variantIndexOfTy` to call. `rlSlotByName`'s own
struct-twin rung — half of it (the row side) has an arena input and half (the query side,
a raw NAME) does not, and straddling a resolver's ladder is the pair hazard above.
`cloArrSlotRetName` and the ~11 `return rlElemName[slot]` sites — they hand a NAME to a
name consumer; that is the D2 `rlElemStoredName` residual and it retires with its
consumers, not here.

### D5-final (b) — the map-VALUE-NAME readers (`mvValName`) — SHIPPED

D-MAPVAL destringified the map-value slot **key** (`repMvValKey`) and said so honestly:
"the remaining `mvValName[slot]` reads are name CONSUMERS, not keys". D5-final (a) then
moved the ref-list element readers but **deliberately skipped** the map-value family,
citing a tri-state sentinel overload. This slice is that family — the readers that recover
**structure** by string surgery on the stored map-value name. It does not delete the
column: names as strings are fine, deriving structure from a rendering is not.

**Every reader enumerated first.** 20 `mvValName[...]` reads across three files (the brief's
starting list was incomplete by three — two name PRODUCERS and one `refArrElemName`
producer, all found by the enumeration). They split seven ways:

| family | the surgery | sites | verdict |
|---|---|---|---|
| **A** inner ref-list slot of a list-valued map | `rlSlotByName(refArrElemName(mvValName[s]))` | 3 | migrated |
| **E** inner mv slot of a nested-map value | `mvSlotOfMapValNameOrMono(mapValNameOf(mvValName[s]))` | 1 | migrated |
| **C** does a boxed union value admit null | `unionHasAtomTy(mvValName[s], "null")` | 1 | migrated |
| **F** is the value a niche-nullable ref | `nulRefMapValInnerOf(mvValName[s]) != ""` | 1 | migrated |
| **U** is the value exactly `scalar \| null` | `splitUnionAtoms` + `valueAtomKind(removeAtomFrom(…))` | 1 | migrated |
| **G** the `mvTwin` layout comparator | `repNameCanonKey(mvValName[a\|b])` | 2 | migrated |
| **not this slice** | the union-BOX ABI's name argument (`emitUnionBoxArg`, 2), `emitMapGetOrUnionBox`'s atom peel (1), the `nameIsRefArray` write guard (1), the 3 name PRODUCERS, and the `mvValName[i] == name` nominal fast path | 8 | see below |

**Sidecar: none added.** `mvValTyIx[]` ∥ `mvValName` already exists (D-MAPVAL, #1094),
recorded at the single intern push (`recordMvValTyIx` → `fieldElemTyIxOfName`, pad-on-push)
and — **verified, not assumed** (method note 8) — already emptied at the **top of
`emitProgram`**, ahead of `collectU`/`collectS`/`collectA`. Every arena leg re-derives from
`T.tys[ix]` at QUERY time, never from a key frozen at intern time (the D1 hazard).

**Four chokepoints + two in-place legs, all ladder-faithful (D1 leg C).**
`mvValInnerRlSlot` (A), `mvValInnerMvSlot` (E), `mvValUnionHasNull` (C), `mvValCanonKey`
(G); `mvSlotNullable` (F) and `mvUnionIsScalarNull` (U) already were the layer's
chokepoints, so their arena leg went in front of the existing body. The name path is
untouched in all six.

**Which axis each family is on, decided before the swap.**
- **D2 (type vs REP).** Family A's answer is a ref-list SLOT — a rep question — so it goes
  through `rlSlotOfTy`/`repElemKey`, and family E's is an mv SLOT, so it goes through
  `mvSlotOfTy`/`repMvValKey` (#1094's deliberately-not-`repElemKey`, deliberately-not-
  `repCanonKey` key). C/F/U are exact TYPE tests. G is a canonical KEY and stays on
  `repCanonKey`, the vocabulary the name path already computed through `resolveAnnot`.
- **D3′ (structure vs INTERN STATE / SENTINELS) — the hazard that parked this family.**
  `mvSlotOfMapValNameOrMono` is tri-state: `-1` = a MONO i32 map that rides the shared
  struct, `-3` = uninterned/unsupported, `>= 0` = a slot. A degenerate arena miss landing
  on `-1` would be read as "mono" — the collision that refuted `nameIsRefArray` in D-UNION
  batch 3. **Sentinel audit, per site:** every arena leg's miss is consumed *only* by its
  own chokepoint, which turns it into "use the name path", so no caller ever sees it. E's
  leg answers **only** `>= 0`; `-1` (uncovered / not a `TyMap` / no row claims the inner
  value) is indistinguishable from "mono" *inside* the chokepoint and therefore never
  escapes it. C/F/U answer `-1` = "the arena declines" — never "no" — so an object shape the
  struct table does not claim (F) or a member kind the arena cannot classify (U) keeps the
  rendered-name test rather than answering falsely. A's `-1` is swallowed before any slot
  comparison, exactly as in D5-final (a).

**Read/write pairing.** A's three sites are the pair: `emitMapSetValExpr` (the store — it
builds the value list under that slot) and `emitMapValDefault` / `letNulMapReadSlotArg`
(the reads that fill and bind it) now resolve the inner slot through ONE chokepoint. The
vals WRAPPER those elements land in (`mvValsWrapOf` → `rlWrapIdx[mvRlSlot[slot]]`) was
already index-keyed, so the sizing side needed no move. F is inherently both halves — it
seeds `nulRefHeap` on the store and skips the non-null recover on the read. G is a WRITE
decision (which slots share one map-struct heap index); every downstream reader of that
decision is already index-keyed (`mvTwin`/`mvMapTypeIdx`).

**Method + measurements.** Additive probe at all 8 tags at once (compute both, KEEP the
name answer, an **accumulating** tag set reported once at the end of `emitProgram`; coverage
never on the failure channel, method note 7): **0 disagreements** over the 1,265-file corpus
and over **25,200** fuzz programs (seeds 1–14 × depths 4–6 × {plain, `--declared`} × 300) —
and the probe build is itself corpus **byte-identical and run-identical**, so it really was
additive. Migrated: corpus **byte-identical** AND run-identical, 66-case battery 0 diffs,
fuzz A/B identical (2,248 shape lines both sides). **Shared-instance gate** (the only channel
that sees a sidecar-lifetime bug): 601 programs through **ONE** `vl run --batch` instance per
side, 645 outputs each, **0 traps, 0 diffs**.

**Sabotage-verified per site**, gated on the arena leg having actually answered so "fired"
means the MIGRATED leg ran — corpus files: `F-NIC` 109 · `G-KEY` 26 · `C-NUL` 23 · `U-SN` 18 ·
`A-SET` 15 · `A-DEF` 13 · `E-LET` 1 · `A-LET` 1 (113 files reached in all). No site had a
coverage gap, so none was left unmigrated for want of evidence.

**Gate-channel sabotage, per site.** An arena leg broken only where that site's migrated leg
answers (slots off-by-one, predicates inverted), every other site left correct, reddens the
corpus A/B for **all eight**: `F-NIC` 92 byte + 5 build / 5 run · `A-SET` 13 + 2 / 15 ·
`A-DEF` 13 / 13 · `C-NUL` 11 + 12 / 15 + 1 stdout · `U-SN` 6 + 12 / 18 · `A-LET` 1 / 1 ·
`E-LET` 1 / 1 · `G-KEY` 1 + 1 / 2. All at once: **77 BYTEDIFF + 23 build-status, 41
run-status**.
**One sabotage lesson worth recording:** G's first break — prefixing the arena key with a
constant — produced **ZERO** diffs, because the site is an *equality comparator* and any
INJECTIVE relabeling of a key leaves every comparison unchanged. Only a break that changes
which slots COLLIDE (suffixing each key with its own spelling, so no two slots ever twin)
reddens it. When sabotaging a key site, break the equivalence, not the text.

**What still reads `mvValName` after this slice, and why.** The union-BOX ABI's name
ARGUMENT (`emitUnionBoxArg(body, mvValName[mslot], …)`, 2 sites) — it hands a NAME to a
name-consuming API whose own tag/widening decisions D-UNION batch 4 already moved to the
arena; retiring the argument is the union layer's slice, not this one. `emitMapGetOrUnionBox`'s
`scalar | null` peel — it re-parses the member to reach `vbHeapIdxOfAtom` / `scalarTagOf`,
and those are keyed by the atom's TEXT, so a folding arena predicate could hand back a tag no
producer interned (#1095's refutation); its *classification* half is exactly `U-SN`, which
this slice did migrate. The `nameIsRefArray(mvValName[mslot])` write GUARD — `nameIsRefArray`
folds ref-list INTERN STATE (`shapeElemDeclaredStructIdx`, `variantIndexOf`, the `unNames`
scan) into a shape test, and D-UNION batch 3 measured an arena dual of exactly that predicate
disagreeing on 2 of 50,400 fuzz programs; it needs its own rep-classifier slice, and the SLOT
it guards is migrated either way. The 3 sites that **return** `mvValName[slot]` (or
`refArrElemName` of it) to a name consumer — the `rlElemStoredName` residual one layer over.
And the `mvValName[i] == name` scan, which is the layer's nominal fast path ahead of
`repMvValKey` (legitimate, #1094).

### D5-final (c) — the map-ELEMENT ref-list readers (`rlElemName` → the mv layer) — SHIPPED

D5-final (a) migrated the ref-list element readers and **deliberately skipped one family**:
the sites that ask *"which mv slot does this map ELEMENT's value occupy?"* —
`mvSlotOfMapValNameOrMono(mapValNameOf(rlElemName[s]))` and its `mvSlotByValNameOr` twin.
The stated reason was the D3′ sentinel: the name resolvers are **tri-state and overloaded**
(`-1` = a MONO i32 map riding the shared struct, `-3` = uninterned/unsupported, `>= 0` = a
slot), so a degenerate arena `-1` would be read as "mono" — the collision that refuted
`nameIsRefArray` in D-UNION batch 3, where a clean corpus and **2 disagreements in 50,400
fuzz programs** were the whole difference. This slice is that family.

**Every path enumerated first, and the enumeration corrected the scope by three.** The
starting list carried four sites (`rlSlotsLayoutTwin`'s kind-3 arm ×2, `compositionMapReadSlot`
×2). Scanning for the same surgery performed *through a local* — `let en = rlElemName[s]` …
`mapValNameOf(en)`, which no `mapValNameOf(rlElemName[…])` grep can see — found **three more
in `mAssignTypeIndices`**, and those three are the **WRITE half of the pair** the twin
comparator reads:

| tag | site | file | the decision |
|---|---|---|---|
| `TW3A`/`TW3B` | `rlSlotsLayoutTwin`'s kind-3 arm | emit_classify | do two MAP-element ref-list slots share an element heap |
| `CMPN` | `compositionMapReadSlot`, nested-map read | emit_classify | the mv slot an `outer[k]` read's inner map has |
| `CMPL` | `compositionMapReadSlot`, list-of-maps read | emit_classify | the same for `xs[i]` over a `{[string]:V}[]` |
| `WSIG3` | `mAssignTypeIndices`' `rlSig` kind-3 arm | emit_collect | which ref-list slots TWIN (`"3:m"` mono vs `"3:<rep>"`) |
| `WHP3A` | `mAssignTypeIndices`' `rlElemHeap` kind-3, pass 1 | emit_collect | the shared `mStructIdxPre` vs a deferred typed map struct |
| `WHP3B` | `mAssignTypeIndices`' kind-3 second pass | emit_collect | the element's own `mvMapTypeIdx` |

`rlSlotsLayoutTwin`'s own doc comment states the invariant that makes this a pair — *"each
arm must stay at least as strict as its `rlSig` twin, so a claimed twin always resolves equal
(backing, wrapper) pairs there"*. Migrating the comparator and leaving the sig on the name
path is exactly the straddle `EQA` was pulled into D-UNION batch 4 to avoid: on any input
where the two legs disagreed, slots would be *claimed* twins by one resolution and given
*different* heap pairs by the other. Both halves move together. (The read side has a third
consumer, `mapShapeOfExpr`, which is itself the one chokepoint both the local's declared map
struct — the write — and every later map op on it — the read — go through, so
`compositionMapReadSlot` is inherently both halves.)

**One arena leg + three chokepoints, all ladder-faithful (D1 leg C).**
`rlElemMapValMvSlotAt(slot, peelNul)` is the arena leg — `rlElemTyIx` → (optionally peel one
`TyNullable`) → the `TyMap`'s value → `mvSlotOfTy`, i.e. the mv layer's own `repMvValKey`
lookup. `rlElemMapValMvSlot` / `rlElemNulMapValMvSlot` (emit_classify) and `rlMapElemValSlot`
(emit_collect, whose `canon` flag picks which of the two *name* legs falls through) put it in
front of the untouched name path.

**Which axis each site is on, decided before the swap.**
- **D2 (type vs REP).** The answer is an mv SLOT — a rep question — so it resolves through
  `mvSlotOfTy`/`repMvValKey`, never `repCanonKey` (which expands a declared struct and would
  collapse `{[string]:A}` / `{[string]:B}` twins that hold distinct mv rows) and never
  `repElemKey` (which folds every shared-wrapper leaf list onto one token). The
  `mvCanonValName` fold the second heap pass performs on its *name* is subsumed:
  `repMvValKey` performs the same mixed-litunion→`string` fold itself, so the arena leg needs
  no `canon` flag and the two name legs keep theirs.
- **D1 (timing).** The sidecar stores an INDEX and every read re-derives from `T.tys[ix]` at
  QUERY time, so an in-place arena mutation (`holeMemberTy`) moves both legs together.
  `rlElemTyIx` is already emptied at the **top of `emitProgram`** — verified, not assumed
  (method note 8) — ahead of `collectU`/`collectS`/`collectA`; no new sidecar was added.
- **D3′ (structure vs SENTINELS) — the hazard that parked this family, audited per site.**
  Every arena leg answers **only `>= 0`**. Its own miss — uncovered row, not a `TyMap`, no mv
  row claims the inner value — is *indistinguishable from "mono" inside the chokepoint* and
  is therefore consumed there and turned into "use the name path". No caller ever sees the
  arena's miss, so the degenerate `-1 == -1` collision cannot arise: `rlSlotsLayoutTwin`'s
  `ma == -1 && mb == -1 { return 1 }` rung and `mAssignTypeIndices`' `mmv < 0 → "3:m"` rung
  are reached only with the NAME path's own `-1`. This is `E-LET`'s containment discipline
  from D5-final (b), applied to six sites instead of one.

**Method + measurements.** Additive probe at all 7 tags at once (compute both, KEEP the name
answer, an **accumulating** tag set reported once at the end of `emitProgram`; coverage never
on the failure channel, method note 7): **0 disagreements** over the 1,269-file corpus
(`tests/cases` + `std/` + the compiler's own source) and over **25,200** fuzz programs
(seeds 1–14 × depths 4–6 × {plain, `--declared`} × 300) — and the probe build is itself
corpus **byte-identical and run-identical**, so it really was additive. Migrated: corpus
**byte-identical** AND run-identical, 66-case battery 0 diffs, fuzz A/B identical (2,248
shape lines both sides). **Shared-instance gate** (the only channel that sees a
sidecar-lifetime bug): 605 array/struct/union/map/object/closure/type programs through **ONE**
`vl run --batch` instance per side — 649 outputs each, **0 traps, 0 diffs**.

**Coverage, per site** — files where the ARENA leg actually answered, counted in the INVERTED
build, never on the probe's own report channel: `WSIG3` 24 · `WHP3A` 24 · `WHP3B` 24 ·
`CMPL` 14 · `CMPN` 10 · `TW3A` 2 · `TW3B` 2. No site had a coverage gap, so none was left
unmigrated for want of evidence. (A pure *reach* marker — entering the site, covered or not —
fires on 33 `CMPL` / 13 `CMPN` / 13 `RLEMV` / 2 `TW3` files; the difference is rows the
sidecar does not cover, which keep the name path.)

**Gate-channel sabotage, per site.** An arena leg broken only where that site's migrated leg
answers, every other site left correct — corpus byte / build-status / run-status:
`WHP3B` 23 byte / 22 run · `CMPL` 12 + 2 build / 12 · `CMPN` 5 + 4 build / 8 ·
`WSIG3` 3 + 1 build / 4 · `TW3A` 2 / 2 · `TW3B` 1 / 1. All seven at once: **18 BYTEDIFF +
6 build-status, 22 run-status**. Both kind-3 pins (`maps/map-value-twin-heap.vl` and
`unions/variant-twin-map-elem-list-field.vl`, the reachers #1099's study constructed) are the
files that redden for `TW3A`/`TW3B` — the entombment test the brief prescribes for a
byte-identical migration, where a pin *cannot* fail on master.

**Two sabotage lessons worth recording.**
- **`TW3A`'s off-by-one perturbation produced ZERO diffs, and the reason is method note 9.**
  `ma` is the LOWER of the two slots the comparator is handed, so `ma + 1` lands on the OTHER
  member of the same layout-twin class — an injective relabeling INSIDE one equivalence class,
  which leaves every comparison unchanged. Forcing the arena's answer to the mono sentinel
  instead changes which slots COLLIDE, and reddens both pins. `TW3B` reddened under the
  off-by-one only because `mb + 1` runs off the end of the mv table and degrades to the same
  mono forcing. When sabotaging a comparator, break the equivalence — and check that your
  perturbation actually left the class.
- **`WHP3A` produces ZERO corpus diffs when deliberately broken, and that is provable rather
  than a corpus gap.** The second heap pass (`WHP3B`) overwrites `rlElemHeap[rmf]`
  unconditionally wherever its own resolve answers `>= 0`, and its arena leg is *the same
  leg* — so on every input where `WHP3A`'s migrated leg answers, `WHP3B` answers too and
  writes over it. `WHP3A`'s decision is unobservable **by construction**, not merely on this
  surface. Stated plainly: **the probe (24 corpus firings, 0 disagreements) is that site's
  only gate**, and it is in the batch because leaving one of the three passes on a different
  resolution is precisely the straddle this slice exists to prevent. (The D-RET lesson — a
  green A/B is not evidence for what the channel cannot express — applied for the fourth time
  in this program; see also batch 3's `unionListElemMapFieldMember` and D5-final (a)'s `B-AN`.)

**`refListElemNameOfExpr` is TERMINAL — a name producer, measured, not asserted.** Its
map-read arm (`refArrElemName(mvValName[slsMv])`) was the last item on the close-out's
unmigrated list, classified as "a name producer; it retires with its consumers". The
classification was re-checked two ways and both confirm it.

*By consumer.* `refListElemNameOfExpr` returns a NAME, and its callers consume it as one:
`rlInternName(refListElemNameOfExpr(i, -1), 1)` (emit_collect — an **INTERN** site, which
needs the emit-canonical stored spelling, the D2 `rlElemStoredName` residual),
`fRetRArrElem[i] = …` (a name COLUMN), `structIndexByName` / `variantIndexOf` at
`structIndexOfExpr`'s and `exprVariantIndex`'s Index arms (**nominal identity** — a declared
name *is* the identity, explicitly not a target of this program), `structIdxOfElemName`, and
`rlSlotByName` via `refListSlotOfExpr` (already `repElemKey`-keyed since D2). Nothing here
re-derives structure from the rendering; the site FORWARDS a name to name-keyed APIs.

*By measurement.* The only arena route to a NAME is to render the recorded index
(`tyToEmitName(tyRefArrElemOf(mvValTyIxAt(slsMv)))`), and an additive probe comparing the two
**disagrees on 5 of the 1,269 corpus files**, in the direction that matters: the stored name
is NOMINAL and alias-preserving, the arena render is STRUCTURALLY EXPANDED —
`S` vs `{v:i32}`, `P` vs `{n:i32}`, `Cat|Dog` vs `{meow:i32}|{bark:i32}`,
`C|S` vs `{kind:i32,r:i32}|{kind:i32,side:i32}`, `((i32)=>i32)` vs `(i32)=>i32`
(`maps/ref-list-values.vl`, `maps/ref-list-value-boundary.vl`, `maps/struct-list-valued-map.vl`,
`types/union-array-operations.vl`, `closures/closure-array-literal-classify.vl`). Feeding the
expanded spelling to `structIndexByName` / `variantIndexOf` answers NO exactly where the
stored spelling answers YES. This is the D2/D-RET lesson once more — *a different renderer
asks a different question* — and here it is load-bearing rather than theoretical. **The site
stays name-keyed**, and it retires when the `rlElemStoredName` column does, not before.

### D5 — delete the name columns

Once nothing reads a table's name column for anything but diagnostics, demote it to a
sidecar or delete it. Terminal-condition check: the greps in "How to verify" return only
diagnostic and nominal-lookup hits.

## How to verify (the standing check)

```sh
# structural decisions made by comparing rendered names — must be empty
grep -nE '(tyToStr|tyToEmitName|nodeTyName|canonEmitName)\([^)]*\) *(==|!=)' compiler/*.vl

# tables keyed by a type-name string — must be nominal lookups only
grep -nE '\b(sNames|rlElemName|mvValName|unNames|uVariants)\[[^]]*\] *(==|!=)' compiler/*.vl
```

## Gate for every slice

`refresh-compiler.sh` (check RC explicitly) · `rep-fuzz-check.sh` · `native-fixpoint.sh` ·
`lint-self.sh` · `SELFHOST_NATIVE_ALIGN=1 deno task test` · corpus **run**-diff (status +
stdout; a check-only diff cannot see "checks clean, emits invalid wasm") · fuzz A/B ≥20k
programs/side · `fuzz-sweep.sh` gating leg.

## Scorecard (measured at master 6bbd579, after D0–D4)

Raw table ref-counts are a **poor metric** — the name tables persist for *rendering* and
nominal lookup even where every structural decision has moved off them. The terminal
condition names two things, so measure those:

| metric | at start | now |
|---|---|---|
| structural decisions made from a **rendered** type (`tyToStr(x) == "string"` &c.) | 13 | **0** |
| struct-row canon key derived by parsing a name | yes | **no** (`sTyIx`; `sAnonCanon` deleted) |
| ref-list element slot key derived by string surgery | yes | **no** (`repElemKey`) |
| `$fnsig` key derived by rendering + re-parsing | yes | **no** at `cloCallSigKey` (`sigKeyOfTy`) |
| inferred-return value-union verdict derived by rendering + re-parsing | yes | **no** (`tyIsValueUnion`) |
| per-atom classify-by-render of a union member set | 15 sites | **12 functions still contain the pattern**; batches 1-3 made the arena answer FIRST in most (see the counting caveat) |
| struct/variant FIELD-ELEMENT slot resolved by re-resolving a NAME | 14 sites | **0** for the ref-list + nested-struct layers (`sFieldElemTyIx`/`uFieldElemTyIx` → `rlSlotOfTy`/`structIndexOfTy`); the union-box / litunion readers stay |
| map-VALUE slot keyed by canonical-name equality | 5 scans | **0** (`mvValTyIx` → `repMvValKey`; the name scan is the fall-through) |
| struct/variant FIELD-ELEMENT slot resolved by re-resolving a NAME | 14 sites | **0** for the ref-list + nested-struct layers (`sFieldElemTyIx`/`uFieldElemTyIx` → `rlSlotOfTy`/`structIndexOfTy`); the map-value / union-box readers stay |
| struct/variant field LITUNION (atom-rep) classified by re-parsing a NAME | 4 sites | **0** (`tyIsLitUnion` / `tyIsLitUnionArray` over the D5 sidecars) |
| `structFieldCodesEq`'s referenced ROW resolved from a recorded NAME | yes | **no** (`repStructRowByTy`; the `ea != eb` identity fast path stays, deliberately) |
| union-BOX tag / widening chosen by comparing a member set's rendered ATOMS | 16 sites | **0** (`unMemHasAtom` → `unionHasAtomTy`; the atom scan is the fall-through). 12 raw `unionHasAtom` calls remain, none of them the box ABI — see D-UNION batch 4 |
| ref-list ELEMENT structure re-derived by string surgery on the stored name (its inner slot / struct row / niche / `$fnsig`) | 22 sites | **19 migrated** (`rlElemTyIx` → `rlElemInnerSlot`/`rlElemStructRow`/`rlElemIsNulNiche`/`rlElemCloSigKey`) — the last 3 were `rlSlotsLayoutTwin`'s kind-9 arm + struct tail, reached and migrated by the reachability study below. The variant-index / name-producing readers are untouched |
| ref-list MAP-ELEMENT value slot re-derived by string surgery on the stored name | 7 sites | **7 migrated** (`rlElemTyIx` → `rlElemMapValMvSlotAt` → `rlElemMapValMvSlot`/`rlElemNulMapValMvSlot`/`rlMapElemValSlot`) — see D5-final (c). Both the twin comparator (read) and `mAssignTypeIndices`' three sig/heap passes (write) move together |
| map-VALUE structure re-derived by string surgery on the stored name (its inner ref-list slot / inner mv slot / null atom / niche / `scalar\|null` peel / twin key) | 9 sites | **9 migrated** (`mvValTyIx` → `mvValInnerRlSlot`/`mvValInnerMvSlot`/`mvValUnionHasNull`/`mvValNulRefNicheAt`/`mvValUnionScalarNullAt`/`mvValCanonKey`) — see D5-final (b). The union-box name ARGUMENT, the `nameIsRefArray` guard and the 3 name-producing readers stay |

The 12 remaining `table[i] == name` scans split three ways, and **most are not the disease**:

- **Legitimate nominal identity** — `unNames`/`uVariants` lookups (a declared name *is* the
  identity), the `rlElemName` exact-match fast path ahead of the structural key.
- **Legitimate ABI identity** — the `cloSigKeys` scan: that key text *is* the interned
  WasmGC functype's identity, so a string is its natural representation. What mattered was
  that every *producer* derives it structurally, which D3 did.
- **Genuinely open** — `unMemberSet` (the union arc). The `mvValName` map-value scans
  are done (D-MAPVAL): all five key on `repMvValKey` now, with the name scan as the
  fall-through, and the value-name READERS are done too (D5-final (b)) — what is left of
  `mvValName[slot]` is a name handed to a name consumer.

### The open arc: union member sets

`unionMemberSetOf(name)` returns a pipe-joined member string; consumers `splitUnionAtoms` it
and classify each atom **by its rendered text**. That per-atom re-derivation is the disease.
Batches 1–3 took seventeen of the twenty-three sites (the "is there an arm of shape X" family,
the `unionArmPath*` field-path walks, and the `mark*` registration + the map-shaped `*ArmSlot`
resolvers) and **batch 4 took the box ABI itself** (the 16 `unionHasAtom` tag/widening
decisions); what remains is the atom-EQUALITY / element-NAME residue named in D-UNION above,
the two `nameIsRefArray`-gated slot resolvers refuted in batch 3, the one classifier measured
DEAD (`unionHasCollapsedStringMapArm`), and the narrowing-layer `"null"` readers in
`emit_classify` (a different question from the box's null tag).

**Scope carefully:** an atom that is a declared variant name (`Cat`) feeding
`variantIndexOf` is *nominal identity — lossless and correct*. Only the inline-shape /
composite atoms are the disease. **ABI hazard:** the box-tag scheme depends on member
ORDER (`unVarStart`/`unVarCount` slice `uVariants`), so any reordering is an ABI change.

**Update — D-UNION-SET closed the SET half.** The member set is now a structure
(`unMemAtoms`/`unMemAtomIds`/`unMemKinds` + the (row, mask) set pool), and membership /
subtraction / cardinality / iteration are structural operations on it at 33 consumers;
the remaining string-shaped pieces are enumerated at the end of that section.


### Counting caveat — read before quoting a scorecard number

Two different things get called "sites", and conflating them produced disagreeing numbers in
this doc's own history (a "15 → 4" and a "15 → 5 + 1 dead", neither reproducible by an
independent scan, which found 12).

- **Source-pattern count**: functions that still `splitUnionAtoms` a member set and call a
  `nameIs*` / `valueAtomKind` on an atom. A **ladder-faithful** migration — the shape D1's
  refutation forced, where the arena replaces the predicate *in place* and the name
  fall-through is deliberately untouched — **leaves this pattern in the source**. So this
  count barely moves even when the arena is doing the deciding.
- **Authority count**: how many consult the arena *first*, with the name path reached only
  when the arena declines.

The second is what the program changes; the first is what a grep can see. Quote both, or
neither. Reproduce the source-pattern count with: for each `splitUnionAtoms` line, look ahead
~14 lines for
`(nameIsMap|nameIsRefArray|nameIsArray|nameIsClosureArray|refArrElemName|valueAtomKind|nameIsLitUnionType|annArrowAt|strContains)\s*\(\s*(atoms?\[|arm|a\b|at\b)`,
then walk back to the enclosing function and dedupe.

## Method notes earned during this program

1. **An additive probe must cover every resolution path of a layer, and must be
   sabotage-verified** (invert the comparison; confirm it fires on the target shape) before a
   "0 disagreements" means anything. A single-site probe on the map-value layer swept 0 and
   then *failed* sabotage — the load-bearing path was elsewhere. An unverified 0 is worthless.
2. **A recorded arena index ≠ a name key** (D1) — intern-time vs query-time resolution
   diverge once the arena mutates in place.
3. **A type key ≠ a rep key** (D2) — slot layers fold structurally-distinct types that share
   a wrapper.

4. **Sabotage the GATE CHANNEL, not only the probe** (batch 3) — three deliberately-wrong
   compilers were built to check the corpus byte/run-diff can go red for each migrated
   predicate. Two did; the third (`unionListElemMapFieldMember`) produced **zero** diffs,
   because a conservative over-reservation's wrong answer is invisible in the output. A site
   like that can only be defended by the probe's answer-equality — know which of your two
   pieces of evidence is actually carrying the site.
5. **A green CORPUS is not a green probe** (batch 3) — `unMemIsRefElemArray` swept the whole
   corpus clean at `unionHasRefArrayArmSlot` and disagreed on **2 of 50,400** fuzz programs.
   The predicate it replaced folded reflist INTERN STATE into a shape test. Run the fuzz leg
   of the probe before the replacement, not only after it.
6. **A zero-coverage consumer may be DEAD, not merely untested** (batch 3) — all three union
   batches found a classifier that fires on nothing. Batches 1 and 2 pinned theirs with a new
   fixture. Batch 3's (`unionHasCollapsedStringMapArm`) could not be reached at all: its own
   dedicated fixture now matches at the earlier arm and six hand-written attempts mis-narrow
   before the box site. **Do not migrate what you cannot sabotage-verify** — record the
   measurement and leave it on the name path.

7. **An arena sidecar has a LIFETIME the name column it parallels does not** (D-MAPVAL) —
   a recorded index is only meaningful while the arena it indexes is the one that minted
   it, so every sidecar needs a reset no later than the first query of a new program. A
   stale NAME is merely wrong text; a stale INDEX traps. Neither the corpus A/B nor the
   fuzz leg can see this (both give each program a fresh compiler instance) — only the
   suite's shared-instance driver does. Run it before believing a green A/B.
7. **A coverage marker must not ride the FAILURE channel** (D-LITUNION) — the first probe
   build reported "uncovered" with the same accumulating `emitFail` marker it used for
   disagreements. That aborted 241 corpus builds and quintupled the fuzz findings, i.e. the
   probe stopped being additive and its own A/B gate went dark. Coverage counts belong in the
   INVERTED (sabotage) build, where an abort is the intended signal.
8. **Sabotage a COMPARATOR by breaking the equivalence, not the text** (D5-final (b), and
   again in (c)) — an INJECTIVE relabeling of a key leaves every comparison unchanged and
   reads as a false "probe-only" verdict. D5-final (b) learned it from a constant key prefix
   that produced zero diffs; (c) hit the sharper version: an OFF-BY-ONE slot at `TW3A` landed
   on the other member of the same layout-twin class — a relabeling *inside* one equivalence
   class — and produced zero diffs, while the identical perturbation at `TW3B` reddened only
   because it ran off the end of the table and degraded into a sentinel forcing. After
   perturbing, check that you actually left the class.
9. **A grep for `f(table[i])` misses the same surgery routed through a LOCAL** (D5-final (c))
   — three of that slice's seven sites spell it `let en = table[i]` … `f(en)`, and they were
   the WRITE half of a read/write pair whose read half the brief did enumerate. Enumerate by
   *resolver called*, not by expression shape.
10. **REACHED is not the same measurement as CONSEQUENTIAL** (D-TOTALITY) — a decline path
    reached 47,000 times can never once change the caller's answer, and a decline path
    reached 6 times can change it all 6. Every slice before this one measured whether the
    arena leg AGREED where it answered; none measured what the name fall-through does where
    the arena DECLINES. Deletion is decided by the second question, so instrument the
    fall-through against *the value the caller would get if the fall-through were deleted*,
    not against whether the branch ran.
11. **A 0 does not transfer between SIBLING sites** (D-TOTALITY) — `sFieldRefSlot` and
    `variantFieldRefSlot` are the same four lines over two tables; one's fall-through is
    consequential 18 times in 49,422 programs and the other's is consequential 0 times in
    3,840 reaches. The struct table receives anonymous literal rows and the variant table
    does not, so the shared shape hides different input populations. Measure each site.

12. **A comparator that cannot fire is not a clean A/B** (D-ANNSLOT) — a fuzz A/B compared
    `<case>.out` while `vl run --batch --out-dir` writes `<case>.vl.out`, so every file it
    checked was absent on both sides and it reported 0 diffs over 50,400 programs. It was
    caught only because a SABOTAGE that reddens the corpus 163 times reported 0 on the same
    fuzz leg. Run the sabotage through the whole harness before trusting a 0 — and prefer
    comparing whole output TREES (`diff -r`) to per-file names you construct.

14. **A byte-identical migration makes the obvious profile A/B profile the SAME BINARY**
    (D-NARROW) — the recipe `vl build compiler/entry.vl --compiler <seed> --names` builds the
    profiled artifact from the CURRENT source, so with A and B differing only in a
    byte-identical way, `named-before.wasm` and `named-after.wasm` came out `cmp`-identical
    and the two profiles described one compiler. The profiled artifact must be built from
    each side's OWN source; the fixed thing is the INPUT.
15. **Count the work, do not time it** (D-NARROW) — a ~0.5% change is invisible to both a
    1,400-sample profile and a wall clock on a shared box. Two instrumented compilers
    (each side + call counters) compiling ONE fixed input answer "how much work was
    removed" exactly and with no load sensitivity. Time the change only after checking
    what share of the profile the surface actually holds: this slice cut 12-23% of a 3%
    surface, and no honest wall-clock method was going to show it.

13. **A migrated rung with two halves needs both measured** (D-ANNSLOT) — the struct-twin
    rung resolves a QUERY row and a CANDIDATE row and compares them. Three structural
    versions of it were byte-identical over 51,670 programs and answered 0 of the 6 cases
    the name rung answers, because only the query half had migrated. "Byte-identical" said
    nothing; the per-witness diagnostic (which half diverges) said everything.

16. **`vl run --batch` is a shared-MODULE run, not a shared-INSTANCE one** (D-ATOMKIND) —
    every slice since D-MAPVAL has quoted it as the sidecar-LIFETIME gate note 7 asks for,
    and it is not: `compile_vl_instance` instantiates the compiler once per CASE from a
    once-loaded Module, so module globals are re-initialised between programs. A build whose
    per-program column reset AND whose staleness check were both removed is byte-, output-
    and transcript-identical over 751 `--batch` programs, and fails **21** cases of
    `tests/cases_wasm_test.ts` — which builds ONE `WebAssembly.Instance` and compiles the
    whole corpus through it. `SELFHOST_NATIVE_ALIGN=1 deno task test` is the lifetime gate.
17. **A probe that reports at the END cannot see a sabotage that rejects EARLY**
    (D-ATOMKIND) — the accumulating-marker discipline (note 7) puts the report at the end of
    `emitProgram`, so a perturbation whose consequence is a loud `emitFail` earlier in the
    same compile silently removes its own evidence. Four tags read 0 under an all-sites
    sabotage for that reason alone and lit under a milder one that kept every consumer gate
    satisfied. When a sabotage produces 0 at a site the coverage build says is reached, check
    whether the program still reaches the report.

The first three are the same underlying mistake: assuming an arena artifact answers the same
question the string did. Check which question the site is asking, first.

## Close-out measurement (after D5-final (c), 13 slices)

Measured, not asserted. The reproducible commands are in "How to verify" and the
"Counting caveat".

| check | at e1e2ad6 (11 slices) | now |
|---|---|---|
| structural decision from a **rendered** type | 0 | **0** (the 4 grep hits are doc comments naming the retired pattern) |
| string surgery on a stored name column | 18 matches → 7 doc comments, 5 ladder fall-throughs, **6 genuinely unmigrated** | 17 matches → **9 doc comments**, **7 ladder fall-throughs** (inside a migrated chokepoint, by design; an 8th hides behind a local in `emit_collect`'s `rlMapElemValSlot`), **1 genuinely unmigrated** |
| name-keyed `table[i] == name` scans | 13 | **12** real scans (14 grep hits − 1 doc comment − 1 `!= ""` emptiness test) — nominal identity (`sNames`/`unNames`/`uVariants`), ABI identity (`cloSigKeys`), the union member-set algebra (`unMemberSet`), and the exact-match fast paths ahead of the structural keys |

### The 6, resolved: 5 migrated, 1 terminal

| item | verdict |
|---|---|
| `rlSlotsLayoutTwin`'s kind-9 arm + struct tail (×2 of the original ×4) | **migrated** (#1099) — the reachability study *constructed* the reachers a 0-firing marker had missed |
| `rlSlotsLayoutTwin`'s kind-3 arm (×2) | **migrated** — D5-final (c), `TW3A`/`TW3B`; sentinel contained inside the chokepoint |
| `compositionMapReadSlot` (×2 — the enumeration found it is two sites, not one) | **migrated** — D5-final (c), `CMPN`/`CMPL` |
| `refListElemNameOfExpr` | **TERMINAL, with a measurement.** A name PRODUCER whose output feeds an INTERN site (`rlInternName`), a name COLUMN (`fRetRArrElem`) and two NOMINAL lookups (`structIndexByName` / `variantIndexOf`). The only arena route to a name renders the recorded index, and that render **disagrees on 5 corpus files** — nominal `S` / `Cat\|Dog` vs structurally-expanded `{v:i32}` / `{meow:i32}\|{bark:i32}` — in the direction that would break the nominal lookups. It retires with the `rlElemStoredName` column, not before. |

Plus **3 sites the enumeration added** and D5-final (c) migrated: `mAssignTypeIndices`'
`rlSig` kind-3 arm and its two `rlElemHeap` kind-3 passes — the WRITE half of the pair
`rlSlotsLayoutTwin`'s kind-3 arm reads, invisible to a `mapValNameOf(rlElemName[…])` grep
because the surgery runs through a local.

### What "done" means here

The disease this program targeted — *deriving structure from a rendering* — is gone from
every layer that decides structure, representation, or ABI. Names persist for rendering,
for nominal identity, and as the fall-through of ladders whose arena leg decides first.
That was the stated terminal condition, and it holds.

**A handful of consumers stand deliberately unmigrated** across the program, each for a
reason that was *measured*, not assumed: sabotage found them unverifiable (0 firings —
`unionHasCollapsedStringMapArm`, `shapeFieldTypeCompat`'s atom arms,
`structIndexOfExpr`'s un-narrowed variant arm), or the arena artifact was shown to answer a
**different question** than the name path (`nameIsRefArray`'s reflist intern state,
`structFieldCodesEq`'s `ea != eb` identity fast path, `annShapeIndexOf`'s query-time minting,
and — the last item on the close-out list — `refListElemNameOfExpr`, whose arena render
disagrees with the stored nominal spelling on 5 corpus files). A reasoned *"this must stay
name-keyed"* converts an open item into a terminal one; that is the intended outcome of the
method, not a shortfall.

## The slice log (condensed)

The program is closed. Its slice log (the `D-*` and `B1`–`B296` sections below) was condensed on
2026-12-04 (coordinator ruling): each section keeps its heading, so a citation of a slice still
resolves, and its text is at [this commit](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1).

## Reachability study — `rlSlotsLayoutTwin`'s kind-9 arm and struct tail

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 1591](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L1591).

## SCORECARD CORRECTION — the program has been measuring the wrong thing

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 1631](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L1631).

## D-REFARR — the ref-array interior chokepoints, ANNOTATION-NODE consumers (#1105)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 1686](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L1686).

## D-TOTALITY — the DECLINE-rate map: which name fall-throughs are dead weight (#1106)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 1796](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L1796).

## D-ANNSLOT — the first name fall-throughs DELETED: the intern pass banks its row on the node

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 2008](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L2008).

## D-NARROW — the NARROWING TABLE stops storing a parsable type (#1108)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 2132](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L2132).

## D-ATOMKIND — the value-atom KIND is banked at the recorder, and 13 parses DELETED (#1110)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 2342](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L2342).

## D-ABIDEDUP + D-ATOMPAIR — the ABI tables get ONE home, and the `[]` suffix parse dies (#1111)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 2597](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L2597).

## D-ANNCOUNT — the two ANNOTATION-SPELLING member counts are banked at their producers (#1112)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 2840](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L2840).

## D-CANONWIDTH — the canon pass hands over the width it just wrote (#1113)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 3110](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L3110).

## D-UHATOTAL + D-SETID + D-TWINROW — a dead fall-through DELETED, the set ids exported, and the struct-twin rung finally gets an arena input (#1114)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 3333](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L3333).

## D-INFERRETWIDTH — the inferred-return producers hand over the width they joined (#1115)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 3623](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L3623).

## D-ELEMROW + D-UARMSLOT — the ref-list element ROW ladder, and the union ref-array ARM scanners (#1116)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 3887](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L3887).

## D-PARSETY — the parser stops throwing the type's STRUCTURE away (phase 0, #1117)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 4158](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L4158).

## D-GENBRACKET + D-PARSETY P1 — the generic-application BRACKETS, and the merge rewrites the TREE (#1118)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 4458](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L4458).

## D-ARROWTY + D-ANNRLREC — the SECOND arc: the emitter renders a type and then takes the render apart (#1119)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 4706](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L4706).

## D-CLASSANG + D-INFERRETTY — the emitter's last `<>`-blind scanners, and the inferred-return arena column measured NOT a dual (#1120)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 5016](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L5016).

## D-PARSETY P2 — the STRING-ONLY type spellings, and a rep frontier that is not a rep gap (#1121)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 5358](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L5358).

## D-ALIASREF — a one-member alias is TRANSPARENT, and the deferral note was wrong (#1122)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 5763](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L5763).

## D-UNIONGEN — a generic APPLICATION as a union MEMBER, and a union that cannot be discriminated (#1123)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 5884](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L5884).

## D-FIELDCODE — the FIELD-CLASSIFICATION tables get ONE home (#1123)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 6045](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L6045).

## D-PARSETY P3 — the emit-authority question, ANSWERED, and the fourth string-only spelling (#1126)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 6284](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L6284).

## D-ISTY — the `is`-test TYPE was already banked; the emitter stops re-classifying its SPELLING (#1125)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 6641](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L6641).

## D-CYCTY — the compiler TRAP bounded, and the emit_collect concentration AUDITED (#1127)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 6876](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L6876).

## D-ATOMKIND — the union box ABI keys on the atom's CODE, the `null` tag is a CONSTANT, and D-ISTY's declined ARROW hand-off is pinnable after all (#1128)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 7220](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L7220).

## D-ASCANON + D-RECRENDER — the `as` target joins the emitter's vocabulary, the renderer stops looping, and the checker's tree is measured TOTAL and FRESH (#1129)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 7552](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L7552).

## D-ELEMHOME + D-GAELEAF — the shape layer's FIELD SCANNER and its ELEMENT-NAME table get ONE home, and TARGET 2's premise is refuted twice (#1130)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 7895](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L7895).

## D-NULCLOALIAS + D-STARTFRAME — an ALIAS-spelled nullable closure, the start function's missing `call_ref` frame, and TARGET 2's leads re-measured (#1133)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 8263](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L8263).

## D-TSTY — `nameToTy` stops being the compiler's SECOND type parser at every positioned annotation (#1134)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 8612](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L8612).

## D-COERCEKIND + D-EQOPCODE + D-BLOCKTY + D-RESIDUE — the union CARRIER ladder stops synthesizing a spelling, the box ABI's last two kind tables get ONE home, and the `??` residual render is measured DEAD (#1136)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 8931](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L8931).

## D-ISVARTY + D-ALIASFN — the `is`-test spelling joins the ladder, and an alias-spelled FUNCTION type becomes callable (#1137)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 9388](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L9388).

## D-COLLHOME — the collection layer's FOUR grammars get one home each, and the emit_collect concentration is repriced (#1139)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 9830](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L9830).

## D-VALUNION + D-LITISKIND + D-SETONCE — the VALUE-UNION predicate stops re-splitting a rendering, the literal-`is` ladder stops parsing its own output, and each union set is resolved ONCE (#1138)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 10239](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L10239).

## D-REFARRKIND — the ref-array ladder had THREE hand-written copies in one file; the five paren arms were one value (#1140)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 10706](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L10706).

## D-UDVARTY + D-UDNEVER + D-ALIASARR + D-ISALIAS — the union DECLARATION stops re-parsing its own members, a parser is deleted, and the transparency rule's `is` spelling catches up (#1141)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 11187](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L11187).

## D-VALKIND — the union-box ATOM test stops being keyed by a KEYWORD, and the emitter's most-repeated name-keyed row lookup loses 13 of its 27 calls

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 11539](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L11539).

## D-GRAMHOME — seven more hand-copied grammars get one home each, and #1139's C2 debt is REFUTED (#1144)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 12030](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L12030).

## D-TCSCAN — the checker's type-name grammar had FOURTEEN hand-written copies; they now have ONE home (#1143)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 12405](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L12405).

## D-RETMAPSHAPE — a `return Map()` built the WRONG map struct; and the reported compiler TRAP was the LID on two silent invalid-wasm bugs beneath it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 12690](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L12690).

## D-CLASSHOME — TEN grammars in the biggest file, one home each; `emit_classify` loses 28% of its parser calls (#1146)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 13111](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L13111).

## D-TYWALK + D-FIELDREC + D-TRAPFLOOR — the emitter's bracket-depth ladder gets ONE home, the declared-FIELD record ladder gets one, and the reported compiler TRAP is FIXED (#1147)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 13375](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L13375).

## D-LITPRINT — the print gate was blind to a LITERAL member, so a boxed union it could not lower walked past it into invalid wasm; plus the grammar home is opened and its eleven conversions are measured (#1160)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 13674](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L13674).

## D-GLOBALNICHE — the un-annotated global ladder was missing FIVE rep kinds, not one; plus `annRetNameOf`/`annFnDecompose`/bare-map get their homes (#1149)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 14029](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L14029).

## D-ARROWHOME + D-GROUPEND + D-MONOHOME + D-FIELDROW — the LAST hand-written bracket ladders in `emit_base`/`emit_collect` retire, and the ann-decomposition home that was already imported gets used

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 14362](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L14362).

## D-ATOMIS + D-ATOMPRINT — a literal-union value is an i32 ATOM, and two emitter gates asked its RENDER instead: `is` compared a union-box tag against it, `print` handed it to the string printer (#1160)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 14683](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L14683).

## D-REFELEM + D-UNIONARMS — the ref-array ELEMENT pair and the union-ARM iteration each get ONE home; and `unionArmsOf`'s fall-through is NOT deletable, with the mechanism (#1152)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 15035](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L15035).

## D-PARENHOME + D-MONOTWIN — the last paren-only wrap walk loses every cross-module consumer, `emit_mono`'s private `[]`-peel twin retires, and a live INVALID-WASM miscompile is found by a failed fixture attempt

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 15410](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L15410).

## D-QUOTEWALK (filed, not shipped) + D-BANKREAD — the quote-blind grammar defect is TWO homes and 24 cells, not one home and one cell; and three checker decisions stop re-deriving a value their producer banked

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 15700](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L15700).

## D-SCALARLIST + D-ARMPATH + D-FIELDHOME — the scalar-list KIND ladder, the union-ARM field-path walk, and `emit_classify`'s SECOND definition of the shape FIELD scanner (#1155)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 16072](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L16072).

## D-QUOTEWALK/A + D-FINDFOLD — the emitter's FIND walk joins the checker's quote-aware home and is DELETED rather than aliased; the 24-cell quote-blind population closes, and a mid-slice REBASE is what took it from 15 to 24 (#1156)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 16481](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L16481).

## D-NULLITHOME + D-ARRGROUP — a literal-union alias that carries its own `| null` was FOUR deciders' blind spot and invalid wasm at every construction site; and the brief's OTHER miscompile is not about closures or nullability at all

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 16816](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L16816).

## D-ARMNAMELEG — the union-arm field-path guards were never uncovered; their NAME leg was DEAD, and a typed-IR net answers for all 356 of their positive answers (#1160)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 17172](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L17172).

## D-GROUPHOME — the emitter's LAST hand-written walk retires into the checker's home, and #1156's decline is refuted by measuring the arm it was protecting (#1160)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 17572](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L17572).

## D-STARTBLOCK — a union binding declared in a top-level BLOCK compiled to invalid wasm at 18 of 22 cells; the filed diff for it TRAPS the compiler on 12 corpus files (#1160)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 17928](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L17928).

## D-POISONARM — an unknown type name inside a union member TRAPPED the compiler; the poison rule had two holes, and completing it also closed a silent-accept and an invalid-wasm class

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 18336](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L18336).

## D-PRINTREF (filed) + D-ARMDEDUP — `print` of ANY reference is silent invalid wasm, and the union-arm splitter's DUPLICATE is deleted

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 18495](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L18495).

## D-NULBASE — the `| null` peel had a home all along, and the peel that hid a REJECT (#1165)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 18932](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L18932).

## D-PRINTREF (LANDED) + D-INTRINSHADOW — `print([])` rejects cleanly, and a user function that silently never ran (#1163 hand-off)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 19270](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L19270).

## D-SPANHOME + D-MONOPAREN + D-ARMPAREN — the emitter's hand-written type-name ladders go from FIVE copies to ONE, and the census that was blind to them is the finding

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 19704](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L19704).

## D-SHAPEFIELD + D-PARAMARR — the compiler's LAST hand-written type-name depth ladder is deleted (0 copies + 2 homes), and `emit_query` reaches ZERO

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 20124](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L20124).

## D-BAREMAP + D-CAPCALLEE — the map ANNOTATION classifiers stop splitting a rendered union, and the capture exemption becomes a POSITION instead of a name filter

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 20484](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L20484).

## PR — QUEUED DEFECTS: the numeric-literal-union alias, the two nullable-print niches, the memory-intrinsic operand context, the else-less `if` binding, the `unknown type` component, and the dead-intrinsic census (off master `b57bed0`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 20784](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L20784).

## D-SIGHOME — the `$fnsig` INTERN, written out nine times, gets one home (#1174)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 21043](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L21043).

## D-ARRELEM — the ARRAY-NAME grammar had fourteen hand-written copies in one file and only half a home; the CUT half now has one, and the census that found it is structural

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 21290](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L21290).

## PR — THE f32 CALL-ARGUMENT LEAK, the WIDE STORE WIDTHS at 14/14, the `Map()` re-assignment shape, and JS float parity in the Rust host (off master `3974381`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 21475](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L21475).

## D-SIGSKIP + D-ARRROUTE — the ONE non-inert `$fnsig` intern site gets its guard, and the ARRAY-NAME grammar leaves three more files (#5870)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 21742](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L21742).

## PR B — `annotPart` becomes a real map, the two-stage landing closes, and the METHOD-NOTE NUMBERING is found to be systemically colliding (off master `59fc905`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 22038](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L22038).

## D-FMTDECL — the census of the scoreboard's BLIND SPOT, and the two bugs living in it (#1181)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 22175](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L22175).

## D-ARRCLASSIFY — the ARRAY-NAME grammar leaves the compiler's LARGEST file: 49 hand-written copies in `emit_classify.vl` go to 3, and the peel loop gets the home it never had (#5870)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 22453](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L22453).

## D-INLAYUNION — the inlay guard reads a union as a data structure; and the canon/`annTs` staleness is MEASURED and SETTLED

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 22718](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L22718).

## D-NULBASEROW — the nullable-struct ROW comes off the annotation NODE; and two headers in `emit_rep` were measurably FALSE (#1187)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 23047](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L23047).

## D-SHAPEOPEN (#1186) — the SHAPE-NAME grammar gets the two homes it needs, and the "five spellings" turn out to be SIX spellings of THREE predicates

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 23256](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L23256).

## D-SHAPEROUTE — the fourteen sites #1186 FILED are routed, and the "routing to the walk would narrow them" claim gets its three numbers (#1189)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 23547](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L23547).

## D-PARENHOME — the PAREN grammar gets the two homes it needs, and the SPAN home's closing test is measured UNOBSERVABLE (#1189)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 23743](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L23743).

## D-GAPARAM + D-ARROWBANK + D-ELEMWIDTH — the OFF-LIST column moves for the first time since it was first measured, and the CENSUS of what is left says which of the remainder can ever move

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 24132](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L24132).

## D-PARENCLASSIFY — the seven PAREN sites #1190 filed are routed, and one of `repRowOfName`'s four consumers is measured DEAD (#1192)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 24502](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L24502).

## D-PARENDOWN + D-ARRDOWN + D-SHAPEDOWN — the home's LOCATION is inverted, not the import graph: four grammars move DOWN into `typecheck.vl` and the checker's twenty-two hand-written copies route to them (off master `f16b04f`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 24781](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L24781).

## D-ARRWIDTH + THE CANON PASS MEASURED + THE ONE-AGREED-RENDERER DESIGN — what `canonEmitName` actually does (96.9% of the time: nothing), and why the two renderers cannot replace it in EITHER direction

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 25112](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L25112).

## P1 — the render POSITION is threaded through all three producers, and the phase is proved INERT (off master `eb1eb75`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 25502](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L25502).

## D-ALIASMAP — the map-typed alias becomes TRANSPARENT, the gate its hand-off predicted does not exist, and P2 of the renderEmit design is measured UNREACHABLE from this partition (off master `b68244d`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 25791](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L25791).

## D-LITKEEP + renderEmit P2 — the canon pass stops SOFTENING an inline literal union, three of the four filed miscompile families close, and O1's guard finally gets a caller (off master `2a11045`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 26125](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L26125).

## renderEmit P3 + THE SCOPE-CHAIN WALK'S QUADRATIC — the literal arm RENDERS instead of spelling, and `fnParent` gets its inverse (off master `1863e87`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 26423](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L26423).

## D-WHOLESPELL — the checker's and the collector's LAST 18 whole-type-spelling equalities; five of them turn out to guard code NOTHING can reach (off master `a17ccaa`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 26633](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L26633).

## D-GRAMPRED — the tier BELOW whole-spelling equality: thirteen sites that ask a GRAMMAR question by indexing characters; twelve close, and two of the record's own declines are refuted (off master `2583f02`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 26814](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L26814).

## D-CLASSGRAM — `emit_classify.vl` holds the LAST of both closed tiers; the whole-spelling tier reaches ZERO tree-wide, and grading one of its zeros finds an f32 defect four slices had walked past (off master `a571a02`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 27122](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L27122).

## D-MAPSPELL — the checker's THIRD copy of the `{[K]:V}` parser, and the copies did not agree on the algorithm; the census that found it also refutes the brief's grouping and one of the record's own hand-offs (off master `a571a02`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 27385](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L27385).

## D-BRACEDOWN + D-GENAPPDOWN + D-MAPOPENDOWN — the down-move D-MAPSPELL proved was the only legal route: three grammars change MODULE, seven checker copies die, and the emitter's last complete duplicate home goes with them (off master `47f72d2`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 27687](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L27687).

## D-MODGENLT — the merge rename map's two `<`-scans route to the home D-GENAPPDOWN built; the `$fnsig` `>` is DECLINED with a liveness number, and the `tyname.vl` precondition is REFUTED by a working spike (off master `fe4e256`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 27879](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L27879).

## D-ALIASREF — the checker's largest remaining character scanner asks the PARSER instead, and the routing turns out to FIX two multi-module defects; plus #1225's narrow-after-assignment defect, whose answer is neither horn of the question (censused and graded off `fe4e256`, rebased and re-gated on `e3d8786`, which does not touch `typecheck.vl`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 28024](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L28024).

## D-TYNAMEHOME (phase 0) — the type-name grammar gets its OWN MODULE: a leaf with zero imports, 21 bodies, and not one call site touched; plus the strongest instrument in the program measured BLIND to the code it was pointed at (off master `5a1f30d`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 28363](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L28363).

## D-TYNAMEHOME (phase 1a) — the two largest consumers ask the LEAF directly; and an import re-point buys the strongest instrument this program has for free: the compiler's OWN BINARY is byte-identical (off master `f31f793`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 28594](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L28594).

## D-TYNAMEHOME (phases 1b + 1c) — the last seven consumers re-point, BOTH republishing lines empty, and the three-hop chase leaves the tree; the binary is byte-identical again (off master `63a73d7`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 28789](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L28789).

## THE DISCOVERY CENSUS, POST-#1236 — a STRUCTURAL instrument, its false-positive controls stated as CONSTRUCTION, and the number with its denominator (measured at master `cf24c6e`; this slice edits only this file)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 28974](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L28974).

## D-GAERAWFIELD — the canon pass has no SCOPE, so it resolved a generic alias's own type PARAMETER; a sidecar closes 116 cells and the suppression alternative is measured WORSE (censused and graded off `cf24c6e`, rebased and re-gated on `8ff5fd4`, which touches none of these files — every reading below reproduced identically on both)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 29280](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L29280).

## D-GAESTRUCT — the shadow residue closed by ONE structural walk, and the SECOND half nobody was looking for (#TBD)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 29343](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L29343).

## D-GROUPINNER + D-ARRRAWCLASS — the group-interior CUT gets a home and `emit_classify`'s ten copies route to it; and the `arrElemNameRaw` copies in that file are FOUR, not the census's two (off master `381cd51`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 29524](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L29524).

## RESERVATION-SCAN AUDIT (2026-07-27) — the family after #1240/#1241 is NOT closed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 29747](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L29747).

## W1's REMAINDER + the FuncDecl shadow gate — the group-interior cut's last six copies route, and `monoDeclAnnName` widens to the gate its own header already claimed (off master `f425023`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 29946](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L29946).

## W1's LAST SHARE + the NARROWED-GUARD BINDING miscompile — `typecheck`'s six route (the census split one operand's two spellings), and #1247's in-source note becomes a 440-cell grid with an anchor (off master `ea1767d`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 30175](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L30175).

## The COLLECTOR learns both narrow propagations — #1250's diagnosis applied and re-graded, and an independent second derivation of #1252's f32 cell-width rule (off master `173367f`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 30389](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L30389).

## THE ROUTING ENDGAME — W2 / W3 / W4 / W7 / W8, the leaf's TENTH consumer, and the DECISIVE INSTRUMENT measured BLIND to every family it was pointed at (off master `17eb646`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 30538](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L30538).

## W14 + THE TWO HELD-FILE RESIDUES — the FIELD-COLON cut gets its home, W2 reaches zero copies, and the "~60 single-writing floor" is REFUTED from the census's own table (off master `f84fa8b7`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 30865](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L30865).

## D-SPLITDOWN — the census's W13 "single-writing" row held ONE operation written THREE times; the SPLIT home moves to the leaf and all thirteen sites reach it (off master `11de7dfe`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 31206](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L31206).

## W14's LAST TWO — the held-file residue closes, the FIELD-COLON cut reaches ZERO copies, and the routing programme's TERMINAL RESIDUE is stated (same branch, off master `11de7dfe`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 31354](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L31354).

## D-TYNAMEHOME PHASE 2 — the long-queued location move lands; the residue table's own cost line named the WRONG THREE FILES, and the resolver says which (off master `58880167`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 31533](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L31533).

## THE TWO STALE FIXTURE HEADERS #1258 LEFT BEHIND — and `tests/` turns out not to be fmt-managed at all (same branch, off master `58880167`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 31722](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L31722).

## D-TYNAMEHOME PHASE 2's REPUBLISHING LINE COMES OUT — the follow-up filed in three places is discharged, and the resolver census reproduces to the column (off master `39b95f43`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 31775](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L31775).

## renderEmit P4 + THE DISAGREEMENT CENSUS RE-DERIVED — the alias arm stops re-parsing its own render, and the canon-only class turns out to be ONE rule (off master `b907f2ad`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 31878](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L31878).

## renderEmit P5 — the THREE render-then-re-canon sites become ONE, the outer canon is proved LOAD-BEARING at all three, and B2's 194 is decomposed (off master `8c22fa06`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 32158](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L32158).

## renderEmit P6 — T's canon-only half converts, and it is 18 of 19 plus a SECOND ANCESTRY BIT the design said nothing needed (off master `2a7a2d85`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 32466](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L32466).

## The FUNC-NESTED alias family — canon's VERBATIM region comes out, and `RC_UNDER_FUNC` goes with it (off master `63d0c3f6`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 32783](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L32783).

## TYPED-IR P1 — the mono-clone coverage hole is MEASURED AT ZERO, and #1267's G class turns out to live in the CHECKER: the generic APPLICATION gets a nominal record (off master `01b97c8a`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 32963](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L32963).

## D-PINCOL — W11 retired: the pin gets its own column

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 33254](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L33254).

## D-DECLPARAM + D-CANONTS — the SOURCES arc opens: W10 re-derived, the canon/tree invariant closed, and the DECLARATION half taken (off master `4607bf9b`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 33442](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L33442).

## D-MAPKEYDIAG — W10 row 5 taken: the checker's last rendered-map re-parse becomes a LEFT-SPINE descent; and the sketch's `tsLeafTy` is REFUTED by a sabotage witness (off master `3252d1df`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 33696](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L33696).

## D-SLOTARENA — the EMIT-side frontier re-derived, and `emit_rep`'s hottest `resolveAnnot` caller stops asking: the row's arena index was already banked, one rung too low (censused and graded off master `01dfb205`, rebased and re-gated on `75ff7198` — D-MAPKEYDIAG, which touches none of these files; §7 row 5 is the one line the rebase moved)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 33859](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L33859).

## D-MAPKEYDIAG's FILED RESIDUE DISCHARGED — the key PROBE stops clobbering the `unkTyPart` bank, and the binding site joins the other four annotation sites (off master `75ff7198`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 34096](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L34096).

## D-MAPNODETY — bucket 1a re-derived and the filing REFUTED: `fieldElemTyIxOfName`'s biggest population is not the D5 bridge but a map-value QUERY, and two of its five node-holding callers route (censused and graded off master `61291c9c`, rebased and re-gated on `771abe09` — #1292, a checker-side Set/`.add` fix; the retirement DELTA is identical on both bases)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 34203](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L34203).

## D-CANONFOLD — the CHECKER-side frontier re-derived per bucket: canon's last whole-annotation re-parse asks the tree, and THREE of the four filed buckets are refuted rather than taken (off master `771abe09`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 34437](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L34437).

## D-REPELEMTY — bucket 1b re-derived: `repElemKeyOfName` is 83% an INTERNER, its filed "two callers" are twenty-seven, and the arena rung that ships is equal by CONSTRUCTION rather than by measurement (off master `7f01b944`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 34782](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L34782).

## renderEmit P1 — Lsoft: the OWNER RULED (soften). The STRUCTURAL renderer unifies with canon; the NOMINAL one is BLOCKED by a defect the twin row was hiding (off master `ab1ccc7a`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 35193](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L35193).

## D-INLINESHAPETY — the 1c emitter filing re-derived: `sTyIxOfName`'s "one call site" is one FUNCTION with six CALLERS, and only 14 of its 1,064 resolutions hold the column; plus two MINT hints, two FIND twins, and a sidecar that is refuted for having two producers (censused and graded off master `ab1ccc7a`, rebased and re-gated on `839dc9a0` — #1296, Lsoft, `typecheck.vl` only; §5's DELTA is identical on both bases and §5a is the second reading)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 35533](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L35533).

## D-MVSLOTFIND — the 4,677-reach FIND bucketed by CALLER: 61% is the two blocked MINTs re-measured, and the largest routable row in the emitter was one missing accessor on the narrow stack (censused, dual-written and graded off master `7afa0c1b` — #1297, rebased and re-gated on `cf8746f3` — #1298/#1299, `compiler/format.vl` only; the retirement is identical on both bases, row by row and site by site)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 35885](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L35885).

## renderEmit P1's REVERSAL — Lsoft: the OWNER RE-RULED (PRESERVE). Both checker producers unify on the alias, the census's Lsoft class reaches ZERO on B1, B2 AND B3 — and the EMITTER holds a THIRD copy of the soften rule that blocks four corpus cells (off master `839dc9a0`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 36198](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L36198).

## renderEmit P1's REVERSAL, COMPLETED — the FOURTH producer of this vocabulary was a CONSUMER with a CLOSED atom vocabulary, and it turned the last blocked cell into invalid wasm. All four legs ship; the corpus's only remaining move is a union-box TAG renumbering, which is the duplicate row disappearing (off master `3ae713e4`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 36570](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L36570).

## POST-PRESERVE P1 — the B2/B3 frontier re-derived at the completed ruling: B2 turns out to be a SUBSET of B3, the G class is ZERO, and the largest ACTIONABLE row in the residue was ONE GROUPING PAREN that cost two heap types and a silent invalid module (off master `c7301d3a`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 36960](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L36960).

## LINSOFT — the RENDERERS learn the un-aliased inline literal union. The class reaches ZERO on B2 and B3, the registration key that moved was a STRUCT ROW (measured, one heap type), and the position sweep found the slice's own REGRESSION before the corpus could (off master `81f47aaf`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 37357](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L37357).

## LITUNION COMPACT REP — the door the PRESERVE ruling opened, walked through and MEASURED: the allocation rationale is refuted by the string POOL, and the correctness population underneath it has one root cause (`valueAtomKind` has no litunion code) that two 13-site coercion censuses could not see (design-first, off master `5e59abdf`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 37740](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L37740).

## SLICE C — a union of literal unions IS one. The filing said "only the render has to move" and that is REFUTED: the CHECKER's annotation-union arm never flattened a member either, and moving the render ALONE is 12 cells DOWN (off master `1f7b4fc7`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 37845](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L37845).

## SLICE A — the atom→box STORE boundary. The emit leg is ONE branch; the RESERVATION SCAN is the slice, and the FIRST GRID COULD NOT SEE IT because the oracle reserved the frame (off master `b7566067`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 38077](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L38077).

## TRANSP — the class's OWN duplicate row was in the bucket the filing called "by design", the 26 twin rows are a DIFFERENT class (they share no file with TRANSP), and the ruling that forbade the fix names the row that has to go (off master `8970dea6`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 38282](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L38282).

## THE INFERRED-UNION DUPLICATE, AND S-WIDEN — the "17 rows" is 11, the duplicate was holding up an `is` SPELLING nothing else provided, and the widening the last slice filed ships with a 608-cell guard (off master `8b7679c6`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 38566](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L38566).

## THE TWIN-ROW RESIDUE RE-DERIVED BY PRODUCER — the filed "array literal" is not one, the gate that let the duplicate back in was BACKWARDS, and the `is` spelling turns out to have a THIRD reader (off master `187869b7`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 38871](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L38871).

## D-ARRUNIONELEM — #1310's FILED CAPABILITY TAKEN: the un-annotated array literal of union elements. The filing's root cause holds, its ONE-arm remedy does not — the rule needs FOUR producers to agree, and the classifier order that made the fourth necessary had never been able to overlap before (off master `154e14f8`, rebased and re-gated on `0ab94642` — #1318, which touches no `compiler/*.vl`; every reading below reproduced identically on both)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 39121](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L39121).

## D-PARSEUNIT — bucket 1a re-derived on `a688dc6e`, and the UNIT the whole emit-side scorecard ranks by is 80% MEMO HITS: `resolveAnnot` reaches are not `annotResolve` parses, and separating them inverts the frontier's rank order (census only; no `compiler/*.vl` change)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 39417](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L39417).

## D-DECLRUNG — the parse unit needs a THIRD column: a parse that MINTS NOTHING. Row 1 is 100% at the INTERN and its one arena-neutral shortcut is REFUTED by a newtype; the same shortcut takes 219 of row 6's 228 and 12 of row 7's 180 (off master `fc700b67`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 39609](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L39609).

## D-PRIMLEAF — row 4's parses are 65% ONE KEYWORD CLASS: the PRIMITIVE leaf answers before the annotation grammar, the canon recorder stays refuted (by REP now, not by spelling), and the corpus A/B is proved BLIND to the value it certifies (off master `b3d61549`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 39813](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L39813).

## D-ROWS12 — the frontier's two remaining rows are BOTH untakeable, and the by-TEXT bucket that took row 4 says so in one table: row 2 has NO arena-neutral parse at all, and 88% of row 1's is the rung already refuted here BY NAME (off master `1d3a8559`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 40078](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L40078).

## D-MONOPINIX — bucket 3 taken: the filed 63 is EXACT and so are its six spellings, the unit is RESOLUTIONS rather than calls, and 25 of the 63 were MINTING a duplicate `TyArray` nobody kept (off master `9fec8d24`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 40280](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L40280).

## D-CHECKPARSE — the CHECKER side bucketed for the first time, and the row the frontier ranks it by is 17.3% of it: the other 14,741 parses never pass the memo. 17,832 of 17,834 are SPELLING-TREE walks, the checker reads 23 type STRINGS in the whole corpus, and its one takeable route is a resolution the `is` node already banks (census only; off master `1fa7eca7`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 40488](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L40488).

## D-MTRQUOTE — row 5 taken: the two quote rules now agree, and the "BEHAVIOUR DIFFERENCE" that made it row 5 is REFUTED — `modTypeRenamed`'s quote arm is unreachable on any program that compiles

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 40851](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L40851).

## B4 — the row that reads ZERO in the parse column, taken: the mv row's value type is the slot FIND's OWN resolution. The filed 685 reconciles EXACTLY as `725 calls − 40 rung-1 − 274 rung-2`, so the row did not shrink — the chokepoint the census measures at moved below two thirds of it (off master `d6b8de0e`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 40960](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L40960).

## D-FIELDROWMINT — B3's mint column, measured at last: 206 of the row's 220 parses MINT, and 83 of the 84 the filed remedy can actually reach. The gate HOLDS, B3 is blocked on REP grounds, and the reason the answer inverted is that #1331/#1332's own rungs ATE the arena-neutral population (census only; off master `6ef19f67`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 41164](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L41164).

## D-FLOORREAD — the "~60 single-writing floor" re-derived by READING THE BODIES, as #1259 said the next census must. It is not 60: the site population is 38, the distinct operations are 22, and 8 of the 22 are re-writings of a home the file ALREADY IMPORTS. The routing-irreducible residue is 12 (census only; off master `6ef19f67`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 41315](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L41315).

## D-FREEROUTE — D-FLOORREAD's four cheapest rows taken. TWO of the four were free, one is a strict TIGHTENING with an empty divergence class, and row 4 was NOT a disagreement between two writings of one operation: it is one LADDER under two NAMED predicates, and the copy was a third site writing one of them out. Compiler wasm 1151503 → 1151304 (**−199 B**)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 41499](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L41499).

## D-NWBRANDKEY — B10's mechanism is the NEWTYPE BRAND, not a stale memo. The proposed stamp moves ZERO of the 28 disagreements, re-mints 12 duplicate arena entries, and moves `T.tys` on 5 corpus files

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 41584](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L41584).

## D-ISBANK — B1a taken, and the column that separated it was SYNTACTIC. The mint-free half of the `is` triple resolution is exactly the bare-NAME half — one field of the node the reader already holds — so 2,876 of the corpus's 4,851 reader parses and **12,931 of 12,931 on the compiler's own source** now read the bank, with `T.tys` byte-identical on every file. The blocked half is measured by building it: it moves the arena on **229 of 1,735**

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 41746](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L41746).

## D-B6THREAD — B6 re-derived: the filed "18 of 1,064" is unsourced and the pair "14 / 1,050" is TWO UNITS of one population, the remaining threading population at row 2 is the NODE bank and it mixes the two vocabularies WORSE than B5's own site (215 of 299 on index, 13 of 299 on the consumed key), and the one route that is clean was filed blocked on a HOIST THAT DOES NOT EXIST (off master `b3314a04`)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 41981](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L41981).

## B8 / D-MONODUP — `nameToTyReal` re-derived on the WHOLE pipeline: the row's four filed callers are THREE, the checker side is 34 parses in 1,988 files, and 599 of the emitter's 4,540 were the SAME (node, name, pin) triple resolved twice, one line apart

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42205](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42205).

## B9 / D-UNIONARM — the union-rejoin arm probed to a NEGATIVE, and a check-clean INVALID WASM found beside it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42379](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42379).

## B10 / D-TPGRID — the four remaining arms probe CLEAN across a 108-cell grid, and the grid's first version was BLIND

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42470](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42470).

## B11 / D-MONORET — the remaining re-parse frontier, sited; the type-level return substitution EXISTS, agrees 72%, and is not safely convertible yet

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42534](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42534).

## B12 / D-HANDOVER — the rule the four conversions and the one regression all obey: HAND OVER A RECORDED TYPE, BE WARY OF A CONSTRUCTED ONE

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42611](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42611).

## B13 / D-UNIONREJOIN — B9 closes, and it needed BOTH halves; neither moved anything alone

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42679](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42679).

## B14 / D-AXES — three more axes swept, no new holes; and the map-KEY assumption checked rather than trusted

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42746](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42746).

## B15 / D-FRONTIER — the final frontier, sited and priced; and why the last 149 are not worth a design

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42802](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42802).

## B16 / D-CENSUSCLOSE — the original 68-site concat census, closed: the largest bucket is RENDERERS, and the one hot re-derivation buys nothing

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42860](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42860).

## B17 / D-HUNTEND — five sweeps, 85 cells, no holes: the defect hunt is exhausted on constructible axes

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42940](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42940).

## B18 / D-CENSUSREST — the four buckets B16 skipped, and the one join-then-split it hid

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 42991](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L42991).

## B19 / D-UNIONFLAT — the census's only round trip is not one, and B18's explanation of it was invented from a length

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43031](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43031).

## B20 / D-LETTYPE — B15's declined m0 was declined on a wrong price, and the SABOTAGE CONTROL is what made the conversion checkable

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43078](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43078).

## B21 / D-NESTARR — the last un-taken re-parse, and the check-clean invalid wasm found by trying to widen a fixture

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43157](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43157).

## B23 / D-GATEPOP — a green gate is only evidence for the sites its population reaches

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43243](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43243).

## B22 / D-CENSUS2 — a fresh census, and its one TRIVIAL rating that the source refutes

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43276](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43276).

## B24 / D-CLOTAG — a render that stands in for a hash-cons is NOT always replaceable by one, and the measurement that said otherwise could not have seen it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43303](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43303).

## B25 / D-REVFIND — three of this run's findings came from REVIEW, and none of them from a sweep

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43391](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43391).

## B26 / D-RUNGMAP — the census's biggest item, MEASURED: the rung→arm map, its one ambiguity, and why the map is not yet shippable

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43428](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43428).

## B27 / D-RUNGCONTRACT — B26 corrected: its arm list was short, its rung 0 was three things, and the "needs new discrimination" exception needs none

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43520](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43520).

## B28 / D-PRIMNAME — the largest apparent target in the tree is not one: VL's own literal-union rep already made it an integer compare

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43621](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43621).

## B29 / D-SPACEDREN — the recorder banks a SPACED render and the emit-side predicates are written for the spaceless one; one arm has been dead for it all along

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43690](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43690).

## B30 / D-MULTIPROD — a name COLUMN fed by many producers has no single arena dual, and that is why the union arms resist conversion

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43762](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43762).

## B31 / D-PROCBLIND — the corpus sweep cannot see cross-program state, and it reported a clean run on a build with 20 failing tests

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43824](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43824).

## B32 / D-PROBECTX — three probes in a row measured the wrong thing, the same way: the predicate under test was embedded in a context and the probe dropped it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43890](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43890).

## B33 / D-LADDERPLAN — the ladder has TWO BODIES, which turns three of B27's blockers inert; and the remaining conversions, ordered

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 43942](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L43942).

## B34 / D-SLICE2 — B33's own population claim is wrong in BOTH directions, and slice 2 as specified would introduce the bug slice 4 exists to avoid

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44052](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44052).

## B35 / D-POSDEP — the remaining struct arms are blocked by the RENDERER, not by the ladder: a producer cannot predict what its own render will contain

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44150](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44150).

## B36 / D-PRESERVE — the property that blocked two slices is PRICED, and it is three emitter ladders, not a design change

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44225](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44225).

## B37 / D-LITUNIONREP — B36 under-priced it: the two ladders CAN be taught structurally, and the residue is invalid wasm, not a reject

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44304](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44304).

## B38 / D-CLOELEM — `nameIsClosureElem`'s consumers, measured: the arena and the name disagree on 7 files, and the arena is RIGHT — which makes it a behaviour change, not a conversion

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44374](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44374).

## B39 / D-VARSIDE — the variant table's missing sidecar, diagnosed: DECLARED unions have no arena member column at all, and giving them one moves 90 corpus rows

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44421](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44421).

## B40 / D-RLROUND — the ref-list round trip measured: 70 files, 0 divergences, and an obligation I could not discharge

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44488](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44488).

## B41 / D-STEP1NULL — B37's step 1 is not merely undividend, it is UNOBSERVABLE; and its two ladders are not one step

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44546](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44546).

## B43 / D-SINKFIRST — B42 had the order backwards: the atom rep is broken at its sinks, so widening into it is a net loss (#1536, closed unmerged)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44616](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44616).

## B44 / D-HOFGATE — delete-the-arm is a ONE-DIRECTIONAL probe, and it hid a widening (#1538)

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44698](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44698).

## B45 / D-SINK1 — the first sink closes, and the twin was predicted instead of discovered

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44795](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44795).

## B46 / D-SINK23 — two more sinks close, and the fourth turns out not to be a sink at all

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 44900](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L44900).

## B47 / D-SINK4 — the predicate that decides a rep is the predicate its consumers must ask

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45011](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45011).

## B48 / D-NULPOS — six positions measured, three broken, and the obvious fourth fix was inert

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45128](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45128).

## B49 / D-SHADOWRES — the shadowing hole closes for all six sinks, and a much quieter bug was underneath it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45218](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45218).

## B50 / D-ARRLIT — one symptom, two causes, and the element ORDER tells you which

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45316](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45316).

## B51 / D-ASSIGN — four targets, one cause, and the error text said so before any code was written

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45415](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45415).

## B52 / D-MAPKEY — 17 askers, 2 convertible, and both are unreachable

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45505](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45505).

## B53 / D-NULSTRLIST — a half-converted predicate finishes, and this one is actually reached

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45559](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45559).

## B54 / D-RETNULL — the trap was recorded before the code was written, and it was real

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45592](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45592).

## B55 / D-SIZING — the remaining work is 129 sites, not five, and B52's own count was wrong

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45641](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45641).

## B56 / D-REFLISTKIND — two rungs convert with 23 rows of evidence, one must NOT, and one measures dead

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45703](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45703).

## B57 / D-CHAINSTEAL — monotone flags are not a monotone chain, and a dead guard was load-bearing

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45754](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45754).

## B58 / D-DEADPRED — three zero-caller predicates removed, one of them a documented landmine

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45810](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45810).

## B59 / D-HEADERBODY — a header describes intent; the arms describe behaviour

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45857](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45857).

## B60 / D-RECIPE — what separates a conversion that lands from one that reverts

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45890](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45890).

## B61 / D-BOOLRET — three sites, recipe-clean, and unreachable by every instrument

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 45983](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L45983).

## B62 / D-BOOLANN — the surface is 4 clean sites, not 123, and a screen said so before any build

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46031](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46031).

## B63 / D-KEYEDSPAN — an UNKNOWN resolved by reading, and the width matched rather than widened

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46102](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46102).

## B64 / D-NULCLO — the paren question did not need answering, and the site is live

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46149](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46149).

## B65 / D-STRUCTIDX — the nominal-index family splits, and the fallback sabotage is the informative one

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46188](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46188).

## B66 / D-RESIDUE — the first residue numbers, and they run opposite to the assumption

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46230](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46230).

## B67 / D-RESIDUE2 — the family is four name tests, not a dozen, and two of them answer oppositely

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46273](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46273).

## B68 / D-RESIDUE3 — the family, measured out

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46309](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46309).

## B69 / D-INFERRET — a "threading prerequisite" that was already threaded, and the first 0-and-0

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46342](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46342).

## B70 — the sabotage separator cannot see liveness, and #1120's non-duality does NOT reach this question

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46391](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46391).

## B71 — the conversion was WRONG, and the corpus could not have told me

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46457](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46457).

## B73 — the re-measurement queue, and a shipped conversion that was a live regression

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46584](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46584).

## B74 / D-INFERRETNULL — the second inferred-return reader, and a control that proved the wrong caller

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46726](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46726).

## B75 — the queue closed out, and the fixture written to pin an arm found a miscompile instead

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46843](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46843).

## B76 — the rollback that popped two of five columns, and a rationale that protected nothing

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46900](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46900).

## B77 — the top-ranked conversion was a DECLINE, and the corpus already held the proof

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 46953](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L46953).

## B78 — the map annotation's two halves now read from the same place

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47006](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47006).

## B79 — the site that "needed a fixture first" was hiding a check-clean miscompile

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47047](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47047).

## B80 — a minting flag that answered "" for "I have no annotation", found by screening the modules nobody had screened

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47163](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47163).

## B81 — the conversion that was "provably safe by construction" was neither, and the corpus could not have told me

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47213](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47213).

## B82 — the arm-liveness map, and the one conversion in the family that could be measured

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47280](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47280).

## B83 — the goal's literal sentence, and the first site that matched it exactly

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47331](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47331).

## B84 — the rest of `monoArgTyName`'s render-then-test rungs, and a render that stays

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47385](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47385).

## B85 — liveness-first, applied as a filter: three candidates screened, one converted

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47432](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47432).

## B86 — the same softening, the same narrowing, and the opposite outcome from its own sibling

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47483](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47483).

## B87 — one build per site, and a method note of my own that was wrong

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47528](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47528).

## B88 — the goal's literal shape, counted

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47578](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47578).

## B89 — width is part of a predicate's identity

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47644](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47644).

## B90 — what is actually left, counted rather than quoted

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47686](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47686).

## B91 — B-1 scoped: do for the union registry what D-SLOTARENA already did for structs

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47753](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47753).

## B92 — B-1 step 1 done, and the coverage number that decides step 2

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47813](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47813).

## B93 — B-1 step 2 opened, and the first caller threaded turned out to be inert

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47856](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47856).

## B94 — step 2 collapses to one line, and a correction: #1586 shipped docs only

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47912](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47912).

## B95 — the bottom: the arena has no canonical identity, and that is why the last name tests are names

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 47976](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L47976).

## B96 — hash-consing REFUTED: the arena is non-canonical on purpose, because union identity is NOMINAL

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48039](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48039).

## B97 — B96 corrected: nominal identity is not the same thing as a STRING identity

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48109](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48109).

## B98 — both reader shapes measured, both rejected, and why the string survives here

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48161](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48161).

## B99 — the union question, answered with no spelling at all

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48234](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48234).

## B100 — the next site measured, and the gap is a REPRESENTATION mismatch, not an identity one

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48292](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48292).

## B101 — the representation gap is closable, and it is not "re-implementing the renderer"

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48337](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48337).

## B102 — the param ladder declines, and the softening has a POSITION rule

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48386](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48386).

## B103 — the struct companion, and structs turn out NOT to need the union's split

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48440](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48440).

## B104 — B88's census was short by five, and the variant registry gets its column

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48476](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48476).

## B105 — variants are NOMINAL: B103's inference was wrong, and B104 shipped it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48532](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48532).

## B106 — the disagreement was in the QUERY, not the reader

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48587](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48587).

## B107 — the variant param rung declines, and the cause is member dedup

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48631](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48631).

## B108 — the same dedup, surfacing as a false reject

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48692](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48692).

## B109 — the decline confirmed, the prescription corrected

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48733](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48733).

## B110 — the param reject ladder is a representation question, and the rep answer is TOTAL

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48803](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48803).

## B111 — the cascade is live, and 94% of what reaches it already has a structural answer

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48867](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48867).

## B112 — the five scalar rungs converted, and the rung that makes it possible

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48925](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48925).

## B113 — the string rung converted, and the other three diagnosed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 48993](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L48993).

## B114 — the union rung: the registry was the wrong thing to match against

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49066](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49066).

## B115 — the struct rung converts with NO remainder

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49137](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49137).

## B116 — the array rung, and the ladder's name readers are down to two files

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49186](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49186).

## B117 — the ladder finishes, and the parser had the answer all along

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49240](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49240).

## B118 — the return-slot variant rung, and `emit_sections.vl` stops rendering types

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49310](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49310).

## B119 — the substring scan, and two of my own measurements were wrong

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49368](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49368).

## B120 — monomorphization's "does this mention T" stops re-parsing the rendering

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49430](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49430).

## B121 — the three-module survey

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49464](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49464).

## B122 — the map-value question reads the arena, and a render that was never read

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49491](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49491).

## B123 — the ref-list slot declines: a newtype's brand and base are one Ty

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49531](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49531).

## B124 — the checker's value-union test, and a dual that had been waiting for its caller

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49587](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49587).

## B125 — `emit_classify`'s first spelling-tree reader, and a twin that looked right and wasn't

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49637](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49637).

## B126 — the second arrow scan, and why it is not the first one

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49687](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49687).

## B127 — the inline-shape guard, and the arena being WRONG for a spelled question

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49723](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49723).

## B128 — the remainder is a LAYER, not a list

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49777](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49777).

## B129 — the f32 rung joins its siblings; the local-i32 rung declines for the fourth time

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49848](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49848).

## B130 — the nullable-boolean list rung, and a rung that is inert

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49896](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49896).

## B131 — `variantRowOfTy` answers about a DECLARATION, not a type

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49933](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49933).

## B132 — the nullable-scalar-list minting rung, and what bucket 4 actually costs

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 49978](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L49978).

## B133 — the array minting rung: two twins, two different wrongs, and where B108 actually lives

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50032](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50032).

## B134 — correcting B132: bucket 4 IS incrementally verifiable

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50083](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50083).

## B135 — the obvious fix for B108 makes it worse, measured

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50130](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50130).

## B136 — the param ladder's last remainder dissolved itself

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50174](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50174).

## B137 — re-measuring B133, and a probe-shape error that undercounts

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50214](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50214).

## B138 — auditing the shipped conversions against B137's probe error

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50264](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50264).

## B139 — where the spelling tree is NOT available, measured

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50302](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50302).

## B140 — the spelling tree answers about the PRE-canon annotation

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50349](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50349).

## B141 — canon's banked type, and a sibling that had stopped declining without noticing

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50397](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50397).

## B142 — canon's banked TYPE is canon's answer without canon's string

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50447](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50447).

## B143 — `paramString` converts, and the "softened name is RIGHT" family opens

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50497](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50497).

## B144 — `letIsF64` and `letIsI64`, and the family closes

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50543](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50543).

## B145 — bucket 1 re-tested against canon's columns, and it holds

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50592](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50592).

## B146 — the boxing receipt already existed, and B107 falls

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50636](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50636).

## B147 — the array rung against every receipt, and a label B137 got wrong

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50689](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50689).

## B148 — bucket 1 fully enumerated against the receipts

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50749](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50749).

## B149 — `emit_rewrite.vl` stops parsing union spellings

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50795](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50795).

## B150 — the small modules re-read, and they are clean

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50836](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50836).

## B151 — the newtype receipt existed too, and bucket 1 goes to 2 of 3

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50885](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50885).

## B152 — bucket 2 dissolves: the tables were never name-only

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50944](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50944).

## B153 — why bucket 4 exists: field annotations carry no recorded type

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 50994](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L50994).

## B154 — correcting B153: field annotations ARE stamped

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51052](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51052).

## B155 — bucket 4's core chain, traced to a root that is already declined

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51102](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51102).

## B156 — bucket 4's first kind, converted where it exists

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51157](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51157).

## B157 — the inline-shape variant HAS its type; the missing piece is a ty-keyed field coder

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51199](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51199).

## B158 — correcting B157: `fieldCodeOfTy` exists, and the variant shape now uses it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51252](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51252).

## B159 — `anonFieldCode`, a render-then-test with the node in hand

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51310](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51310).

## B160 — the `nodeTyName` walk, completed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51353](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51353).

## B161 — every path walked to a terminus

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51399](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51399).

## B162 — the behaviour decline re-tested against the tree, and refined

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51449](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51449).

## B163 — the behaviour decline's stated reason, measured and corrected

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51499](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51499).

## B164 — the behaviour decline falls: 152 lines of name walking deleted

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51549](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51549).

## B165 — the array rung converts, and the xfail's error moves to its real cause

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51594](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51594).

## B166 — the last site, and the reader that would have to exist

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51646](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51646).

## B167 — the last site, measured to its actual cause: an unsound hint, caught by the gate

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51696](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51696).

## B168 — the last site converts: ask the arena for the FIELD SET, not for a spelling of it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51767](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51767).

## B169 — porting the coder's arms, one gate at a time

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51841](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51841).

## B170 — the struct arm, refuted three ways, and a measurement that nearly lied

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51886](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51886).

## B171 — the ref-list arm, and what "any other" means when you arrive from the arena

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51935](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51935).

## B172 — the rest of the ref-list family, and the site's floor

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 51971](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L51971).

## B173 — the site, fully characterised: what the render still does that the arena refuses to

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52000](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52000).

## B174 — the map-value gate, and two void measurements caught before they shipped

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52044](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52044).

## B175 — the map gate's array arm

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52082](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52082).

## B176 — B170 was right about the symptom and wrong about the cause

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52099](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52099).

## B177 — three arms, two inert, one that took six files

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52138](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52138).

## B178 — the map field, and what the last two are

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52173](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52173).

## B179 — the collapsed-union false reject, fixed by not restoring the union

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52203](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52203).

## B180 — a compiler CRASH, and what the bisect said about its bug report

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52242](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52242).

## B181 — the crash family's real cause: `emitFail` does not stop the pass

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52282](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52282).

## B182 — the class, retired: a recorded failure now stops the pass

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52323](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52323).

## B183 — the false reject under the crash family, three layers down and not fixed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52357](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52357).

## B184 — B183 was wrong twice, and flipping the kind makes it worse

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52392](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52392).

## B185 — the struct row works and is still wrong, and a worse bug found beside it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52429](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52429).

## B186 — the map gate's struct arm, picked by census

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52471](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52471).

## B187 — the map gate's union arm, and the guard that was never in the way

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52499](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52499).

## B188 — the nullable arm, and the shape of a branch worth porting

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52541](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52541).

## B189 — where the programme actually stands

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52580](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52580).

## B190 — the leniency claim, tested: right conclusion, wrong reason

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52625](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52625).

## B191 — the render at `structIndexOfTypeName`'s caller: 32 -> 0

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52673](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52673).

## B192 — the map gate's own refusals, ported faithfully

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52712](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52712).

## B193 — the value-union arm, and the difference between copying and paraphrasing

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52749](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52749).

## B194 — the render that was never read, and the guard hidden inside it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52788](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52788).

## B195 — the render that was only a gate, and what the census says the rest of them are

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52839](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52839).

## B196 — the second `structIndexOfTypeName` consumer, in three lines

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52872](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52872).

## B197 — three shapes of render-removal that a reach probe cannot see

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52899](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52899).

## B198 — every renderer triaged, and the surface that is actually left

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52933](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52933).

## B199 — "architectural" was a claim about what I had not looked up

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 52972](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L52972).

## B200 — the 151 was a RENDER count; the decision count is 9

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53036](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53036).

## B201 — the third item, and the first decline that survived measurement

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53083](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53083).

## B202 — censusing DECISIONS instead of renders, and what it leaves

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53152](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53152).

## B203 — a decline path is not a finished site; one of them is now gone

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53204](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53204).

## B204 — the richest site went to zero, and the `?` retry retired itself

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53249](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53249).

## B205 — a per-file reach counter cannot see an arm that fires SECOND

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53298](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53298).

## B206 — the "measured floor" was the wrong function's refusal

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53343](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53343).

## B207 — the last census site, and a union that the render collapsed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53397](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53397).

## B208 — the first conversion measurement REFUSED, with a check-clean invalid module to prove it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53460](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53460).

## B209 — the last census site was not unreachable, only unreached by the routes I tried

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53518](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53518).

## B210 — the census under-counted, and B209's "zero" is withdrawn

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53573](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53573).

## B211 — the closure-element predicate, and three attempts at one partition

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53616](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53616).

## B212 — three predicates, one probe, and the reading that was wrong again

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53673](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53673).

## B213 — measure the FINAL answer when a later guard can overturn the one you changed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53723](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53723).

## B214 — the empty-array-literal element name, and `structIndexOfTypeName` leaves `emit_collect`

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53774](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53774).

## B215 — the last unmeasured census site, and the wrong column again

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53816](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53816).

## B216 — the census grew a third time, and the `monoArgTyName` family is what is left

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53874](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53874).

## B217 — the re-parse that mints a duplicate row, and an instrument that sees what A/B cannot

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53930](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53930).

## The measurement

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53960](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53960).

## The instrument: count the arena, not the output

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53975](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53975).

## Why the read is safe

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 53994](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L53994).

## What this does NOT claim

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54011](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54011).

## B218 — the inferrer already had the row; two new instruments, and a census I had to correct

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54025](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54025).

## Two instruments, because A/B says nothing here

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54048](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54048).

## The accumulating probe — and why the old probe shape under-reported

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54074](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54074).

## A census correction — a SIXTH way a probe shape lies

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54089](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54089).

## The corrected family census

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54111](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54111).

## B219 — the sibling, and the round trip that mints a row every single time

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54135](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54135).

## Every firing minted a duplicate

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54158](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54158).

## Both instruments fire, and they agree with the probe

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54175](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54175).

## Where the family stands

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54192](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54192).

## B220 — the out-type row is threaded, and the family's last wide site closes

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54200](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54200).

## Every spelling here is a composite

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54223](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54223).

## Both instruments, per file

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54238](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54238).

## The cumulative reading

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54249](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54249).

## Where the family stands

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54263](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54263).

## B221 — surgery on a spelling, twice, when the pin's own row was in scope

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54281](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54281).

## The nominal check that had to be run

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54296](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54296).

## Both instruments, and a prediction that held

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54320](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54320).

## A gate that nearly slipped

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54337](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54337).

## B222 — the callback element row, and the family closes

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54347](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54347).

## The rule predicted the numbers a third time

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54361](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54361).

## The family, closed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54375](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54375).

## Cumulative

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54394](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54394).

## B223 — census the PARSE, not the print: where string→type work actually remains

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54407](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54407).

## The whole remaining surface, in one build

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54417](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54417).

## 99.9% of the largest entry is ONE line

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54435](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54435).

## And that line is `emit_rep`'s post-canon re-resolution

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54451](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54451).

## What this says about the next slice — and what it forecloses

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54468](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54468).

## B224 — the largest remaining site, refused with three measured mechanisms

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54486](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54486).

## The hint is always available — and wrong a third of the time

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54499](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54499).

## Three mechanisms, sampled rather than assumed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54519](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54519).

## Recorded as refused, with the door left open

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54534](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54534).

## B225 — three siblings hinted, and B224's "next attempt" is withdrawn

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54549](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54549).

## The three that DO convert

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54567](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54567).

## Measurement

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54586](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54586).

## Where the `rlInternName` surface now stands

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54597](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54597).

## B226 — the canon column characterized, and why it does not yield to a small rule

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54610](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54610).

## What the canon rewrite actually does

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54624](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54624).

## The two populations, sampled

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54649](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54649).

## The small rule was measured and is not worth shipping

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54662](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54662).

## What would actually move this

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54684](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54684).

## B227 — the parse census closed, and two of its rows were not entry points

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54698](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54698).

## The corrected map

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54717](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54717).

## What the sequence actually produced

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54731](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54731).

## The honest remainder

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54748](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54748).

## B228 — the last two ref-list sites, and a THIRD liveness instrument

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54757](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54757).

## Both existing instruments read ZERO — and the change is live

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54773](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54773).

## Why the parse counter was blind here

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54796](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54796).

## B229 — the canon column is NOT a pure function of the type, and that closes the census

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54816](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54816).

## Three candidate rules, measured

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54822](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54822).

## What the arena rule misses, categorized

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54835](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54835).

## The finding

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54850](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54850).

## The census is closed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54867](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54867).

## B230 — B224's refusal was too broad: the arm-for-arm twin converts two of its five arms

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54886](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54886).

## Two errors in the original test

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54895](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54895).

## Per-arm agreement, dual-written

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54906](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54906).

## The three declines, with their residues named

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54920](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54920).

## Measurement

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54936](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54936).

## The correction that matters

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54941](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54941).

## B231 — the struct arm converts too, once the two row classes that cannot are named

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54949](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54949).

## The 20, identified

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54954](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54954).

## The index test reads FALSE here, and that is the point

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54969](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54969).

## The site, after three PRs

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54982](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54982).

## What is left here

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 54998](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L54998).

## B232 — the closure arm, guarded; and the map arm's residue is a DIFFERENT failure

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55010](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55010).

## Closure: two classes, one guard, 184 of 184

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55014](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55014).

## Map: the residue is row identity, NOT meaning

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55032](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55032).

## The site, complete

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55056](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55056).

## B233 — the annotation ref-array element: 3184 firings, and the canon column earns its keep

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55073](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55073).

## The five sources, again — and this time the canon column is the answer

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55087](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55087).

## The residue is nominality, and the guard is the same four classes

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55105](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55105).

## Measurement

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55115](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55115).

## Session arithmetic

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55123](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55123).

## B234 — the nested recursion carries the row down, and the hint compounds

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55136](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55136).

## The measurement is LARGER than the firing count, and that is the point

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55148](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55148).

## Where the `ensureRefElem` surface stands

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55161](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55161).

## B235 — the union-arm element, and the `ensureRefElem` surface closes

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55172](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55172).

## The surface, closed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55197](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55197).

## Session totals

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55211](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55211).

## B236 — the surface after ten conversions, and where the next one is

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55226](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55226).

## Its callers, censused

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55240](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55240).

## The dominant caller is a SIDECAR PRODUCER, which changes the shape of the work

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55253](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55253).

## Session totals

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55274](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55274).

## B237 — the hints come back around: the ref-list sidecar records the caller's row

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55285](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55285).

## The measurement

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55302](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55302).

## This is the first conversion that COMPOUNDS ACROSS PRs

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55324](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55324).

## Session totals

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55335](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55335).

## B238 — following `fieldElemTyIxOfName` to the end: one conversion, one refusal chain, one slice left

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55365](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55365).

## `emit_rep:1129` (5271, 42%) — refused, and the refusal is already written down

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55370](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55370).

## The remaining slice, located exactly

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55402](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55402).

## Session totals

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55433](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55433).

## B239 — the shape-field recorder, arm for arm, and the rung effect on the count

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55442](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55442).

## The twin, and why it is per-CODE

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55448](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55448).

## Two guards, both measured

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55471](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55471).

## The count is smaller than the firing count, and the reason is a RUNG

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55484](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55484).

## B240 — the node-fed field rows, and both unhinted recorders leave `emit_collect`

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55500](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55500).

## The canon column, a third time

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55515](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55515).

## Both unhinted recorders are now unreachable from `emit_collect`

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55532](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55532).

## Measurement, and the count falls short again

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55539](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55539).

## Session totals

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55547](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55547).

## B241 — the surface after thirteen conversions, measured end to end

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55556](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55556).

## Where the remaining 11,376 are

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55572](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55572).

## What that means for "complete"

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55599](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55599).

## B242 — D-PARENCLASSIFY's census, re-run as its header asked, and the ladder that asks twice

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55615](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55615).

## But the re-run found something the original census could not

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55635](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55635).

## Measurement

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55663](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55663).

## The shape of this one is different from the twelve before it

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55668](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55668).

## B243 — the same answer disposes of the rung below it, and a new surface is sized

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55678](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55678).

## `structIndexOfTypeName` is a surface in its own right — 6,100 calls

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55696](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55696).

## B244 — the census redone with a syntax-safe instrument, and the third nullable-base site

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55715](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55715).

## The third site asking "is the nullable base a struct?"

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55736](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55736).

## Three sites, one question, one answer

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55756](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55756).

## B245 — the `structIndexByValName` block, refused where it looked easiest

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55763](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55763).

## B246 — the largest string-typed surface in the compiler is an ABI KEY, and the spelling is its identity

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55798](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55798).

## What it is

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55815](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55815).

## Why that is not a defect

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55825](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55825).

## What this settles

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55846](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55846).

## B247 — the fourth site, and the `structIndexOfTypeName` surface closes at 82% refused

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55863](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55863).

## The surface, closed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55879](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55879).

## Where this programme now stands

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55894](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55894).

## B248 — the last two node-bearing field sites, refused: `sTyRow` does not cover what a field-set match reaches

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55907](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55907).

## `structIndexOfTypeName` is closed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55943](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55943).

## B249 — B246's refusal was about the wrong question, and the ABI key routes to the arena

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55957](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55957).

## The key itself, measured

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55971](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55971).

## What is and is not destringified here

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 55992](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L55992).

## B250 — the ABI key's LEAF tokens leave the name, for the arms that are a question about a `Ty`

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56008](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56008).

## What this settles about B246

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56036](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56036).

## B251 — the return leg too, and what the `$fnsig` refusal has actually shrunk to

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56057](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56057).

## The `$fnsig` refusal, in its final shape

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56071](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56071).

## B252 — the three surfaces, measured end to end

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56092](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56092).

## The conversion shapes this programme ended up with

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56116](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56116).

## What the remainder is

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56130](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56130).

## B253 — B248's refusal was about ONE reverse path; there are two, and together they cover

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56144](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56144).

## The correction

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56171](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56171).

## B254 — the ref-array return, the biggest decline class, and the `$fnsig` leaf is nearly closed

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56185](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56185).

## The pattern, stated once more

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56205](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56205).

## Where the leaf classifier stands

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56214](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56214).

## B255 — the struct return arm is REFUSED, and the corpus could not see why

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56230](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56230).

## Why 45 of 45 and 0 of 2075 were both true and both useless

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56244](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56244).

## The rule this adds

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56259](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56259).

## B256 — the ident path's `$fnsig` key, and B255's rule applied as a design constraint

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56274](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56274).

## Why this one is safe and B255's was not

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56294](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56294).

## What remains of `annSigKey`

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56313](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56313).

## B257 — an ARENA WALK that parsed its own render

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56319](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56319).

## The guard stays in the path

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56338](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56338).

## Where `annSigKey` stands

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56358](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56358).

## B258 — the render that survives, and why: an ATOM COUNT is a fact about the SPELLING

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56370](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56370).

## Four predicates, none exact

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56387](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56387).

## The boundary, stated precisely

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56400](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56400).

## What this closes

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56418](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56418).

## B259 — the last render at an arena walk, removed: B258 replicated the guard's EARLY-OUT, not its ANSWER

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56431](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56431).

## B260 — a FIFTH conversion shape: the RETURN TYPE was the render

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56485](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56485).

## B261 — the numeric-litunion base: the ROW was in hand the whole time, and the walk threw it away

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56537](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56537).

## B262 — the comparability vocabulary becomes a literal union: the third closed set

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56593](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56593).

## B263 — B-1 step 2: the union-pin selector reads the row the registry resolved at mint

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56636](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56636).

## B264 — the atom block opens: `valueAtomKind` has an arena twin, and the wrapper was the whole residue

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56691](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56691).

## B265 — first consumer routed to the new twin: the field-code ladder's box arm

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56744](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56744).

## B266 — REFUSAL, and the finding is bigger than the site: `isValueUnionName` means two different things

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56780](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56780).

## B267 — the union-member position stops parsing its arm, in BOTH directions

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56834](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56834).

## B268 — the same position's SECOND parse, and the negative bucket is again the larger one

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56880](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56880).

## B269 — the variant row was resolved one pass earlier, and re-resolved from the same atom

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56918](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56918).

## B270 — a SIXTH conversion shape: the row as a NECESSARY CONDITION

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56947](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56947).

## B271 — the largest single cut: `unionSetArmTys` stops splitting on the path that succeeds

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 56991](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L56991).

## B272 — count, do not materialize: 26,209 atom arrays built to read a `.length`

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57033](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57033).

## B273 — the module graph refused the arena route, so the SPLIT went instead

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57074](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57074).

## B274 — a reach census picked the target, and it was not the one with the most callers

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57117](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57117).

## B275 — second on the census list: walk the spans, materialize only what the ladder needs

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57162](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57162).

## B276 — third on the census: a scalar span decides BOTH arms, so it needs no string at all

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57211](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57211).

## B277 — REFUSED, with the number: a census counts where a split HAPPENS, not where it is NEEDED

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57249](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57249).

## B278 — the census was wrong about its own top entry, because it counted FUNCTIONS not SITES

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57291](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57291).

## B280 — the niche-nullable list kind, and a consolidated status of the programme

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57343](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57343).

## B281 — the same count-before-cut across the three monomorphizer annotation walks

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57388](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57388).

## B283 — the census was pointed at the wrong primitive: `arrElemNameRaw` runs 2.09 MILLION times

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57429](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57429).

## B284 — the `X[][]` question, asked without cutting `X[]` out first

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57485](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57485).

## B285 — the scanner takes a SPAN, and the "representation change" turns out not to need one

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57522](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57522).

## B286 — the necessary condition again, and a dual-write that caught a dropped arm

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57563](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57563).

## B287 — two conversions recovered from CONFLICTING, and the watcher bug that stranded them

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57601](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57601).

## B288 — the residue, measured: the interner-key refusal was never real, and the reverse-index one is TWO mechanisms

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57636](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57636).

## B289 — `tyNameOf` IS NOT A RENDERER, and the one arm at the inferred-return ladder that converts

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57699](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57699).

## B290 — the residue was real after all: canon LAUNDERS a render through the AST, and `canonTyIxOf` is the row

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57748](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57748).

## B291 — the same hand-over at the five sibling sites

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57812](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57812).

## B292 — the `tyNameOf`-fed decision surface is EXHAUSTED

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57842](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57842).

## B293 — the wrong index, not an unanswerable question: the checker-column route closes too

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57889](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57889).

## B294 — the last residue, tested twice and REFUSED: 6 of 3,576, and softening makes it worse

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57922](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57922).

## B295 — the last disagreement closes: the checker had already banked the decision as an i32

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 57967](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L57967).

## B296 — the safety contract PINNED, one waste removed, one refusal earned

Full text: [destringify-types-program.md at `b343c1a01a1f`, line 58012](https://github.com/voces/vl/blob/b343c1a01a1f743e62cbb6814ac0d8251d13394d/docs/internals/destringify-types-program.md?plain=1#L58012).
