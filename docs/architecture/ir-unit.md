# Units with no checker types (`ir-unit`)

[Architecture](README.md) › `ir-unit`

**Status:** partial

**Invariant.** A unit's code is a function of its `IrFn`, the units offered before it that it calls, the
content of its reps, the heap types noted for them and whether the build is `-O`: it reads no checker type and no
syntax tree. What was compiled or lowered before it changes only the indexes in it, each of which the
caller is told, and the size at its start.

## How it works

`compiler/ir_unit.vl` is the one door. A producer imports it, `ir.vl`, `rep_node.vl` and
`ir_rep_store.vl`, and nothing of the checker or the emitter. For one module:

1. `unitsOpen` starts it, through the reset every program's emit starts with
   (`compiler/emit_sections.vl:emitProgramReset`). It takes the names of the functions and globals the
   producer gives out itself, imports first; what the code asks for follows them.
2. `repMint` gives a rep's id from its content. A rep that holds itself is asked for first
   (`repReserve`) and filled later (`repSet`), which fails where the content already has an id. Its
   content names its own id, so the producer keeps one reservation per such type.
3. `unitType` and `unitTypeSet` add a heap type. `repStoreNote` says which heap type a rep is held
   on and, for a list, its backing array type. Each reader that would go from a rep through its
   checker type to a heap asks this table first; it is empty in every other compile.
4. `unitNew` makes an empty `IrFn`; the producer adds variables and nodes, with no type (`vTy` -1)
   and no syntax node (-1). A temp is read or dropped once, and the
   temps waiting to be read are read in the order they were made. A unit that breaks this is invalid,
   and `unitCode` refuses it where the lowering meets the break. A unit that may read a local before
   setting it reads zero there. It is never copied, and neither is one whose first write of a local
   does not come before every read, such as a local set in both arms of an `if`.
5. `unitCode` refuses a unit with an operation the lowering can't write without a syntax node
   (`rhsNotBare`, `nodeNotBare`). It then writes the loops as any function's are
   (`compiler/ir_loops.vl:irUnitLoops`), copies in the offered functions it calls, and runs the passes
   every function gets (`compiler/ir_passes.vl:irUnitPasses`), the verifier
   ([`ir-verify`](ir-verify.md)) and the lowering, and answers the code entry and the indexes in it, or
   why the unit is broken.
6. `unitOffer` offers a unit to the ones offered or coded for the first time after it, and forgets an
   earlier offer at its index. Where it answers true, a plain build may copy the unit's body where it is
   called (`compiler/ir_inline.vl:irInlineCalls`). So a caller's code depends on which of the functions
   it calls were offered before it, on each answer, and on each body copied, along with the bodies
   copied into that one: the producer codes the caller again when any of these changes. A unit that
   still calls anything is never copied, so units that call each other in a ring stay calls. An offer is
   not verified: a module with a unit that `unitCode` finds broken is thrown away whole.
7. `unitHelpers`, `unitGlobals` and `unitTypes`, asked in that order, give the helpers the code
   calls, the globals it reads and the module's heap types. The producer writes the sections, the
   imports, the table, the exports and the start code.

**Names of things in a unit.** `RCall.caCallee` is a wasm function index, and `RGlobalGet.ggSym` and
`SGlobalSet.gsSym` are `-2 - i` for global `i`. A test of a value's heap and a cast to it are
`RRawOp` `ref.test` and `ref.cast` on the target rep's heap. A function value is a struct holding a
table slot, called with `RCallRef`; the slot is an `RRel` with `rlSlot`.

**Strings.** A literal is an operand with its text (`OStr.osText`), read from a global of its own.
`RStrOp` `concat` joins any number of parts into one object; a part marked in `soHoles` is an `i64`
whose digits are written in place by `std:fmt`'s `toStringI64Into`, which the producer includes
(`umIntText`). A float in a template is a string part the producer makes by calling `toString`. An
append is a `site` operation, which says how the string grows (`StrGrow`). Each place has a name of
its own; two that share one share a buffer and copy more often. A loop over a string takes a
slice of the whole string before it: the slice is held as three locals, and no object is made.

**Loops.** A counting loop is an `SBlock` of one `SLoop` whose body is the let of its test, `if test
{} else { br out }`, the source body, and last `t = v + k`, `v = t` and the branch back. `v` is a
local, set right before the block, and a bound that is not a constant is a local or a parameter. A
`continue` leaves a block around the source body. An `i32` immediate is read modulo 2^32. Only that
shape has its known turns written out or runs several turns a test; any other loop stays as written.
For a walk over a list of constants the producer hands the body and the constants to `unitWalk`, and
writes the loop where that declines. The passes that drop a proven bounds check read that shape too.

**Prints and failures.** `RPrint` calls the host's print family, imported first and in one order
(`PRINTS`). A failing list or string index leaves the index and the length in the two globals named
`__vl_trap_index__` and `__vl_trap_length__`, which the producer exports.

**Indexes in the code.** `compiler/wasm_refs.vl:wasmRefsOf` reads them back from the finished bytes:
types, functions, globals, data segments and table slots. A slot is an `i32.const` under 2^27 padded
to five bytes, where the writer gives such a number at most four. A caller that moves indexes writes
each in five bytes, which reads the same in the signed places (a heap type) and the unsigned ones,
and computes the entry's leading size again. A helper's name (`TailHelper.thName`), a global's
(`UnitGlobal.ugName`) and `unitTypeName` don't depend on lowering order; an index does.

## Prevents by construction

A new producer's output depending on a checker type, a syntax node or an earlier compile.

## Interface

- **Producer of the notes:** the caller, through `compiler/ir_rep_store.vl:repStoreNote`.
- **Readers:** `compiler/ir.vl:recHeapOf`, `compiler/ir_eq.vl` (`eqRepKind`, `listRepHeaps`), the
  lowering's local types and field, element and record writers, and the verifier's `rawAt` and
  `storedRetagFits`.
- **State:** the offers (`compiler/ir_inline.vl`), forgotten by every module's and program's reset
  (`irInlineReset`). `IrFn.irReady` says a unit's loops, copies and passes are done.
- **`IrFn.irUnit`** marks a unit, and `gHelpsOnAsk` a module of them, whose helpers and globals are
  given where first asked for.
- **Facts on the operation**, given by the producer where today's builder gives a syntax node:
  `OStr.osText` (a literal's text) and `RStrOp.soGrow` (how an append grows its string).

## How it is checked

`tests/vl/ir_unit.test.vl` builds a module by hand and runs it: loops, records, lists, strings
joined, grown and compared, numbers, prints, failing indexes, a record that holds itself, tests and
casts, a million tail calls, calls through a function value, each loop shape, and copied calls with an
edit to the copied function and to a called one. It also lowers two functions in both orders and
compares their code by name, and runs `support/ir_unit_reset.vl`, which compiles programs first and
compares the unit after them with a fresh one, and checks that no earlier offer reaches it.

## Status and gaps

- The lowering's own files still import the checker and the emitter, so both stay linked in.
- `rhsNotBare` refuses every map, closure and `==` operation. A producer writes them as raw operations,
  or widens the list with a test.
- One join takes at most 32 integers.
- A string literal over 10,000 bytes is built each time it is read, with no data segment.
- A `u8[]` is held on the runtime's own types (`runtimeType`). `unitCode` refuses a function
  with a variable that is a list of `i8`, `i16`, `u16`, atoms or `boolean | null`.
- A record field is read and written at its full width: a producer's `struct` entry must not pack one.
- `unitCode` reports a failure; a failure to write a shared helper (`unitHelpers`) is not.
- Only a unit of the same module is offered, and the whole-program passes of `-O` skip units.
