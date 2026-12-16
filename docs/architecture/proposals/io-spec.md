# The spec text `io` changes (`io`)

[Architecture](../README.md) › [Proposals](README.md) › [`io`](io.md) › spec text

**Status:** planned

The text below stays here until [`io`](io.md)'s step 2 adds it to the chapters. That PR also
deletes it from this page, turns the links into the chapters' own anchors, rewrites every spec
example that prints, and the graded fences in `docs/spec/README.md`, `docs/guide/` and the root
`README.md`, to `stdout.writeLine` with `import { stdout } from "std:io"` (each keeps its
`// prints` marker), and carries the spec-reviewer pass for this text. Step 1 already put the
sending points, `flush`, the exit-code ranking and their D5.2 and D6.1 clauses in the chapters,
with `print` still in them; the STD3.6 below is the whole rule once `print` is removed.

The rulings this text records, so the step-2 PR states what replaces each:

- `print` is removed: the owner's ruling ("Just kill print"). M5.3's owner-set bullet, "`print` …
  is retired once a std io module exists", is in force and means removed. STD1.3 (owner) loses
  its mention of `print`; STD1.4 (coordinator) is deleted.
- The terminal rule, a line at a time while standard output is a terminal and block-buffered
  otherwise, is the coordinator's ruling: it keeps an interactive program's output visible
  without a `flush` after every prompt.
- STD3.6 and its exit codes are the coordinator's; the sending points and their codes below
  extend them.

## `docs/spec/std.md`

**STD1.3.** Its first sentence names the ambient set without `print`: "The names that need no
import (the ambient set, [modules.md §M5.3](../../spec/modules.md#m5-3)) are not std, …".

**STD1.4** is deleted. What a write takes is the string hole's rule, stated once in
[lexical.md §L7.3a](../../spec/lexical.md#l7-3a) and applied by STD3.6.

**STD3.6** reads:

> **STD3.6** `std:io` names the program's standard output and error as values of `Stream`, a
> `new i32` ([functions.md §T10.2](../../spec/functions.md#t10-2)): `stdout`, the program's output,
> and `stderr`, for what is not the program's output (a diagnostic, a refusal or progress).
> `s.write(v)` writes `v`'s text and nothing after it; `s.writeLine(v)` writes the text and a
> newline. They are the only way a program writes to its output; there is no `print`. The text is
> what the hole in `"\{v}"` renders ([lexical.md §L7.3a](../../spec/lexical.md#l7-3a)), so `v` is
> any value a hole takes and nothing else: a value of a declared type, a `new` type included,
> renders through its module's `toString(self: T)` and is refused without one, and a value whose
> type admits `null` is refused.
>
> Writes reach the program's host in the order they were made, across both streams, partial lines
> included, so on one terminal the streams interleave in call order. The program may hold a
> write's bytes, and sends them before it next hands control to its host for anything else: a
> call into `std:fs`, `std:process`, `std:env`, an extern or any other host import, a read of
> `stdin`, `exit`, the return of a call the host made into the program, the end of the program,
> and a trap, before the trap's reason ([diagnostics.md §D6.1](../../spec/diagnostics.md#d6-1)).
> It also sends them at `s.flush()`, at a write to the other stream, at the return of each write
> to `stderr`, and, while standard output is a terminal, at the end of each line written to it.
> `s.flush()` answers nothing, and does nothing on `stdin` or a forged stream. The bytes are sent
> as written: a string sliced off a character boundary reaches the host as its bytes.
>
> A write to `stderr` that cannot be made is dropped: it never traps and answers nothing; so is a
> write to `stdin` or to a forged stream. When standard output cannot be written, the program
> ends: quietly with exit 141 when its reader has gone (a closed pipe), and otherwise (a full
> device) with the reason on standard error and exit 1
> ([diagnostics.md §D5.1](../../spec/diagnostics.md#d5-1)). The failure is met when the bytes are
> sent, so a program writing into a closed pipe may run on until its next send. When the send at
> `exit` fails, the failure's code, 141 or 1, replaces the code passed to `exit`; when the send
> before a trap's reason fails, it is dropped, and the trap is reported as
> [D6.1](../../spec/diagnostics.md#d6-1) says.
> **[planned]** A `Stream` is made only by `std:io`; `7 as Stream` outside it is refused.
>
> ```vl
> import { stderr, stdout } from "std:io"
>
> type Meters = new f64
> function toString(self: Meters): string { return "\{self as f64} m" }
> const m: Meters = 2.5
> stdout.write("length: ")
> stdout.writeLine(m) // prints length: 2.5 m
> stderr.writeLine("used the default unit") // to standard error, not the output
> ```
>
> ```vl
> import { stdout } from "std:io"
>
> type Feet = new f64
> const f: Feet = 3.0
> stdout.writeLine(f) // refused: an interpolation hole is `string`, … — this one is Feet
> ```
>
> ```vl
> import { stdout } from "std:io"
>
> type Feet = new f64
> const f: Feet = 3.0
> stdout.writeLine(f as f64) // prints 3
> ```
>
> ```vl
> import { stdout } from "std:io"
>
> const k = 1
> const v: string | null = if k > 0 { "four" } else { null }
> stdout.writeLine(v) // refused: an interpolation hole is `string`, … — this one is string | null
> ```
>
> ```vl
> import { stdout } from "std:io"
>
> const k = 1
> const v: string | null = if k > 0 { "four" } else { null }
> stdout.writeLine(v ?? "null") // prints four
> ```
>
> ```vl
> print(1) // refused: undeclared identifier 'print' — `print` is removed; write `stdout.writeLine(…)` with `import { stdout } from "std:io"`
> ```
>
> ```vl
> import { stdout } from "std:io"
>
> stdout.writeLine("starting")
> stdout.flush() // `starting` is out now, even into a pipe
> ```
>
> ```vl
> import { stdout } from "std:io"
>
> let i = 0
> while i < 1000000 {
>   stdout.writeLine(i)
>   i = i + 1
> }
> ```
>
> `vl run` on this program, piped to `head -1`, prints `0` and exits 141; with its output sent to
> `/dev/full` it writes `vl: cannot write the program's standard output: …` to standard error and
> exits 1.
>
> > Why: A script whose output is consumed needs a second stream, and a stream as a value lets a
> > function take its destination, as Rust's `Write` and Go's `io.Writer` do. A program writes to
> > a stream and nowhere else, so output has one spelling and a value one text, the hole's: a
> > `new` type writes through its `toString`, and `null` is refused, as Rust's `{}` refuses an
> > `Option`, where Kotlin and Swift print `null`. `print` is removed rather than kept as the
> > short form Rust (`println!`), Kotlin, Swift and OCaml keep: a short form is a second name for
> > one write, with a fixed destination a function cannot take.
> > Output is held by default because one host call per line is the cost of opt-in buffering,
> > Rust's `BufWriter` and Go's `bufio.Writer`: measured, a held write is about seven times faster
> > per line. Unlike Rust's `Stdout`, a `LineWriter` even into a pipe, VL holds a pipe's output
> > until a send, as Python's block-buffered `stdout` does, and sends a terminal's at each line, as
> > Python does. Sending before every other hand-off to the host keeps everything the host does in
> > the program's order, an extern's own logging and a file write to `/dev/stdout` included; one
> > held run for both streams keeps the interleaving an unbuffered pair would give. A write to
> > `stderr` never traps or answers an error, because a failed report must not become a failure of
> > its own (Zig's `std.debug.print`, not Rust's panicking `eprintln!`). A producer whose reader
> > has gone stops, as Go's SIGPIPE exit gives, with 141, the code a shell reports for that signal,
> > on every engine; that code outranks `exit`'s because the program would have stopped at the
> > write had the bytes not been held, and a trap's report outranks it because a bug must not be
> > hidden. The sending points, the order, the codes and the stop are one-way: a program that calls
> > `exit` after a write, or relies on `| head` ending it, depends on them. So is the removal: a
> > program that calls `print` is refused.
>
> > Status: not built ([`io`](io.md)). Today `print` is ambient, prints `null`, a nullable union and
> > a `new` type's base value, crosses one byte per host call, and each write reaches the OS at
> > once. A forged `Stream` is admitted today, and a write to it is dropped (the row the chapter
> > cites today). The plain JS loader's sinks take lines, so it ends a partial line when `stderr`
> > is written or the program ends (the row the chapter cites today). A hole inside a generic
> > instance refuses a union that a direct hole renders, so `stdout.writeLine(w)` with
> > `w: i32 | string` is refused today against L7.3a.

**STD3.7** adds one sentence after "both read from one position, …": "A read of `stdin` first
sends what the program holds of its writes ([STD3.6](../../spec/std.md#std3-6)), so a prompt is
visible before the program waits."

**STD3** table row for `std:io`: `Stream` *(type)*; `stdin`, `stdout`, `stderr`, `write`,
`writeLine`, `flush`, `readAll`, `readLine`.

## `docs/spec/diagnostics.md`

**D5.2** gains: "When sending its held output fails, the program exits with the failure's code
instead ([std.md §STD3.6](../../spec/std.md#std3-6))."

**D6.1**'s "through an import of its own, apart from `print`'s" reads "apart from the program's
output", and it gains: "Output held before the trap is sent first; a failure to send it does not
change this report ([std.md §STD3.6](../../spec/std.md#std3-6))."

## `docs/spec/functions.md`

The two examples refused with `print expects a value` write `stdout.writeLine(k(3))` and read
`refused: an interpolation hole is \`string\`, … — this one is void | i32`, the hole's message
as the current seed gives it.

## `docs/spec/modules.md`

**M5.3.** The ambient functions are `fromCodePoint`, `fromCodePoints`, `Map` and `Set`. The
**[planned]** bullet "`print` stays as the bootstrap output, and is retired once a std io module
exists" is deleted: it is in force, and `print` is removed (the owner's ruling), with the refusal
[STD3.6](../../spec/std.md#std3-6) shows.

## `docs/spec/lexical.md`

**L7.3b** reads "A float renders, in a hole and so in every write
([std.md §STD3.6](../../spec/std.md#std3-6)), as …": there is no `print` to name.
