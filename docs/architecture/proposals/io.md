# A program's IO passes through one window the host finds empty (`io`)

[Architecture](../README.md) › [Proposals](README.md) › `io`

**Status:** planned; nothing is built. Children: [spec text](io-spec.md),
[prior art](io-prior-art.md). Measurements: [io-baseline-2026-12](../../internals/io-baseline-2026-12.md).

**Invariant.** Every byte a program writes to or reads from a host stream passes through its one
window, and the window's output is empty whenever the host has control, so writes reach the host
in call order and none is left behind by a return or a trap.

## Prevents by construction

- **A per-byte crossing.** `print(s)` makes one host call per UTF-8 byte of `s`. The stream rows
  below take `(address, length)` in linear memory; no stream row carries a byte.
- **One `write(2)` per line.** A write is stores into the window; the host is called when it drains.
- **Two streams out of call order.** The window holds one stream's bytes at a time, so a write to
  another stream sends the first stream's bytes before its own.
- **Output lost or reordered at a host boundary.** The guest drains before every host import call
  and extern call, and the host drains whenever a guest call returns to it, a trap included. So a
  `std:fs` write to `/dev/stdout`, an extern that logs, a spawn, a passing test's export returning
  to `vl test`, or an engine trap each see every earlier write already sent. This is one rule at
  the boundary, not a list of the operations that cross it.
- **Text that differs by host.** Every write renders by the string hole's rule
  ([lexical.md §L7.3a](../../spec/lexical.md#l7-3a)), in VL; no host renders a value
  ([L7.3b](../../spec/lexical.md#l7-3b) makes the text one-way, so it has one producer).
- **An IO buffer freed by `bufferRelease`.** The window is allocated at start, before any mark a
  program can take.

## The problem

Today's IO grew one row at a time. Measured on this tree (the note above has the tables):

- `print(s)` costs about 31 ns per byte, one host call each; a `std:io` write costs about 1.3 µs
  per call whatever its length, because the host roots a `u8[]` and reads it through wasmtime's
  GC API; both make one `write(2)` per line.
- On a JS host a `string` or `u8[]` crossing an export is read or built one byte per call
  (`__vl_u8_get__`, `__vl_u8_set__`): 20 to 28 MiB/s, against about 1.6 GiB/s through linear memory
  and 340 to 445 MiB/s for bytes first copied there from a GC array.
- A prototype in today's VL, a 64 KiB `Buf` drained once per fill, prints the same bytes as two
  `print` loops 6.8 times faster on wasmtime and 7.2 times faster on node, with about 1/2,800 of
  the `write(2)` calls.

`print` itself has five faults: it is ambient, against [modules.md §M5.3](../../spec/modules.md#m5-3);
it has its own printable-type rule ([std.md §STD1.4](../../spec/std.md#std1-4)) beside the hole's,
so a value has two texts; it has no destination; it needs seven host rows and a number renderer in
every host; and a host colours its numbers on a terminal, so a program's bytes depend on where they go.

## Interface

- **Producer: the emitter.** It declares a mutable global, exported as `__vl_io_window__`, holding
  the window's address, and allocates the window at the top of the start function from the
  instance's own heap, before the program body runs. A module that does no stream IO declares
  none. The window is a 16-byte header (fill count, stream, input cursor, input fill), 64 KiB of
  output and 64 KiB of input.
- **Readers.** `std:io`, through one intrinsic, `__io_window__()`, as `std:buffer` reaches the heap
  through `__heap_base__()`; the native host, the engine shim and the JS loader, through the
  exported global. The header's field offsets are emitter constants that `std:io` reads through
  a second intrinsic, `__io_window_field__(k)`, so no reader writes an offset itself. The header
  offsets and the reason stream's number are one table in the emitter; the native host reads it
  at build time as `build.rs` reads `FS_FLOOR` into `FLOOR_SIGS`, the JS hosts from exported
  constant globals, and a host test refuses drift.
- **Ordering inside the window.** `std:io` stores a write's bytes before it advances the fill
  count, so a trap in the middle of an append never sends bytes not yet written. The global is 0
  until the window exists, and a host that reads 0 skips its drain.
- **Per instance.** The address is a global, not a constant, so instances sharing one memory
  (`--shared-memory`) each have their own window from their own part of the heap, and a module
  importing its memory (`--import-memory`) places it where its heap is.

## How it works

### The boundary rule

1. **Guest side.** The emitter puts a drain before every call of a host import or an extern: a
   load of the fill count, and an `__io_write__` call when it is not zero. `__io_write__` itself
   and the guest's own drains are the exceptions.
2. **Host side.** When a guest call returns to the host, normally or by a trap (the start
   function, any export, a test), the host reads the header and sends what the window holds.

The decisions left to VL are when to drain while the guest runs: a write naming another stream
than the window holds, a write that does not fit, `s.flush()`, the return of each write to
`stderr` (so a diagnostic is out when the call returns), and each newline written to `stdout`
while standard output is a terminal.

### The rows

`std:io`'s rows in `FS_FLOOR` (`compiler/check_intrinsics.vl`, owned by
[`host-floor`](../host-floor.md)):

| row | signature | does |
|---|---|---|
| `__io_write__` | `(i32 stream, i32 addr, i32 len) => i32` | the bytes at `[addr, addr + len)` to `stream`; 0, or `-errno` |
| `__io_read__` | `(i32 stream, i32 addr, i32 cap) => i32` | up to `cap` bytes into `[addr, addr + cap)`; the count, 0 at the end, or `-errno` |
| `__io_terminal__` | `(i32 stream) => i32` | 1 when the stream is a terminal, else 0; read once per stream |

`__io_write__` keeps its name and changes its signature; `__io_read__` changes from
`(i32, i32) => u8[]`. A host reads and writes the bytes in place (wasmtime's `Memory::data`, a
`Uint8Array` over `memory.buffer` in JS), with no GC reference touched. The line splitting
`floor_io_read` does with `read_until` moves into VL ([`thin-host`](thin-host.md): the host decides
nothing).

**Bytes, not text.** The transport is bytes, and a host passes them to the OS as they are. A
multi-byte character split across two drains is therefore whole on arrival. A sink that wants
text (the JS loader's line sink, `vl test`'s capture) decodes with a streaming decoder across
drains, and is the only decoder. The JS loader takes a byte sink per stream and builds its line
option on it, so it never ends a partial line itself, and a line it decodes is whole. A string sliced off a character boundary reaches the OS as its
bytes, where today a host decodes each line lossily and writes U+FFFD; that is the one change to
output bytes in step 1, consistent with [STD3.7](../../spec/std.md#std3-7)'s reads, which keep
bytes as given.

**A trap's reason** travels in the window under a reserved stream number, the reason stream: the
guest writes it (draining the program's output first, by the stream switch) and traps; the host's
drain after the trap sends the reason to its trap report. An engine trap (out of bounds, null,
stack overflow) leaves the program's output in the window, which the same drain sends before the
host's report. One path for both, and `__trap_flush__` goes.

`__print_i32__`, `__print_i64__`, `__print_f32__`, `__print_f64__`, `__print_bool__`,
`__print_char__`, `__print_str_flush__` and `__trap_flush__` are deleted, with the emitter's print
import block (`compiler/emit_sections.vl`), `compiler/wasmEmit.vl:printStrTail` and the print
ladder, and every host's handlers, the colouring of printed values and the host number renderers
whose only callers they were.

### Writing and reading

`s.write(v)` renders `v` by the hole's rule and appends its bytes: a string's are copied from its
backing (no `encodeUtf8` copy), a number is rendered by `std:fmt`'s `toStringInto` into a scratch
and copied. A value longer than the window crosses in window-sized pieces.

`stdin` reads into the window's input half, with its cursor and fill in the header. `readLine`
scans for `\n` and reads more when it runs out; `readAll` takes what is held and reads the rest.
Answers and end-of-input rules are [STD3.7](../../spec/std.md#std3-7)'s.

Failures are applied at the drain: a failed drain to `stdout` ends the program with 141 or 1, a
failed drain to `stderr` is dropped ([STD3.6](../../spec/std.md#std3-6)). A program writing into a
closed pipe therefore runs on until its next drain.

### Rendering is not transport

A value has one text, the hole's. VL has no format strings: `printf`, `format!`, `fmt.Printf` and
Zig's `print` each parse a second small language, and interpolation is VL's one form. A later
lowering, owned by [`strings`](../strings.md) as its in-place accumulator is, may stream an
interpolation consumed only by a write into the window part by part; it changes no output and is
taken when measured (an interpolation costs about a twentieth of today's write).

### `print` is removed

`print` is deleted, not moved: a program writes to a stream. The one form for a line of output is
`stdout.writeLine(v)`, which needs `import { stdout } from "std:io"` alone, since `writeLine` is
found as a method through `Stream`'s module ([modules.md §M5.4](../../spec/modules.md#m5-4)).
There is no short form, so a value has one text and output one spelling.

A former `print` site renders through `writeLine`'s one rule, the hole's, with nothing hidden:
no ambient formatter, no overloads of `writeLine` per type, no format call. Where the hole does
not take the value as `print` did, the site says what it wants, and the rewrite keeps its bytes:

| `print(e)` where `e` is | becomes | prints |
|---|---|---|
| a string, number or `boolean` | `stdout.writeLine(e)` | the same text ([L7.3b](../../spec/lexical.md#l7-3b) is one rule for both today) |
| a union of primitives | `stdout.writeLine(e)` | the member's text, by [L7.3a](../../spec/lexical.md#l7-3a) |
| nullable | `stdout.writeLine(e ?? "null")` | `null` for a null, as `print` did |
| `null` | `stdout.writeLine("null")` | `null` |
| a `new` type | `stdout.writeLine(e as <base>)` | its base value, as `print` did |
| a union with a `new`-type member, nullable included | `if e is M { stdout.writeLine(e as <base>) } else { stdout.writeLine(e ?? "null") }`, one arm per such member | each arm as above |

The union row rests on L7.3a, but today a hole inside a generic instance refuses a union that a
direct hole renders (`"\{w}"` with `w: i32 | string` runs, `stdout.writeLine(w)` is refused), so
that instance defect is a prerequisite of step 2; the nullable row's `e ?? "null"` is such a union
too when `e` is not a string. Until it is fixed, the rewrite writes `stdout.writeLine("\{e}")` and
`stdout.writeLine("\{e ?? "null"}")` for those rows, and the PR that fixes the instance re-runs
those two rows of the migration to strip the wrappers.

What else changes for a program that wrote with `print`: a number on a terminal is not coloured,
and output into a pipe or a file is held until a drain, as in C; `stdout.flush()` sends it sooner.

### What std's comments say

`std/io.vl`'s header states the held output and the drain points in one sentence. The window's
layout, the rows and the measurements go to `docs/internals/std-notes.d/io.md`. `s.flush()` answers nothing, permanently: a later `IoResult`
would be dropped silently by every statement call. On `stdin` or a forged stream it does nothing.

### Files and processes

When a consumer needs streaming, `std:fs` gains `openFile(path, mode): Stream | IoError`, `mode`
a literal union (`"read"`, `"write"`, `"append"`), and `closeFile(s): IoResult`, and re-exports
`Stream`. A file stream uses the same window and rows. A file's failed drain can happen inside a
write to another stream, so the failure is kept on the file stream, later writes to it are
dropped, and `closeFile` answers the first failure (Go's `bufio` sticky error). This deviation
from `T | E` per call is the shared window's price, and `std:fs`'s header says so. A stream left
open is closed by the host at the end, and a failure then is reported on standard error with exit
1. That step's spec settles: a write to a stream opened `"read"`, what `"write"` does to an
existing file, a read failure on a file (an `IoError` arm, not an exit), whether such a failure
overrides `exit`'s code, and whether a closed handle traps where a forged one is dropped. Until
then `std:fs`'s whole-file and range functions are the file API.

A child's pipes as streams need both directions drained at once, which waits for concurrency.

### Room for concurrency

[concurrency-design](../../internals/concurrency-design.md) §2 rules IO uncoloured and
direct-style, with suspension the host's (JSPI, wasmtime's async host functions). Every IO call
here answers a value, with no promise, callback or readiness API. Drains and reads are the only
points a host can suspend at, so buffering also bounds the suspensions. A stream handle is the
unit a later concurrent `map` fans out over.

### Proposed to other mechanisms

Each is that page's change to make; this page records why IO needs it.

- **[`js-embed`](../js-embed.md).** (1) The crossing helpers move `string` and `u8[]` in bulk: a
  wasm loop copies a value into the window and JS reads one `Uint8Array` (one `TextDecoder`
  for a string), and the reverse with `TextEncoder.encodeInto`; kinds 6 and 7 and the ABI
  generation do not change, and `__vl_u8_get__`/`__vl_u8_set__` go. Measured gain: about 4× for a
  16-byte message to 60× for 1 MiB. (2) An extern takes and answers `string`, `u8[]` and `Buf`,
  each host reading a reference its fastest way. A `Buf` reaches JS as a `Uint8Array` over memory,
  valid until the extern returns: memory growth detaches it and `bufferRelease` frees it, so JS
  copies what it keeps. (3) `vl build --dts` writes each exported `flat` type's `size` and offsets
  ([records.md §T4.8](../../spec/records.md#t4-8)), so a structured message is a flat record read
  with a `DataView` and no decoding. A message ring (many frames per crossing over a `Buf`,
  ordered by `std:atomic` across threads) is plain VL with a JS twin, admitted with a consumer.
  V8's `wasm:text-*` builtins are 1.4× to 1.7× faster than the window for a GC-held string, but
  a module importing them cannot run on wasmtime; a JS-only build could take them later.
- **[`wasm-embed`](wasm-embed.md).** It passes text in per code point and bytes out per byte,
  rejecting a guest's memory "because std would read a guest's layout". A guest built by `vl
  build` exports its window, so for such a guest `std:wasm` can copy through it with one guest
  call per window-full, keeping the per-element rows for any other guest.
- **Raw export calls.** A JS caller that invokes `vl.instance.exports` directly, which
  [`js-embed`](../js-embed.md) already marks unchecked, skips the loader's drain on return; its
  output waits for the next drain. The loader's wrapped exports drain.
- **[`thin-host`](thin-host.md).** The seed's own staging window at `mem[0..)` (`StrIn`) is the seed
  driver's protocol, not a program's IO, and stays; a step there may later serve it from this
  window.

## How it would be built

Each step is one PR with `Spec:` and `Architecture:` lines.

1. **The window and the rows.** The emitter's global, allocation, guest-side drains and two
   intrinsics; `std:io`'s buffered `write`, `writeLine`, `readAll`, `readLine` and `s.flush()`; the
   hosts' row handlers, the drain on every return and trap, the streaming decoders; the reason
   stream. `print` keeps its rows until step 2. Target: `stdout.writeLine` within 1.5× of the prototype.
2. **`print` is removed.** A call of `print` is refused, naming
   `stdout.writeLine` and its import ([STD2.3](../../spec/std.md#std2-3)); the print rows, their
   emitter paths and their host handlers are deleted. `scripts/migrate-print.vl` rewrites every
   call of the ambient `print` by the table above (a file declaring its own `print`, as
   `compiler/opt_pipe.vl` does, is left alone), adds or merges `import { stdout } from "std:io"`,
   and picks each site's row from its argument's type with `vl type --at`; the silent sweep's
   generator emits the new form. A site whose argument type fits no row (a `new` type over `f32`
   is one to check, whose base renders at `f32` width) is listed by name for a hand rewrite. Every
   row prints what the site printed, so the corpus oracle's
   pinned outputs prove the migration byte-identical with no baseline written. Cost: one text
   pass, one `vl type` per site whose argument is not a plain string, number or `boolean`, and
   one `vl check` of each rewritten file, about 6 ms of CPU a file measured over 400 corpus files,
   so a few CPU-minutes for the tree. `std/io.vl`'s comments that name `print` are rewritten in the
   same PR. Spec: [io-spec](io-spec.md).
3. **With a consumer each:** `writeBytes(self, data: u8[] | Buf)`, `readAllBytes(self): u8[]`
   (`readAll`'s bytes) and `readInto(self, dst: Buf, dstOff: i32): i32 | IoError`, shaped as
   `std:fs`'s `readFileInto` from the start, so the file step changes no signature; `openFile`/`closeFile`; the interpolation lowering.

## Entry points

- `compiler/check_intrinsics.vl:fsIntrinsicSlot`: the floor table.
- `compiler/wasmEmit.vl:printStrTail`: a print path step 2 deletes.
- `compiler/driver.vl:emitAbiSection`: beside which the window global is exported.
- `scripts/vl-host/src/main.rs:floor_io_write`, `floor_io_read`, `instantiate_program`: the rows
  and the host's drain.
- `runtime/loader.js:printImports`: the print sinks step 2 deletes.
- `std/io.vl`.

## How it is checked

- The corpus oracle and the distilled corpus: pinned outputs unchanged, but for the mis-sliced
  string bytes (step 1) and after the migration (step 2).
- A `tests/vl` file with one case per boundary: stdout then stderr, partial lines included; a
  write then a `std:fs` append to `/dev/stdout`; a write then an extern; a passing test that
  prints and returns; `__trap__` and an engine trap after a partial line; `exit` after a write; a
  prompt then a read; a write longer than the window; a character split across a drain; two
  instances sharing a memory, each printing.
- [STD3.6](../../spec/std.md#std3-6)'s examples: `| head -1` exits 141, `/dev/full` exits 1.
- A `scripts/perf` row for 1M lines of a string and of an `i32`.

## Cost

- **Time:** about 7× on line output (the prototype); one load and branch per host import call.
- **Size:** VL renders what a host rendered; the cost is one-time, not per site (below). A host
  row rendering floats would win the float renderer back as a second producer of one-way text; not
  taken.
- **Memory:** about 128 KiB from the heap of a module that does stream IO.
- **Per site:** a former `print` site is a call of the one out-of-line `writeLine` instance for its
  value's type, so its marginal cost at `-O3` matches `print`'s for a number (about 7 bytes for an
  `i32`, 14 for an `f64`) and is a tenth of it for a string, which `print` streams inline byte by
  byte (about 5 bytes against 51). A one-site program looks dearer only because `wasm-opt` inlines
  and folds that single call; the one-time cost below is what it carries.
- **One-time:** a program writing only integers carries about 1.3 KB more than with `print`
  today: the `writeLine<i32>` body (the render, an `encodeUtf8` copy and the call), the GC string
  and `u8[]` types, and the five `__vl_u8_*` helpers a `u8[]` crossing needs. The window removes
  the copy, the `u8[]` crossing and its helpers, and renders an integer's digits straight into
  memory. Target, read by a size row beside step 1's perf row so it outlives `print`: the 11-site
  integer program of the baseline note at no more than 422 bytes at `-O3` (twice `print`'s 211
  there), and no call site larger than `print`'s. Inlining stays `wasm-opt`'s and
  `compiler/opt_scan.vl`'s structural choice, with no name-keyed mark: past one site it already
  keeps the calls out of line, and at one site inlining saves bytes. A float's renderer, about 9 KB, is the one cost the
  window cannot remove, and every program that interpolates a float already carries it.
- **Migration:** one generated import per printing file, and one rewrite per call.

## Alternatives considered

- **`print` moved into `std:io` as `stdout.writeLine(v)`.** A short form for the commonest write,
  as Rust, Kotlin, Swift and OCaml keep one; set aside for one spelling per operation.
- **Keep `print` ambient and make it fast.** Leaves two texts per value and the ambient name.
- **Overloads of `writeLine` per type, or a format call at each site.** A second dispatch beside
  the hole's rule, or a call that says what the hole already says.
- **Buffer in each host.** One crossing per write call still (about 0.3 µs a line measured), a trap
  drain in each host's own code, and the JS loader a buffer of its own.
- **A writer interface** (Rust's `Write`, Go's `io.Writer`, Zig's vtable). VL has no interfaces; a
  record of closures pays a call per write and lands in the frozen function-storage arms. Every
  destination outside the program is a host stream; one inside it is a string being built.
- **An opt-in buffered wrapper** (`BufWriter`, `bufio.Writer`): the fast path would be the one a
  user must know to ask for.
- **Evented or promise streams** (Node, Deno, WASI 0.3): ruled out by the concurrency model.
- **The window's address in the `vl-abi` section.** std cannot read a section, a program with no
  entry export and no extern has none, and one address cannot serve instances sharing a memory.
- **Strings in linear memory**, so every crossing is zero-copy: a representation change
  [`strings`](../strings.md) owns, not needed at 340 MiB/s and up.

## Open questions

None. `print`'s fate is ruled (removed), spec examples write `stdout.writeLine` with its import
and keep the `// prints` marker, and the terminal rule is ruled; [io-spec](io-spec.md) records
who ruled each.
