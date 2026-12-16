# Every byte a program reads or writes crosses the host in bulk, through one window (`io`)

[Architecture](../README.md) › [Proposals](README.md) › `io`

**Status:** planned; nothing is built. Child: [spec text](io-spec.md).

**Invariant.** Every byte a program exchanges with its host, through a standard stream, a file, an
extern or an export, crosses in bulk: as a run of linear memory named by `(address, length)`, or as
one reference a host copies whole. No host row or helper carries one byte or one character, and no
host renders a value to text. A program's writes, to every stream, reach the host in the order
they were made.

## Prevents by construction

- **A per-byte crossing.** `print(s)` makes one host call per UTF-8 byte of `s` and one more for
  the line, on every host; a JS host reads a `u8[]` or `string` export result one byte per call
  (`__vl_u8_get__`) and builds one one byte per call (`__vl_u8_set__`). The floor rows below take
  `(address, length)`; there is no per-byte row left to call.
- **One `write(2)` per line.** Both `print` and `stdout.writeLine` reach the OS once per call
  today. A write appends to the window; the host is called when the window drains.
- **Two streams interleaving out of call order.** The window holds one stream's bytes at a time and
  drains when a write names another stream, so call order across every stream holds by
  construction, not by a flush each host remembers to make.
- **Output lost at a trap or an exit.** The window and its fill count are at addresses the
  module's `vl-abi` section declares, so a host drains them after a trap as after a normal end.
- **Text that differs by host.** Rendering a value is VL code (`std:fmt`, through the string hole,
  [lexical.md §L7.3a](../../spec/lexical.md#l7-3a)). The hosts' copies of the number renderers that
  `print` needs (`js_number_to_string`/`js_f32_to_string` in `scripts/vl-host`, `renderF32` in
  `runtime/loader.js`) and the terminal colouring of printed numbers go with the `__print_*__` rows.
- **An IO buffer freed by `bufferRelease`.** The window is reserved by the emitter outside
  `std:buffer`'s arena, so no mark taken before the first write can release it.

## The problem

The owner's goal (2026-12-16): IO of every form, designed for VL and very fast, with no obligation
to keep `print`. Today's IO grew one row at a time, and its costs are measured below.

### Baseline, measured

`vl run` on this checkout's host (4 cores), best of three runs, output to `/dev/null`; the
programs and the JS harness are reproduced in [Measuring](#measuring).

| program | wasmtime | node engine | `write(2)` calls |
|---|---|---|---|
| loop alone, no output | 23 ms | 49 ms | — |
| 1M × `print(s)`, `s` 38 bytes | 1,375 ms | 967 ms | 1,000,003 |
| 1M × `stdout.writeLine(s)` | 1,322 ms | 2,363 ms | 1,000,003 |
| 1M × `print(i)`, `i: i32` | 249 ms | 193 ms | ~1M |
| 1M × `stdout.writeLine(i)` | 1,314 ms | 1,278 ms | ~1M |
| the same 39 MB built in VL, one `stdout.write` | 137 ms (91 of it building) | 1,624 ms | 4 |
| **prototype**: both 1M-line loops above through a 64 KiB `Buf` drained by `appendFile`, in today's VL | **239 ms** (vs 1,624) | **161 ms** (vs 1,160) | **704** |

The prototype's output is byte-identical to the two `print` loops'. It is plain VL over
`std:buffer`, `std:fmt`'s `toStringI64Into` and `std:fs`'s `appendFile`, so it is a floor on what
the design gains, not a projection.

Where the time goes, on wasmtime:

- **About 31 ns per byte** for a string `print`: 100k prints of a 389-byte string take 1,215 ms,
  1M prints of a one-byte string 332 ms. That is about 33 MB/s, against about 850 MB/s for the one
  bulk write above.
- **About 1.3 µs per `std:io` write** whatever its length (1M one-byte `writeLine`s: 1,367 ms). The
  host roots the `u8[]` and reads its GC array through wasmtime's reference API
  (`read_u8_list`); the copy is bulk but the per-call cost is not. And each write first copies the
  string into a fresh `u8[]` (`encodeUtf8`).
- **One `write(2)` per line** on every path.

The JS boundary, measured directly (Node 22.23, a hand-written module; MiB/s moving 1 MiB):

| crossing | wasm → JS | JS → wasm |
|---|---|---|
| one call per byte (today's `print`, `__vl_u8_get__`, `__vl_u8_set__`) | 20 to 26 | 25 to 28 |
| linear memory, `(address, length)`, bytes already in memory | 1,597 | 1,639 |
| from a GC array: a wasm copy loop into memory, then `(address, length)` | 341 to 445 | 404 |
| V8's `wasm:text-decoder` / `wasm:text-encoder` builtins on a GC array | 526 to 567 | 539 to 569 |

For a 64-byte message, one message per call: 784 ns per byte-at-a-time crossing out and 3,881 ns
in, against 64 to 195 ns for memory or the builtins.

Size, for the record (`vl build -O3`, bytes): `print(1)` 62, `stdout.writeLine(1)` 937;
`print(1.5)` 69, `stdout.writeLine(1.5)` 7,868. A host renders `print`'s numbers for free; VL
renders a float with `std:fmt`'s shortest round-trip, about 7 KB that every program interpolating
a float already carries (`"n=\{1.5}"` with `print`: 7,523).

### What is wrong with `print` as an API

1. It is ambient, the one std-like function outside std ([modules.md §M5.3](../../spec/modules.md#m5-3)
   plans its retirement "once a std io module exists").
2. It has its own printable-type rule ([std.md §STD1.4](../../spec/std.md#std1-4)), beside the string
   hole's ([lexical.md §L7.3a](../../spec/lexical.md#l7-3a)): it prints `null` and nullable unions,
   which a hole refuses. Two rules for one value's text.
3. It has no destination; `stdout.writeLine` exists so that a function can take one
   ([std.md §STD3.6](../../spec/std.md#std3-6)).
4. It crosses per byte and needs seven host rows (`__print_i32__`, `_i64`, `_f32`, `_f64`, `_bool`,
   `_char`, `_str_flush`), each host implementing number rendering that must agree with `std:fmt`
   ([lexical.md §L7.3b](../../spec/lexical.md#l7-3b)).
5. Its output on a terminal carries ANSI colour on numbers (`Palette`), so a program's bytes depend
   on where they go.

## Prior art, and what VL takes

| language | shape | VL takes | VL does differently |
|---|---|---|---|
| C stdio | `FILE*` with a buffer per stream; stdout fully buffered unless interactive (ISO C 7.21.3 ¶7) | the interactive rule: line-flushed on a terminal, block-buffered otherwise | one buffer for all streams, so `stdout`/`stderr` order holds without `setvbuf` |
| Rust `std::io` | `Read`/`Write` traits; `File` unbuffered, `BufWriter` opt-in and its drop discards a flush error; `Stdout` a `LineWriter` even into a pipe (rust-lang/rust#60673, from memory); `format_args!` renders without allocating | the stream as a value; rendering without an intermediate string as a later lowering | buffered by default, so the fast path needs no type the user must know; a file's write failure is reported, never dropped at a drop |
| Go `io` + `fmt` | `io.Reader`/`io.Writer` interfaces; `os.Stdout` unbuffered (one `write` per `Println`); `bufio.Writer` opt-in with a sticky error | the sticky error: a file stream keeps its first failure and answers it at `close` | no interface: one handle type covers every host destination |
| Zig `std.Io` | 0.15 moved the buffer into the `Writer` interface itself, above the vtable (from memory); `std.debug.print` to stderr ignores errors | the buffer belongs to the transport, not an opt-in wrapper; stderr failures dropped (already [STD3.6](../../spec/std.md#std3-6)) | no vtable: the host is the only implementation, so there is nothing to dispatch |
| Swift | `print(_:separator:terminator:to:)` over `TextOutputStream`; descriptions through `CustomStringConvertible` | a short form for the commonest write | no separator or terminator parameters: an interpolation already says it |
| Python | `print(..., file=, flush=)`; `TextIOWrapper` over a buffered raw stream; line-buffered when interactive | text over bytes as layers | rendering is the hole's rule, not `__str__` on every object |
| Node / Deno | evented streams with backpressure (`write()` → `false`, `'drain'`); Deno's `write` answers a `Promise`; `process.exit()` can drop pending output | — | no colour: IO is direct-style ([concurrency-design](../../internals/concurrency-design.md) §2), and the host drains at every end |
| WASI 0.2 `wasi:io/streams` | `output-stream` resource for every sink; `blocking-write-and-flush` of at most 4,096 bytes; errors `closed` or `last-operation-failed` | a handle for every byte stream; the two floor rows map onto `blocking-write-and-flush` and `blocking-read` (a WASI host chunks at 4,096) | the guest owns the buffer, so a write is a store, not a call |

The one idea VL adds: **a single window shared by every stream**. Each language above buffers per
stream, then needs a rule for which buffer flushes before which (C flushes stdout before reading
stdin; Rust and Go leave ordering to the user). With one window that holds one stream's bytes at a
time, ordering is a consequence, and the host's drain after a trap is one read.

## The design

### The window

The emitter reserves a run of linear memory in every module that does IO: the **window**, 64 KiB
of payload after an 8-byte header holding the fill count and the stream the bytes belong to. Its
address is a layout fact the emitter decides once and writes into the `vl-abi` section
([`js-embed`](../js-embed.md)), beside the crossing kinds; every reader (std, the native host, the
engine shim, the JS loader) takes it from there. It sits outside `std:buffer`'s heap window, so
`bufferRelease` cannot reach it.

64 KiB is a Linux pipe's default capacity and the size the prototype measured; Rust's `BufWriter`
defaults to 8 KiB and Go's `bufio` to 4 KiB, both sized for one stream each.

### Two floor rows

`std:io`'s rows in `FS_FLOOR` (`compiler/check_intrinsics.vl`, owned by
[`host-floor`](../host-floor.md)) become:

| row | signature | does |
|---|---|---|
| `__io_write__` | `(i32 stream, i32 addr, i32 len) => i32` | the bytes at `[addr, addr + len)` to `stream`; 0, or `-errno` |
| `__io_read__` | `(i32 stream, i32 addr, i32 cap) => i32` | up to `cap` bytes into `[addr, addr + cap)`; the count, 0 at the end of input, or `-errno` |

A host reads and writes the bytes in place: wasmtime through `Memory::data`, a JS host through a
`Uint8Array` over `memory.buffer`. Neither touches a GC reference, so the 1.3 µs per call above
goes. The line splitting that `floor_io_read` does with `read_until` today moves into VL, and the
host decides nothing ([`thin-host`](thin-host.md)).

`__print_i32__`, `__print_i64__`, `__print_f32__`, `__print_f64__`, `__print_bool__`,
`__print_char__` and `__print_str_flush__` are deleted, with their emitter paths
(`compiler/emit_sections.vl` around the print import block, `compiler/wasmEmit.vl:printStrTail`
and the print ladder) and every host's handlers. A trap's reason is written into the window and
sent by one row, `__trap_msg__(addr, len)`, which replaces `__trap_flush__` and its per-byte
stream; it stays its own row so a host can tell a reason from output
([diagnostics.md §D6.1](../../spec/diagnostics.md#d6-1)).

### Writing

`s.write(v)` renders `v` by the hole's rule and appends its bytes to the window. A string's bytes
are copied straight from its backing (no `encodeUtf8` copy); a number renders through
`std:fmt`'s `toStringInto` into a 32-byte scratch and is copied. When the window holds another
stream's bytes, or has no room, it drains first; a value longer than the window crosses in
window-sized pieces.

The window drains, in one `__io_write__` call, when:

1. a write names another stream than the one the window holds;
2. the window has no room for the next bytes;
3. `s.flush()` is called;
4. after every write to `stderr`, so a diagnostic is out when the call returns;
5. at each newline written to `stdout` when the host reports, at instantiation, that standard
   output is a terminal;
6. before a read of `stdin`, so a prompt is visible;
7. before `runProgram` and `exit`, at the end of the program body, and when an exported function
   returns to its host (an embedded module's body ends at instantiation, so without this a `print`
   inside an export called from JS would wait for 64 KiB);
8. after a trap: the host reads the header and sends what it holds before the trap report.

Rules 1 to 7 are VL in `std:io` and the program's end; rule 8 is the host's one piece of logic,
and it reads two fields the module declares. What a host learns at instantiation (terminal or
not) is a fact, not a decision, so rule 5 is decided in VL too.

`s.flush()` answers nothing, permanently: a later `IoResult` would be discarded silently by every
statement call. On `stdin` or a forged stream it does nothing.

Failures: a failed drain to `stdout` ends the program as [STD3.6](../../spec/std.md#std3-6) says,
141 or 1; a failed drain to `stderr` is dropped. Both are the rules today, now applied at the drain.

### Reading

`stdin` reads into a second region of the window, the input half, with a cursor kept in VL.
`readLine` scans it for `\n`, reads more when it runs out, and answers the bytes before the line
ending; `readAll` takes what is buffered and reads the rest. The answers and the end-of-input rules
are [STD3.7](../../spec/std.md#std3-7)'s, unchanged. A later `readInto(s, dst: Buf, dstOff: i32): i32` reads straight
into a caller's buffer with no copy, shaped as `std:fs`'s `readFileInto` is; it is admitted with its
first consumer.

### Rendering is not transport

A value becomes text in one place: the string hole's rule ([L7.3a](../../spec/lexical.md#l7-3a)),
which renders a primitive through `std:fmt` and a declared type through its module's
`toString(self: T)`. Every write renders by that rule and nothing else; `print`'s own rule
([STD1.4](../../spec/std.md#std1-4)) is deleted. A host never renders.

VL has no format strings. `printf`, `format!`, `fmt.Printf` and Zig's `print` each parse a
second, smaller language; VL's interpolation is the one formatting form, checked as ordinary
expressions. A later lowering, owned by [`strings`](../strings.md) as its in-place accumulator is,
may stream an interpolation that is consumed only by a write into the window part by part, so
`stdout.writeLine("x=\{x} y=\{y}")` builds no string. It changes no output and is taken only when
measured: one interpolation costs about 65 ns today (1M `"\{i}"`: 88 ms against a 23 ms loop),
against about 1.3 µs for the write that consumes it.

### `print`

`print` moves into `std:io` as `print(v)`, which is `stdout.writeLine(v)`: the same rendering, the
same buffer, the same failure rule. It is no longer ambient, so a file that prints imports it, as
[M5.3](../../spec/modules.md#m5-3) already plans. The short name stays because every reference
language keeps a one-word form for the commonest write (Rust's `println!` beside `writeln!`,
OCaml's `print_string` beside `output_string stdout`, Swift's and Python's `print`), and because
about 120,000 call sites would otherwise grow to `stdout.writeLine(…)` with nothing gained. That a
free function with a fixed destination is a second spelling of a method with a parameter is the
deviation; [STD3.6](../../spec/std.md#std3-6) already names it and gives the reason.

What changes for a program that prints:

- `print(v)` of a `null` or of a nullable union is refused, as the hole refuses it; the caller
  writes `v ?? "null"` or tests it. The spec has 13 examples whose comment reads `// prints null`;
  the corpus count is taken by the migration's check run (below).
- A number printed to a terminal is no longer coloured.
- Output is block-buffered into a pipe or a file. The bytes and their order are the same; a
  program that prints and then computes for a long time shows its output at the next drain, as a C
  program does, and calls `stdout.flush()` to show it sooner.

### What std's comments say

`std/io.vl`'s header states the held output, the sending points in one sentence and that `print`
is `stdout.writeLine`; the window's size, its `vl-abi` entry and the rows go to
`docs/internals/std-notes.d/io.md`, which std does not link. `print` keeps `v`, not `self`, as its
parameter, so `x.print()` is unspellable; its open first parameter means no other std module can
export a `print` ([STD3.1](../../spec/std.md#std3-1)).

### Files and processes

A file is a byte stream like the others, and when a consumer needs streaming (a census writing
more than it can hold, a reader of a file larger than memory), `std:fs` gains
`openFile(path, mode): Stream | IoError` with `mode` a literal union (`"read"`, `"write"`,
`"append"`) and `closeFile(s): IoResult`, and re-exports `Stream` from `std:io`. A file stream uses the same window and rows; its handle
comes from the host's counter and is never reused, so a write after `close` traps naming the
handle, as a dropped [`wasm-embed`](wasm-embed.md) handle does. A file write's failure is known
only at a drain, so it is kept on the stream (Go's `bufio` sticky error): later writes are
dropped, and `close` answers the first failure. A stream the program never closes is drained and
closed by the host at the end, and a failure then is reported on standard error with exit 1, so no
failure is silent. The sticky error is a deviation from `T | E` per call, chosen because the
window is shared: a file's failed drain can happen inside `stdout.writeLine` or `stderr.write`, a
call that is not about the file, so the stream is the only place the failure can be kept. `std:fs`'s
header and `closeFile`'s comment say so when it lands. A closed handle is a bug and traps; a
forged one is dropped as [STD3.6](../../spec/std.md#std3-6) says. That difference is the step-5
spec's to settle, with the other cases this page leaves open: a write to a stream opened
`"read"`, what `"write"` does to an existing file, a read failure on a file stream (an `IoError`
arm, not an exit), and whether a failure found at the end overrides the code passed to `exit`. Until that consumer arrives, `std:fs`'s whole-file and range functions are the
file API, and they take a `Buf`, which crosses in place already.

`runProgram`'s capture is unchanged, and the window drains before a spawn so a child's output
follows this program's. A child's pipes as streams need two directions drained at once, which
waits for the concurrency surface below.

### JS ↔ wasm messaging

The owner's case: many messages, each a string or bytes, between a page or worker and a module.
Four steps, each measured above.

1. **Strings and bytes cross in bulk.** The loader's `toU8`/`fromU8` and string helpers
   (`runtime/loader.js`) stop calling `__vl_u8_get__`/`__vl_u8_set__` per byte. A string or
   `u8[]` result is copied by a wasm loop into the window and read as one `Uint8Array` (and one
   `TextDecoder.decode` for a string); an argument is written into the window (`TextEncoder.encodeInto`
   for a string) and copied into a new GC array by one call. A value longer than the window goes
   in window-sized pieces. The emitter adds the window helpers to `hostHelpersPlan`
   (`compiler/emit_abi_kind.vl`); the kinds 6 and 7 and the ABI generation do not change. About
   4× for a 16-byte message to 60× for 1 MiB, by the tables above.
2. **An extern takes and answers a `string`, a `u8[]` or a `Buf`.** Today an extern carries only
   kinds 1 to 5 (`docs/guide/extern.md`), so a host message is a hand-passed `Buf`'s base and
   length. The extern stub passes the reference, and each host reads it its fastest way: the
   loader through the window helpers, wasmtime through the GC API it already uses for the floor. A
   `Buf` crosses as a `Uint8Array` over the module's memory, with no copy: the zero-copy path.
3. **A structured message is a `flat` record in a `Buf`.** A flat type
   ([records.md §T4.8](../../spec/records.md#t4-8)) is already VL's declared byte layout for data
   shared with a host. `vl build --dts` writes each exported flat type's `size` and field offsets
   as constants, so JS reads a message with a `DataView` over the `Buf` it was handed and no
   decoding step. A tree with strings and lists inside crosses as a string (JSON through `std:json`
   today) until the shape functions give a derived binary codec ([`shape-walk`](shape-walk.md)).
4. **A message ring**, deferred: many messages per crossing as length-prefixed frames in a `Buf`,
   each side owning one index, ordered by `std:atomic` when the two sides are threads sharing
   memory. It is plain VL over `std:buffer` and `std:atomic` with a small JS twin in `runtime/`,
   and is admitted with its first consumer.

Rejected for now: V8's `wasm:text-decoder`/`wasm:text-encoder` builtins. They beat the window by
1.4× to 1.7× for a GC-held string, but a module that imports them cannot run on wasmtime, so they
would split one module into two ABIs. A JS-only build could take them later with no change to the
surface.

### Wasm in wasm

[`wasm-embed`](wasm-embed.md) passes text into a guest one code point per call and reads bytes out
one per call (`pushWasmCodePoints`, `readWasmBytes`), and rejects passing them through the guest's
memory "because std would read a guest's layout". A guest built by `vl build` declares its window
in its own `vl-abi` section, so for such a guest a bulk path reads no guessed layout: `std:wasm`
copies through the guest's declared window with one guest call per window-full. This page proposes
that as a follow-up to `wasm-embed` step 1, with the per-element rows kept for a guest that is not a
VL module; it is that page's change to make.

### Room for concurrency

[concurrency-design](../../internals/concurrency-design.md) §2 (owner, 2026-08-22) rules IO
uncoloured and direct-style, with suspension the host's business: JSPI in a browser, async host
functions on wasmtime. This design keeps every IO call an ordinary call that answers a value, with
no promise, callback or readiness API. A drain and a read are the only points where a host can
suspend, so buffering also bounds the number of suspensions. A stream handle is the unit that a
later concurrent `map` fans out over; streaming a child's pipes waits for that.

## How it would be built

Each step is one PR, with `Spec:` and `Architecture:` lines, and lands green on the corpus oracle:
no step changes a program's output bytes except where named.

1. **The window and the two rows.** Emitter: the window and its `vl-abi` entry. `std:io`: buffered
   `write`, `writeLine`, `readAll`, `readLine` and the new `flush`, over the new rows. Hosts:
   `floor_io_write`/`floor_io_read` read memory; the drain after a trap and at the end. `print`
   is untouched. Target: `stdout.writeLine` within 1.5× of the prototype (239 ms for 2M lines).
2. **`print` is `std:io`'s.** `print` becomes the `std:io` export; an unimported `print` is
   refused with a message naming the import ([STD2.3](../../spec/std.md#std2-3)'s migration note).
   The seven `__print_*__` rows, their emitter paths and their host handlers are deleted, and the
   trap reason moves to `__trap_msg__`. `scripts/migrate-print.vl` adds or merges
   `import { print } from "std:io"` in every file whose `print` resolves to the ambient one (a file
   that declares its own, as `compiler/opt_pipe.vl` does, is left alone; about 31,000 files: 10,982 under
   `tests/cases`, 19,935 under `scripts/silent-sweep` and `scripts/capability-probes`, 145 others,
   and the spec's examples), then runs `vl check` and rewrites each refused nullable print to
   `print(v ?? "null")`; a generator that writes cells (the silent sweep's) emits the import. The
   corpus oracle proves the bytes unchanged. Spec: [io-spec](io-spec.md).
3. **Bulk JS crossings.** The window helpers and the loader's `toU8`/`fromU8`; no language change.
4. **Externs carry `string`, `u8[]` and `Buf`; `--dts` writes flat layouts.** A spec rule for the
   extern crossing, which today lives only in `docs/guide/extern.md`.
5. **With a consumer each:** `writeBytes`, `readAllBytes` and `readInto` in `std:io`;
   `openFile`/`close` in `std:fs`; the message ring; the interpolation lowering; the `std:wasm`
   bulk path.

Deleted along the way: the print import block and ladder in the emitter, STD1.4's printable rule
in the checker, seven rows and their handlers in three hosts, the print palette, the hosts' number
renderers where print was their only caller, and `read_until` line logic in the host.

## Entry points

- `compiler/check_intrinsics.vl:fsIntrinsicSlot`: the floor table the two rows change in.
- `compiler/emit_sections.vl` (the print import block) and `compiler/wasmEmit.vl:printStrTail`:
  the print paths step 2 deletes.
- `compiler/emit_abi_kind.vl:hostHelpersPlan` and `compiler/driver.vl:emitAbiSection`: the window
  entry and the window helpers.
- `scripts/vl-host/src/main.rs:floor_io_write`, `floor_io_read`, `instantiate_program`: the native
  rows, the drain after a trap.
- `runtime/loader.js:printImports`, `ioWrite`, `ioRead` and the `cx` crossing helpers.
- `std/io.vl`.

## How it is checked

- The corpus oracle and the distilled corpus: every program's pinned output is unchanged by steps 1
  and 3, and by step 2 after the mechanical migration.
- A `tests/vl` file per drain rule: stdout then stderr in call order, partial lines included; a
  trap after a partial line (the line is out before the reason); `exit` after a write; a read after
  a prompt; a write longer than the window.
- [STD3.6](../../spec/std.md#std3-6)'s examples: `| head -1` exits 141, `/dev/full` exits 1.
- A `scripts/perf` row for each table above, so a regression in the crossing is measured, not
  noticed: 1M lines of a string and of an `i32`, and the 1 MiB JS crossing in each direction.
- The size ratchet reads the cost of moving rendering into VL for small programs.

## Cost

- **Time:** per the tables, 6.8× (wasmtime) and 7.2× (node) on line output in the prototype
  alone, and 4× (16 bytes) to 60× (1 MiB) per JS message.
- **Size:** a program that prints an integer and nothing else grows from 62 to about 900 bytes at
  `-O3`, and one that prints a float from 69 to about 7.9 KB, because the renderer is VL instead of
  the host's. A program that interpolates already carries it. A host row that renders a float would
  win the bytes back at the price of a second producer of one text, which
  [L7.3b](../../spec/lexical.md#l7-3b) makes one-way; not taken.
- **Memory:** one 64 KiB page in a module that does IO and had no memory.
- **Migration:** one generated import line in about 31,000 files, and a rewrite of each nullable
  print.

## Alternatives considered

- **Remove `print` and keep only `stdout.writeLine`.** No second spelling, at the cost of about
  120,000 longer call sites and an import of two names in every example. Rejected for the reasons
  under [`print`](#print); the coordinator may rule otherwise (open question 1).
- **Keep `print` ambient and only make it fast.** Leaves the second type rule, the ambient name
  M5.3 plans to retire, and a function with no destination.
- **Buffer in each host instead of the guest.** One crossing per write call, with no window: simpler
  to emit, but each call still costs a crossing (about 0.3 µs per line measured with `print("x")`,
  where an append is a few stores), the trap drain becomes each host's own code, and the JS loader
  would need its own buffer.
- **A writer interface** (Rust's `Write`, Go's `io.Writer`, Zig's vtable). VL has no interfaces,
  and a record of closures would pay a closure call per write and land in the frozen function-storage
  arms. Every destination outside the program is a host stream, and a destination inside it is a
  string being built.
- **An opt-in buffered wrapper** (Rust's `BufWriter`, Go's `bufio.Writer`). The fast path would be
  the one a user must know to ask for; buffering is the default here.
- **Format strings.** A second language for one job; interpolation is VL's.
- **Evented or promise streams** (Node, Deno, WASI 0.3's `stream<u8>`). Ruled out by the
  concurrency model.
- **Strings in linear memory**, so every crossing is zero-copy. A representation change that
  [`strings`](../strings.md) owns and this design does not need: the window copy is 341 to 445 MiB/s.

## Open questions

1. **`print`'s fate.** Recommended: moved into `std:io`, redefined as `stdout.writeLine(v)`, imported.
   The alternative is removal (above).
2. **The terminal rule.** Recommended: line-flushed when the host says standard output is a
   terminal, as C and Python do. Without it an interactive program needs `flush` after every
   prompt that does not read stdin.
3. **Spec examples.** Recommended: each example that prints carries `import { print } from
   "std:io"`, so every example is a program a reader can run; the alternative is a stated
   convention that examples have `print` in scope, which is a prelude for one chapter.
4. **Shared memory.** Under `vl build --shared-memory` several instances share one memory, and one
   window at a fixed address would be shared too. Each instance needs its own window, taken from
   its own part of the heap at start; this needs `std:buffer`'s shared-memory owner to rule.

## Measuring

The programs, run with `vl run <file>.wasm > /dev/null` and `--engine=node`:

```vl
const line = "the quick brown fox jumps over the dog"
let i = 0
while i < 1000000 { print(line); i = i + 1 }
```

The `stdout.writeLine` variants import `stdout` and `writeLine` from `std:io` and call
`stdout.writeLine(line)` or `stdout.writeLine(i)`. The prototype keeps a 64 KiB `Buf`, copies a
string's bytes in with `store8`, renders an `i32` with `toStringI64Into` into a 24-byte `u8[]`,
and drains with `appendFile("/dev/stdout", window(buf, 0, fill))`. `write(2)` counts are
`strace -f -c -e trace=write`. The JS table is a hand-written GC module (`wasm-as`) driven from
Node 22.23 with `{ builtins: ["js-string", "text-decoder", "text-encoder"] }`, 20 rounds of 1 MiB
per row, and 200,000 rounds for the per-message figures.
