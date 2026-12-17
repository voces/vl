# VL error-handling design — errors as values over unions, no catchable throw

> Status: **design — MODEL RULED BY THE OWNER (2026-07-26); implementation
> sequenced.** No compiler or std change is proposed here; this doc changes none.
> It records the _direction_ for how VL programs report and recover from failure,
> so the eventual fallible-std PRs (`std:fs`, parsing) are small and uncontested.
> The model is **committed** — errors as values (O1), and the **`as` trio**
> (`as` propagates · `as?` coalesces to null · `as!` traps, §Trio) — but the
> implementation is **sequenced** behind the Phase-2 rep rewrite (§Sequencing);
> the spec rule lands with implementation, not before — the spirit of
> `docs/internals/collections-design.md` and `docs/internals/modules-design.md`.
> Examples and a cross-language survey are below (§Examples, §Survey); the
> owner's rulings are collected at the end (§Open).

## Why this exists (the frame)

`std:` (H0 Phase 2) is landing total functions today: `std:fmt`, `std:array`,
`std:test` never _fail with a reason_ — a bad index traps, and `std:test` aborts
via `__trap__`. But the next std family is I/O: `std:fs`, `std:args`, `std:io`
(std-design.md D2). A file read _can_ fail for reasons the caller must handle —
missing path, permission denied, a WASI errno — and those are **not bugs**, they
are normal program states. So VL needs its failure story fixed **before** std
grows a single fallible API. std-design.md D1 deliberately parked this question
("failure/exception strategy: deliberately undecided here") and chartered this
doc as the gate. This is that doc.

The good news: VL already has the machinery. Value unions, `is`-narrowing, `??`,
`?.`, and `match` over literal unions all ship in both compilers. The compiler
_itself_ is written this way — `typecheck.vl` accumulates errors on `T.diags`
rather than throwing, because "VL has no exceptions" (typecheck.vl ~:229). The
question is not _what to build_ but _what convention to bless_ on top of what
exists, and what small sugar (the `as` trio, §Trio) to add later.

## Principles

The foundation is **errors as values via unions**, already stated twice in
`docs/internals/collections-design.md` (~:115–124, ~:1129–1142) as the owner's
favored direction and drawn along the _normal-state vs programmer-error_ line:

1. **Expected absence → `T | null`.** A lookup that legitimately misses. Map
   miss (`Map[k]: V | null`), `list.get(i): T | null`, `pop(): T | null`. No
   reason is carried because there is nothing to explain — the thing is simply
   not there. Narrowed with `!= null`, `??`, `?.`.

2. **Reasoned failure → `T | E`.** An operation that can fail _with information
   the caller needs_ — an errno, a message, a parse position. `E` is a struct;
   the caller `is`-narrows it out. `fs.read(p): string | IoError`.

3. **Unrecoverable bug → trap.** The program computed something it had no
   business computing (out-of-bounds `a[i]`, a violated invariant). Traps are
   fatal and uncatchable by design — this is the Rust `panic!`-vs-`Result`
   split. Reserving traps for bugs keeps `T | E` honest: if it's in the return
   type, it's a _handleable_ condition, not a crash.

**No catchable throw in v1.** VL has no `try`/`catch` and this doc does not add
one. The two mechanisms above cover every _recoverable_ case; a third,
control-flow-escaping mechanism would be a redundant second way to spell the
same thing (§Survey, Kotlin/TS). Wasm's now-standardized exception handling
(`exnref`) is **explicitly reserved, not foreclosed** — see §Open — for a
possible async era where a stack-unwinding primitive earns its keep; ruling it
in now would pre-commit a hard question with no consumer in the tree.

## Design

### The error shape — a standard convention with a name

An error value is **a struct carrying the reason**. VL type aliases are
_structural_, so std blesses a **named alias** — convention with a name, not a
nominal type. Any struct with the right fields is compatible; the alias is
documentation and a shorthand, nothing more.

```vl
// std:io (proposed) — the blessed I/O error shape.
type IoError = { code: i32, msg: string }   // `code` = the WASI errno
```

Because the alias is structural, all three of these are the _same type_ and
interoperate freely — a caller need never import `IoError` to construct or match
one:

```vl
const a: IoError = { code: 44, msg: "no such file" }
const b: { code: i32, msg: string } = a          // identical structural type
```

The owner explicitly weighed _structural-convention-only_ vs a _blessed nominal
type_ and settled here: a named structural alias. It gives readers a word
(`IoError`) and gives std one canonical shape to render, without inventing VL's
first nominal type or a new `==` rule. Different failure domains get different
aliases (`ParseError = { at: i32, msg: string }`), and a function that can fail
two ways returns `T | IoError | ParseError` — a plain union, each arm
`is`-narrowed.

### `__trap__(msg)` — the trap grows a reason (no new name)

**Status: LANDED (2026-07).** `__trap__("reason")` compiles: the message streams
through `__print_char__` and ends at its own import, `__trap_flush__`, which the
host receives apart from the program's output (diagnostics.md D6.1), then the
same `unreachable`. Bare `__trap__()` is byte-identical to
before. `std:test` still uses the bare form — threading messages through it is a
follow-up.

std-design.md OD2 asks whether to keep the bare `__trap__()` or grow a richer
primitive. Owner ruling (2026-07): **extend the existing intrinsic** with an
optional message — `__trap__("unreachable: registry desynced")` — rather than
bless a new `panic` identifier or a keyword. VL deliberately has **no intrinsic
functions outside the `__dunder__` convention**; `panic` would have been the
first bare intrinsic name, and a keyword is heavier machinery (reserved word,
parser production) than an abort path warrants. `__trap__(msg)` lowers as
message-to-host-boundary (like `__log_string__`) then the same `unreachable`, so
a bug aborts with a _reason a human can read_; bare `__trap__()` is unchanged.
The dunder spelling doubles as a signal: traps are for bugs, so the call
_should_ look like the raw floor of the language, not an ergonomic API. The
friendlier spelling is the plain std wrapper this left room for: `panic(msg)` in
`std:panic` (coordinator ruling 2026-12-05, D18528; module per the std-api
review), which names its call site and traps through `__trap__(msg)`.

**A trap ends a path (2026-09-22, D1972).** `__trap__(…)` has type `never`, and
so does a call to any function declared `: never` — the way to write that
friendlier wrapper yourself: `function fail(msg: string): never { print(msg)
__trap__() }`. Such a call narrows the code after a guard and satisfies definite
assignment exactly as `return` does, and stands in a value position
(`if ok { v } else { fail("no") }`). The annotation is required: inference
never produces `never`. See `guide/narrowing.md` §"Calls that never return".

## Examples

Every example below is real VL and would parse today (syntax verified against
`tests/cases/` and `docs/guide/`). Only the _std functions_ they call are
future.

**Producing a `T | E`.** A fallible read returns the value or the error struct:

```vl
export function read(path: string): string | IoError {
  const fd = wasiOpen(path)
  if fd < 0 { return { code: 0 - fd, msg: "open failed: " + path } }
  return readAll(fd)
}
```

**Consuming it — `is`-narrow, handle, continue.** The happy path falls through:

```vl
import { stdout } from "std:io"
function loadConfig(path: string): string {
  const raw = fs.read(path)
  if raw is IoError {
    stdout.writeLine("config unreadable (errno " + raw.code.toString() + "): " + raw.msg)
    return "{}"                 // fall back to defaults
  }
  return raw                    // `raw` narrowed to `string` here
}
```

**Propagation chain — the "ladder" this doc wants to sugar later.** Each
fallible call is an `is`-check plus an early return of the _same_ error value:

```vl
function loadAndParse(path: string): Config | IoError | ParseError {
  const raw = fs.read(path)
  if raw is IoError { return raw }          // re-raise unchanged
  const cfg = parse(raw)                    // parse: (string) => Config | ParseError
  if cfg is ParseError { return cfg }
  return cfg
}
```

**Mixing with `??` and `?.` (the `T | null` layer).** Absence and reasoned
failure compose — narrow the error first, then use null-sugar on what remains:

```vl
function port(path: string): i32 {
  const raw = fs.read(path)
  if raw is IoError { return 8080 }         // reasoned failure → default
  // `raw: string` here. `settings(raw): Map | null` is the ABSENCE layer;
  // `?.`/`??` handle it without any `is`-check.
  return settings(raw)?.get("port") ?? 8080
}
```

**`match` over a literal-union error code.** When `E` is a _tag_ rather than a
struct, phase-1 `match` dispatches it exhaustively:

```vl
type FsErr = "not-found" | "denied" | "io"

function explain(e: FsErr): string {
  return match e {
    "not-found" => "no such file"
    "denied"    => "permission denied"
    "io"        => "device error"
  }
}
```

## Comparative survey

The owner asked what modern languages do. The honest tradeoffs:

- **Rust — `Result<T, E>` + `?`.** Errors are values in an enum; postfix `?`
  early-returns the `Err` arm, auto-converting via `From`. Ergonomic,
  exhaustive, zero-cost. Cost: `Result` is a _nominal generic_ and `?` needs a
  conversion trait — VL has neither generics-over-error-types sugar nor traits
  today. **VL takes the substance (errors as values, early-return sugar) without
  the machinery**: our `T | E` union is Rust's `Result` spelled structurally,
  and VL's propagation is union-`as` (§Trio) rather than postfix `?` — it
  _names the wanted arm_ (`x as T`) instead of the error arm, which suits a
  structural union with no nominal `Result` to hang a trait on.

- **Go — `(T, error)` multi-value returns.** Every fallible call returns a value
  _and_ an error; `if err != nil { return err }` is the ubiquitous ladder.
  Honest, greppable, no hidden control flow. Cost: the `(nil, nil)` /
  `(value, err)` invalid states are representable, and it needs multi-value
  returns as a language feature. **VL rules this out** (§Alternatives): a union
  `T | E` is strictly better — it makes the invalid combinations
  _unrepresentable_ and needs no new return mechanism.

- **Swift — `throws` / `try` / `do-catch`.** Typed-ish throwing with `try` at
  every call site (explicit) and `do/catch` to handle. Good visibility (`try` is
  mandatory). Cost: it _is_ a second control-flow mechanism (unwinding), and the
  error type was untyped until recently. VL's `is`-check is Swift's `try` made a
  value test rather than an unwinding annotation.

- **Zig — error unions `!T` + `try`.** The closest match to VL's chosen shape:
  `E!T` is _a union of an error set and a value_, and `try` is exactly "unwrap
  or early-return the error." No exceptions, no allocation, exhaustive. **This
  is the model VL is closest to** — our `T | E` is Zig's `E!T` written with VL's
  general union syntax, and the chartered union-`as` (§Trio) is Zig's
  `try`, generalized: because VL's error side is _everything except the named
  arm_, `x as T` propagates the remainder without needing a distinguished error
  set.

- **Kotlin / TypeScript — unchecked exceptions.** `throw` any value; `try/catch`
  anywhere; nothing in the type signature says a function can fail. Maximally
  convenient to write, but the failure modes are _invisible at the call site_
  and the compiler can't force handling. **VL rejects this for v1**: unions put
  the failure in the type, which is the whole point.

Synthesis: the modern consensus has moved _away_ from invisible exceptions
(Kotlin/TS) _toward_ errors-in-the-type (Rust/Zig/Swift-`Result`-libs). VL's
unions already express that consensus; the only thing missing is the
early-return sugar every one of these languages provides (`?`/`try`).

## Alternatives considered and rejected

- **Go-style `(T, error)` multi-value returns.** _Rejected as redundant._ VL
  unions already encode "a value or a reason" in one type, and do it _better_:
  Go's shape admits `(value, err)` and `(nil, nil)` — invalid states a union
  makes unrepresentable. Adopting multi-return would add a language feature to
  get a strictly weaker error model.

- **Catchable `throw`/`try`/`catch` in v1.** _Rejected (deferred, not
  foreclosed)._ It is a second, control-flow-escaping way to spell what `T | E`
  already spells as a value, and it hides failures from the type. The compiler's
  own diags-not-throw idiom (typecheck.vl ~:229) is the in-house proof the value
  model scales. `exnref` stays reserved for the async era (§Open).

- **A blessed nominal `Error` type.** _Rejected in favor of a named structural
  alias._ A nominal type would be VL's _first_ nominal type and would need new
  `==`/subtyping rules. The structural alias gives the ergonomics (a name to
  match on) at zero type-system cost.

- **`Option<T>` / `Result<T,E>` as named generic types.** _Rejected as
  premature._ They would need generic-type exports (still being stabilized,
  std-design.md slice 2) and buy nothing over `T | null` / `T | E`, which the
  narrowing engine already understands natively.

## Sequencing / migration

**The design is committed now; the implementation is gated.** Per
`docs/internals/codebase-audit-2026-07.md` (Part II/III), a `T | E` with a
_struct_ `E` is a **union-box-with-struct-member** representation — precisely
the rep family the Phase-2 rep rewrite is still burning down (R3b / R7). So:

1. **Now:** this doc lands as the decided direction. std stays total (D1):
   `std:fmt`/`std:array`/`std:test` never return `T | E`; failures trap.
   (Updated 2026-09-01: `std:fmt` gained `parseF64(self: string): f64 | null`,
   then `parseI64(self: string): i64 | null` and
   `parseI32(self: string): i32 | null` beside it. All three are the ABSENCE
   channel, not `T | E`, so the rep prerequisite this clause is about does not
   bind and the letter of the ruling is intact — but the module is no longer
   total, and the sentence above named it as one. The integer pair's header
   records why `i64 | ParseIntError` was the road not taken, which is this
   clause's question asked once per export rather than once per module.)
2. **After R3b/R7 land** (the struct-in-union rep family is solid): fallible std
   APIs become buildable. `std:fs`/`std:io` ship `T | IoError` surfaces. This is
   an _implementation-order_ constraint, not a paper blocker — std-design.md's
   D2 inventory already gates `std:fs` "on the error-handling design," and this
   is that design saying "yes, and here is the one rep prerequisite."
3. **Follow-up (§Trio):** the `as` trio. `as!` and `as?` can land with (or
   before) the first fallible std surface — neither needs the rep work, and both
   are useful the moment `T | null` exists. Propagating `as` is the one that
   wants a real chain (`std:fs` + the test runner) to judge against, but its
   **semantics are decided**, not open.

`__trap__(msg)` can land independently of the rep work (it is a message + the
existing `__trap__`), and resolves OD2 whenever convenient.

### The `as` trio — RULED (2026-07-26, owner)

**`as` propagates · `as?` coalesces to null · `as!` traps.** Three sad-path
behaviors on one happy path; the happy-path type is identical in all three
(`x as T`, `x as? T`, `x as! T` all yield a `T` when `x` is a `T` — `as?` yields
`T | null` as an expression, the others `T`).

| form | when `x` is not a `T` | use when |
| --- | --- | --- |
| `x as T` | early-returns the remainder to the caller | the caller needs the reason |
| `x as? T` | yields `null` | a miss is expected and the reason is not needed |
| `x as! T` | **traps** | a miss is a bug; or there is no caller (`main`) |

**The family is FOUR, not three (owner, 2026-09-04): `x as% T` WRAPS.** The trio
above is exact-or-fail, so all three of its rows are about a sad path. `as%`
has none — it keeps the target width's low bits and always succeeds, which is
the operation a binary format needs and the one no exact cast can express
([spec E8.4](../spec/expressions.md#e8-4);
asked for as `~/glean/docs/vl-issues.md` §VL-023 and §VL-044). Integers only,
by ruling — a float on either side is refused at check and the message names
`as!` / `as?`, and a non-numeric operand takes the sentence the exact casts
already give it. A literal operand FOLDS, so `0xb81a1aaa as% i32` is the
constant −1206248790 and a mask, a seed or a polynomial can be written down.

| source → target | meaning |
| --- | --- |
| `i64 as% i32` | the low 32 bits, two's complement |
| `i32 as% u8`, `i64 as% u8` | the low 8 bits (an `i32` in 0..255 — `u8` is the domain) |
| `i32 as% i64` | sign-extend, the same as `as`; allowed for uniformity |
| `i32 as% i32`, `i64 as% i64` | identity |

This is Swift's `try` / `try?` / `try!` trio with `as` as the keyword, and it
matches how Rust (`?` / `.ok()` / `unwrap()`) and Zig (`try` / `catch null` /
`catch unreachable`) each ended up with all three on three spellings. The
**cheapest-to-type form propagates**, which is the gradient those three languages
converged on: the form you should reach for most should cost the least.

Why the trio is not redundant: `as?` **destroys the error value** — it collapses
`IoError{code, msg}` into `null`. For the `T | E` half of the model it is a lossy
propagation, not a cheaper one, so it cannot stand in for `as` precisely when the
reason matters most. `as!` cannot stand in either — a wasm trap kills the
instance, which in a browser test runner or a long-lived sim is the end of the
program, not a handled failure. The three cover three different quadrants:
*reason needed* · *absence* · *bug*.

**No migration cost, measured.** At master `2407531`, before the trio shipped,
union-operand `as` was a clean compile error, so all three spellings were
unclaimed and no existing program could change meaning. All three now cast a
union operand to any of its arms, and an open operand (an un-annotated parameter
or a type parameter) to any type, answered at its pin (D18099).
(This measurement is what retired the "ship trapping first because adding
propagation later is non-breaking" sequencing argument: that asymmetry only
bites once a trapping union-`as` has shipped, and at the time none had.)

The propagation ladder (§Examples, `loadAndParse`) is one `is`-check + early
return _per fallible call_. VL removes it not with a Rust-style postfix `?` but
with **`x as T`** — the unified cast operator, which for a _union_ operand
narrows-or-propagates:

```vl
// with union-`as`                   // desugars to
const raw = fs.read(p) as string     // const raw = fs.read(p)
                                     // if !(raw is string) { return raw }
                                     // raw: string  (the wanted arm)
```

`x as T` where `x: A | B | …` names the arm the caller _wants_ (`string`); the
error is **everything except that arm** — no blessed `Error` type is needed for
the mechanism, because "not the wanted arm" _is_ the error, structurally. When
the runtime value is not a `T`, the whole value **early-returns** from the
enclosing function. Minimal example (owner's):

```vl
function f(): i32 | string {
  let foo: i32 | string = 7
  let bar = foo as string   // foo is not a string → early-returns 7 to f's caller
  return "ok: " + bar       // bar: string, reached only when foo was a string
}
```

The checker enforces that the **propagated remainder** (`A | B | … minus T`) is
assignable to the enclosing function's declared return type. In `loadAndParse`,
`fs.read(raw) as string` propagates `IoError`, and `parse(raw) as Config`
propagates `ParseError`, both admitted by the `Config | IoError | ParseError`
return — the whole ladder collapses to two `as` casts.

**SHIPPED (2026-08-24).** The trigger — "once std:fs / parsing chains prove the
ladder boilerplate" — fired when `std:fs` shipped fallible; writing that module is
what proved it. `as` (propagate) and `as!` (trap) are both lowered, over a value
-atom arm, a struct arm and a SUB-UNION target (`as Shape` over
`Circle | Rect | ParseError`, the shape this section's own `loadAndParse` example
takes). `as?` parses and is refused at the checker, naming the two working
spellings: it is the one member whose RESULT type differs (`T | null`), and that rep
is per-`T` — a nullable REF for a string/struct/sub-union arm, a value NICHE for a
scalar. Its lowering emits correct bytes; what remains is the binding and consumer
classifiers seeing through the cast to the NULLABLE kind, per rep. Since `as?` is
the member this section itself calls lossy ("it DESTROYS the error value"), nothing
load-bearing waits on it. **Since built**: `as?` lowers and runs at each rep (re-verified 2026-11-14).

**A `T | null` SOURCE (2026-09-06).** The trio's operand may be a nullable, not only a
multi-arm union. A `T | null` whose `T` is a scalar BOXES, so it takes the ordinary tag
chain; one whose `T` is a ref is a NICHE — `ref.null` is the whole encoding of the absent
arm — and needs no tag at all: `x as! T` is `ref.as_non_null`, whose trap is this section's
own ruled sad path, and `x as? T` is the identity, since `T | null` is what the operand
already reps as. Lowered for the string, list and union-variant cells, graded at all 26
delivery positions in both faces. Still refused: the standalone-struct, map and closure
cells, whose consumers read the CAST node for the rep and find none, and the propagating
bare `as`, whose sad path returns the enclosing function's null and so needs the operand
staged at its own heap type. `docs/internals/inventory/D1812.md`. **Since then**: the struct cell (D1812) and the map cell (D12460) are lowered for `as!` and
`as?`, and the propagating `as` over a `string | null` is lowered (D12461). Still refused: the
propagating `as` over a nullable struct, list or map (`docs/internals/inventory/D16066.md`), and
the closure cell under all three forms (`docs/internals/inventory/D16067.md`).

### The unified `as` principle

`as` is **one operator with one invariant: `x as T` always yields a `T`.** The
operand's _kind_ determines how:

- **Numeric operand → convert, exact-or-fail at an integer target.** ~~The
  just-approved B2 casts: `f as i32` truncates, `i as f64` widens, etc.,
  **trapping** on NaN / out-of-range. Numeric casts **do NOT propagate** — the
  trapping default is deliberate: a raw propagated `f64` would infect the
  enclosing signature's return type and carries _no error information_ (which
  value? why?).~~ **REVISED by the owner's 2026-09-02 ruling**
  ([spec E8.1](../spec/expressions.md#e8-1)). A
  numeric `as` to `i32` / `i64` succeeds iff the value is exactly representable
  — `f64 → i32` needs integral and in range; `i64 → i32` needs in range; `i32 →
  i64` / `i32 → f64` cannot fail — and otherwise fails **under the trio exactly
  as a union operand does**: bare `as` propagates `null` (the enclosing return
  must carry `| null`, else the checker refuses and names `as!` / `as?`), `as?`
  yields `null` typed `T | null`, `as!` traps. A FLOAT target (`f64 → f32`,
  `i64 → f64`) rounds and never fails. Loss is spelled where it happens:
  `trunc(d) as! i32` / `floor(d) as! i32`, where the emitter drops the
  integrality compare and tests only the range. The struck paragraph's
  objection was to propagating the OPERAND (a raw `f64`); what propagates here
  is `null`, the trio's remainder for a failure with one cause, which infects
  nothing the signature does not already owe. Extension 3b's user cast remains
  the spelling for a conversion that needs to say WHY it failed. Measured
  2026-09-02: the suffix is accepted and ignored on a numeric cast (D1041), so
  this is a build item, sequenced migrate-`as!`-first.
- **Union operand → narrow-or-propagate.** As above: yields the named arm, else
  early-returns the remainder.
- **Unrepresentable → trap.** Anything `as` cannot honor at runtime traps (a
  bug).

One operator, one guarantee ("you get a `T`"), three lowerings selected by the
operand type. This is what lets fallible parsing (§Extensions) read `s as i32`
with propagation and lossy numerics read `f as i32` with a trap — same syntax,
the operand decides.

**The known cost, stated rather than argued away.** `as` genuinely does two
things: convert-and-trap for numerics, narrow-or-escape for unions — and which
one a given line does depends on the operand's static type, which may not be on
screen. Rust and Zig instead mark propagation lexically (`?`, `try`), identically
regardless of operand. VL accepts the split because the **return-type obligation
bounds it**: the checker requires the propagated remainder to be assignable to
the enclosing function's declared return type, so a function whose return type
has no error arm **cannot contain a propagating `as`** — it is a compile error.
The reader's rule is therefore checkable from the signature alone:

> _No error arm in the return type ⇒ nothing in this body can early-return._

A numeric `as` to a FLOAT target never fails and so never propagates, and a
numeric kernel returns a scalar, so webcraft-style `as f32` code is excluded
twice over — by the operand rule and by its own signature; its `as i32` sites
are `as! i32` under the 2026-09-02 ruling, which the scalar signature forces
(a bare `as i32` there is a compile error naming the suffix). The residue is real but narrow: inside a function
that *does* return `T | E`, finding the escape points means scanning for `as`
with no distinguishing glyph. That is the context where propagating is the
intent, which is why it was judged acceptable.

### Future extensions (design sketches — not chartered, open questions)

- ~~**(a) `as!` — assert instead of propagate.**~~ **CHARTERED, not an extension
  — see §Trio.** `x as! T` narrows or **traps**. The "is it worth it over an
  explicit `if !(x is T) { __trap__(...) }`" question is answered by the
  no-caller case: `main` and top-level have nowhere to propagate, so without
  `as!` every top-level cast is a hand-written trap ladder. The `x!` shorthand
  for the `T | null` case is chartered as spec E8.8.
- **(b) User-defined cast functions — `as(self: A): B`.** A UFCS-style operator
  overload: defining `as(self: string): i32 | ParseError` makes `s as i32`
  resolve to it. The composition is the payoff: a user cast returning
  `i32 | ParseError` + union-`as` propagation gives **extensible fallible
  parsing** for free — `s as i32` propagates `ParseError` with _zero_ extra
  language machinery, because the user cast's union result feeds straight into
  the narrow-or-propagate rule. _Open:_ resolution/overload rules; ambiguity
  with builtin numeric casts.
- **(c) `is?`-style "castable" pre-check.** A boolean "would `x as T` succeed?"
  test (`x is? T`) for callers that want to branch rather than propagate. Listed
  as an open question only — `x is T` already covers the union case; this
  matters mainly once user casts (b) exist.

## Open questions for the owner

- **O1 — bless the model?** ~~Errors-as-values via `T | null` / `T | E`, no
  catchable throw in v1.~~ **RULED (2026-07-26, owner): BLESSED.** Errors-as-values
  via `T | null` / `T | E`, no catchable throw in v1. Everything else follows.
- **O2 — `exnref` reservation.** ~~Confirm wasm exception handling is _reserved
  for a possible async era_, not foreclosed and not v1.~~ **Clarified 2026-07-26
  (owner asked what is actually being reserved).** `exnref` is the wasm
  exception-handling proposal's reference type — real throw/catch with **stack
  unwinding** across frames. "Reserving" it has exactly one operational meaning:
  **do not publish a guarantee that VL can never unwind** (e.g. "traps are the only
  non-local exit"), so a future async/await (B12) or streams design can adopt an
  unwinding primitive if cancellation / cross-`await` propagation needs one.
  Nothing in the current design forecloses it, so this is close to a non-decision —
  the whole content is "don't write that sentence into the spec". Standing as
  RESERVED unless the owner objects.
- **O3 — error shape.** ~~`IoError = { code: i32, msg: string }` … or add a `kind` tag?~~
  **RULED (2026-07-26, owner): the MINIMAL shape is `{ msg: string }`; `IoError`
  EXTENDS it with the WASI code.** Owner: "not too fussed" about the details.
  So the convention layers: a bare `{ msg: string }` is the floor every fallible
  operation can return, and `IoError = { code: i32, msg: string }` is the I/O
  refinement. This suits the structural model — a caller matching on `{msg}`
  accepts both, and a host with no errno (browser) can return the floor shape
  rather than inventing a code. **Resolves the WASI-errno tension**: `code` is an
  I/O-tier detail, not part of the universal error contract.
  Follow-on to settle when `std:fs` lands: whether the floor alias gets a name
  (`Err`? `Failure`?) or stays spelled inline.
- **O4 — trap-with-message.** ~~Adopt `panic(msg)`?~~ **Ruled (2026-07): extend
  `__trap__` with an optional message instead — no new intrinsic name (VL keeps
  intrinsics dunder-only, on purpose), no keyword. Resolves std-design.md OD2.** The std
  wrapper over it is `std:panic`'s `panic(msg)` (D18528).
- **O5 — the `as` trio.** ~~Accept union-`as` as the chartered propagation
  mechanism; five sub-questions.~~ **RULED (2026-07-26, owner): `as` PROPAGATES ·
  `as?` COALESCES TO NULL · `as!` TRAPS.** The fork is closed — see §Trio for the
  model and the cross-language precedent. The owner briefly proposed the inverse
  (a trapping bare `as`, on the grounds that numeric `as` already traps, so one
  keyword would mean one thing); the trio was chosen over it because the
  cheapest-to-type form should be the one you reach for most, which is the
  gradient Rust, Zig and Swift all converged on. The coherence cost of the split
  is recorded honestly in §The unified `as` principle rather than argued away.
  All five sub-questions resolve:
  - **Return-type obligation — REQUIRED AND SPELLED.** The checker requires the
    propagated remainder (`A | … minus T`) be assignable to the enclosing
    function's **declared** return type; it is not inferred into the signature.
    This is load-bearing beyond type safety — it is what makes propagation
    visible at the function level, which is the whole answer to "the early return
    is invisible at the line level."
  - **Propagation out of a lambda — the LAMBDA's own return type. CONFIRMED.**
    `as` inside a lambda early-returns to the *lambda's* caller, so the lambda's
    return type must admit the remainder, never the enclosing function's. In
    practice `xs.map(x => parse(x) as i32)` is therefore a **compile error**
    (the combinator's callback type does not admit `ParseError`), directing the
    author to `as?` or to restructuring the loop. Stated explicitly because an
    unstated rule here is a genuine trap: the intuitive read is that `as`
    escapes the *enclosing function*, and it does not.
  - **No-caller context — COMPILE ERROR.** union-`as` in `main`/top-level has
    nowhere to propagate; the diagnostic directs the author to `as!` (trap) or
    `as?` (null). This is the case that justifies `as!` existing at all.
  - **Non-arm target — HARD TYPE ERROR. CONFIRMED** (owner agreed with the doc).
    `x as T` where `T` is not an arm of `x`'s union is rejected at compile time,
    not a runtime miss. Applies to all three forms.
  - **Narrowing-state — `foo` NARROWS TOO. Doc was wrong; owner is right.**
    After `let bar = foo as string`, both `bar` and `foo` are `string` on the
    fall-through path. Sound under propagation for the same reason it is sound
    under trapping: reaching the next statement *proves* the value was the named
    arm, since the remainder early-returned. Matches how `if foo is string { … }`
    already behaves. Same for `as!` (the miss trapped). **Not** for `as?`, where
    the fall-through path includes the miss — `bar` is `string | null` and `foo`
    is unchanged.
- **O6 — future `as` extensions.** ~~(a) `as!` assert-or-trap; (b) user-defined
  casts; (c) `is?` castability pre-check.~~ **Owner ruled 2026-07-26, and both
  objections hold:**
  - **(a) `as!` UN-COLLAPSES — it is CHARTERED (§Trio).** An earlier revision of
    this section recorded `as!` as dropped, on the reasoning that it existed only
    because doc-`as` propagated, so under a trapping bare `as` it would be a
    synonym. **That reasoning died with the O5 ruling**: `as` propagates, so the
    trap form is a distinct, needed behavior — and it is the only form usable in
    `main`/top-level, where there is no caller. (`x!` for `T | null` is spec E8.8.)
  - **(c) `is?` MOSTLY collapses** — owner: "`x is T` implies `x as T` would
    succeed already." True for *narrowing* casts. The one gap: `is` is a type
    TEST while `as` can **convert** — `x is f64` is false for an `i32`, yet
    `x as f64` succeeds. So `is?` would mean "would the cast succeed", which is
    distinguishable from `is` **only in the converting (numeric) cases**. Thin
    value; **dropped unless a real use appears.**
  - **(b) user-defined casts** — **still open, and its framing SURVIVES.** It was
    framed as "composing with propagation", which the O5 fork threatened to
    remove; the fork closed in propagation's favour, so a user cast returning
    `i32 | ParseError` still feeds straight into the narrow-or-propagate rule and
    `s as i32` still propagates `ParseError` for free. Open sub-questions are
    unchanged: resolution/overload rules, ambiguity with builtin numeric casts.
- **O7 — sequencing.** ~~Confirm fallible std (`std:fs`) is sequenced _after_ the
  R3b/R7 rep family, per the audit.~~ **RE-SCOPE THIS — the gate is measured much
  weaker than written.** R3b/R7 is ROADMAP Stage-B item (b5), "value-union
  composite members — the genuine ABI-policy cluster", and the concern is real in
  the abstract: a `T | E` whose `E` is a struct *is* a value union with a composite
  member. But measured at master `cd69bd9`, **every shape `std:fs` actually needs
  already lowers and runs**:

  | shape | today |
  |---|---|
  | `string \| Err` (return + narrow, both arms) | ✅ |
  | `string \| IoError` with `{ code, msg }` | ✅ |
  | `string[] \| Err` (array payload) | ✅ |
  | `R[]` where `R = string \| Err` (result in a list) | ✅ |
  | `{[string]: R}` (result as a map value) | ✅ |
  | `string \| Err \| null` (three-arm) | ✅ |

  So fallible std is **not** blocked on the whole R3b/R7 cluster. What remains
  gated is the deep-composition tail the cluster is actually about, not the
  ordinary fallible signature. **Owner ruling wanted:** re-scope O7 to "`std:fs`
  may proceed on the measured-working shapes; deep compositions stay gated", which
  is what unblocks `vl test` under the owner's *test-runner-before-std-expansion*
  ordering. Re-measure before relying on this table — it is a point-in-time probe,
  and this program has been bitten repeatedly by stale measurements.

  **RULED (2026-07-26): re-scoped as above** — owner delegated the sequencing call.
  `std:fs` proceeds on the measured-working shapes; the deep-composition tail stays
  gated behind R3b/R7. Re-run the probe at the head that actually implements `std:fs`.
