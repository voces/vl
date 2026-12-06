# `typeof` in an annotation (`typeof`)

[Architecture](README.md) › `typeof`

**Status:** partial

**Invariant.** In the check pass whose result stands, every `typeof x` resolves to the binding
type `x`'s declaration has at the end of that same pass, so no answer depends on where the
annotation stands or on the order the checker reaches it.

## Prevents by construction

A `typeof` that reads a binding's type before the checker has decided it: a placeholder, a
default its uses later widen, or the narrowed type of one read.

## How it works

**The operand is a value read, bound where the annotation stands.** The parser reads
`typeof x.f` as a type atom whose spelling node (`TS_TYPEOF`) names an operand expression it
mints, an `Ident` with a `Member` per field step; the synthetic name is `typeof#N`. The binder
walks each annotation at its position (a `let`'s after its initialiser, a parameter's before the
parameter binds, a return type after every parameter, a cast or `is` target after its operand,
call type arguments before the arguments) and resolves the operand as a read standing there, so
scope, shadowing and the module merge's renames are the binder's and the merge's, never a second
lookup. Every type position reaches `TS_TYPEOF` through the one annotation resolver
(`annotResolve`, the spelling tree and the rendered name alike), which calls `typeofTy`.

**The answer is the declaration's binding type, from one of three sources.**

1. *An annotated declaration* answers its annotation, resolved on the spot under a stack of the
   declarations being resolved. A declaration met again on that stack is a cycle, refused naming
   it. The answer is the declaration's own type by construction: it is the same resolution of the
   same annotation, under the same type-parameter environment, so an instance's re-check reads it
   at that instance's bindings.
2. *A binding the current pass has bound* answers its storage type, never a narrowing layer (the
   scope's store column), with an exact constant mapped to its literal type.
3. *Otherwise*: a module binding read before this pass bound it (a function signature hoisted
   before the value pass, a type alias filled in pass 0), or a binding whose type its uses choose
   (a `let` of a number, a record or list literal built at what it is delivered to): the answer is
   the spelling an earlier pass pinned for this operand, and before any pin `TY_ERR`, which no
   judge reads as a refusal.

**The `typeof` pin phase closes the loop.** Every answer of source 2 or 3 is recorded as a site.
After a pass, `typeofVerify` reads each site's binding type as the pass left it (the module
frame's store, or the store the site saw for a binding whose scope has closed) and, where it
differs from the answer, pins its spelling (`tyToTs`, which survives the re-check's arena reset)
and asks for another pass. The phase runs first in the pin loop, for sources 2 and 3 except
use-chosen bindings, and again after the literal phase, when those bindings' types are chosen.
When no site moves, the pass's answers equal the binding types it produced, which is the
invariant. A site still answered `TY_ERR` when no earlier refusal explains it is a cycle through
an initialiser, refused there.

**A `typeof` place is not a use of its operand** (spec T11.4). A use-chosen binding is answered
`TY_ERR` until the literal phase has chosen its type, so a delivery to the place adds no row to
the literal-binding solve ([`num-lits`](num-lits.md)) and no record adoption; once pinned, the
place's type is the binding's, and a delivery to it only restates that type.

**What it refuses, and where.** The phase owning each rule decides it once
([`refusals`](refusals.md)): the operand's name (unbound, or a type) and field steps in
`typeofTy`; a resolved type holding a type variable no function enclosing the site binds (a
generic function or a per-call hole, whatever the operand spelled) in `typeofTy`; a cycle in
`typeofTy` (annotations) or `typeofVerify` (initialisers). A binding whose type comes from later
writes ([spec S2.2](../spec/statements.md#s2-2)) is refused until
[`place-solve`](proposals/place-solve.md) gives it one type before any reader.

**Display.** Canon and the emitter read a `typeof` annotation through the same resolver; once
the operand's scope has closed, it answers that pass's last answer for the operand. Hover reads the written spelling back (`tsTypeofText`) and shows it
with its resolution; the redundant-annotation hint and the unused-binding lint read the operand
as a use ([spec D3.5](../spec/diagnostics.md#d3-5)).

**Cost.** A program with no `typeof` pays nothing. One that names a module binding from a
signature or alias, or a use-chosen binding, pays one re-check of the program per round that
pins, normally one.

## Interface

- **Producer** (writes the fact): `compiler/check_typeof.vl:typeofTy` (the answer),
  `compiler/check_typeof.vl:typeofVerify` (the pins).
- **Readers**: the annotation resolver (`compiler/check_relate_core.vl:annotResolve`, through
  `checkerForceFn` kind 5), so every judge of an annotated place; hover
  (`compiler/check_query.vl:symTypeStrAt`); the lint (`compiler/lint.vl:typeofReadsMark`) and the
  redundant-annotation hint (`compiler/check_redundant_annot.vl:annSpellsTypeof`).
- **Operand binding**: `compiler/parser.vl:parseTypeofAtom`, `compiler/bind.vl:bdTypeof`,
  `compiler/driver.vl:modRwTsName`.

## Entry points

- `compiler/parser.vl:parseTypeofAtom`: the atom and its operand node.
- `compiler/ast.vl:tsTypeofOps`: every operand in a spelling tree.
- `compiler/bind.vl:bdTypeof`: binds the operands where the annotation stands.
- `compiler/check_typeof.vl:typeofTy`: the answer for one operand.
- `compiler/check_typeof.vl:typeofVerify`: the phase's verify and pin.
- `compiler/check_pins.vl:checkProgramResumed`: where the phase runs in the pin loop.

## How it is checked

- The spec examples of [T11](../spec/types.md#t11) and [D3.5](../spec/diagnostics.md#d3-5) run
  through `tests/vl-scripts/spec_examples.test.vl`.
- `scripts/capability-probes.vl` holds the `typeof` probes: each operand kind, each type
  operator, a forward module binding from a signature and an alias, a use-chosen `let` and
  record, and a module boundary.
- `tests/node/lsp_wasm_checker.ts` pins the hover.

## Gaps

- `typeof` of an unannotated parameter in its function's signature is refused; inside the body it
  is the parameter's hole.
- A binding whose type comes from later writes is refused until `place-solve`.
