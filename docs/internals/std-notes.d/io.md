## `std:io`

- **Which clause admits it.** The coordinator's script-stderr ruling (2026-12-16,
  `docs/internals/open-rulings.md`), option (a) as a std export rather than an ambient
  builtin; `compiler/lint.vl`'s `stdFloor` lists `io` on that ruling. D19615 is the row it
  closed.
- **Why the return code is discarded.** `__proc_eprint__` answers `-errno` when the write
  fails, and `eprint` drops it on purpose: standard error is the channel a failure would be
  reported on, so there is nowhere left to report it, and trapping (Rust's `eprintln!`
  panics) would turn a lost diagnostic into a lost program. STD3.6 states the drop.
- **It writes the shared errno cell.** The native host and the engine shim set
  `__fs_errno__` on every `eprint`; the JS loader always answers 0 and sets nothing. No
  caller observes this today, because `std:fs`, `std:env` and `std:process` read the cell
  immediately after their own host call. A module that reads it later would see an
  `eprint` between them.
