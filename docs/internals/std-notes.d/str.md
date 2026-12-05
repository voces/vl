## `std:str`

- **Every builder fills a code-point buffer — read this before editing.** `let s = ""` then
  `s = s + piece` in a loop is QUADRATIC on this compiler: there is no accumulation fusion
  in the native emitter, and `tests/cases/strings/accum-*.vl` asserts only the RESULT, so
  it is blind to the cost class. An `i32[]` grows (amortized push); a `string` does not.
  Two `+`s splicing ONE result (`replace`) are fine — O(n) once, not O(n) per element.
  `join`'s `out = out + parts[i]` spelling is the exact loop that went quadratic and blew
  the compiler's non-freeing heap (see `compiler/fmt_util.vl`'s `joinLinesRange`).
- **The unit is CODE POINTS, in two ruled places** — the builder buffer and `len`
  (`docs/internals/str-byte-semantics.md` §R1). `pushStr` iterates rather than indexes
  because `s[i]` is a BYTE and `fromCodePoints` reads code points; `buf.push(s[i])` would
  ship mojibake from every builder in the file. §R2 is the open ruling on the byte-boundary
  reading of an empty-separator `split`.
- **`trim` is ASCII-only and NOT named for it — an OPEN RULING** (§R3): JS, Python, Rust and
  Go all strip U+00A0, and Go's six characters are a fast path rather than its definition.
  The set is rep-independent, so nothing about the UTF-8 migration forces the question.
- **`pushRange` clamps `lo` explicitly** rather than delegating to `slice`, because VL's
  `slice` reads a negative index as JS does — from the END — which is the opposite of the
  "clamp to the start" the helper promises.
- **`padStart` measures with `cpLen()` and not `.length`.** That is O(n), and naming it at
  the call site is §Codepoints' own principle satisfied. Code points are still not DISPLAY
  width; grapheme- or width-correct padding belongs to `std:unicode`.
- **The degenerate inputs follow the unanimous precedent.** [Spec T1.7](../../spec/types.md#t1-7) already puts the
  core's string methods in the JS camp, and a std module disagreeing with its own core
  would be a seam. THE ONE LAW is `s.replaceAll(f, t) == s.split(f).join(t)` for a NON-EMPTY
  `f`, which is why the two share `findFrom`; for an empty `f` it cannot hold.
- **The core's `indexOf` takes no start offset** (checked: `typecheck.vl` types it at exactly
  one argument), which is why `findFrom` exists.


### Search offsets, whitespace and ASCII classes (2026-12-03)

* **Admitted by tree consumers** (coordinator ruling): `scripts/gen-std.vl`, ported from TS,
  re-implemented them. `findFrom` is also copied in `scripts/lib/common.vl`; `isDigit`,
  `isAlpha` and `isHex` are hand-written across several scripts and privately in `std:fmt` and
  `std:json`. Some `isSpace` copies match `isAsciiSpace`; `render-parse-census.vl` (space, tab,
  CR) and `census-read.vl` (Python's set) deliberately do not, so the follow-up checks each set.
* **`indexOfFrom`, not a second `indexOf`**: the core's `indexOf` takes one argument, and a
  std export of the same name would collide with it ("importing a second copy ... would not
  compile").
* **No `isIdentStart`**: identifier rules belong to a lexer, not to ASCII; `c.isAsciiAlpha() ||
  c == '_'` spells one.
* **No `splitSpace` or `collapseSpace`** (drafted, then dropped): the coordinator conditioned
  them on two consumers. `splitSpace` had none; `collapseSpace` had one (`gen-std.vl`), because
  `census-read.vl`'s `collapseWs` trims and follows Python's whitespace set, and the compiler's
  trims too. Every collapse in the tree trims; a `normalizeSpace` would be the shared meaning.
* **JSON quoting is `toJson(s)`**; Rust-literal quoting stays private to `gen-std.vl`.
