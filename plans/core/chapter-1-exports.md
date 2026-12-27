# New core, chapter 1: what it exports

The page is `docs/architecture/core/README.md` in the chapter's PR: the functions, the rules they
carry, and what depends on one module or on the whole program. This list only says what changed
since the one the integrator accepted.

- Added: `twinsIn` (two members of a union that are one type at run time, T10.2), `splitByField`
  (a union told apart by a literal field, N2.4), `keyOf`, `openLiteral`, `holdsFunc` (in place of
  `isComparable`), `repType`, and `typeOfDecl` and `newReading` in `annotations.vl`.
- `literalOf` is `strLit`, `intLit` and `boolLit`; `setAliasBody` is `setBody`; `putInto` returns
  nothing, since `deliver` already gives the value's type.
- `membersOf` is in `shapes.vl`, beside `unionOf`.
- `deliver` is in `deliver.vl`, with `Delivery.checked` for a layout the running code has to look at.
  `fits.vl` has the relation alone: `stands`, `tests`, `knownMembers`, `ownOf`, `isRecord`, `slotKind`.
- `RepNode` has an arm more, `RLayouts { rlOf }`: one reference to a value of any of several layouts of
  one written type. A slot of it needs a heap type all of them share.
- `brokenBy(ts, ls, x, name, value)` in storage.vl: what a write of a `value` to field `name` ("" for an element)
  through type `x` breaks first (`Broken`, with its `Place`), or null. Asked at each type the receiver is
  read at.
- `newPuts(module)`, and `putInto(ts, log, value, slot, at)`: every value that goes into a slot, by a cast too.
  `testedAs(ts, log, view, at)`: the view a test leaves. `at` is for messages.
- `bare`, `erased` and `ownLayout` are in `shapes.vl`. An `RBox` may have two arms of one rep: find
  an arm by its place.
