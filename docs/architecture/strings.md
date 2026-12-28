# Strings (`strings`)

[Architecture](README.md) › `strings`

**Status:** built

**Invariant.** A string is an immutable UTF-8 slice view (backing, start, len, cached hash), and
building a string is a lowering (n-ary concat fusion, in-place accumulator, site-cached append),
never a spelling the user has to know; a string local held as its fields is built at most once
per execution of its definition.

## How it works

**Representation.** Every `string` value is one header struct over a shared byte array: the
backing `(array (mut i8))` holding UTF-8 bytes, a byte offset `start`, a byte length `len`, and one
mutable `hash` field where 0 means "not yet computed". The emitter mints the header, the backing
and the raw `i32` array together on first ask (`sTy`, `sBackTy`), so a module with no string
value carries none of them. `s.slice`, re-slicing and `.length` read or allocate a header only;
no operation writes into a backing that a visible view already covers. `s[i]` and lengths are
byte-indexed; code points come from iteration, as the strings design fixes.

**Split views.** A view nobody holds as a value is not built. `irStrViewSplit` marks a string
local defined once by a `.slice`, every use after that definition, at least one of them a read the
view's fields answer: an index read, a code unit read, `.length`, a slice of it, a compare's
first operand, an accumulator part, a part of a unit's join (`strJoinsViews`), a bounds fact. Its
slice writes the backing, start and len into three locals (`strViewSlots`) instead of a header. Every such read
goes through the one view reader, `irLViewOf`, which answers a split local's locals, or writes a
slice temp read once by that consumer into fresh locals, and answers nothing for any other
operand, which the consumer then reads as a header ref. Any other read takes the view as a value:
it reads the view's header cache, which the definition clears, or sets to the header its producer
left, and the first such read fills from the locals (`strViewLazy`). Every split view has the
cache, so it allocates at most once a definition, as its slice did, and the split is never a
refusal. A compare of a view with a short quoted literal tests the bytes in place
(`compiler/ir_lower_ref.vl:viewEq`), a longer one than a whole string's compare does, since
`__str_eq__` answers identical strings by identity and a view in locals has none; any other reads its fields through `__str_eq_view__`, which
shares `__str_eq__`'s byte loop. The index read keeps its own `len` as the bound and drops its
guard where `irBce` proved it. A loop holds the header of a whole string its body indexes in
a split view of its own ([`held-headers`](held-headers.md)). Where the turns of a loop are written out, each has its
own copy of a local that is set once, to a slice, before it is read (`compiler/ir_loops.vl:slicesIn`).

**Runtime helpers.** Hashing, equality (of two headers, and of a view's fields with a header),
ordering (`compiler/ir_helper.vl:irStrOrderFnCode`, one signed answer `<`, `>`, `<=` and `>=` each test),
two-part concat, substring search, the byte view and its inverse, and the literal fill are shared
helpers written once as IR in `ir_helper.vl` and lowered by `irLowerHelper` into the code
section's helper slots. Hash is FNV-1a over the view's bytes, memoised in the header; equality
tests identity, then length, then the bytes. Search tests each window's last byte, verifies on a
hit, and skips only starts it has excluded (a failed verify shifts to the last byte's previous
occurrence in the needle; a following byte absent from the needle's 64-bit byte filter skips the
window). It reads only bytes inside both views, allocates nothing, and answers the first byte
index at or after a start (a negative start is 0), the start itself for an empty needle, and -1 for a
start past the end. The literal pool
(`collectStrPool`) gives every fitting literal its own exact-fit `array.new_fixed`, so a literal
never has slack.

**Building is chosen at emit, per site, from facts the source already proves:**

1. *N-ary fusion.* `exprIsStrConcat` is the one predicate that both routes a `+` to string
   lowering and flattens a maximal `+` chain, so the walk and the dispatch cannot disagree about
   where a chain ends. A chain of three or more parts evaluates each part left to right exactly
   once, sums the lengths, allocates one exact-fit backing and copies each part in
   (`compiler/emit_str_parts.vl:strCatN`). A parenthesised sub-chain is its own chain.
2. *In-place accumulator.* `strAccScan` proves, per function, that a local `let s = "..."` is only
   ever reassigned `s = s + parts` or a literal, that no part mentions `s`, and that no nested
   function captures it. Then the append grows the binding's own backing by doubling and writes
   past the old end. The backing is the string; there is no builder object to materialise.
   `strAccScanStart` runs the same proof over the whole module for a top-level accumulator.
3. *Site-cached append.* Every other `p = p + parts` or `p = parts + p` in a loop (a field, a
   list cell, a map value, a parameter, a prepend) owns two locals: the buffer that site last
   allocated and its frontier. `strSiteCatTail` extends in place only when the value's backing
   is that buffer (`ref.eq`) and its edge is the frontier; any other value copies into a fresh
   exact-fit buffer that becomes the site's. A stale answer costs a copy, never a wrong value.

All three take their parts through one pop prologue and read each part's backing, start and
length through one accessor (`compiler/emit_str_parts.vl:strPartsPop`, `strPartField`), so a part
held as a view in locals, or an integer part rendered in place, is one rule for all three. A part
that calls `std:fmt`'s `toString` on an `i32` or `i64`, a template hole (`"\{i}"`) or the call
written out, is built as its `i64`, not as `toString`'s string: once every part has been evaluated,
each such part is rendered left to right by `std:fmt`'s `toStringI64Into` into one module scratch
byte list, and the chain copies its digits from there. The scratch's only writer is `strPartsPop`,
and between it and its tail's last copy the lowering emits no call but `toStringI64Into`, so the
scratch never holds two chains' digits. The text is `toString`'s by `std:fmt`'s contract, so there
is no second formatter. The renderer is the integer entry rather than `toStringInto`, whose union
parameter boxes and dispatches per call and pulls the float formatters into every module.

All three keep the copying lowering's evaluation order, so printed output does not depend on
which one fired. Only the allocation differs.

Fusion stays inline rather than calling a fixed-arity helper: the call costs up to about 10% at the
small arities most chains have, and the helper family adds bytes to every string-using module. Ropes
are not used because they would change the string representation for every program to fix a pattern
static analysis can see. The accumulator appends into the binding's own backing rather than a
separate builder, so no materialisation is needed at loop exits, `break` or `return`; a site-cache
miss allocates exact-fit because slack on a miss is retained memory, not garbage.

## Interface

- **Producers** (write the fact): `compiler/gen_state.vl:sTy` and `compiler/gen_state.vl:sBackTy`
  mint the representation; `compiler/ir_build.vl:strChainPartAt` decides which chain parts are
  rendered in place (`RStrOp.soHoles`, by `compiler/tpl_hole.vl:tplIntHoleArg`); `compiler/emit_sections.vl:collectStrPool` builds literals;
  `compiler/emit_plan_union.vl:strAccScan` and `compiler/emit_plan_union.vl:strAccScanStart` decide which
  bindings accumulate in place; `compiler/ir_str_view.vl:irStrViewSplit` decides which views are
  held in locals, admitting a view any of whose reads `strViewReads` names.
- **Readers** (consume it): `compiler/emit_str_parts.vl:strCatTail`,
  `compiler/emit_str_parts.vl:strSiteCatTail`, `compiler/ir_lower_ref.vl:accAppendTail` (each
  through `strPartsPop`), the reach passes that keep the renderer
  (`compiler/emit_reach_first.vl:reachFirstCompute`, `compiler/reach_key.vl:dfeScan`) and the
  shared helpers in `compiler/ir_helper.vl`
  (`irStrHashFnCode`, `irStrEqFnCode`, `irStrEqViewFnCode`, `irStrConcatFnCode`,
  `irStrIndexOfFnCode`, `irStrBytesFnCode`), which every map key, `==`, `is` and `print` on a
  string goes through. `compiler/ir_lower.vl:irLViewOf` is the one reader of a header in locals;
  each read `strViewReads` names reads through it, the legacy slice tail through
  `compiler/ir_str_view_bytes.vl:strScrField`. It also decides the fused case — a slice temp read
  once at such a consumer, whose dominance is `takeUse`'s single use rather than the pass's proof.
  Any other read of a split view takes its header cache (`compiler/ir_str_view_bytes.vl:strViewLazy`).

## Entry points

- `compiler/gen_state.vl:sTy`: the string header heap type, minting the string trio on first ask.
- `compiler/ir_helper.vl:irStrHashFnCode`: the memoised hash that every string-keyed map reads, and
  each test of a text for one of a few in the new core. `strHashOf` gives the same when the program is built.
- `compiler/ir_helper.vl:irStrConcatFnCode`: the two-part concat the fused and cached forms replace.
- `compiler/ir_helper.vl:irStrIndexOfFnCode`: the substring search from a start, `__str_index_of__`, that `std:str`'s `indexOf` calls.
- `compiler/emit_classify.vl:exprIsStrConcat`: the one predicate for "this `+` is a string concat".
- `compiler/emit_str_parts.vl:strCatTail`: one allocation for an n-part chain.
- `compiler/emit_str_parts.vl:strPartsPop`: a chain's parts popped, its integer parts rendered.
- `compiler/tpl_hole.vl:tplIntHoleArg`: whether a part is an integer `toString` rendered in place. Every reference to `toString` spells its merged name, so a callee spelled otherwise is answered without a declaration lookup.
- `compiler/emit_plan_union.vl:strAccScan`: the per-function accumulator proof.
- `compiler/emit_plan_union.vl:strAccScanStart`: the same proof for a module-level accumulator.
- `compiler/emit_str_parts.vl:strSiteCatTail`: the run-time-checked append for every other place.
- `compiler/ir_str_view.vl:irStrViewSplit`: which string locals are held as a header in locals.
- `compiler/ir_lower.vl:irLViewOf`: the one reader of a split or fused view.
- `compiler/ir_str_view_bytes.vl:strViewLazy`: a split view's header, built once a definition.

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

## Status and gaps

Built: the representation, all three lowerings and split views hold today.

- A boolean or float part, a method-spelled `i.toString()`, and an integer part in a generic
  body still build `toString`'s string: a cost gap, not a wrong value. A generic body's part is
  left out because `tplIntHoleArg` reads the template's type, not the type at the instance.
- The renderer is kept by the reach recognising an integer part (`tplIntHoleArg`), not by a
  demand the check records.

- A read `strViewReads` does not name takes a split view's header, built once a definition; a
  view no read takes as fields keeps its header. A cost gap, not a wrong value.

- A template-spelled self-append (`` s = `${s}x` ``) is not recognised as an append, so it takes
  the copying lowering: a cost gap, not a wrong value.

## Open questions

String identity for equality, measured by a census of every `__str_eq__` call in the self-compile
(64.9M calls) and the benches. Of the self-compile's calls, 26.4%
are identical references, 52.3% differ in length, 6.8% are equal but not identical and 14.6% are
equal-length and unequal. None of the candidates below is built. They are about any two strings; the new core
compares a hash with a constant only where a text can be one of a few fixed ones ([core-unions](core/unions.md)):

- *A cached-hash test* before the byte walk (both hashes set and different answers 0) was built
  and measured. 93% of the equal-length unequal calls take it, yet it saves only 0.04% of the
  self-compile's fuel, since an unequal walk usually stops in its first eight bytes. Every equal
  compare pays the extra test, which costs the map benchmarks' probes 2.7% to 4.5% of their fuel
  (`word-freq` +4.5%, `set-ops` +3.2%, `map-string` +2.7%) and `str-eq` 2.0%.
- *Canonicalising* a string to the pooled literal it just matched reaches 4.3% of calls (a later
  compare of the same string with the same literal).
- *Atoms* (pooled literals compared by identity alone) reach 2.1% (two unequal literals of one
  length).
- *A static table of the program's literals*, probed on a string's first compare, reaches the 7.5M
  literal-against-runtime compares, of which 2.4M are against a string equal to no literal.
- *Full runtime interning* is parked. Why: WasmGC has no weak references, so an intern table keeps
  every string alive, and evicting one breaks the atom invariant (two equal strings, two atoms).
  It is also the only candidate that reaches the benches' losses: their compares are map probes
  after a hash match (`word-freq`, `map-string`, `set-ops`: all equal but not identical, run-time
  strings), which no literal scheme touches.
