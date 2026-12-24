# Type identity and canon spellings (`ty-canon`)

[Architecture](README.md) › `ty-canon`

**Status:** built

**Invariant.** One structural type has one interned id and one canonical spelling, so equal types
are equal ids and canonical keys never depend on field order.

## How it works

Two mechanisms carry "the same type" across phases. They are distinct and neither stands in for
the other.

**The type arena is storage, not identity.** The checker's arena (`T.tys`, `check_types.vl`)
holds every type it builds as a `Ty` variant, identified by index. It is not hash-consed: two
indices can hold structurally equal types (`mkUnionTy` and the other constructors append rows).
So in the checker, "are these one type" is a function, and the caller picks the equality notion
whose line is its question (`tySame`, `tyEq` and their variants, tabled in
`docs/ARCHITECTURE.md` §3.3). An arena index is never compared for structural identity. Literal
types are the one kind the arena interns by key (primitives are pinned at init): `mkLitTy` keys them on kind, text and widening, because
widening decides what a literal may become, so a key that drops it merges two types that behave
differently, and two equality relations that disagree about one pair would be a second producer of
"same type".

**A type renders two ways** (`check_types.vl`). `tyToStr` is for people and names a map `Map<K, V>`,
which a program's own `Map` can shadow. Text the compiler parses back or keys by comes from `tyToSrc`
or `tyToStructStr`, whose braces always mean the built-in map. `Set<K>` has one spelling, so a
program's own `Set` shadows it in both.

**Interned ids are identity.** In the emitter, a type's identity is an interned `i32`:

- `intern.vl` is the structural intern table: `(tag, argument ids)` to one id, compared
  shallowly, so the caller interns bottom-up and two keys with the same tag and argument ids are
  one id.
- `emit_rep.vl` keys every arena type into that table (`repCanonId`, and the `elem` and `mv`
  modes beside it). Under `canon`, a union's members and an object's fields are sorted by symbol
  id before interning, so `{a: i32, b: string}` and `{b: string, a: i32}` are one id. Aliases,
  brands, one-member wrappers and member order are erased; a bare literal widens to its key.
  Recursive types key their back-edge by depth, and a runaway type collapses to a sentinel
  naming its structural id, so two arena copies of one deep type still share an id.
- `emit_ty_seal.vl` gives each emit comparer its own canonical id (`tyCanonSet` for
  `tySameSet`'s equality, `tyCanonSpelled` for `tySameSpelled`'s), so a comparison is `==` on ids.

The id space is reset with the symbol table (`hcReset`), because the keys carry symbol ids; an
id minted against one program means nothing in the next.

**Canon is a spelling rewrite.** At the end of the check, `canonEmitTypeNames` rewrites every
type annotation and union variant name in the tree into the emitter's spelling, records which
nodes it rewrote and the arena type each spelling stands for, and banks the author's original
text (`check_canon_raw.vl`). Diagnostics quote the banked text; a re-check restores it first
(`canonRestoreSpellings`). `tyToEmitName` renders an arena type in that spelling. A render is
for output only (module names, diagnostics, printable link keys): no question about a type is
answered by parsing a render back, and registries are keyed by an interned id, an identifier or
an index, never by a spelling.

## Interface

- **Producers** (write the fact): `compiler/intern.vl:internId` (the table),
  `compiler/emit_rep.vl:repCanonId` and `compiler/emit_ty_seal.vl:tyCanonSet` (a type's id),
  `compiler/check_program.vl:canonEmitTypeNames` (canonical spellings),
  `compiler/check_types.vl:genAppRecord` (the generic application a type is, one row per type, read
  by `genAppRowOf`).
- **Readers** (consume it): the emitter's row, shape and memo tables, which key on interned ids;
  `compiler/check_types.vl:tyToEmitName` for every printed name; diagnostics through
  `compiler/check_canon_raw.vl`.

## Entry points

- `compiler/intern.vl:internId`: `(tag, args)` to one id.
- `compiler/emit_rep.vl:repCanonId`: the emitter's structural identity of an arena type.
- `compiler/emit_rep.vl:hcReset`: resets the id space with the symbol space.
- `compiler/emit_ty_seal.vl:tyCanonSet`: the id under set equality (member order erased).
- `compiler/emit_ty_seal.vl:tyCanonBranded`: `tyCanonSet`'s id with a `new` type kept apart from
  its base as the type itself and inside a list, map, record or function (a branded union that is
  a member of a union is flattened); a shape function's instance key reads it
 .
- `compiler/check_program.vl:canonEmitTypeNames`: rewrites annotations into canonical spelling.
- `compiler/check_canon_raw.vl:canonRestoreSpellings`: puts the author's spellings back.
- `compiler/check_types.vl:tyToEmitName`: renders a type for output.
- `compiler/check_union_mint.vl:mkUnionTy`: an arena union row, which carries no identity of its own.

## How it is checked

- `scripts/arch-ratchets.vl` counts the emitter's renders (`type-renders`) and type-string parses
  (`type-name-parses`), each allowed only to fall against the change's base.
- The corpus pins field-order and alias independence by output, for example
  `tests/cases/types/permuted-named-alias-shares-row.vl`.

## Prevents by construction

Two spellings of one type minting two heap types, rows or memo entries, and a type question
answered by string comparison of a render.

## Status and gaps

Built: interned ids and canonical spellings meet the invariant; the arena index is deliberately
not an identity.

- The checker arena is not hash-consed, so a checker-side identity question depends on the
  caller choosing the right equality notion.
  Not interning it was measured: the structural-equality family is about 4% of a self-compile's
  fuel inclusive, and the arena is about 8 MiB, so interning would buy little in either.
- The rep-key string render keeps spelling order where the interned id sorts, so a reader of
  the string sees two keys for one type.
- Legacy: a tagged function set rides on the type index and neither `tySame` nor `repCanonId`
  compares it, so a row decision must compare the sets beside the id; removed by FNREP R4.
- Some checker tables and comparisons (`check_program.vl:esRowFor`, `check_fit_rules.vl:cohRecord`,
  `check_width_slot.vl`) take `tyToSrc` text as a type's identity, which is right only while no two
  types share it; removed when they ask an equality relation or key by an id.
- A record adoption's notes (`check_rec_adopt.vl`) compare `tyToStr` text, so a program's own
  `Map` over a map can name the wrong binding in a message;
  removed when `recAdProg` keeps the adopted type's index.
- A few emitter sites still parse a rendered spelling back, each a carried floor where no closed
  type exists to read.
