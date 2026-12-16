# What VL takes from other languages' IO (`io`)

[Architecture](../README.md) › [Proposals](README.md) › [`io`](io.md) › prior art

Each language's IO shape, what VL takes from it and what it does differently. Claims marked
"from memory" were not re-read from the source for this page.

| language | shape | VL takes | VL does differently |
|---|---|---|---|
| C stdio | `FILE*` with a buffer per stream; stdout fully buffered unless interactive (ISO C 7.21.3 ¶7) | the interactive rule: line-flushed on a terminal, block-buffered otherwise | one buffer for all streams, so `stdout`/`stderr` order holds without `setvbuf` |
| Rust `std::io` | `Read`/`Write` traits; `File` unbuffered, `BufWriter` opt-in and its drop discards a flush error; `Stdout` a `LineWriter` even into a pipe (`library/std/src/io/stdio.rs`, whose FIXME says it should depend on whether stdout is a terminal); `format_args!` renders without allocating | the stream as a value; rendering without an intermediate string as a later lowering | buffered by default, so the fast path needs no type the user must know; a file's write failure is reported, never dropped at a drop |
| Go `io` + `fmt` | `io.Reader`/`io.Writer` interfaces; `os.Stdout` unbuffered (one `write` per `Println`); `bufio.Writer` opt-in with a sticky error | the sticky error: a file stream keeps its first failure and answers it at `close` | no interface: one handle type covers every host destination |
| Zig `std.Io` | 0.15 moved the buffer into the `Writer` interface itself, above the vtable (from memory); `std.debug.print` to stderr ignores errors | the buffer belongs to the transport, not an opt-in wrapper; stderr failures dropped (already [STD3.6](../../spec/std.md#std3-6)) | no vtable: the host is the only implementation, so there is nothing to dispatch |
| Swift | `print(_:separator:terminator:to:)` over `TextOutputStream`; descriptions through `CustomStringConvertible` | a stream a write can name (`to:`) | no free `print` at all, and no separator or terminator parameters: a write names its stream, and an interpolation says the rest |
| Python | `print(..., file=, flush=)`; `TextIOWrapper` over a buffered raw stream; line-buffered when interactive | text over bytes as layers | rendering is the hole's rule, not `__str__` on every object |
| Node / Deno | evented streams with backpressure (`write()` → `false`, `'drain'`); Deno's `write` answers a `Promise`; `process.exit()` can drop pending output | — | no colour: IO is direct-style ([concurrency-design](../../internals/concurrency-design.md) §2), and the host drains at every end |
| WASI 0.2 `wasi:io/streams` | `output-stream` resource for every sink; `blocking-write-and-flush` of at most 4,096 bytes; errors `closed` or `last-operation-failed` | a handle for every byte stream; the two floor rows map onto `blocking-write-and-flush` and `blocking-read` (a WASI host chunks at 4,096) | the guest owns the buffer, so a write is a store, not a call |

The one idea VL adds: **a single window shared by every stream**. Each language above buffers per
stream, then needs a rule for which buffer flushes before which (Rust and Go leave it to the user). With one window that holds one stream's bytes at a
time, and is empty whenever the host has control, ordering is a consequence, and the host's
drain after a trap is one read.

