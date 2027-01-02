# The `std:*` API review — criteria

**Every change that adds or alters a `std/*.vl` export gets a second pass against this
file before it merges.** Not a style gate: std is version-locked to the compiler
("std's version IS the compiler's version"), there is no package
ecosystem to route around a bad decision, and **there is no deprecation story**. A std
name is close to permanent, so the cheapest moment to be critical is before it exists.

The reviewer's job is **not** to forbid the patterns below. Several of them are already in
std because they were the right answer. The job is to make sure a deviation was *chosen*
and is *written down*, rather than drifting in because nobody compared.

---

## 0. Mechanical, and check it FIRST

**Is the module actually shipped?** Run:

    node --test tests/node/std_embedded.ts

The CLI and the Rust host read `std/` from disk and will pass regardless. **The LSP
checkers and the playground read only the generated map in `std/embedded.ts`**, so a
stale map means the module does not exist in the editor while every command-line probe in
your review succeeds. That asymmetry is why this is first and why it is mechanical: it is
invisible from the terminal. Fix is `vl run scripts/gen-std.vl`.

---

## 1. The conventions, derived from the std that exists

Read these before reviewing anything — consistency is measured against them, not against
taste.

| convention | evidence |
| --- | --- |
| **`self` first, so exports read as UFCS methods** | `array.indexOf(self: T[], needle)`, `str.join(self: readonly string[], sep)`, `buffer.loadI32(self: Buf, off)`, `utf8.decodeUtf8(self: u8[])` |
| **lowerCamelCase**, except a constructor, whose name also names its type | `Buffer`/`Buf`, `Rng`, `Sha256` |
| **generic in the element type** where it varies | all of `array.vl` |
| **union returns are ALWAYS explicit; scalar returns are usually elided** | Union-returning exports annotate (`decodeUtf8`, `readFile`, `parseJson`, `toJson`, etc.); scalar returns may elide. |
| **where a list operation has both forms, the plain verb works in place and answers nothing, and the "-ed" form returns a copy** | `sort`/`sorted`, `reverse`/`reversed`. `map`, `filter`, `slice` and `concat` return new lists |
| **the module header names what the module does NOT do** | `base64.vl`: *"The URL-safe alphabet is not here; when it arrives it gets its own name rather than a boolean parameter."* |
| **a width-suffixed family stays uniform** | `loadI8/loadU8/loadI16/loadU16/loadI32/loadI64/loadF32/loadF64` |
| **options are parameters with defaults, which a call names, never one record of them.** A record is for a value that programs keep, list or give back, or for a choice between shapes | `fetch(url, requestSeconds: 5)`, `serve(app, port: 8080, maxConnections: 50)`; records: `Handlers`, `Address` |

**The name must be self-sufficient in a flat namespace.** VL has **no namespace import**,
so `fs.read(p)` is unspellable and a bare `read` collides with every other reader. That is why
`decodeUtf8` repeats its module and why `readTextFile` is not `readText`. Redundancy that would
be noise under a namespace import is load-bearing here — do not "simplify" it away.

**A getter is only for a named part of an opaque scalar or vector brand (a lane, a packed
field, a flat-row column); anything else is a method.**

**std code calls an intrinsic only inside the export that formalizes it.** A floor module
(`args`, `atomic`, `buffer`, `bytes`, `c`, `copy`, `env`, `fmt`, `fs`, `io`, `loop`, `net`, `process`, `random`, `simd`,
`stats`, `time`, `utf8`), or a single floor function in a library module (`array:filled`, `json:toJson` (it gives
its own buffer to the text; an export for that would be unsafe), `str:indexOf`, `work:begin`, `connect` of `websocket` with its `openByHost` and `takeEvents` (only it has a host's sockets), `askAny` of `http` with `askHost`, `takeAnswers` and `answerOf` (only it has a host's requests), `secure` (only it has TLS), `sqlite` (only it has a database), `signature` (only it has OpenSSL's keys), and `putMember`, `putRecord` and `putValue`
of `debug`, which ask for a type's own `toString`),
wraps an intrinsic in an export that adds a contract; every other std module is library code,
written in plain VL, reaching an intrinsic only through those exports (`filled`, `indexOf`, `zeroBytes`,
`decodeUtf8Unchecked`); a block copy is a plain loop the compiler lowers. `__trap__` is exempt
so precondition traps report the caller's line. `buffer`, `compress`, `fmt`, `sqlite` and `stats` reach numeric
intrinsics from `vl:intrinsics` directly. `std-intrinsic-wrapper` (`compiler/lint.vl`) enforces this with no
baseline.

---

## 2. Patterns to be critical of

**Refused outright, not a deviation:** a body that avoids the idiomatic spelling for a
compile-cost reason, such as hand-rolled digits for an interpolation, or dropping an import
because it loads slowly. Send the cost to the compiler instead (`AGENTS.md`, "Idiomatic VL").

Each pattern below is **allowed with a stated reason** in the module header when a caller can
see it (`std:buffer`'s LIFO/dangling contract, `std:fs`'s non-`self`-first spelling, `std:str`'s
ASCII-only `trim`). A reviewer who finds a deviation with no stated reason should ask for the
reason, not the removal.

- **Ambient/stateful APIs.** A result that depends on a previous call, or on a global
  (e.g. `bufferMark()`/`bufferRelease(mark)` LIFO arena, justified in the module header).
- **Order-dependent calls.** If `b` is only valid after `a`, the types should say so where
  they can, and the header must where they cannot.
- **Boolean parameters.** `f(path, true)` is unreadable at the call site. Prefer two
  functions or a literal-union parameter (`"file" | "dir"`). One with a default is fine if it
  reads well by its name and the docs show it so: `fromJson<T>(text, strict: true)`.
- **Out-parameters and caller-owned buffers.** Sometimes right for zero-copy; usually a
  worse `T | E`. Demand the measurement that says the copy mattered.
- **Silently lossy operations.** Truncation, replacement, rounding. Either the name says it
  (`decodeUtf8Lossy`) or the type does; never both silent.
- **A name that promises more than it delivers.** ASCII-only case folding called
  `toUpperCase` is the canonical trap: a type or name must not claim what it does not enforce.
- **A second error channel.** The model is `T | null` for absence, `T | E` for a reasoned
  failure, and `__trap__` for bugs. Do not invent sentinel returns or `ok` booleans.
- **Duplicated functionality.** A second `split`, a second decoder. `std:utf8` is its own
  module so there is one decoder with one opinion about invalid input.
- **Anything speculative.** Nothing lands in `std` without a consumer in the tree (or a core
  language-story requirement).

---

## 3. Composability

- Does it compose with the **error model**? A fallible export returns `T | E`, and its
  failure is inspectable — not a bare `null` where the reason mattered.
- Does it compose with **`match` and `is`**? Prefer a literal union (`"file" | "dir"`) over
  an `i32` code the caller must remember.
- Does it compose with **UFCS chaining**? A `self`-first export that returns something
  chainable is worth more than one that returns a status.
- Does it force a caller into a pattern? An API that only works inside a particular loop
  shape, or that must be paired with a cleanup call, is one the caller can get wrong.
- **Does the generic machinery reach it?** An export that silently sits outside the generic
  surface should say so in its header.
- **Can the caller SPELL the error arm?** A fallible export whose error type is borrowed
  from another module should **re-export it** (`export { E } from "std:other"`) or say why
  not.
- **Which host does it need?** Any host (browser, playground, embedded wasm), a filesystem,
  a process, or a network. The header says so when it is more than any host. An export that
  runs on any host does not go in a module that needs more.
- **Which floor intrinsics does it declare, and do any belong to another module?** A shared
  cell makes two modules' invariants joint, and the header must say which module owns it.

---

## 4. Documentation — a std comment is written for a CONSUMER, and it is API surface

**The audience is the person who imports the module, not the person who maintains the
compiler.** `std-comment-audience` in `compiler/lint.vl` enforces the mechanical half
(tier `warning`, **no baseline**):

1. **The module header is at most 10 lines**: what the module is for, how to import it, and
   any one-line contract the whole module shares — plus **what it deliberately does not
   do**. No history, no defect ids, no PR numbers, no dates, no mechanism.
2. **Every `export` carries a doc comment of 1 to 4 lines directly above it**: what it does,
   what its arguments mean, what it returns, and the edge case a caller must know — empty
   input, null, not-found, in-place vs copy, traps, allocates. Present tense, written for a
   caller, with no internal vocabulary (no reps, arenas, emitters, kinds, rows, hints).
3. **A non-exported helper is NOT API surface**, so the audience rule and the 4-line budget
   do not bind it: give it what a maintainer needs (1 to 4 lines, `comment-style.md`), still
   citing no row id, PR number, date, or compiler vocabulary.
4. **Anything true about the compiler rather than the API leaves `std/*.vl` entirely.** Keep
   compiler-internal rationale in the relevant `docs/architecture/` page or git commit history,
   never in `std/*.vl`.
5. **A contract is an API fact and STAYS** — as one or two consumer-facing lines on the
   declaration it belongs to. What concerns several exports, or needs an example, goes in a
   section between the exports, headed `// ── title ──` and written for the same caller.

**What the reviewer checks.** Does every export have a doc comment? Does each one name its
edge case? Does any comment cite a row, a PR, a date, or how the compiler works? Is the
header something a caller could read in twenty seconds and know whether this is the module
they want?

**The lint is not the rubric.** It catches a header over 10 lines, a doc comment over 4
lines on an export, and a line citing a row id, a PR number, a date or compiler vocabulary.
It cannot tell whether a comment is *useful*, whether an export is documented at all, or
whether the edge case named is the one that bites. That half is the review's.

---

## 5. The verdict

Report findings ranked by severity, each with the convention or ruling it departs from and
a concrete alternative. Then one of:

- **CONSISTENT** — merges as is.
- **CONSISTENT WITH NOTED DEVIATIONS** — the deviations are justified; the justification
  must be *in the module header*, and say so if it is not yet.
- **INCONSISTENT** — name the smallest change that fixes it.

A review that finds nothing should say what it *checked* against, so the next reviewer can
tell coverage from silence.
