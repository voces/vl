# Rendering an inferred type for a reader

What hover and `vl type` print for a name's type. **The type is informational, not a contract**
(owner, 2026-12-15): it is written for a reader, human or LLM, and may change. Readability wins
over completeness: a precise type that is long to read loses to a simpler one that says what to
pass and what comes back. Tests pin it as snapshots, updated when it changes. Owner of the code:
[`type-query`](../architecture/type-query.md).

## The rule (coordinator ruling, 2026-12-15, option D below)

- **An unfilled inference hole prints as a letter** (`A`, `B`, …), the same letter wherever the
  same hole recurs in one answer. Every other render (diagnostics, inlay hints, completion detail)
  keeps `_`.
- **A function names its parameters everywhere it can:**
  - a declared function's parameters, and the parameters of a callback parameter's annotation;
  - a lambda-bound value, by its lambda's parameter names;
  - the generics a person wrote, as `<T>`.
- **A rendering longer than 100 characters breaks before its outermost `=>`.**
- **An un-annotated string `const` reads as `string`.** Its value belongs to hover's exact-constant
  line.
- **No elision.**

The canonical spelling (`tyToStr`) is unchanged, since it doubles as an interner key. The reader's
rendering is that renderer under `tyReaderBegin`/`tyReaderEnd`, entered only by
`symHoverAnswerAt`.

## The comparison behind it

Six real `vl type` answers, from std/json.vl and a fixture, taken before the change. Length is in
characters. Readability is graded 1–5 on whether a reader can tell what to pass and what comes back.

| Case | A (before) | B hole letters + names | C budget elision | D = B, break past 100 |
|---|---|---|---|---|
| `foos` lambda | `(_) => _[]` (10) · 2 | `(values: {foo: A}[]) => A[]` (27) · 5 | as A · 2 | as B · 5 |
| generic `first` | `(xs: T[]) => T` (14) · 4 | `<T>(xs: T[]) => T` (17) · 5 | as A · 4 | as B · 5 |
| union `jsonErr.kind` | 4 literal arms (46) · 5 | as A · 5 | `"syntax" \| "duplicate" \| … (4 arms)` (35) · 3 | as A · 5 |
| nested record `cfg` | 3 levels, full (79) · 4 | as A · 4 | `mem: {…}` (60) · 3 | as A · 4 |
| long fn `run` | (173), callbacks lose names · 2 | (191), callbacks keep `line`, `code` · 3 | (123), `onErr: …` · 2 | (191) on two lines · 4 |
| unfilled hole `acc` | `(_, _) => {seen: _, last: _}` (28) · 1 | `(state: {seen: A}, ev: {n: B}) => …` (57) · 5 | as A · 1 | as B · 5 |
| **Total / mean** | **350 / 3.0** | **417 / 4.5** | **270 / 2.5** | **417 / 4.7** |

**Why D.**
- `_` was the worst failure: `(_) => _[]` says nothing about what to pass.
- A callback without its parameter names hides what its arguments mean
  (`onErr: (string, i32) => boolean`).
- Elision saved length only where the length is information a caller needs.

## Where it falls short of the note

The renderer can see which `_`s are the same hole: a hole is a type variable with a name. It cannot
see a hole's demands. A demand such as `{foo}` lives in hole inference's rows, not in the type. So:

- `foos` prints `(values: A) => B[]`, where the note wanted `(values: {foo: A}[]) => A[]`;
- `acc` prints `(state: A, ev: B) => {seen: C, last: B}`;
- each parameter's own hover still shows its demands (`foos.v: {foo: A}`).

Printing demands inside a signature would need hole inference's solve, not a renderer change.
