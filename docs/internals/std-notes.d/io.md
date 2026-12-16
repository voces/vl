## `std:io`

- **Which clause admits it.** The coordinator's script-stderr ruling (2026-12-16,
  `docs/internals/open-rulings.md`): the stream form, `Stream` values with `write` and
  `writeLine`, replacing the line-only `eprint` that first closed D19615. `compiler/lint.vl`'s
  `stdFloor` lists `io` on that ruling. D19669 (stdout without a newline) is the row it closed.
- **One floor row.** `__io_write__(fd, bytes, newline)` serves both exports; `newline` is 1 for
  `writeLine`, so a line is one host call and cannot be split by another stream's write.
- **Why the return code is discarded.** The row answers `-errno` when the write fails, and both
  exports drop it on purpose. For stderr, it is the channel a failure would be reported on, so
  there is nowhere left to report it, and trapping (Rust's `eprintln!` panics) would turn a lost
  diagnostic into a lost program. For stdout, the native host's fd 1 always answers 0, because
  `print`'s sink cannot report: a failure ends the program as `print`'s does, quietly with 141
  when the reader has gone, else with the reason and 1 (`stdout_or_stop` in the native host, the
  shim's `flushOut`). STD3.6 states both.
- **A forged stream.** An fd other than 1 or 2 writes nothing and answers `-EBADF` on every host;
  std drops it like any failed write. The brand is forgeable (`7 as Stream`) in any module, which
  is harmless while only 1 and 2 write; making it opaque before file handles become Streams is
  D19671.
- **It writes the shared errno cell.** The native host and the engine shim set `__fs_errno__`
  on every write; the JS loader sets nothing. No caller observes this today, because `std:fs`,
  `std:env` and `std:process` read the cell immediately after their own host call. A module that
  reads it later would see a write between them.
- **The JS loader's sinks take lines.** It holds text short of a newline per stream and emits it
  when the start function returns or throws, before a trap's reason, and (stdout's) before a
  print or a stderr line; a write from an export called after the start waits for its newline.
- **fd 1 is `print`'s sink in the native host.** A stdout write goes where `print`'s lines go:
  the process's stdout under `vl run`, the test's capture under `vl test`, the case's `.out`
  under `--batch`. fd 2 is always the process's stderr. That sink is line-buffered, so an fd-1
  write with no newline flushes stdout after it ("at once" in STD3.6). It converts each call's
  bytes lossily, so a character split across two stdout writes (an off-boundary slice) comes out
  as two U+FFFD, where stderr writes the bytes intact.
