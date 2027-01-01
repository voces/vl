# Loops and calls written out (`ir-loops`)

[Architecture](README.md) › `ir-loops`

**Status:** partial

**Invariant.** A loop is written out, copied as a block or unrolled, and a call is replaced by its callee's body, only
where the IR alone proves the same answers, in the same order, with the same traps.

## Prevents by construction

A copied body that takes another path than its call: `copyRun` alone writes what follows a `return`, for a constant test
and a variable one. A record in memory only because a small helper that reads and stores its fields was called.

## Interface

- **Producer:** `compiler/ir_unit.vl:unitReady` runs the steps once for each function, in this order: the loops
  (`compiler/ir_loops.vl:irUnitLoops`), the constant lists (`compiler/ir_const_list.vl:irConstLists`), the calls
  (`compiler/ir_inline.vl:irInlineCalls`) and the passes (`compiler/ir_passes.vl:irUnitPasses`).
- **Facts:** `compiler/ir_loop_copy.vl:irCopyFact` and `compiler/ir_unroll.vl:irUnrollFact` say what a loop is.
  What writes a bound is `compiler/ir_defuse.vl`'s answer, calls included.
  `compiler/ir_rec_sroa.vl:irMeltingCalls` says which calls alone keep a record in memory, and `irHoldsParams` which
  callees may be copied for one.
- **Copier:** `compiler/ir_copy.vl:copyRun` writes loop copies and inlined bodies.
- What may go or move is the effect class of each operation (`compiler/ir_effect.vl`).

## Loops

**Block copy.** A loop whose every trip moves one element of a list into a list of the same rep, at indices that step
by one under a `<` or `>` test against a bound held in a variable or constant. Before the rolled loop goes one checked
`RListCopy`, whose helper (`compiler/ir_helper.vl:irListCopyFnCode`) copies only when the loop would write the same
elements without trapping: both ranges in bounds by an unsigned test, so a wrapped count or start fails it, and over
one backing an order that a forward `array.copy` reproduces. When it copies, each stepped variable jumps by the trip
count and the loop's first test leaves it. When it does not, the loop runs unchanged and traps where it would have.

**Written out.** A loop over a constant range of at most 16 trips (`UNROLL_MAX_TRIPS`) whose copies hold at most 256
statements. Each copy reads the variable as a constant, so index arithmetic folds to fixed addresses. It stays rolled
when the body writes the variable or holds an operation that keeps it rolled, such as a closure or a slice, or a call.
Why: a call outweighs the test and step, and unrolling one in run-once code would make the callee run-once and
stop it being inlined. In a getter, or a function one reaches, it is written out at any size, calls included, since the
getter's step budget counts its trips. A walk over a constant list of 1 to 16 numbers that nothing writes is written
out within 128 statements (`WALK_MAX_NODES`), since such walks sit in ordinary code. A loop around a written-out one
counts its copies, so the limits don't multiply.

**Unrolled.** A cheap loop that steps by one runs four copies per trip. Why: once the list is held in locals, its cost
is per-trip overhead that V8 keeps, and four copies get most of eight's gain at half the code. Copy `k` reads `v + k` as an
expression and not a chained increment, so `local-cse` can merge reads of one element.

A walk of one list may also read other lists at other indexes, each with its check, and test and cast what it reads. Why:
a short body costs less than the walk's own test and step. With such a body, a loop whose bound is not that list's length stays rolled. So does
any loop that divides, where the division outweighs what copies save.

Here and in a loop written out, each copy has its own variable for a slice, a record or a list that the body sets once before it
reads it (`compiler/ir_loops.vl:ownInCopies`, asked once per function). Why: what is read without an object is a variable set in one place, and with one
variable for all copies each turn would make the record of a flat list again. A list is held before the loop
([`held-headers`](held-headers.md)) only where its variable is set once in it.

**Rolled.** Loops stay top-tested (`block { loop { br_if exit; body; br loop } }`). Why: the bottom-tested form
makes the back edge conditional, which costs Cranelift a register shuffle and a spill per edge, up to 2.4 times slower
under wasmtime, and is neutral on V8.

## Calls

The inliner's budget is a count of statements, 16, because a copy is lowered as the callee is, so its cost is its
statements. 16 takes the small kernels that the pass exists for, and a larger budget buys bigger copies at more compile
cost. A callee that builds a record of numbers may hold 26, a cross product's 23 among them, because its copy is
mostly field reads that splitting the record deletes. So may one that tells functions apart by their numbers, as the
function that calls through a function type does (`compiler/core/dispatch.vl`): it is copied where every function that it
calls was small enough to be copied into it, about 60 bytes for two of them, and saves a call in each turn of a loop.
A callee with a loop is copied only where it is passed a record, since the loop costs more than the call.

**Records passed to helpers.** A record that a function builds is held in locals once nothing but reads and stores of its
fields is left of it (`compiler/ir_rec_sroa.vl`), and a call that takes it keeps it in memory. So a callee that only
reads and stores the fields of a parameter (`irHoldsParams`) may hold 64 statements where the calls that would copy it are
all that keeps a record of the caller there (`irMeltingCalls`), and one function takes in at most 256 such statements
(`INL_MELT_TOTAL`), small callees not counted. Past that, the larger callees stay calls and the record is allocated.
Every build does this, `-O` included, because `wasm-opt` inlines by size alone and leaves such a record in memory. Under
`-O` the inliner copies only those calls and, until the total is used up, other small callees that are passed a record,
except those of a record that didn't fit, and leaves the rest to `wasm-opt`. The total bounds the size of the code: past
it an `-O` build allocates where copying every call would not.

**Records written more than once.** A variable that gets a new record in each turn of a loop is held as its fields where every
value it takes is a literal or another such variable, and every use reads a field or copies the whole (`splitWebs`). None of its
fields is stored and none of its records compared, so no program can tell. A field that nothing reads is not kept, and so a
record that only it held is not built either. A record with references is split up to 8 fields (`WEB_FIELDS`), because each copy
of it becomes a copy of every field.

**Machine code.** No optimizer follows there (`compiler/gen_state.vl:isNative`), so every small callee is copied whatever it
is passed, and it may hold more: calls, reads and writes of variables, lists, maps and texts, and statements that give a
value (`ir_inline.vl:movable`). A copied call is not copied into again, so functions that call each other in a ring end. The
caller learns what its copy names (`noteNames`). A call that may take the place of its caller's frame stays one where the
callee ends in a call itself (`loosens`): in a copy that call would keep the frame, and a million of them the stack. For
that, `ir_inline.vl:mayEnd` is true of every call that `native/chains.vl:isEnd` takes. Values wait in places of their own
there, so none has to leave its place for a copy.

**Early returns.** A callee may return before its end where each `return` ends its body or an arm of an `if` that does
and gives no value (`compiler/ir_copy.vl:irTailReturns`): what follows the `if` becomes its other arm, and each value goes
to one local. Where the test is a constant, only the arm it takes is copied, with what follows if that arm doesn't return.

A copied right side is one whose lowering reads only its operands and its own fields. A copy may stand while an
earlier value waits for its reader only where the callee is lets, sets of its own locals and a last `return`: each let is
written where it is read, a set first writes every value held before it, and a value that the lowering cannot take in
that order waits in a local ([`stackify`](stackify.md)), so neither a trap nor an effect moves past another. Before a
copy made for a record, each temp that waits past it turns into a local first (`unhold`), and its readers stay as they
are.

## How it is checked

- `tests/cases/loops/`: `unrolled-range-loops.vl`, `partial-unroll-range-loops.vl`, `const-list-walk-control.vl`,
  `loop-control-matrix.vl`, `walk-reads-module-lists.vl` and `walked-list-replaced-in-body.vl` print what the rolled loops print.
- `tests/cases/records/record-passed-to-helpers-that-write-it.vl` holds the order of reads, writes and returns in copied helpers,
  and `tests/vl-opt/melted_arguments.test.vl` the allocations left at every rung.
- `tests/vl-opt/` holds the shape of the built code, and `tests/vl/ir_unit/` runs random functions both ways.

## Gaps

- A record whose larger callees hold more than `INL_MELT_TOTAL` statements together keeps its allocation, also under `-O`. So
  does one passed to a helper that returns from inside a loop.
- A record written more than once stays whole where a field is itself a record, a function, or a new list or text made inside
  the literal, where a field is read only to fill itself again (`prev: a.prev`), and where the value is an `if` whose arms are
  the literals.
- A trap in a copied helper names the line of the call, and the helper has no line in the trace.
- A loop over a range with a written end, `0 to n`, keeps the check of the index.
- A constant part of an address stays an add and doesn't become the access's offset.
