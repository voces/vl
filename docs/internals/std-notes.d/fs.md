## `std:fs`

- **`IoError` cannot extend the design doc's floor shape at this head.** It is meant to
  extend `{ msg: string }` (`error-handling-design.md` O3) and does not: a `{code, msg}`
  value does not satisfy a `{msg}` parameter, and `x is Err` over an `IoError` arm is a
  hard type error. So a caller handles `IoError` BY NAME and "any error" has to spell the
  union.
- **Every `IoError` is an object LITERAL at the site that returns it.** A struct produced
  by a CALL and flowing into a union position does not lower — `return someHelper()` from
  a function returning `T | IoError` fails at emit with `ref valtype with no interned
  shape`. That is why only the MESSAGE is factored out (`emptyPathMsg`) and not the error
  value; a constructor is the obvious tidy-up and it does not compile.
- **The `self`-first break is IN THE HEADER, not here**, and deliberately: a caller meets
  it at every call site. `self` is the UFCS switch, matched on the literal parameter name,
  so calling the first parameter `path` makes `"hello".readTextFile()` unspellable by
  construction — the thing operated on is the FILE, not the string naming it. The second
  break is NOUN-FIRST (`pathKind`/`pathExists`, not `kind`/`exists`): VL has no namespace
  import, so a bare `exists` would collide with every other existence check in the
  importer's flat scope, and `pathKind` is not `stat`, which would promise the size, mtime
  and mode this cannot report.
- **The errno global is a knowingly-taken deviation** (`std-api-review.md` §2 flags
  ambient state). Neither in-band shape lowered when it was written, so the reason travels
  out of band through `__fs_errno__()`, read immediately after the failed call. That
  constraint has since lifted — `u8[] | i32` lowers and runs (#1806) — and `emptyErrno` is
  the one place the swap has to happen.
- **`IoResult` is a named alias by preference, not by constraint any more.** A struct
  appearing both in an inline `S | null` and in another union of the same module used to
  fail at emit with `ref valtype with no interned shape`, because only the declaration
  route interned the shape. Both routes intern it now, the inline spelling lowering as the
  `nulvariant` niche.
- **Nothing pre-checks for the caller.** `readFile` does not stat first for a prettier
  error: a pre-check costs a syscall and buys a race, and nothing here is atomic against
  another process. `fileSize`'s `EISDIR` for a directory is decided in the HOST for the
  same reason — deciding it in std would cost a second syscall and a TOCTOU window.
- **`readFileRange` is positional, not a handle**, and that is what keeps the module's
  "errors are values, nothing is ambient" shape: every call carries its own offset, so
  there is no cursor to get wrong, no order dependence between two calls, and nothing to
  close. The price is one `open`+`seek` per window, paid deliberately. Its failure
  channel is `readFile`'s unchanged — empty plus a non-zero `__fs_errno__()` — which is
  why a short read and an empty read at end of file can both be successes.
- **`fileSize` answers off the i64 SIGN, and its reason off the errno cell — to keep the
  header's no-trap promise.** The floor returns `-errno` for a failure and a size is never
  negative, so one i64 carries both. `writeFile` and `pathKind` negate their floor's
  return directly, and `fileSize` deliberately does not: its return is an i64 and the only
  narrowing to the `i32` `code` field is `as!`, which ABORTS when the value does not fit.
  The header promises *nothing here traps*, so the reason comes from `__fs_errno__()`
  instead — which costs nothing, since the host writes the cell on every failure path.
- **The `i64` offset and `i32` length are not an oversight.** `length` bounds an
  allocation that has to fit in a `u8[]`, whose own `.length` is an `i32`; an `i64` length
  would be a type able to express a request the RESULT type cannot represent. `offset`
  addresses the file, which is not bounded by memory. The asymmetry costs the caller
  nothing — `off = off + w.length` widens the i32 silently — and the i64 survives the host
  boundary, which is the half worth checking: offset 2^32 answers empty rather than the
  file's head, and 2^31 answers empty rather than `EINVAL`.
- **`EFBIG` (22) is by number, deliberately.** `__fs_size__` answers `-EFBIG` for a size
  past `i64::MAX` rather than clamping, but the constant is not exported: it needs an 8 EiB
  file, so naming it would add a permanent std name for a branch no caller can take.
- **Naming, and the precedent that did NOT win.** `readFileRange` pairs with `readFile` and
  repeats its module, as the flat namespace requires. The tree's suffix for the same
  operation over a range is `At` (`decodeUtf8At`), and it is deliberately not followed
  here: `readFileAt` reads as "read the file at [a path]" against a first parameter that is
  a path. `fileSize` continues `pathKind`/`pathExists`'s noun-first split of what `stat`
  would have promised, and changes the noun on purpose — a PATH has no size, and the
  function refuses (`EISDIR`) when the path names something that is not a file.
- **`readFileInto`/`readFileRangeInto` take a `Buf` rather than a raw address, by owner
  ruling** — `bulk-copy-design.md` §F put the choice to the owner and the answer was the
  `Buf`. The price is that `std:fs` now imports `std:buffer`, and `std:buffer`'s body
  carries the memory intrinsics, so EVERY `std:fs` program gets a linear memory and a
  `memory` export whether or not it ever builds a `Buf`. Measured on a program whose only
  call is `readFile`: 26,124 → 29,171 bytes unoptimized and 927 → 1,260 at `-O3`. An `i32`
  address would have avoided it and would have dropped the length the truncation is
  measured against, which is the whole reason the count is meaningful.
- **A destination OFFSET, and no destination length**, as §E1 of that doc recommends. The
  window's length is `dst.length - dstOff`, so there is no second number that can disagree
  with the buffer about how much room there is, and an offset is what a caller assembling
  one buffer out of several reads needs. The two exports are the `readFile`/`readFileRange`
  split repeated, not a new axis.
- **One floor slot serves both.** `__fs_read_into__(path, offset, addr, cap)` is fs slot 9;
  `readFileInto` passes offset 0. Splitting it would have been a second host import with
  the same body, and the emitter's per-slot tables would carry two rows saying one thing.
- **It is the first fs slot that WRITES, so the use scan forces the memory.**
  `fsSlotTouchesMemory` (then `fsSlotWritesMemory`) sets `memUsed` exactly as `__memory_size__` does: the host looks the
  destination up by the module's `memory` EXPORT, so a program whose only contact with
  linear memory is this call still needs section 5 emitted and section 7 to name it.
  `tests/cases/intrinsics/fs-read-into.vl` is the pin — it carries zero load, store or
  bulk-memory instructions and its module still exports a memory.
- **`EFAULT` (21) is not an exported constant, deliberately**, on the same terms as `EFBIG`.
  The host answers it when a `Buf` window does not lie inside the memory, which a `Buf` from
  `Buffer(n)` cannot produce — that call grows the memory to cover the extent — so exporting
  the constant would add a permanent std name for a branch an allocating caller cannot take.
  `errnoName` does render it (`EFAULT (a Buf outside linear memory)`), since #3064: the
  message is what a caller with a forged `Buf` reads, and `errno 21` told them nothing.
  **The re-export widens who CAN take it**, which the API review found by writing the
  program: `Buf` is a structural type, so `const forged: Buf = { base: 0, length: 100000000 }`
  now type-checks with `std:fs` as the only import, and `readFileInto` through it answers
  `EFAULT` (21) — a value, not a trap, and the header's no-trap promise holds for a base past
  the end (21) and a negative base (28) alike. That is the price of `Buf` being trusted
  rather than checked, and the declarations say so.
- **The host LOOPS the read**, rather than taking one `read(2)`. That is what makes a short
  count mean end of file instead of a short syscall, and a stop condition that can also
  mean "the kernel felt like it" is not one a scan can use. A failure part-way through a
  window answers `-errno` and leaves whatever arrived in the buffer; the count is lost, not
  the bytes.
- **A window of ZERO bytes still opens the file.** A buffer with no room left is not a
  reason to stop answering the question the caller asked about the FILE, and the deciding
  argument is agreement: `readFileRange(p, 0, 0)` on a missing file is `ENOENT`, so
  `readFileInto` with a full buffer has to be too. The first draft short-circuited on a
  zero capacity and answered 0, which is a success the call never looked for.
- **The measurement that justified the out-parameter** is `bulk-copy-design.md` §B and §D —
  the copy loop is 0.1791 s of the 0.2374 s a 64 MiB read costs, and §2 of the API rubric
  requires it before a caller-owned buffer is admitted.
- **The write side: `writeFile` widened, `writeFileRange` and `appendFile` added** — the
  surface ruled in `fs-streaming-design.md` §5/§6, for plumb PL-020 (145 files of up to
  256 MB, each assembled in a `Buf`) and PL-009 (a 300 MB generated source). Four choices:
  - **One union source, `data: u8[] | Buf`**, rather than `…From` twins: three write names,
    not a 2×2 matrix. The read side's `Into` has no `From` mirror because a write returns
    `IoResult` whatever the source, while a read's return changes with its destination.
    VL has no overloading of named functions ([spec M5.1](../../spec/modules.md#m5-1)). The widening changes no
    function-value binding: `writeFile` could not be taken as a value before (its
    `IoResult` result has no function-value ABI) and still cannot. A partial write from a
    `Buf` is `std:buffer`'s `window`; there is no copy-free partial write from a `u8[]`.
  - **Contiguous only, for now (Q4).** An offset past the file's length is `EINVAL`, never a
    zero-filled gap, so relaxing it later is additive. The host checks the offset against
    the size of the descriptor it OPENED (`fstat`), not a separate stat. On `EINVAL`, std
    reads `__fs_size__` for the message's length — the length when the error is reported,
    which is the one a caller can act on; a missing file reads `length 0`, and any other
    failed size read falls back to `failed()`'s errno rendering. At a non-zero offset a
    missing file is refused rather than created, so a refusal never leaves a file behind.
  - **`appendFile` exists by owner ruling (Q2)**, for logs. Its offset is the file's current
    length, state the call both reads and changes, and it is not idempotent across runs; its
    comment names `writeFile(path, [])` as the fresh start. It is not
    `writeFileRange(p, fileSize(p), d)`: `O_APPEND` reads and uses the offset atomically.
  - **`writeFile` now PROMISES to create a missing file**; the old comment left that to the
    host. Every host already did (`std::fs::write`), so no caller's behaviour changed.
- **`appendTextFile` exists by owner ruling (2026-09-23, `fs-streaming-design.md` §6 Q7)**,
  added after the three byte writes: logs are text, and an append of whole strings never
  splits a character. It mirrors `writeTextFile` exactly — the empty path is refused under
  its own name, and every other failure is reported by `appendFile`'s message, as
  `writeTextFile`'s are by `writeFile`'s. The header's text line became "text is UTF-8,
  whole or appended, never a byte range, which can split a character": `appendFile` is not a
  byte range, and `writeFileRange` and the range reads still have no text sibling.
- **Two floor slots, 15 and 16.** `__fs_write_at__(path, offset, data: u8[], mode)` and
  `__fs_write_from__(path, offset, addr, len, mode)`; `mode` is 0 replace (`O_TRUNC`),
  1 at the offset (no truncate), 2 append (`O_APPEND`) — a host argument no caller spells,
  since the three exports carry the distinction by name. `writeFile`'s `u8[]` arm stays on
  slot 1. Slot 16 reads the `Buf` IN PLACE from the exported memory (`-EFAULT` outside
  it), the mirror of slot 9, so `fsSlotTouchesMemory` covers both. Both handlers loop until
  every byte is written (`write_all`), so a short count is never success, and a zero-length
  source still opens the file, so a replace truncates. Measured by
  `tests/vl/std_fs_write.test.vl` on 64 MiB: every `Buf` write peaks within 1 MiB of the
  fill alone, while the whole-array `writeFile` peaks ~128 MiB higher (the `u8[]` copy plus
  the host's `Vec`).
- **An empty `[]` into `u8[] | Buf` needed a compiler fix (D2201)**: the union box built the
  i32 list for it and the narrowed read trapped, so `writeFile(path, [])` — the documented
  fresh start — trapped on the first draft. The `string[]` and struct-array twins are
  D2202 and D2203, still open.
- **Not here, and why:** no path manipulation (a future `std:fs/path`); no open handles or
  seeking (`readFileRange` and `writeFileRange` are positional, so a stream needs none,
  and a handle waits on scope-exit cleanup, Q1); no truncating to a length (Q5); no ranged
  TEXT read, since a byte range can split a UTF-8 sequence; no metadata beyond
  file-or-directory and size; no rename or symlink inspection — each is
  a floor intrinsic that does not exist, and a std wrapper for a syscall VL cannot make is
  a name that fails at emit.
- **`ensureDir` and `removeTree` (2026-12-04, IC-9 P5).** Two floor rows, `__fs_mkdirs__` and
  `__fs_rmtree__`, each `0` or `-errno`. The consumer is `tests/vl/support/harness.vl`, which
  spawned `sh`, `rm` and `mkdir` for every scratch directory.
  - `ensureDir`, not `createDir` (std-api-reviewer, shapes pass): "create" reads as an exclusive
    create, and an existing directory here is success, so "mkdir as a lock" would succeed twice
    silently. `createDir` stays free for an exclusive create. No boolean `parents` flag: it
    always creates them. `EEXIST` is exported so its error arm can be spelled.
  - `removeTree` refuses a root that is not a real directory (`ENOTDIR`, read with `lstat`):
    a file is `removeFile`'s, the most destructive call in std should fail loudly on the
    wrong path, and one rule ("the root is a directory") replaces three. Links inside are
    removed as links and never followed (Rust's `remove_dir_all`, node's `rmSync`). A last
    part of `.` or `..` is `EINVAL` in std itself, so no engine empties `.` before failing to
    remove it. It stops at the first error and keeps what it removed; the floor answers one
    errno, so the message names only the root. `ENOTEMPTY` is named but not exported: only
    another writer filling the tree mid-walk produces it.
  - Every engine agrees byte for byte (`tests/vl/engine.test.vl`). The JS shim passes these two
    a string path: Deno's `mkdirSync`/`rmSync` take no `Buffer`, and a std path is UTF-8.
  - The floor refuses on its own, in every engine and whatever std checked, a directory that
    resolves (`.`, `..`, links) to a filesystem root, the home directory, or a strict ancestor of
    the cwd: `EINVAL`, removing nothing (#11720 for the root, after a red control on std's guard
    deleted `/etc` in a lane's container; home and cwd after it; coordinator ruling, 2026-12-04).
    It only refuses, and it reads launch state only: no std export moves the cwd. The cwd itself
    may go, since removing the directory you work in is a normal cleanup. The home directory is
    `home_dir()` on the host and `os.homedir()` on JS engines, both falling back to the passwd
    entry when `$HOME` is unset. The message is the generic `failed()` one: the floor answers one
    errno, and a second channel for the cause would cost more than it tells.

### `stat` and the `__fs_meta__` floor row

- **Why.** A program could read a path's kind and size but not its times, inode or mode, so
  `tests/vl/seed_memo.test.vl` spawned `ls -i` and a user project (#13025) shelled out for a
  modification time. One export answers all of them.
- **One floor call, one moment.** `__fs_meta__` returns the fields as one 40-byte little-endian
  record from one `metadata` call (kind i32, mode i32, size, modified ns, changed ns, inode i64),
  EMPTY with the errno cell set on failure, so a caller never mixes two moments' fields and the
  floor adds no new result type to the emitter. It follows links, as `__fs_stat__` does.
- **Times are `Instant`s** (`std:date`'s i64 nanoseconds), re-exported, so a caller compares and
  subtracts them with `std:date` and no unit is guessed. Access time is left out: `noatime` mounts
  make it unreliable.
- **Off unix** the host has no inode or change time: they read 0 and `modified`, and the mode is
  synthesized from the read-only bit (0o444 or 0o666, plus 0o111 for a directory) as Go and Node do;
  documented on `FileStat`, rather than a second error channel.
- **The kind stays two-valued** (`FileKind`), as `pathKind`'s: a fifo or a device reads `file`.

### `removeFile` and the `__fs_unlink__` floor row (D19613)

- **Why.** No export removed one file, so `tests/vl-scripts/ci_verdict.test.vl` spawned `rm -f`
  where the node test it replaced called `rmSync`. The rationale below is written for the
  `std-api-reviewer`.
- **The name.** `removeFile` pairs with `removeTree` (the verb shared, the noun saying what goes)
  and with `readFile`/`writeFile` (the noun `File`). Not `unlink`: the syscall's name says nothing
  to a caller who has not met POSIX, and it would be the module's only syscall-named export. Not
  `remove`: VL has no namespace import, so a bare `remove` collides in the importer's flat scope
  and does not say whether a directory goes. "File" over-promises nothing a caller can trip on: a
  link is removed as a link (the target stays), which is what removing "the file at this path"
  means for every other call here that names the path rather than what it resolves to.
- **The signature.** `(path: string): IoResult`, the shape of `ensureDir`, `removeTree` and every
  write: success reports nothing, and the reason travels in the one `IoError` channel through
  `writeResult`, so the message reads `fs.removeFile <path>: <errno>` as every other failure does.
- **The errnos.** Empty path → `EINVAL`, decided in std as every export does, so no host sees an
  empty path. Missing → `ENOENT`, the host's. A directory → `EISDIR` on every host and engine: the
  native host reads the kind only AFTER `unlink` fails (so a success costs one syscall), because
  macOS answers `EPERM` and Windows "access denied" for a directory; the JS shim reads it with
  `lstat` BEFORE, because Deno's node-compat `unlinkSync` removes an empty directory (measured:
  `deno run` removed one; node and bun answered an error). A file in a path's directory part
  (`f.txt/`) is the host's `ENOTDIR`/`ENOENT`, not normalised. `tests/fixtures/engine/dirs.vl`
  holds all four engines to the same codes.
- **Why a directory is refused, not removed when empty.** `rmdir` is a different operation with a
  different failure (`ENOTEMPTY`, which std does not export), and a call that removes a file or an
  empty directory depending on what is there is the "succeeds on the wrong path" shape
  `removeTree`'s `ENOTDIR` was chosen against. A directory is `removeTree`'s, and the comment says
  so, so the two calls partition what a path can name with no overlap and no silent widening.
- **Why no `force` flag** (`rm -f`'s "a missing file is success"). A boolean parameter is a second
  behaviour behind one name (§2 of the rubric), and the missing case is already a value the caller
  branches on: `if r is IoError && r.code != ENOENT { … }` is the idiom, one line, and
  `ci_verdict.test.vl` spells exactly that. A `force` that also swallowed `EISDIR` or `EACCES`
  would be silent loss. `removeTree` has no such flag either.
- **How it differs from `removeTree`.** `removeTree` walks, so it carries the floor's refusals of
  a root, the home directory and a cwd ancestor (the cost of a recursive delete on the wrong
  path is a lost tree). `removeFile` removes one directory entry that is not a directory, so the
  worst wrong path loses one file, which is what `rm` and `unlink` do; it carries none of those
  checks and adds no `realpath`. It strips no trailing `/` (a link spelled `link/` resolves to its
  directory and answers `EISDIR`, leaving both).
- **Deno permissions.** The row needs `--allow-write` and, for the shim's `lstat`, `--allow-read`;
  `js_engine.rs` grants both to a module that imports it.
