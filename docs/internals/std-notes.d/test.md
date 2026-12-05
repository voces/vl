## `std:test`

- **The D941 family is why the receipt is EAGER.** Every `T`-dependent fact is computed once
  inside `expect` from the RAW parameter, because the lazy spellings are the miscompiling
  ones: D941 re-forwards a generic parameter, D942 mis-answers `is` on the carrier field,
  D943 captures the generic value, D944 widens then narrows. The render ladder therefore
  lives once, in `vltShow<T>(value: T)` over a raw value — the one placement today's
  monomorphizer answers correctly for every `T` measured.
- **`VltAtomReps` is registration, not a type anyone names (D947).** Declaring the five-atom
  value union mints the i32/i64/f64 value-box heap types and the string payload type in
  every module that links `std:test`, so a generic `is` ladder instantiated at a union `T`
  lacking some atom still VALIDATES — the missing-atom arms are dead at runtime, but their
  emitted casts need the types to exist. It is the side effect v1's five-atom receiver union
  had by existing, kept as one line. Remove it only when D947 closes compiler-side.
- **`.toEqual` compares with the SAME `==` the operands get outside a test, and the ONE
  recorded exception is GONE.** A union `T` holding a non-atom member used to be check-clean
  invalid wasm where v1 refused it loudly (the D941 family, D947). Re-run 2026-09-03 over
  `type U = i32 | { x: i32 }` at both an `i32` and a struct payload: both pass. `VltAtomReps`
  is the registration that half of this rests on and stays until D947's own bar says
  otherwise.
- **One VL rule governs the file's shape:** a function's result type is its TAIL statement's
  and a test BODY is `() => void`, so every function a body can end with must be void —
  hence `vltDone()` and matchers closing with a call rather than an `if`.
- **`done()` exists because void-return covariance on function values does not.** That fix is
  not free: the array's element type IS the interned `$fnsig`, so it needs a real coercion,
  not a relaxed check. Filed in `docs/internals/vl-test-design.md` §Known gaps.
- **`CallerLoc`'s shape is the COMPILER's, its name is std's.** `__callsite__` is checked
  STRUCTURALLY against exactly `{ file: string, line: i32, col: i32 }` (field order free), so
  any identical alias satisfies it and growing `CallerLoc` is a compiler change, not a std
  one. It is exported because a forwarding helper has to name the type; it is not in
  `std:fmt` because only a matcher, or a helper forwarding one, ever names it.
- **The MATCHER is the anchor, not `expect`.** `expect(x)` and `not()` are setup and decide
  nothing, so `expect(x).not().toEqual(y)` anchors on the FINAL matcher's token. A second
  hand-in point would need a precedence rule defaults v1 cannot express, since a callee
  cannot tell a supplied argument from an omitted one. ONE HOP, never a chain: a wrapper
  takes its own `caller: CallerLoc = __callsite__` and forwards it explicitly. `vltFail`'s
  `loc` is REQUIRED, not defaulted, so a matcher added later cannot report without one.
- **"The location line is last" is this module's invariant, and `lsp/src/testDiscovery.ts`
  depends on it** — it takes the LAST match, so a rendered operand (arbitrary user text) can
  carry a perfectly anchored forgery and still lose. A line appended after the location
  silently re-anchors every failure in the editor.
- **`vltI64Str` is a knowingly-kept second renderer.** The reason is INDEPENDENCE, not import
  inability — std modules do import each other (`fmt` ← `str`, `utf8` ← `fmt`, measured).
  This is the assertion surface that reports failures in everything else, `std:fmt` included,
  and a defect in fmt's renderer must not be able to corrupt the message that reports it.
  `tests/cases/std/renderers-agree.vl` pins the two against each other at i64 min.
- **An f64 operand is the one exception: it renders through `std:fmt`'s `toString`.** Until
  diderven's DV-902 the message said `<f64>` and the matcher `print`ed both values into the
  captured output, because no f64 renderer existed. A second shortest-round-trip renderer in
  this module would be a large private copy of fmt's, so independence is kept for integers
  and locations only. The cost is the std:fmt/std:str link in every test file: measured as
  no change in user CPU over diderven's 102-file suite. An f32 operand still reads
  `<value>` in `toEqual`; fmt's `toString` now renders one at its own width (D18496), so it
  could, as a follow-up. `toBeCloseTo` widens deliberately, since its
  comparison is in f64.
- **`toBeTrue` stays generic on purpose.** Tightening it to `Expectation<boolean>` would turn
  a documented runtime failure into a compile-time break, which is a surface decision to make
  on its own rather than as a rider.
- **`vltLocStr`'s empty case is unreachable through this module** — every consumer imports
  `std:test`, which is a module table, and only a table-less single-source compile answers
  `""` — but a message reading `at :9:1` would be worse than one with no location at all.
- **`fail`'s deferral of `CallerLoc` is cheap:** a trailing default is ADDITIVE, so
  `fail(msg, caller: CallerLoc = __callsite__)` can land later without breaking a caller. No
  `toBe`, `toThrow` or `toBeNull` yet: they wait on `===` (ROADMAP A15), the error model and
  `null` handling (std-design OD6).
