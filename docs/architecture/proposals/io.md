# A program's IO passes through one window the host finds empty (`io`)

[Architecture](../README.md) › [Proposals](README.md) › `io`

**Status:** partial; steps 1 (the window, its rows and the hosts' drain) and 3 (byte sinks) are built; steps 2 and 4 are planned. Children: [spec text](io-spec.md),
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
- **Output lost or reordered at a host boundary.** The host drains the window whenever it gains
  control: on entering any import, the externs included, and when a guest call returns or traps.
  So a `std:fs` write to `/dev/stdout`, an extern that logs, a spawn, a test's export returning to
  `vl test`, or an engine trap each see every earlier write already sent. This is one rule at the
  boundary, not a list of the operations that cross it.
- **A host rewriting a program's bytes.** Every program sink takes bytes; only a sink that asks
  for text decodes, per stream, so ill-formed UTF-8 reaches the OS as written and no stream ends
  another's partial line.
- **Text that differs by host.** Every write renders by the string hole's rule
  ([lexical.md §L7.3a](../../spec/lexical.md#l7-3a)), in VL; no host renders a value
  ([L7.3b](../../spec/lexical.md#l7-3b) makes the text one-way, so it has one producer).
- **An IO buffer freed by `bufferRelease`, in an unshared memory.** The window is reserved below
  `std:buffer`'s arena, where no release reaches. A shared memory is a gap (below).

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

- **Producer: the emitter.** In a module that does stream IO it exports a mutable global,
  `__vl_io_window__`, holding the window's address, and is the one producer of the window's size
  (`compiler/mem_layout.vl`, `IO_WINDOW_BYTES`). Where the memory is unshared and
  its heap limit and max hold it, the window is reserved at the heap base: the base `std:buffer`'s
  arena starts from moves past it, the memory's initial pages cover it, and the global starts at
  its address. Elsewhere (`--shared-memory`, a heap too tight) `std:io` takes it from `Buffer` when
  it starts and records it with `__io_window_set__`; `__io_window__()` is a build-time constant, so
  `-O3` drops whichever path a build does not take. A module that does no stream IO declares none.
  Reserving rather than always allocating is for size: `Buffer` alone is about 1.7 KB at `-O3`, so
  an integer-writing program built through it measured 2,369 bytes against 1,061 reserved.
- **Layout.** An 8-byte header, the output fill count then the stream its bytes belong to, the
  output, then 16 KiB of input read-ahead whose cursor `std:io` keeps itself because no host reads
  it. `std:io` and each host read the header at offsets 0 and 4 and the output at 8;
  `tests/vl/std_io_window.test.vl` drains through every host, so a host that read another layout
  fails it.
- **Readers.** `std:io`, through `__io_window__()` and `__io_window_bytes__()`; each host, through
  the instance's exported global and memory, read from the instance it is serving at each drain.
  After a trap in the start function, when there is no instance yet, the native host uses those it
  took from that start's first host call (`START_WIN`), which `std:io` makes at start by asking
  `__io_terminal__`. A `std:wasm` "program" guest (`scripts/vl-host/src/wasm_embed.rs`) is read
  through the same decoder, `main.rs:io_take`, and keeps its start's window in its own `GuestIo`.
- **Ordering inside the window.** `std:io` stores a write's bytes before it advances the fill
  count, so a trap in the middle of an append never sends bytes not yet written. A host that reads
  0 from the global skips its drain.
- **A window taken from `Buffer`** is the next `Buf` when `std:io` starts, so a `bufferMark` a
  module took at its top level before then must not be released; `std/io.vl`'s header says so.

## How it works

### The boundary rule

The host drains the window whenever it gains control, so the rule is the host's, in one place per
host:

1. **On entering an import.** The native host drains in its one floor dispatcher
   (`scripts/vl-host/src/main.rs:register_fs_imports`) before any row but `__io_write__`, and in
   each print import; the JS loader (`runtime/loader.js:load`) wraps every import it binds, the
   externs included, so a JS embedder's extern that logs follows what the program wrote.
2. **When a guest call returns.** The start function, any export the loader wraps, and each
   test `vl test` runs, whether it returns or traps.

The decisions left to VL are when to drain while the guest runs: a write naming another stream
than the window holds, a write that does not fit, `s.flush()`, the return of each write to
`stderr` (so a diagnostic is out when the call returns), each newline written to `stdout` while
standard output is a terminal, and a read of `stdin`.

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

**Bytes, not text.** The transport is bytes, to the OS: every host's program sink takes bytes
(the native host's `vl run`, `vl test` and `--batch` sinks, the engine shim's, and the JS loader's
`write` option), and `print`'s string sends the string's own bytes. Only a sink that wants text
decodes: `vl test`'s capture when it reports, and the JS loader's `print` and `stderr` line options,
which decode each stream on its own and hold its partial line until that stream's newline or the
end, so a character split across two drains arrives whole and no stream ends another's line.

**A trap's reason** keeps its own import until step 2: the host's handler drains the window first,
so the program's output precedes the reason. An engine trap (out of bounds, null, stack overflow)
leaves the program's output in the window, which the host's drain after the trap sends before its
report. When step 2 deletes the print rows, the reason moves into the window under a reserved
stream number, and `__trap_flush__` goes. The native host writes the reason's bytes as
written; the JS loader hands its `trap` option a decoded string, so a reason holding ill-formed
UTF-8 reaches that option with U+FFFD.

In step 2, `__print_i32__`, `__print_i64__`, `__print_f32__`, `__print_f64__`, `__print_bool__`,
`__print_char__`, `__print_str_flush__` and `__trap_flush__` are deleted, with the emitter's print
import block (`compiler/emit_sections.vl`), `compiler/wasmEmit.vl:printStrTail` and the print
ladder, and every host's handlers, the colouring of printed values and the host number renderers
whose only callers they were.

### Writing and reading

`s.write(v)` renders `v` by the hole's rule and appends its bytes: a string's are copied from its
backing (no `encodeUtf8` copy), an `i32` or `i64` is rendered by `std:fmt`'s `toStringI64Into` into
a fixed scratch and copied, and any other value through the hole. `std:fmt` stays the one producer
of a number's text. A value longer than the window crosses in window-sized pieces.

`stdin` reads into the window's input half, with its cursor in `std:io`. `readLine`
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

1. **The window and the rows** (built). The emitter's reserved window, its global and two
   intrinsics; `std:io`'s held `write`, `writeLine`, `readAll`, `readLine` and `s.flush()`; the
   hosts' rows and their drain on every entry, return and trap.
   `print` keeps its rows until step 2. Measured: two million lines in 196 ms on wasmtime and 195
   ms on node, against the prototype's 239 and 161, byte-identical to `print`'s output, with a
   32 KiB output half so that a one-page memory holds the window.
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
   one `vl check` of each rewritten file, about 70 CPU-minutes for the tree, almost all of it the
   check of the `std:io` each file imports.
   **Precondition (coordinator ruling, 2026-12-17):** step 2 lands only once a program importing
   `std:io` compiles at about the cost of one calling `print`. Why: every corpus and test program
   imports it after the migration, and #13332's CI ran its corpus shards 3 to 6 times longer; the
   cost is in elaborating and emitting the reached std (lazy check removes 3 to 8%), so the fix is
   the per-module cache of #13283. `std/io.vl`'s comments that name `print` are rewritten in the
   same PR. Spec: [io-spec](io-spec.md).
3. **Byte sinks** (built). The native host's sinks and the JS loader's take bytes, so ill-formed
   UTF-8 reaches the OS as written and the loader no longer ends a partial line.
4. **With a consumer each:** `writeBytes(self, data: u8[] | Buf)`, `readAllBytes(self): u8[]`
   (`readAll`'s bytes) and `readInto(self, dst: Buf, dstOff: i32): i32 | IoError`, shaped as
   `std:fs`'s `readFileInto` from the start, so the file step changes no signature; `openFile`/`closeFile`; the interpolation lowering.

## Gaps

- **Shared memory: a window taken from `Buffer` can be released.** Under `--shared-memory` the
  window is the next `Buf` when `std:io` starts, so a `bufferMark` a module imported before it took
  at its top level, released, frees the window and held output is lost silently: the contract
  `std:buffer` already states for every `Buf` after a released mark, and `std/io.vl`'s header
  names it. Taking the window in `std:buffer`'s own initializer, before any mark can exist, would
  close it by construction.
- **An unshared memory too tight for the window.** Where the heap limit or the max memory cannot
  hold 48 KiB past the heap base, no window is reserved and the `Buffer` fallback traps at start,
  naming `Buffer`, for any program that imports `std:io`. The fallback serves `--shared-memory`;
  `vl build` could refuse the layout instead, naming `std:io`'s need.
- **A partial line from an export, under the loader's line options.** The `print` and `stderr`
  options hold a stream's partial line until its newline or the start function's end, so a
  library-mode module whose exports write partial lines after start never flushes them there; an
  embedder that calls exports takes the `write` option.
- **A terminal drains at every write.** On a terminal each `write` is a host call, so many small
  writes cost one `write(2)` each; a drain at a newline only would match STD3.6 more closely.

## Entry points

- `compiler/check_intrinsics.vl:fsIntrinsicSlot`: the floor table.
- `compiler/wasmEmit.vl:printStrTail`: a print path step 2 deletes.
- `compiler/mem_layout.vl:writeMemLayoutGlobals`: the window global, its reservation and its
  export (`writeMemLayoutExports`), beside the heap pair.
- `scripts/vl-host/src/main.rs:floor_io_write`, `floor_io_read`, `instantiate_program`: the rows
  and the host's drain.
- `runtime/loader.js:printImports`: the print sinks step 2 deletes.
- `std/io.vl`.

## How it is checked

- The corpus oracle and the distilled corpus: pinned outputs unchanged by steps 1 and 3, and by
  step 2 after the migration. Their capture decodes when it reports, so the bytes step 3 sends are
  checked by byte-level witnesses through `runProgram`.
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
- **Memory:** 48 KiB from the heap of a module that does stream IO.
- **Per site:** a former `print` site is a call of the one out-of-line `writeLine` instance for its
  value's type, so its marginal cost at `-O3` matches `print`'s for a number (about 7 bytes for an
  `i32`, 14 for an `f64`) and is a tenth of it for a string, which `print` streams inline byte by
  byte (about 5 bytes against 51). A one-site program looks dearer only because `wasm-opt` inlines
  and folds that single call; the one-time cost below is what it carries.
- **One-time:** what a program carries for its first write. Measured at `-O3` with 11 sites
  (`scripts/perf/io-throughput.vl`): a string program is smaller than with `print`, and an integer
  program carries `std:fmt`'s integer renderer and the window's append, about 1.0 KB against
  `print`'s 0.2 KB, whose host renders for it. Target: no call site larger than `print`'s, a string
  program no larger than `print`'s, and an integer program no larger than `stdout.writeLine`'s
  before the window. Getting the integer program within twice `print`'s would take the renderer
  back to the host, a second producer of one-way text; not taken. Inlining stays `wasm-opt`'s and
  `compiler/opt_scan.vl`'s structural choice, with no name-keyed mark. A float's renderer, about
  9 KB, is the cost every program that interpolates a float already carries.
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
