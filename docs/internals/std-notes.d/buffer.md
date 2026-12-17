## `std:buffer`

- The design record is `docs/internals/buffer-design.md`; the module implements §C's
  sequencing item S5, with O1 = (c) — `Buffer` is std VL, not a compiler-known type.
- **Bounds: none, by design (§A4) — with two exceptions, both for one reason.** An access
  past the end of the MEMORY traps in the engine, and that trap is the memory-safety proof;
  a VL-level check would only make it quieter. Past the end of a `Buf` but still inside the
  memory is where that proof does not reach, and that is what both exceptions check. The
  typed views check at construction (§J3 is why, rather than per access); the `u8[]` bulk
  pair checks per call. `bulk-copy-design.md` §E3 proposed that the pair NOT check and treat
  a short `src` as fewer bytes; the owner overrode it, because an over-long range hands
  `writeFile` or a decoder a `u8[]` whose tail is a neighbouring buffer's bytes with nothing
  to tell it apart.
- **`memory.grow` detaches every host view of `exports.memory.buffer`** (O5 = lazy
  growth, no epoch export). A stale view is detectable by `view.byteLength === 0`. This
  is what Emscripten's `updateMemoryViews()`, wasm-bindgen's `byteLength === 0` probe
  and Go's `wasm_exec.js` buffer-identity check all do; none exports a growth counter,
  and neither does this module.
- **`ensureCapacity`'s `-1` branch is defensive, not routine.** `Buffer`'s i32 overflow
  guard caps `end` at 2^31 — at most 32768 pages — and wasm32's own ceiling is 65536, so
  the SPEC limit is unreachable from here and only host resource exhaustion produces the
  -1. Both hosts grow a 2 GiB request without complaint (wasmtime 47 and V8 alike,
  measured), which is why no corpus fixture pins that line.
- **The heap window is the build's, not the module's.** `__heap_base__()` and
  `__heap_limit__()` each lower to a `global.get` of an immutable global the emitter appends
  only when a program reads one, set by `vl build --heap-base=/--heap-limit=` (defaults 1024
  and 2^31-8). The allocator counts `bumpOff` from the base, so its global keeps a constant
  initialiser and the module needs no start function.
- **`Buffer`'s window check is one comparison, and that is load-bearing.** `byteLength >
  limit - base` cannot overflow (the window lies in `[0, 2^31)`) and, because both ends are
  multiples of 8, a length that passes still fits once rounded up — so it REPLACES the old
  `next < base` overflow check instead of joining it. Adding it as a second check pushed
  `Buffer` past the always-inline size `tests/vl/view_descriptor_melt.test.vl` prices (§M4), and
  the `Buf` stopped melting; a lazy "0 means unstarted" bump pointer did the same.
- **`ALIGN` is a performance choice, not a correctness one.** Wasm's alignment immediate
  is a hint and every load/store here is legal at any address; the unaligned cases in
  `tests/cases/memory/` pin it.
- **`fill`'s guard is policy, and it is std's job (O1 = (c)).** Both bulk instructions
  take an UNSIGNED byte count and VL has no unsigned i32, so a negative `len` is ~4 GiB
  and traps in the engine (`tests/cases/memory/bulk-negative-length-traps.vl`). The byte
  loops these bodies replaced treated a non-positive `len` as "write nothing", and that
  behaviour is pinned by `tests/cases/std/buffer-bulk.vl`.
- **`fill` nests rather than returning early** because a BARE `return` in a void function
  type-checks and then fails at emit with `emitProgram: bare return is not supported`.
  `std:array`'s `sort` has the same shape for the same reason.
- **`store8` must stay one instruction.** A read-modify-write over the containing word is
  unobservable from VL (no threads, no shared memory) but not from the host, and
  `tests/node/exported_memory.ts` reads the untouched neighbours through the exported
  memory. `store16` was two byte-wide read-modify-writes because a halfword at an address
  congruent to 3 mod 4 straddles two words; the instruction has no such difficulty.
- **The views are `new` because VL is STRUCTURALLY typed** (`newtype-design.md`): spelled
  plainly, `F32View` and `I32View` would be ONE type and `iv.getF32(0)` would silently
  reinterpret integer bytes as a float. Erasure makes the brand free; §M has the rulings.
- **`F32Base` is a separate MINTER, not `byteAddrF32`'s return type.** Branding that one
  was tried and is wrong: it exists for raw address ARITHMETIC, and a brand makes
  `a + (i << 2)` a type error (`operator '+' mixes F32Base and i32`) at every use in this
  tree.
- **The hoisted accessors are a LIBRARY answer to a measured cost.** The view accessors
  take the view, so each access re-reads `base` and `length` and nothing hoists those out
  of a loop; the compiler-side repairs were measured and REFUTED (§M8).
- **`getF32At`'s leading `base` is nominal `self`-first only.** An `F32Base` is an i32
  newtype and an i32 is not a UFCS receiver — `pb.getF32At(n, i)` is
  `member access '.getF32At' on non-object F32Base`. It keeps the leading slot for
  uniformity with `bufferMark()` / `bufferRelease(mark)`.
- **The bracket forward is a real frame at the unoptimized rung.** `x[i]` emits a call to
  the `"[]"` function, which then calls `getF32`, where `x.getF32(i)` emits one call. Both
  `-O` and `-O3` inline it away; §M2 has the number. `wasm-opt -O` does NOT inline the
  plain accessor wrappers; `-O3 --closed-world` does (§O1).

- **The byte-wide views (`u8view`/`u16view`, #9675) copy the i32 contract exactly**: an
  extent check per view, `0 <= i < length` per access, and an out-of-range WRITE traps as
  `setI32` does, because a silent write corrupts the neighbouring column. A write keeps the
  low bits like `store8`/`store16`, so storing 300 into a u8 is not checked. A u16 view
  needs no even `off`: the halfword instructions are legal at any address. There is no
  `i8`/`i16` view because no consumer column is signed: they would add ~11 exports per
  width on speculation, and a signed column reads through `loadI8`/`loadI16` meanwhile.
  `viewNarrowBase` is separate from `view4Base` so the i32/f32 views' bodies, and so every
  existing program's bytes, stay as they were.

- **`window` is a view, not a copy, and CHECKS its range** — the one `Buf`-returning
  function besides `Buffer`. It traps rather than answering an error, which is this
  module's convention for every range check (`storeBytes`, `loadBytes`, the views), and is
  why `std:fs` can take a window without a second error channel. Named by the std review
  (`fs-streaming-design.md` §5): `u8view` would promise the `[]` indexing the typed views
  have, `view` drops the width, `slice` copies on arrays. Not re-exported from `std:fs`.

- **`type Buffer = Buf` is an alias, not a rename** (diderven DV-1212). `import { Buffer }`
  could call the constructor but not write the type, unlike `IdTable`, whose one name is both.
  `Buf` stays the name std's own signatures and diagnostics use, because every consumer
  importing `std:buffer` already writes it; std has no deprecation path to retire it.

## `std:buffer` over a shared memory (2026-09-24)

- The shared allocator is inline in `Buffer`, `bufferMark` and `bufferRelease` under
  `if __memory_shared__() { … }`, which the compiler folds per build (`foldMemShared`). It is
  inline, and the header size is a literal `8`, because the compiler emits every private
  function and every top-level `const` of an imported module whether or not a build uses it:
  a helper or a `const` used only by the shared path would change every default build's bytes.
- `bumpOff` means two things: bytes handed out from the heap base in an unshared build, and
  where this instance's latest `Buf` ended (from heap base + 8) in a shared one.
- `memory.grow(0)` rather than `memory.size` after a refused grow, and before believing the
  header's page is absent: V8's per-instance `memory.size` can lag another instance's growth.
- The shared `bufferRelease` returns, not traps, on a mark past the pointer: another instance's
  release can legitimately rewind below it.
- Protocol and rationale: [`cli-design.md`](../cli-design.md#linking-units-to-one-memory-the-provider-recipe);
  layout: `buffer-design.md` §N.

## `Buffer` names its refusal (#12110, 2026-12-06)

- A negative length, the heap limit and a refused `memory.grow` each trap through
  `__trap__(msg)`, which writes the message through the `__print_*` sinks before `unreachable`,
  the path a failed `as!` takes. No `std:process` `panic` existed yet (D18528); when it lands,
  these three calls move to it. The head is `std:buffer.Buffer: `, the shape every std trap
  message has; the request's size rides in the reason.
- The remedy names the flag that moves the limit: `--max-memory`, or `--shared-memory=<pages>`
  for a shared memory, whose max that flag declares, or `--heap-limit` unless the limit is
  already the highest `vl build` accepts (`HEAP_LIMIT_MAX`, the twin of `compiler/cli_args.vl`'s
  `HEAP_LIMIT_DEFAULT`, which std cannot import: move both together). The memory's size is reported, not its max: a module has
  no intrinsic that reads the declared maximum.
- Cost: the message's `\{}` holes link `std:fmt`'s `toString`, so a module that calls `Buffer` and
  formats nothing else grows by about 1.7 KB at `-O` (160 to 1841 bytes for the issue's repro).
  The values are kept because the failure this explains is a long-running module that leaks scratch
  across calls, where the bytes in use are the clue and appear nowhere in the program or its build
  flags. The two cheaper spellings that keep them were declined: a private decimal renderer
  duplicates `std:fmt`, and a `+` chain is a `prefer-interpolation` finding the interp ratchet
  counts under `std/`.
- Every refusal goes through one cold `refuse(byteLength)`, called from two sites so the optimizer
  keeps it out of line (one caller is inlined whole), and it re-derives which limit refused and the
  bytes in use from `bufferMark()`. Even so, the two calls make `Buffer` 65 by binaryen's measure
  (60 without them), so `buffer-design.md` §M4's inline lever melts `axpy-view` at 70, not 60.
  Under a shared memory the limit is re-derived after the fact, so a concurrent release can
  misname it (a wrong remedy line, never a wrong value).
- Running out of memory traps rather than returning `Buf | E`: an allocator whose every call the
  caller must narrow is a tax on every use, and a program that has exhausted its memory has no
  useful recovery at the call site.

## Refusals name themselves; a per-access index check does not (D18727, 2026-12-16)

- A view's extent check and `bufferRelease`'s mark check trap through `rangeRefuse(fn, off, count,
  length)` and `markRefuse(mark)`, so the message is `std:buffer.<fn>: <value> …` like `Buffer`'s.
  The function name rides as an argument, so the message text is linked once per module.
- Every message, `Buffer`'s included, is written by one `stop(msg)`. A program that builds a view
  also calls `Buffer`, so `stop` keeps two callers and binaryen keeps it out of line. Inlined, its
  print loop lands in the function that builds the view, which `tests/vl-opt/view_bounds_shape`
  counts as a loop call: the `hoist` rows stop being bare at `-O3`.
- A per-access index check (`getF32`, `setU8`, the `*At` forms) keeps its bare `__trap__()`. Any
  message there is a call in the kernel loop: measured, the VL inliner stops unfolding the
  accessors at `none`, and at `-O` `reduce-view` reloads the descriptor per element again (7
  `struct.get`s in the loop, from 0), the reload `buffer-design.md` §M4 prices at 3.0x. The trap's
  source frames still name the accessor and the caller's line.
- Cost: a program that uses views grows by about 0.6 KB at `-O` (3182 to 3820 bytes for `axpy-at`);
  the `tests/vl-opt` loop shapes are unchanged at every rung.
- `std:test`'s `vltAbort` keeps a bare `__trap__()`: the runner reads the recorded message back
  after the trap and reports it, so a reason on the print sinks would print it twice.
- The trap messages build with `+` and a private `dec`, not template holes (D19759). A template
  hole makes its module import `std:fmt` at token time, before any hole's type is known, so every
  `vl check` that imported `std:buffer` also checked `std:fmt`. Plain `+` keeps the text identical:
  an uncached check of `import { Buffer } from "std:buffer"` went from about 87 ms to 36 ms.
