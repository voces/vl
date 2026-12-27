# #14044 (the new core writes its record, list and map types as final) at 47f48a4c: OK

Reviewer on Fable 5.2. Base master 743b3a2c. Programs: `tools/late-reviews/14044/`.

**OK to merge. Nothing found.**

- **All 14,406 single-file repo programs, master's core against this head, plain**: every one gives the
  same output or the same refusal. No invalid module.
- `h1.vl` (13 prints: a tree of records that hold lists of themselves, closures that capture and are
  handed to closures, a list of function values, maps of records and of lists, a set, lists of lists,
  `readonly`, `P | null` elements, `i64`, `u8` and boolean lists, two counters over captured records):
  plain, `-O`, master's core and today's agree; V8 compiles the module.
- `h2.vl` (exports that take and give lists, records and strings): same.
- Read: only closure objects have a type above them (`unit.vl:855`), and that type, the object of a
  function, is the one left open; an entry is never both open and under another.

Not tested: a build that takes saved code from a compiler before this change (nothing on master saves
code between commands yet; #14027 keys its files by the compiler), and other engines than wasmtime and V8.
