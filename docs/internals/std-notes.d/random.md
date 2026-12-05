## `std:random` (2026-12-03, #11299)

* **Admission**: owner issue #11299, under `std-design.md` D2's language-story clause.
* **`Rng` is SplitMix64** (Steele, Lea and Flood 2014; Vigna's reference constants): one `i64`
  of state so the seed IS the state, every seed valid, period 2^64, passes BigCrush. Its stream
  is pinned in `tests/node/std_random.ts` against the published seed-1234567 outputs; a
  change to it, or to how `nextBelow`/`nextF64` consume it, is a breaking change.
* **`nextBelow`** is Lemire's multiply-and-reject over the high 32 bits of a draw, so it is
  unbiased and usually takes one draw. **`nextF64`** takes the top 53 bits times 2^-53.
* **`randomBytes` reaches the host through the `extern` registry**, not a floor slot: a
  module-private `extern function entropyU64(): i64`, which every host provides (`main.rs`
  `EXTERN_FNS` via `getrandom`; `engine_shim.mjs` and `compiler/vlHostImports.ts` via
  `crypto.getRandomValues`). A scalar crosses every host, the playground included, with no
  compiler change. Price: the import is declared whenever `std:random` is imported, so an
  embedder running a `vl build` output that only uses `Rng` must still provide `extern.entropyU64`.
* **Failure policy**: an OS source that cannot answer is a host trap, not an `IoError`, so
  `randomBytes` stays a total `u8[]`; on the platforms `vl` runs on the call does not fail.
* **`extern.entropyU64` is now a reserved embedder name with a fixed `(): i64` signature**:
  a user `extern function entropyU64(): i32` beside an import of `std:random` is refused as
  a signature disagreement, while a matching `(): i64` declaration shares the import. The
  alternative was splitting `randomBytes` into its own module so a pure-`Rng` embedder needs no
  host import; it was weighed and not taken, because every `vl` host and the guide's JS snippet
  provide it in one line.
* **`nextBelow` is unsuffixed** among `nextI64`/`nextF64` because its i32 is the index width;
  an i64 bound would be `nextBelowI64`, never a second bare name.
