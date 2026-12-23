# One copy of a function per closure passed to it (`clo-copy`)

[Architecture](README.md) › `clo-copy`

**Status:** partial. Built in `compiler/ir_clo_copy.vl`; the calls it leaves to the table are below.

**Spec:** none new. A copy computes what its original does, in the same order, with the same traps.

**Invariant.** A copy of a function is its kept IR lowered again, and a lowering differs from the
plain one only in that a call whose closure operand is traced to one `RMakeClo` names that closure's
function, or the callee's copy for it, directly, without the environment where that function takes
none.

**Class.** The cost of a small function handed to a loop does not depend on whether the loop is
written out or lives in a function of its own. An engine cannot inline through `call_indirect`, and
[`fnrep`](fnrep/README.md) makes a call direct only where one function reaches the parameter from
the whole program.

## Prevents by construction

A wrong callee. The slot comes from the `RMakeClo` that made the value, traced through variables
with one definition, and is never read from a type, a name or a signature. The call is direct only
when the slot's own `$fnsig` is the one the call names, which `call_indirect` would check at run
time. This rests on `compiler/ir_defuse.vl:irDuOf` counting every write of a variable: a write it
missed would make a traced value stale.

A changed capture, identity or null trap. The closure is still built and still passed, so the callee
stores, compares and hands it on as before, and its environment is read from it at each call. That
read traps on null in a copy as in the original.

## Relation to other pages

- [`fnrep`](fnrep/README.md) decides a parameter's representation first. `clo-copy` reads only the
  parameters it left as a Closure; `Tag` and `Bundle` plans keep their own dispatch.
- [`ir-closed`](ir-closed/README.md): the pass reads built IR and writes none.
- [`lazy-check`](lazy-check.md) and `vl check`: no part of this runs in a check. The plan needs every
  unit of the program, so it runs where the whole program is linked: in the code section, once no
  unit is built again.

## Interface

- **Takers** (`compiler/ir_clo_copy.vl:cloCopyPlan`): a parameter the function never writes and calls, at that call's `$fnsig`; and, closed over the
  program, one it hands to a taker. A slot with a taker keeps its IR and its frame after its own
  lowering (`compiler/ir_clo_copy.vl:cloCopyHolds`), and every lowering grows its
  own lists of that frame's rows (`compiler/emit_bytes.vl:fbLazyRowsPut`).
- **Known closures** (`compiler/ir_clo_copy.vl:source`): an operand holds a closure this function
  makes, or a parameter's, when each variable on the way has one definition and each step keeps a
  closure representation. A parameter's is known only inside a copy that knows it.
- **Copies** (`compiler/ir_clo_copy.vl:cloCopyCallee`): asked at each direct call. The key is the
  callee and the function each argument is known to hold. The first call of a key mints a tail row,
  whose body the tail loop writes by lowering the callee's IR with that copy open
  (`compiler/ir_clo_copy.vl:cloCopyOpen`); a copy's own calls ask the same question, so a parameter
  handed on through several functions stays known.
- **Calls** (`compiler/ir_clo_copy.vl:cloCopyTarget`): asked at each closure call, or at its head
  where the arguments are written after it (`RCallRefHead`).

## Limit

A callee takes at most `COPIES_MAX` copies beside the original, so the code of the functions that
take closures stays within that many copies of itself whatever the number of call sites, and minting
ends. The first keys lowered take the places: the choice does not look at loops, so a fifth, hotter
call site calls the original. An original that no call reaches keeps no body.

## How it is checked

- `tests/vl-opt/closure_copies.test.vl` holds the lowering to its shape: how many functions still
  call through the table.
- `tests/cases/closures/closure-copy-per-argument.vl` holds what programs print where captures are
  written around the calls, and where the parameter is null, stored, compared, handed on or written.
- A copy that cannot be lowered is an internal compiler error, as for any claimed function.

## Status and gaps

These call through the table:

- a parameter written by its function, or read inside a closure the function makes;
- a closure in a variable with more than one definition, such as one an `if` chooses;
- a closure read from a list, a record or a global, or returned by a call;
- a `.map` or `.filter` handed the parameter (`RMapFilter`), whose loop writes its own call;
- a lifted function's captures, and a closure of a lifted function;
- a capture-free function whose result its table entry may convert;
- a parameter of a function that hands captures back to its caller, or past its 256th.

The kept IR and frames of the slots with takers last until the next compile's reset, past the code
section, their last reader ([`phase-life`](phase-life.md)).
