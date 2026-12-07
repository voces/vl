## `std:json`

- **The profile is I-JSON (RFC 7493) minus two clauses.** §2.1's NONCHARACTER half is not
  enforced — a noncharacter is an ordinary scalar a VL string already holds, where a lone
  surrogate has no UTF-8 encoding at all, and that half IS enforced — and §2.2's precision
  half is the `f64` rounding rather than a refusal. `docs/internals/json-design.md` is the spec.
- **The two string routes disagree on malformed UTF-8.** An escape-free literal is one
  byte-exact `slice`; one with any escape goes through `for cp in …`, which substitutes
  U+FFFD. That is the price of not carrying a second UTF-8 decoder, and it is why v1 takes
  `string` and not `u8[]`.
- **The `Json` arms are not named** (`type JsonObject = { [string]: Json }`), which is what
  a reader wants and what the compiler refuses: as a member of the recursive union the
  checker rejects it, and declared after the tree `let o: JsonObject = Map()` refuses at
  emit (D1022). An alias is transparent, so adding the names later changes no program.
- **`kind` is an INLINE literal set with no alias** because of D1050.
- **D1030 USED TO reach the caller, and is CLOSED.** Narrowing `JsonError` away from
  `parseJson`'s result used to leave the flattened member list rather than the name `Json`,
  so `toJson(r)`, `r.toJson()` and `const v: Json = r` were all refused at check. D1030
  closed 2026-09-02 (one `assignable` predicate, shared with D1009/D1010) and all three
  spellings run — measured 2026-09-03, each printing `{"a":1}`. The std comment telling
  callers to work around it was deleted rather than moved: a capability claim is a
  measurement with a date on it, and this one had outlived its date.
- **D1033 trips a walker**: a string INDEX handed straight to a value-union parameter —
  `k[i].toString()` — is check-clean INVALID WASM when `k` was narrowed out of `Json`;
  hoist it as `const b: i32 = k[i]` first.
- **D1029: an `is`-narrowed MAP arm still carries the union's box at every delivery
  position**, and re-binding it at the arm's own type is what unwraps it. Six of eight
  positions are check-clean invalid wasm without the `const o: { [string]: Json } = v`
  line in `renderInto`, and `asResult` needs the same line.
- **D1112/D1161: every read of `err` narrows IN PLACE and never through a rebind**, in both
  `Rend` and `Scan`. Neither rebind spelling runs at every position this module needs, and
  the compiler ACTIVELY suggests the refused one with a `redundant type annotation` hint —
  so it is not a safe cleanup.
- **D1034: `renderInto` must not be void.** It was once, and an `if`/`else` with ONE EMPTY
  BRANCH in a void function is check-clean and TRAPS. Two facts keep it away: it is not
  void, and no branch in it is empty. D1032 is why every arm exits with a value rather than
  a bare `return`.
- **D1009/D1025: the map read is hoisted, and it is `Json | null` rather than `Json`.**
- **`MAX_DEPTH` is a stack budget.** A parser-shaped frame on this host runs out of stack
  around a thousand levels and recursive descent spends about two frames per level, so the
  cap sits well inside the budget. Re-take the measurement with the real frame before
  moving it; a limit can be RAISED later and never lowered. VL is the only surveyed
  implementation that caps BOTH directions.
- **`toJson`'s unreachable floor is a `JsonError`, not a `__trap__`**, because this
  module's whole contract is that neither direction traps — the same argument the depth cap
  is built on. It carries the same `kind` the pre-D1031 flat carrier's initial values
  produced. Since D1031 closed, `parseJson` hands back the SAME object the scanner raised,
  not a copy of its fields.
- **Not here, each named so nothing else takes the spelling:** `toJsonPretty` (the
  mode-switch `toJson(v, pretty)` is refused outright, and the indent PARAMETER is
  deliberately not fixed — an `i32` would foreclose tabs forever), `jsonKind`,
  `jsonPointer`, `jsonEquals` (absent rather than deferred: `==` over refs is already
  structural, so compare by rendering until `==` over a struct union lowers), and stage 3's
  `fromJson<T>` / generic `toJson<T>`, which at `T = Json` IS this `toJson`.
- **`toJson` keeps its render buffer between calls** (`rendBuf`), up to 64 KiB. Each call used
  to start from 64 bytes and double, so a 20 KB document paid about nine regrowths (zeroing and
  copying) per render. Reusing it cut json-render's CPU 25.1% (`wall-ab`, 15 runs, 95% CI
  −45.4% to −14.1%) on top of `toStringInto`. Only `[0, n)` is read, so stale bytes from an
  earlier render never reach a result; a larger buffer is dropped so one big document does not
  pin its memory. Not a caller-visible state: nothing in `toJson`'s contract depends on it.
