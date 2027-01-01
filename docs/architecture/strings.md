# Strings (`strings`)

[Architecture](README.md) › `strings`

**Status:** built

**Invariant.** A string is an immutable UTF-8 slice view (backing, start, len, cached hash), and
building a string is a lowering (n-ary concat fusion, site-cached append),
never a spelling the user has to know; a string local held as its fields is built at most once
per execution of its definition.

## How it works

**Representation.** Every `string` value is one header struct over a shared byte array: the
backing `(array (mut i8))` holding UTF-8 bytes, a byte offset `start`, a byte length `len`, and one
mutable `hash` field where 0 means "not yet computed". The emitter mints the header, the backing
and the raw `i32` array together on first ask (`sTy`, `sBackTy`). A `u8[]` has the same backing type, so a
module with neither carries none of them. `s.slice`, re-slicing and `.length` read or allocate a header only;
no operation writes into a backing that a visible view already covers. `s[i]` and lengths are
byte-indexed; code points come from iteration, as the strings design fixes.

**A string over a list's bytes.** `__str_take_bytes__(list, count)` (`compiler/ir_helper.vl:irStrTakeBytesFnCode`)
makes a string over the array of a `u8[]`, without a copy. Its caller promises that nothing uses the list
afterwards. Only std calls it, for a list that it made or that the host gave to it alone (`readTextFile`, `readAll`, a
long `toJson`). The string keeps the whole array alive, so where more than a fifth of it would be room, the helper copies.

**Split views.** A view nobody holds as a value is not built. `irStrViewSplit` marks a string
local defined once by a `.slice`, every use after that definition, at least one of them a read the
view's fields answer: an index read, a code unit read, `.length`, a slice of it, a compare's
first operand, a part of a unit's join (`strJoinsViews`), a bounds fact. Its
slice writes the backing, start and len into three locals (`strViewSlots`) instead of a header. Every such read
goes through the one view reader, `irLViewOf`, which answers a split local's locals, or writes a
slice temp read once by that consumer into fresh locals, and answers nothing for any other
operand, which the consumer then reads as a header ref. Any other read takes the view as a value:
it reads the view's header cache, which the definition clears, or sets to the header its producer
left, and the first such read fills from the locals (`strViewLazy`). Every split view has the
cache, so it allocates at most once a definition, as its slice did, and the split is never a
refusal. A compare with a short quoted literal tests the bytes in place
(`compiler/ir_text_help.vl:literalHelp`), of a view up to a longer literal than of a whole string, since
`__str_eq__` answers identical strings by identity and a view in locals has none; any other reads its fields through `__str_eq_view__`, which
shares `__str_eq__`'s byte loop. The index read keeps its own `len` as the bound and drops its
guard where `irBce` proved it. A loop holds the header of a whole string its body indexes in
a split view of its own ([`held-headers`](held-headers.md)). Where the turns of a loop are written out, each has its
own copy of a local that is set once, to a slice, before it is read (`compiler/ir_loops.vl:ownInCopies`).

**Runtime helpers.** Hashing, equality (of two headers, and of a view's fields with a header),
ordering (`compiler/ir_helper.vl:irStrOrderFnCode`, one signed answer `<`, `>`, `<=` and `>=` each test),
substring search, printing, the byte view and its inverse, and the literal fill are shared
helpers written once as IR in `ir_helper.vl` and lowered by `irLowerHelper` into the code
section's helper slots. Hash is FNV-1a over the view's bytes, memoised in the header; equality
tests identity, then length, then the bytes. Search tests each window's last byte, verifies on a
hit, and skips only starts it has excluded (a failed verify shifts to the last byte's previous
occurrence in the needle; a following byte absent from the needle's 64-bit byte filter skips the
window). It reads only bytes inside both views, allocates nothing, and answers the first byte
index at or after a start (a negative start is 0), the start itself for an empty needle, and -1 for a
start past the end. The literal pool
(`compiler/core/text_data.vl:textData`) gives every fitting literal its own exact-fit `array.new_fixed`, so a literal
never has slack.

**Joins, appends and slices** are helpers too (`compiler/ir_text_help.vl:textHelp`), one for each shape that a module
asks for (`compiler/gen_state.vl:textFn`): how the parts are joined, and whether each is a string, a view given as its
three fields, or an integer whose digits are meant. The parts are the call's arguments, in source order, so all are
evaluated, each once, before the helper copies any. A helper gives the backing, start and length, not an object: the caller
makes the header, which `-O` drops where the string stays in its function. A slice and a compare with a literal are the
same kind of function, but written where they are used (`compiler/ir_lower.vl:irLowerInPlace`), because a call would
cost as much as their work. A compare of a view reads the view's own locals, so its function never writes a parameter; a
slice's does, and takes copies. A part of one byte, as separators are, is stored without the engine's copy.

**Building is chosen at emit, per site, from facts the source already proves:**

1. *N-ary fusion.* A chain sums the lengths of its parts, allocates one exact-fit backing and copies each part in
   (`joinTexts`). A parenthesised sub-chain is its own chain. A chain of more than 256 parts is joined in runs, a run
   before the next one is evaluated, because engines limit a function's parameters.
2. *Site-cached append.* An append to `p` at either end, by `+` or a template, takes the buffer that
   its place last allocated and that buffer's frontier ([which appends share one](core/README.md)), and gives both
   back. `growText` extends in place only when the value's backing is that buffer (`ref.eq`) and its edge is the
   frontier; any other value copies into a fresh exact-fit buffer that becomes the site's. A stale answer costs a copy,
   never a wrong value. A miss allocates no slack, since that would stay in memory.

A part that calls `std:fmt`'s `toString` on an `i32` or `i64`, a template hole (`"\{i}"`) or the call
written out, is given as its `i64`, not as `toString`'s string: the helper renders each such part left to right by
`std:fmt`'s `toStringI64Into` into one module scratch byte list, and copies its digits from there. The scratch's only
writer is `numberTexts`, and between it and the helper's last copy nothing else is called, so the
scratch never holds two chains' digits. The text is `toString`'s by `std:fmt`'s contract, so there
is no second formatter. The renderer is the integer entry rather than `toStringInto`, whose union
parameter boxes and dispatches per call and pulls the float formatters into every module.

Both keep the copying lowering's evaluation order, so printed output does not depend on
which one fired. Only the allocation differs.

## Interface

- **Producers** (write the fact): `compiler/gen_state.vl:sTy` and `compiler/gen_state.vl:sBackTy`
  mint the representation; `compiler/core/strings.vl` writes a chain, a template, an append and a slice as `RStrOp`;
  `compiler/core/text_data.vl:textData` places the literals; `compiler/ir_str_view.vl:irStrViewSplit` decides which
  views are held in locals, admitting a view any of whose reads `strViewReads` names.
- **Readers** (consume it): `compiler/ir_lower_ref.vl:lowerJoin`, `sliceInto` and `equalsLiteral`, by the helpers of
  `compiler/ir_text_help.vl`,
  and the shared helpers in `compiler/ir_helper.vl` (`irStrTakeBytesFnCode`, `irStrHashFnCode`, `irStrEqFnCode`, `irStrEqViewFnCode`,
  `irStrIndexOfFnCode`, `irStrBytesFnCode`, `irPrintTextFnCode`). `compiler/ir_lower.vl:irLViewOf` is the one reader of
  a header in locals. Any other read of a split view takes its header cache
  (`compiler/ir_str_view_bytes.vl:strViewLazy`).

## How it is checked

- The corpus under `tests/cases/strings/` pins output for every building shape: the accumulator
  (`accum-*`), its disqualifiers, the site-cached forms, chain order, equality and hashing
  agreement, slicing and byte views; `slice-view-split.vl` pins split views and
  `tests/cases/traps/split-string-view-index-past-len-traps.vl` their bound.
- `scripts/oracle/gen_data.ts` generates programs over strings and evaluation order, graded
  against the oracle (see [`oracle`](oracle.md)).
- A cost regression in building shows in the seed-size and self-compile fuel ratchets, since
  the compiler builds its own output with these
  lowerings.

## Prevents by construction

A program whose output depends on whether a string was built by `+`, a builder, or an append
that aliases a view someone else still holds, or on which building shape rendered an integer part,
or on another chain's rendering. A split view that allocates more than its slice did: every
value read takes the one header its definition's first such read builds.

## Gaps

Nothing checks the promise of `__str_take_bytes__`: a write to the list afterwards changes the string.

A read `strViewReads` does not name takes a split view's header, built once a definition; a
view no read takes as fields keeps its header. That costs an allocation, never a wrong value.
