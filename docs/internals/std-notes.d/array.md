## `std:array`

- **`extend`'s `other` is `readonly T[]`, and NOT for the reason it looks like.** The
  obvious reading — that the read-only view is what lets a narrower list be read as a wider
  one — is wrong, and the control refutes it: the same function with `other: T[]` accepts
  the covariant source too, and refuses a read-only ARGUMENT with the same words. Every
  call-site row is identical between the two spellings. What `readonly` actually buys is
  one row, the body: a write through a mutable `other` at a generic pin is `vl check`-clean
  and the write is SILENTLY LOST (D1799), while the read-only spelling refuses it by name.
  The word is load-bearing against D1799, not against invariance — do not drop it as
  redundant when D1798 closes.

- **`extend` cannot pass its own `readonly` parameter on, so `concat` still hand-rolls the
  loop.** `concat`'s `other` was widened to `readonly T[]` with `extend`'s, so the twins
  agree, and its body SHOULD read `out.extend(self); out.extend(other)` — the module being
  its own first consumer, and two of the tree's bulk-append loops gone. It cannot:
  `argument 1: expected T[], got readonly T[]`, because substituting `T` into `readonly T[]`
  drops the flag (D1798). The DRY rewrite is a one-line follow-up the day that row closes.

- **Why `extend` and not `pushAll` or `appendAll`.** `pushAll` promises the arity semantics
  of the core `push`, which is arity-1 and has no variadic form; `appendAll` is what
  ROADMAP §H4.6 called the hand-written workaround, so it names the thing being replaced.
  `extend` is in-place in every language that has it, and JS — the source of the `reverse`
  naming debt below — has no `extend` at all, so no reader arrives expecting a copy.
  Where a `u8[]` bulk append would live is not settled here: `std:bytes` reads bytes and
  does not write them, so its header would have to change first.

- **`other` joins the per-position surface below.** A read-only source position now exists
  and inherits that list exactly: it runs at `i32`, `i64`, `f64`, `boolean`, `string`, a
  nested list, a struct union and a map element, and an anonymous un-named object shape is
  the same loud emit reject `concat` already gives it, not a new carve-out.

- **`sorted` is a copy followed by `sort`.** It was a second copy of the algorithm while a
  generic function could not pass its own generic-typed function parameter on (lifted by
  D2552, `tests/cases/std/generic-closure-forward.vl`); `tests/cases/std/array-sort-agrees.vl`
  still compares the two.
- **`sort` is adaptive to runs (#11303).** A merge whose two runs are already in order is a
  copy at one comparison, two runs in strictly reverse order swap at two, and each 16-element
  base run reverses its strictly descending prefix before the insertion sort. Sorted and
  reversed inputs, and inputs made of sorted stretches, cost about half; random input pays
  one or two comparisons per merge (+1 to 2% on 10,000 elements). Strictness on both reversal
  paths is what keeps equal elements in order.
- **`SORT_RUN` lives inside the function** rather than beside the module header: a
  module-level `const` is emitted as a wasm global whether or not anything imports the
  export that reads it, so it would be charged to callers who never sort.
- **How far the generic surface reaches, per position.** Admitted at element, `needle`,
  `reduce` accumulator and callback result: `i32`, `i64`, `f64`, `boolean`, `string`,
  nested lists, and string or numeric LITERAL UNIONS. At `needle` only: a nullable ref
  niche and the two i32-sentinel nullables. A MAP element is admitted at `mapIndexed`
  and `sorted`, refused at the four `needle` exports (the axis there is equatability,
  and a map has no compare core). The live carve-out is LOUD and is one mechanism at two
  spellings: an anonymous object shape the generic boundary cannot name. The remedy is
  to give the shape a NAME the boundary can see — a `type` declaration mints a row and
  need never be referenced, and so does any inline annotation of that layout anywhere in
  the program. Grids: `array-litunion-*.vl`, `array-struct-element-*.vl`,
  `array-needle-*.vl`, `array-reduce-*.vl` under `tests/cases/std/`.
- **`A` is the only door on this module that admits a DECLARED union.** A `Shape[]`
  receiver is loud at both scopes, a `mapIndexed` union RESULT is loud, and a
  union-member struct as a map value is a loud emit refusal. A union MEMBER is a
  different door and is admitted.
- **`concat` used to beat `+` for some element types, and no longer does — the std
  comment saying so was STALE and was deleted rather than moved.** `F[] + F[]` over
  `type F = 1.5 | 2.5` was a loud `vl check` reject (D102; before that it wrote invalid
  wasm) while `xs.concat(ys)` over the same lists ran, because `+` had exactly one
  lowering (`emitListConcatI`, hard-wired to the i32 backing) and `concat` is an ordinary
  `push` loop over `T`. Re-measured 2026-09-03 against the current seed: `+` RUNS at all
  five of the spellings that comment listed — `F`, `type G = 1.5`,
  `type BIG = 9999999999`, `1 | 2 | null` and `1.5 | 2.5 | null`. What `concat` still
  reaches that the SEARCH helpers do not is a non-equatable element (a map element runs
  through `concat` and refuses at `indexOf`), and that is the fact the export's doc
  comment now carries.
- **`some`/`every` are the predicate twins of `includes`, named the JS way** (diderven
  DV-1204: `ids.some((i) => i == id)` was a hand loop with a flag). The JS names win over
  `any`/`all` because the core `map`/`filter` and the rest of this module (`includes`,
  `indexOf`, `reduce`) already are JS's, and a consumer reaching for `.some` should find it;
  `.any`/`.all` on a list answer `did you mean '.some'`/`'.every'` (`check_suggest.vl`'s
  list spelling table). `any` is also the checker's own spelling of an unresolved type in
  several messages. `self` is `readonly T[]`, like `concat`'s, since nothing is written:
  `includes` takes `T[]` and so refuses a read-only list, a limitation not worth copying.
  The length is re-read each step, so a predicate that pops cannot index past the end (and
  one that always pushes and never decides does not terminate). Not added with them: `find`/
  `findIndex` — a predicate `findIndex` is the twin of `indexOf` and would be the next
  natural export, but no consumer has asked, and `find` needs a `T | null` return that a
  nullable element type cannot distinguish from a miss. Fixtures:
  `tests/cases/std/array-some-every.vl`, `ufcs-not-imported-some-every.vl`.
- **`u8[]` is outside the surface at every spelling, and it is a CHECKER error** — `T`
  ranges over value types and `u8` is storage, so a `u8[]` is not an instantiation of
  `T[]`. `tests/cases/std/error-u8-array-generic.vl` runs the pair side by side.
- **`reverse` is not in place, and that is a naming debt.** JS's
  `Array.prototype.reverse()` DOES mutate, so a JS-shaped reader writing `xs.reverse()`
  as a statement gets a silent no-op, clean at every severity. The rule going forward is
  that a building export whose verb also names a common in-place operation takes the
  participle instead (`sorted`); `reverse` predates it and std has no rename story.
- **`filled` is the one export with no receiver, and its hot path is two allocations
  behind one compare.** Its body is `__array_new__(n, v)`, and `wasm-dis` of an emitted
  instance reads: `i32.lt_s` against zero guarding a cold arm (a per-character print loop
  over the message, held in a module-level global, then `unreachable`), then `array.new`
  for the backing and `struct.new` for the list wrapper. That is O(1) code against a
  `push` loop's O(n), which is the whole reason to prefer this body — *"it lowers to one
  instruction"* was the first wording here and the disassembly refutes it. The export
  exists to put a std name on an intrinsic a program should not be spelling, which is
  what its consumer asked for (glean VL-019 / R8: *"either bless the intrinsic under a
  std name or make `[]` take a size"*). `n` is the first parameter because a length reads
  first in `filled(256, 0)`, and there is no receiver to be `self`: the module header
  carries that deviation, per `std-api-review.md` §4.5.
- **A REFERENCE fill is SHARED across every slot, and that is `array.new`, not a
  shortcut.** `filled(4, { count: 0, symbol: -1 })` writes one struct reference into four
  slots, so `nodes[0].symbol = 7` is visible at `nodes[3]`. It is the Python
  `[[0] * n] * m` trap and it is in the doc comment for that reason. **The remedy is one
  call in this same module** — `filled(n, 0).mapIndexed(f)` builds a fresh object per
  slot, measured distinct at both a struct and a list element — and the doc comment names
  it, because a hazard whose answer is one call should carry the answer.
  `tests/cases/std/array-filled-elements.vl` pins both halves and the remedy.
- **The struct element and the list element were two fixtures because they could not be
  instantiated in ONE module; D1605 closed that and they are one file again.** A generic
  `T[]` constructor over `__array_new__` pinned at a named struct AND at a nested list
  emitted check-clean invalid wasm, and the order decided it — nested-first ran, and so
  did either alone. The mechanism was not the order: `refListElemNameOfExpr` answered ""
  for a fill whose type only the monomorphized instance knows, and `refListSlotOfExpr`
  clamped that miss to slot 0, the first-interned ref row. The direct
  `__array_new__(2, [1,2])` is still a *different* cell — silent ALONE, with a different
  message, and the wrapper FIXES it, because through the wrapper the fill is an identifier
  rather than an array literal, so `filled` is a small capability gain here as well as a
  rename. `scripts/capability-probes/generic-array-new-struct-then-nested.vl` is the
  standing witness, and it now runs.
- **Three element types are outside the surface and every one of them is the raw
  intrinsic's, not this export's.** A value-union element (`(i32 | string)[]`) and a
  nullable-ref element (`(Node | null)[]`) are check-clean invalid wasm; a bare `null`
  fill is the loud `bare null needs a struct-typed context`; a closure fill is the loud
  `only i32[] arrays and struct/union element arrays are supported`. Each behaves
  identically at the direct `__array_new__` spelling, so `filled` inherits them. The
  nullable-ref one is the sharpest, because "fill with a placeholder and write the slots
  later" is the shape a length-first constructor is FOR:
  `scripts/capability-probes/array-new-nullable-ref-fill.vl`. D1605 did not move any of
  them: their mechanism is `arrNewIntrKind`'s kind ladder falling through to the i32 list,
  not the element-name channel that row closed. Through `filled` the same fall-through
  also claims an `f64[]`, `i64[]` or `u8[]` element, each of which runs at the direct
  spelling — so that one is a pin-only face, filed on D1605 as residue.
- **Not done, deliberately:** no `sortUnstable`, no `sortBy`/`sortedBy`, no default
  ordering `xs.sort()` (`<` is defined for the scalars and `string` but not for a struct
  or a union, and VL has no overloading to express that), no `binarySearch`/`lowerBound`
  (excluded by name in `perf-workstream.md` §6.2), and no adaptivity. No `filledWith(n, f)`
  taking a producer per index: `mapIndexed` over a `filled` list already composes into it.

### `join`, re-exported from `std:str`

- **Why.** A list's method call with no import searches `std:array` only (expressions.md E11.4
  step 3), and `join`'s receiver is a `string[]`, a list; without the re-export
  `["a", "b"].join(",")` would need an import while every other list method does not. One
  declaration stays in `std:str` (`std:fmt` re-exports it too), so two imports of it are one
  name, not a collision (modules.md M5.1). Coordinator ruling, 2026-12-15 (#13025).
