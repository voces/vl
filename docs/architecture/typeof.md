# `typeof` in an annotation (`typeof`)

[Architecture](README.md) › `typeof`

**Status:** partial

**Invariant.** In the check pass whose result stands, every `typeof x` resolves to the binding
type that pass gives `x`'s declaration, so no answer depends on where the annotation stands or on
the order the checker reaches it.

## Prevents by construction

A `typeof` that reads a module binding's type before the checker has decided it (a placeholder in
a hoisted signature or an alias body), a default its uses later widen, or the narrowed type of one
read.

## How it works

This mechanism reads the binding-type fact; it does not produce it. Its co-producers are the
scope's store column (a bound declaration's type), the literal-binding solve of
[`num-lits`](num-lits.md) (a literal `let`'s width) and record adoption (a literal record's row),
both of which write their choice back as the declaration's annotation for the re-check. When
`place-solve` gives every place one type before any reader, the pin
phase below is deleted and `typeofTy` reads that solve.

**The operand is a value read, bound where the annotation stands.** The parser reads
`typeof x.f` as a type atom whose spelling node (`TS_TYPEOF`) names an operand expression it
mints, an `Ident` with a `Member` per field step. The binder walks each annotation at its position
(a `let`'s after its initialiser, a parameter's before the parameter binds, a return type after
every parameter, a cast or `is` target after its operand, call type arguments before the
arguments) and resolves the operand as a read standing there, so scope, shadowing and the module
merge's renames are the binder's and the merge's, never a second lookup. The binder also records,
per operand in a parameter or return annotation, the function whose signature holds it.

**The rendered name carries the operand.** The atom's synthetic name is `typeof#N`, `N` the
operand node, because annotations still travel as rendered names beside their spelling trees
(`TypeRef.tyName`, a cast's and an `is`'s strings, union variants). The parse bank moves `N` with
every other node index when it replays a module (`pbTypeofName`). This is a deviation from
"rendering is output only" (README §4), and it is removed with the rendered-name route: once every
annotation resolves through its spelling tree alone, the operand moves to a spelling-node column.

**The answer is the declaration's binding type, from one of three sources.**

1. *An annotated declaration* answers its annotation, resolved on the spot under a stack of the
   declarations being resolved; one met again on the stack is a cycle, refused naming its path. It
   is the declaration's own type by construction: the same resolution of the same annotation under
   the same type-parameter environment, so an instance's re-check reads it at that instance's
   bindings. A literal binding whose width its uses chose, and an adopted record, are this source
   in the pass that stands, since their co-producers wrote that choice as the annotation.
2. *A binding the current pass has bound* answers its storage type, never a narrowing layer, with
   an exact constant mapped to its literal type. The answer is a fresh copy of its spelled type,
   never the binding's own row: a shared row would let a write through the `typeof` place choose
   the binding's element type, or an inferred return fill with the very place the `typeof`
   stands in. A type holding a type variable is shared, since no write fills a variable; a type
   with no spelling still waits on later writes (an open element or hole) and is refused. This
   is the write-typed refusal, decided on the type rather than the initialiser's spelling.
3. *Otherwise*: a module binding read before this pass bound it, or a literal `let` before the
   literal solve has chosen its width (the solve's own test, `lbiInitLit`): the spelling an
   earlier pass pinned for the operand, and before any pin `TY_ERR`. A function-local binding read
   before its statement binds it is refused where the binder places the operand in a named nested
   function's signature, which binds before its block's statements. A function's body that names a
   `let` its block declares below it takes the type a value read there takes
   (`compiler/check_fn_decl.vl:lateLetTy`); any other such read is a
   checker lookahead resolving the place ahead of the operand's own initialiser, answered
   `TY_ERR` quietly and read again in place.

**The `typeof` pin phase closes the loop for module bindings.** Every answer of source 2 or 3 is a
site. After a pass, `typeofVerify` reads each module binding's store as the pass left it and, where
it differs from the answer, pins its spelling (`tyToTs`, which survives the re-check's arena
reset) and asks for another pass. The phase runs first in the pin loop, again after the literal
phase (when literal widths are chosen), and once more after the last re-check, where any site
still moving is refused; a spent budget refuses too. A site whose type still holds `TY_ERR` at any
depth after a pass, or whose type has no spelling, with no other refusal to explain it, is a cycle
through an initialiser or a return, refused there.

**A function-local binding.** Its store does not change after its statement, except by the
literal solve, which writes a typed width as the declaration's annotation (source 1) or, for a
width it keeps on the binding, is pinned by the late verify like a module binding's; an adopted
record's row is written as an annotation too; and since every answer is a copy, no write through
a `typeof` place reaches the binding. So the store an in-place read sees is the binding's type in
the pass that stands.

**A `typeof` place is not a use of its operand** (spec T11.4). A literal `let`'s `typeof` answers
`TY_ERR` until the literal solve has chosen, so a delivery to the place adds no row to that solve;
afterwards the place's type is the binding's and a delivery only restates it. The solve also
counts a `typeof` as observing the binding's width (`lbiDropUnobservable`), so a width chosen by
one use is not dropped as unobservable, and pins such a binding even at its default
(`lbiSolve`).

**Which type variables an answer may hold.** A variable is bound where the operand's binding is
visible when it is a live type parameter, a variable whose binder slot or recorded owner is a
named function enclosing the binding, anything a parameter holds (a parameter is visible only
inside its function), or a hole a function-local binding holds outside any function type (its
enclosing function's). Any other variable (a generic function's, a lambda's own per-call hole) is
refused, whatever the operand spelled, unless the operand's type arguments (`typeof f<A>`) bind
it: `typeofInstTy` takes the instance from the producer an instantiation's value reads
(`tyArgsInstTy`), before the test.

**What it refuses, and where.** Each rule is decided once ([`refusals`](refusals.md)): the
operand's name and field steps, and a binding whose type comes from later writes (its type has no
spelling), in `typeofTy`; a resolved type holding a
type variable not bound where the binding is visible (a generic function or a per-call hole,
whatever the operand spelled) in `typeofTy`, or in `typeofVerify` for a pinned answer; a
function signature naming a type variable of a function around it, in `typeofTy`; cycles and an
unsettled site in `typeofVerify` and `typeofUnsettled`.

**Readers outside the checker.** `tsMentionsAnyName` answers yes for a `TS_TYPEOF` node, since
only the checker can say which type variables the operand's type holds; its readers then treat
the annotation as possibly generic. Hover shows the written spelling with its resolution
(`tsTypeofText`); the lint reads each operand as a read of its binding and field steps, and the
redundant-annotation hint skips a `typeof` annotation ([spec D3.5](../spec/diagnostics.md#d3-5)).
Canon and the emitter resolve the annotation through the same resolver; once the operand's scope
has closed, a read takes the pass's last answer unless that answer holds a type variable.

**Cost.** A program with no `typeof` pays nothing. One that names a module binding from a
signature or alias, or a literal `let`, pays one re-check per round that pins, normally one.

## Interface

- **Producer** (writes the fact): `compiler/check_typeof.vl:typeofTy` (the answer),
  `compiler/check_typeof.vl:typeofVerify` (the pins).
- **Co-producers read**: `compiler/check_scopes.vl:identStoreTyOf`,
  `compiler/check_num_lit_state.vl:lbiApplyPins`, `compiler/check_num_lit_state.vl:lbiInitLit`,
  `compiler/check_lbi_notes.vl:lbiSolve` (pins a `typeof`-named literal binding).
- **Readers**: the annotation resolver (`compiler/check_relate_core.vl:annotResolve`, through
  `checkerForceFn` kind 5); `compiler/ast.vl:tsMentionsAnyName`;
  `compiler/check_num_lit_state.vl:lbiDropUnobservable`; hover
  (`compiler/check_query.vl:symTypeStrOfOcc`); the lint (`compiler/lint.vl:typeofReadsMark`) and the
  redundant-annotation hint (`compiler/check_redundant_annot.vl:annSpellsTypeof`).
- **Operand binding**: `compiler/parser.vl:parseTypeofAtom`, `compiler/bind.vl:bdTypeof`,
  `compiler/today_build.vl:modRwTsName`, `compiler/ast.vl:pbTypeofName`.

## Entry points

- `compiler/parser.vl:parseTypeofAtom`: the atom and its operand node.
- `compiler/ast.vl:tsTypeofOps`: every operand in a spelling tree.
- `compiler/bind.vl:bdTypeof`: binds the operands where the annotation stands.
- `compiler/check_typeof.vl:typeofTy`: the answer for one operand.
- `compiler/check_typeof.vl:typeofVerify`: the phase's verify and pin.
- `compiler/check_pins.vl:checkProgramResumed`: where the phase runs in the pin loop.

## How it is checked

- The spec examples of [T11](../spec/functions.md#t11) and [D3.5](../spec/diagnostics.md#d3-5) run
  through `tests/vl-scripts/spec_examples.test.vl`.
- `tests/cases/types/typeof-*.vl`: a module record from a signature and
  an alias, literal-`let` widths an `i64` use chooses (module, body, parenthesised), every type
  operator and a field step, a function and annotated and hole parameters, literal constants, and
  a hole function's locals at two instances.
- `tests/node/lsp_wasm_checker.ts` pins the hover.

## Gaps

- `typeof` of an unannotated parameter in its own function's signature is refused; inside the
  body it is the parameter's hole. Removed by naming the parameter's hole before the signature
  resolves (the `hole-infer` scheme's variable for that parameter).
- A nested function's or lambda's signature naming a type variable of a function around it is
  refused; the elaboration of nested signatures reads type parameters by name. Removed when the
  checker hands those readers the variables an annotation holds instead of names.
- A refusal raised while return inference checks a body quietly surfaces as "cannot infer a
  return type", not as its own text.
- A binding whose type comes from later writes is refused until `place-solve`.
- A negated integer or boolean constant is refused until their literal types are built.
- A forward chain of module bindings settles one link per re-check, within the phase's budget.
- A named nested function's signature cannot name a local its block declares before it.
- `typeof f<A>` (`typeofInstTy`) substitutes into a declaration's type whose inferred return is a
  per-call hole, which never settles in a binding annotation; and a field path's type arguments
  apply after the root binding's open-variable refusal.
- A cycle through a lambda initialiser is refused as "cannot infer a return type".
- A binding whose type still holds an open element or hole is refused until `place-solve`.
- Checker lookaheads (a sole read's destination resolved during the initialiser) answer `TY_ERR`
  and re-read in place, witnessed by the distilled cases' `typeof-sole-read` set;
  removed when those lookaheads skip a `typeof` destination of the binding they deliver.
