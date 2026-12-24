# Units with no checker types (`ir-unit`)

[Architecture](README.md) › `ir-unit`

**Status:** partial

**Invariant.** A unit's code is a function of its `IrFn`, the content of its reps and the heap types
noted for them: it reads no checker type and no syntax tree, and no unit lowered before it changes
more than the indexes in it, each of which the caller is told.

## How it works

`compiler/ir_unit.vl` is the one door. A producer imports it, `ir.vl` and `rep_store.vl`, and
nothing of the checker or the emitter. For one module:

1. `unitsOpen(base)` starts it; shared helpers take function indexes from `base` up.
2. `repMint` gives a rep's id from its content. A rep that holds itself is asked for first
   (`repReserve`) and filled later (`repSet`), which fails where the content already has an id.
3. `unitType` and `unitTypeSet` add a heap type. `repStoreNote` says which heap type a rep is held
   on and, for a list, its backing array type. Each reader that would go from a rep through its
   checker type to a heap asks this table first; it is empty in every other compile.
4. `unitNew` makes an empty `IrFn`; the producer adds variables and nodes, with no type (`vTy` -1)
   and no syntax node (-1).
5. `unitCode` runs the passes every function gets (`compiler/ir_passes.vl:irUnitPasses`), then the
   verifier ([`ir-verify`](ir-verify.md)), then the lowering, and answers the code entry and the
   indexes in it, or why the unit is broken.
6. `unitTypes` and `unitHelpers` give the module's heap types and the helpers its code calls. The
   producer writes the sections, the imports, the table and the start code.

**Names of things in a unit.** `RCall.caCallee` is a wasm function index, and `RGlobalGet.ggSym` and
`SGlobalSet.gsSym` are `-2 - i` for global `i`. A test of a value's heap and a cast to it are
`RRawOp` `ref.test` and `ref.cast` on the target rep's heap. A function value is a struct holding a
table slot, called with `RCallRef`; the slot is an `RRel` with `rlSlot`.

**Indexes in the code.** `compiler/wasm_refs.vl:wasmRefsOf` reads them back from the finished bytes:
types, functions, globals and table slots. A slot is an `i32.const` written in five bytes, a length
the writer gives no other small constant. A helper's name (`TailHelper.thName`) and
`unitTypeName` don't depend on lowering order; an index does.

## How it is checked

`tests/vl/ir_unit.test.vl` builds a module by hand and runs it: loops, records, lists, strings, a
record that holds itself, tests and casts, and calls through a function value. It also lowers two
functions in both orders and compares their code by name.

## Status and gaps

- The lowering's own files still import the checker and the emitter, so both stay linked in.
- `RMakeClo`, `RMapNew`, `RValEq`, `RIdentityEq`, `RMemOp` and an integer in an `RStrOp` hole
  read a syntax node, so a unit can't use them.
- No unit is inlined into another, and the whole-program passes of `-O` skip units.
