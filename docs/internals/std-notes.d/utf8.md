## `std:utf8`

- **A VL `string` IS its UTF-8 bytes** (`docs/internals/strings-design.md` §Storage/§API), so
  `utf8Length` collapses to `self.length` and `encodeUtf8` to `self.bytes()`. The collapse is
  sound only because §Wrap ruled `encodeUtf8` RAW: a string holding malformed bytes keeps
  them through the encoder, so `.length` counts exactly what it emits. Decoding to code
  points and re-measuring would answer 3 per replacement character and disagree with this
  module's own encoder. The audit is `docs/internals/utf8-byte-ready.md`.
- **`bytes()` is FRESH, not a view (§Ownership).** A `u8[]` wrapper has no `start` field and
  cannot express a view of a sliced string, and a `u8[]` is MUTABLE — an aliasing `bytes()`
  would hand out a writable pointer into an immutable string's storage.
- **`at` is a BYTE OFFSET, relative to `off`** (§at), exactly as Rust's
  `Utf8Error::valid_up_to()` is, so `s.slice(0, e.at)` is the valid prefix with no converter
  and — decode being a byte identity — `at` is also that prefix's byte length
  (`tests/cases/std/utf8-invariant.vl` §6).
- **`byte` also keeps `Utf8Error` structurally DISTINCT.** VL aliases are structural, so the
  `{ at, msg }` shape `error-handling-design.md` §90 blesses as `ParseError` is literally
  this type, and a union naming both would fail at emit with no recorded members.
- **The encode side's non-scalar ruling lives in the CORE, not here.** A string can no longer
  hold a lone surrogate or a value past U+10FFFF: `fromCodePoints` substitutes U+FFFD, and
  `print` streams the stored replacement bytes rather than dropping them (§NonScalar).
  `scalar`/`utf8Width` were deleted rather than kept as defensive documentation of that rule,
  because a second copy of a rule is a thing that can disagree with the first.
- **The validity table in `decodeCore` is the standard one**, and every row rejects a sequence
  a naive shift-and-or would decode. Accepting one is the classic security bug — two byte
  strings decoding to one string is how a path check that already ran gets walked past.
  `C0 C1` overlong two-byte forms; `E0 80..9F` overlong three-byte; `ED A0..BF` the surrogate
  block; `F0 80..8F` overlong four-byte; `F4 90..BF` beyond U+10FFFF; `F5..FF` no such lead
  byte.
- **`decodeUtf8Lossy` is a SANITIZER, not a decoder**, which is why it does not collapse into
  the core's lenient wrap. §Validity is Go-lean: the core wraps ill-formed bytes and lets them
  read as U+FFFD only when something iterates them, and that wrap KEEPS the original bytes.
  This function REWRITES them. Go draws the same line between `string(b)` and
  `strings.ToValidUTF8`.
- **One private renderer per module was REFUSED.** `toString` is `std:fmt`'s export as of
  2026-09-01 (owner ruling, [spec STD2.3](../../spec/std.md#std2-3)), so `std:utf8`, `std:fs` and `std:args` each import
  it rather than carrying a decimal renderer: one implementation beats smaller output, and
  three copies that must agree about i32 min is exactly the drift that ruling protects
  against. VL has no cross-module dead-code elimination, so an unoptimized module carries all
  of `std:str` and `std:fmt` for one i32 rendering; binaryen's DCE at `-O3` removes almost all
  of it.
