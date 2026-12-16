## `std:io`

- **Which clause admits it.** The coordinator's script-stderr ruling (2026-12-16,
  `docs/internals/open-rulings.md`): the stream form, `Stream` values with `write` and
  `writeLine`, replacing the line-only `eprint` that first closed D19615. `compiler/lint.vl`'s
  `stdFloor` lists `io` on that ruling. D19669 (stdout without a newline) is the row it closed.
- **Which clause admits the read side.** `docs/internals/std-design.md` D2's inventory clause,
  whose first WASI-era additions name `std:io`, and the coordinator's 2026-12-16 ruling on
  D19691 (`stdin`, `readAll`, `readLine` over one floor row). The named consumer is
  `scripts/sweep-supersede.sh`, which stays bash for want of stdin; its port is a follow-up.
- **The window and its rows** (`docs/architecture/proposals/io.md`). Writes are held in an IO
  window whose size the compiler sets (`__io_window_bytes__()`): an 8-byte header, the fill then
  the stream, the output, then 16 KiB of input read-ahead whose cursor `std:io` keeps itself. The
  compiler reserves it below the heap when the memory is unshared and holds it
  (`__io_window__()`, a build-time constant, 0 otherwise); else `std:io` takes it from `Buffer` and
  records it with `__io_window_set__`. `__io_write__(fd, addr, len)` sends a run of it,
  `__io_read__(fd, addr, cap)` fills the input half and answers the count, 0 at the end, and
  `__io_terminal__(fd)` is asked once at start, a host call that also lets the native host find
  the window after a trap in the start function. Every host drains the window whenever it gains
  control. The use scan declares all three rows for any program that imports `std:io` (D19705).
- **Why `std:fmt` is imported.** An integer is rendered by `toStringI64Into` into a fixed scratch
  and copied in, so `std:fmt` stays the one producer of its text and no string is built. Measured:
  a program writing a string and an integer is 5,414 bytes with it and 12,647 without (the hole
  falls back to `toString`); a string-only one 4,419 against 4,346.
- **A mark before a window taken from `Buffer`.** Where no window is reserved, it is the next
  `Buf` when this module starts, so a `bufferMark` a module took at its top level before then,
  released, frees the window. A reserved window sits below the arena, where no release reaches.
- **One buffer per process.** The native host reads `std::io::stdin()`'s own buffered lock in
  both modes, so a line read then a read to the end keep order; the engine shim keeps one
  `Buffer` it fills from `fs.readSync(0)` (retrying `EAGAIN` on a non-blocking stdin; Deno needs
  no permission for it); the JS loader hands out its `stdin` option. Any fd but 0 is EMPTY, with
  `EBADF` in the native host and the shim.
- **A failed read ends the program.** On a read error other than the end of input (EISDIR from
  `vl run p.vl < /`, EIO on a terminal that went away) the native host (`stdin_or_stop`) and the
  engine shim (any error but `EAGAIN` and `EOF`) flush stdout, write `vl: cannot read the
  program's standard input: <reason>` to stderr and exit 1, as a failed stdout write does. The
  coordinator's 2026-12-16 ruling (option A), its reasons: STD2.4's `T | E` result for a failure
  with a reason is kept without an exception, since a failure no longer answers at all; folding
  a failure into "empty input, success" is silent loss; and both directions fail alike. The JS
  loader's stdin is an in-memory option that cannot fail, so it has no such path.
- **Who has stdin.** The native host reads stdin only under `vl run` (`PROGRAM_STDIN`, set in
  `run_cmd` after the `--batch` dispatch), so `vl test` and `--batch`, which share one process
  between programs, read EMPTY. `vl run` with no file reads the source to the end first, so the
  program finds the end; `--engine=` children inherit that stdin, and `--batch` gives them
  `/dev/null`.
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
  on every write and read (0, or `EBADF` for a read of any fd but 0); the JS loader sets nothing.
  No caller observes this today, because `std:fs`, `std:env` and `std:process` read the cell
  immediately after their own host call. A module that reads it later would see a write between
  them.
- **The JS loader's sinks take lines.** It decodes each stream with a streaming decoder and
  holds text short of a newline per stream, emitting it when the start function returns or
  throws, before a trap's reason, and (stdout's) before a print or a stderr line (D19676).
- **fd 1 is `print`'s sink in the native host.** A drain to fd 1 goes where `print`'s lines go:
  the process's stdout under `vl run`, the test's capture under `vl test`, the case's `.out`
  under `--batch`, and stdout is flushed after it so a host action that follows sees it out. fd
  2 is always the process's stderr. The sink takes text, so the host holds back an unfinished
  last character until the next drain and converts the rest lossily: ill-formed bytes come out as
  U+FFFD, where stderr writes them intact (D19692).
