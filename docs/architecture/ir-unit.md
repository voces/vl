# Units with no checker types (`ir-unit`)

[Architecture](README.md) › `ir-unit`

**Status:** partial

**Invariant.** A unit's code is a function of its `IrFn`, the content of its reps, the heap types
noted for them and whether the build is `-O`: it reads no checker type and no syntax tree. What was
compiled or lowered before it changes only the indexes in it, each of which the caller is told, and
the size at its start.

## How it works

`compiler/ir_unit.vl` is the one door. A producer imports it, `ir.vl`, `rep_node.vl` and
`ir_rep_store.vl`, and nothing of the checker or the emitter. For one module:

1. `unitsOpen(base, optimized)` starts it, through the reset every program's emit starts with
   (`compiler/emit_sections.vl:emitProgramReset`); shared helpers take function indexes from `base` up.
2. `repMint` gives a rep's id from its content. A rep that holds itself is asked for first
   (`repReserve`) and filled later (`repSet`), which fails where the content already has an id. Its
   content names its own id, so the producer keeps one reservation per such type.
3. `unitType` and `unitTypeSet` add a heap type. `repStoreNote` says which heap type a rep is held
   on and, for a list, its backing array type. Each reader that would go from a rep through its
   checker type to a heap asks this table first; it is empty in every other compile.
4. `unitNew` makes an empty `IrFn`; the producer adds variables and nodes, with no type (`vTy` -1)
   and no syntax node (-1).
5. `unitCode` refuses a unit with an operation the lowering can't write without a syntax node
   (`rhsNotBare`, `nodeNotBare`). It then writes the loops as any function's are
   (`compiler/ir_loops.vl:irUnitLoops`), and runs the passes every function gets
   (`compiler/ir_passes.vl:irUnitPasses`), the verifier ([`ir-verify`](ir-verify.md)) and the
   lowering, and answers the code entry and the indexes in it, or why the unit is broken.
6. `unitTypes` and `unitHelpers` give the module's heap types and the helpers its code calls. The
   producer writes the sections, the imports, the table and the start code.

**Names of things in a unit.** `RCall.caCallee` is a wasm function index, and `RGlobalGet.ggSym` and
`SGlobalSet.gsSym` are `-2 - i` for global `i`. A test of a value's heap and a cast to it are
`RRawOp` `ref.test` and `ref.cast` on the target rep's heap. A function value is a struct holding a
table slot, called with `RCallRef`; the slot is an `RRel` with `rlSlot`.

**Loops.** A counting loop is an `SBlock` of one `SLoop` whose body is the let of its test, `if test
{} else { br out }`, the source body, and last `t = v + k`, `v = t` and the branch back. `v` is a local, set right
before the block, and a bound that is not a constant is a local or a parameter. A `continue` leaves a
block around the source body. An `i32` immediate is read modulo 2^32. Only that shape has its known turns written out or runs several turns a
test; any other loop stays as written. For a walk over a list of constants the producer hands the
body and the constants to `unitWalk`, and writes the loop where that declines.

**Indexes in the code.** `compiler/wasm_refs.vl:wasmRefsOf` reads them back from the finished bytes:
types, functions, globals, data segments and table slots. A slot is an `i32.const` under 2^27 padded
to five bytes, where the writer gives such a number at most four. A caller that moves indexes writes
each in five bytes, which reads the same in the signed places (a heap type) and the unsigned ones,
and computes the entry's leading size again. A helper's name (`TailHelper.thName`) and
`unitTypeName` don't depend on lowering order; an index does.

## Prevents by construction

A new producer's output depending on a checker type, a syntax node or an earlier compile.

## Interface

- **Producer of the notes:** the caller, through `compiler/ir_rep_store.vl:repStoreNote`.
- **Readers:** `compiler/ir.vl:recHeapOf`, `compiler/ir_eq.vl` (`eqRepKind`, `listRepHeaps`), the
  lowering's local types and field, element and record writers, and the verifier's `rawAt` and
  `storedRetagFits`.
- **`IrFn.irUnit`** marks a unit; the lowering and the verifier ask nothing else.

## How it is checked

`tests/vl/ir_unit.test.vl` builds a module by hand and runs it: loops, records, lists, strings, a
record that holds itself, tests and casts, calls through a function value, and each loop shape. It
also lowers two
functions in both orders and compares their code by name, and runs `support/ir_unit_reset.vl`, which
compiles programs first and compares the unit after them with a fresh one.

## Status and gaps

- The lowering's own files still import the checker and the emitter, so both stay linked in.
- `rhsNotBare` refuses every map, closure, `==` and print operation, and an integer in a string's
  hole; the lowering refuses a string literal. A producer writes them as raw operations, or widens the list with a test.
- A `u8[]` is held on the runtime's own types (`runtimeType`). `unitCode` refuses a function
  with a variable that is a list of `i8`, `i16`, `u16`, atoms or `boolean | null`.
- A record field is read and written at its full width: a producer's `struct` entry must not pack one.
- `%` over floats and a string made from bytes are refused: their helpers are reserved by a scan of a
  whole program.
- A failing list or string index traps without saying which index it was.
- `unitCode` reports a failure; a failure to write a shared helper (`unitHelpers`) is not.
- No unit is inlined into another, and the whole-program passes of `-O` skip units.
