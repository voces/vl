# std — the compiler-facing notes

**Why this file exists.** A `std/*.vl` comment is API surface: the person reading it
imports the module. Everything that is true about the COMPILER rather than about the
API — why a shape was chosen, what a defect did, which row graded it, what a candidate
cost — was moved out of `std/` and into this file, so std reads as documentation and
this reads as the record. `std/` does not link here; the pointer goes one way.

**One file per module** (`std-notes.d/<module>.md`), so a change to one module's notes never
conflicts with a change to another's. Add a module's notes there; a link to "std-notes.md §`std:x`"
means `std-notes.d/x.md`.

The rule is `docs/internals/std-api-review.md` §4, enforced by `std-comment-audience`
in `compiler/lint.vl` (module-scoped to `std/`, no baseline).

**Read a claim here as a measurement with a date on it.** These paragraphs were true of
the compiler they were written against. Run the witness before you act on one — several
of them name the fixture or the probe that grades them. **This is not decoration: on the
day this file was created, four of the paragraphs lifted out of std were already refuted
by their own cited witnesses** (`i64-list-pop`, the float-tie divergence, D1030, D947).
Each now says so, in the shape the `concat`-vs-`+` bullet uses.

## Modules

- [`std:args`](std-notes.d/args.md)
- [`std:array`](std-notes.d/array.md)
- [`std:buffer`](std-notes.d/buffer.md)
- [`std:fs`](std-notes.d/fs.md)
- [`std:process`](std-notes.d/process.md)
- [`std:env`](std-notes.d/env.md)
- [`std:fmt`](std-notes.d/fmt.md)
- [`std:json`](std-notes.d/json.md)
- [`std:str`](std-notes.d/str.md)
- [`std:test`](std-notes.d/test.md)
- [`std:utf8`](std-notes.d/utf8.md)
- [`std:idtable`](std-notes.d/idtable.md)
- [`std:utf16`](std-notes.d/utf16.md)
- [`std:base64`](std-notes.d/base64.md)
- [`std:bytes`](std-notes.d/bytes.md)
- [`std:seed`](std-notes.d/seed.md)
- [`std:math`](std-notes.d/math.md)
- [`std:simd`](std-notes.d/simd.md)
- [`std:atomic`](std-notes.d/atomic.md)
- [`std:hash`](std-notes.d/hash.md)
- [`std:random`](std-notes.d/random.md)
- [`std:time`](std-notes.d/time.md)
- [`std:date`](std-notes.d/date.md)
- [`std:wasm`](std-notes.d/wasm.md)
