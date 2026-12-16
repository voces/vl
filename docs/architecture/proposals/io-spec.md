# The spec text `io` changes (`io`)

[Architecture](../README.md) › [Proposals](README.md) › [`io`](io.md) › spec text

**Status:** planned

The text below stays here until [`io`](io.md)'s step 2 adds it to the chapters. That PR also
deletes it from this page, turns the links into the chapters' own anchors, adds the import of
`print` to every spec example that prints (open question 3 on the design page), and carries the
spec-reviewer pass for this text. Step 1 changes no rule but the sending points, which it brings
here first.

The rules changed and who set them, so the step-2 PR states what replaces each: M5.3's retirement
bullet and STD1.3 are the owner's; STD3.2 came in an owner and coordinator batch with no
attribution of its own; STD1.4, STD3.6 and STD3.6's exit codes are the coordinator's.
M5.3 says `print` "is retired once a std io module exists"; this text reads that as the name
leaving the ambient set for std, as `toString` left it for `std:fmt`
([STD2.3](../../spec/std.md#std2-3)), and the coordinator confirms that reading or asks the owner. The terminal rule, a line at a time
while standard output is a terminal and block-buffered otherwise, is the coordinator's ruling: it
keeps an interactive program's output visible without a `flush` after every prompt.

## `docs/spec/std.md`

**STD1.3.** Its first sentence names the ambient set without `print`: "The names that need no
import (the ambient set, [modules.md §M5.3](../../spec/modules.md#m5-3)) are not std, …".

**STD1.4** is deleted. Which values `print` takes is the string hole's rule, stated once in
[lexical.md §L7.3a](../../spec/lexical.md#l7-3a) and applied by STD3.6.

**STD3.2** gains, after "A same-name re-export stays.": "A second spelling that a rule chooses and
states is kept, as `print` beside `stdout.writeLine` ([STD3.6](../../spec/std.md#std3-6))."

**STD3.6** reads:

> **STD3.6** `std:io` names the program's standard output and error as values of `Stream`, a
> `new i32` ([functions.md §T10.2](../../spec/functions.md#t10-2)): `stdout`, the program's output,
> and `stderr`, for what is not the program's output (a diagnostic, a refusal or progress).
> `s.write(v)` writes `v`'s text and nothing after it; `s.writeLine(v)` writes the text and a
> newline; `print(v)` is `stdout.writeLine(v)`, a second spelling chosen as the short form
> ([STD3.2](../../spec/std.md#std3-2)). The
> text is what the hole in `"\{v}"` renders ([lexical.md §L7.3a](../../spec/lexical.md#l7-3a)), so
> `v` is any value a hole takes and nothing else: a value of a declared type, a `new` type
> included, renders through its module's `toString(self: T)` and is refused without one, and a
> value whose type admits `null` is refused.
>
> Writes reach the program's host in the order they were made, across both streams, partial lines
> included, so on one terminal the streams interleave in call order. The program may hold a
> write's bytes, and sends them before it next hands control to its host for anything else: a
> call into `std:fs`, `std:process`, `std:env`, an extern or any other host import, a read of
> `stdin`, `exit`, the return of a call the host made into the program, the end of the program,
> and a trap, before the trap's reason ([diagnostics.md §D6.1](../../spec/diagnostics.md#d6-1)).
> It also sends them at `s.flush()`, at a write to the other stream, at the return of each write
> to `stderr`, and, while standard output is a terminal, at the end of each line written to it.
> `s.flush()` answers nothing, and does nothing on `stdin` or a forged stream. The bytes are sent as written: a string
> sliced off a character boundary reaches the host as its bytes.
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
> import { print, stderr, stdout, write, writeLine } from "std:io"
>
> type Meters = new f64
> function toString(self: Meters): string { return "\{self as f64} m" }
> const m: Meters = 2.5
> stdout.write("length: ")
> stdout.writeLine(m) // prints length: 2.5 m
> print(m) // prints 2.5 m
> stderr.writeLine("used the default unit") // to standard error, not the output
> ```
>
> ```vl
> import { print } from "std:io"
>
> type Feet = new f64
> const f: Feet = 3.0
> print(f) // refused: an interpolation hole is `string`, … — this one is Feet
> ```
>
> ```vl
> import { print } from "std:io"
>
> type Feet = new f64
> const f: Feet = 3.0
> print(f as f64) // prints 3
> ```
>
> ```vl
> import { print } from "std:io"
>
> const k = 1
> const v: i32 | null = if k > 0 { 4 } else { null }
> print(v) // refused: an interpolation hole is `string`, … — this one is i32 | null
> ```
>
> ```vl
> import { print } from "std:io"
>
> const k = 1
> const v: i32 | null = if k > 0 { 4 } else { null }
> print(v ?? "null") // prints 4
> ```
>
> ```vl
> print(1) // refused: undeclared identifier 'print' — `print` is exported by "std:io"; add `import { print } from "std:io"`
> ```
>
> ```vl
> import { print, stdout } from "std:io"
>
> print("starting")
> stdout.flush() // `starting` is out now, even into a pipe
> ```
>
> ```vl
> import { print } from "std:io"
>
> let i = 0
> while i < 1000000 {
>   print(i)
>   i = i + 1
> }
> ```
>
> `vl run` on this program, piped to `head -1`, prints `0` and exits 141; with its output sent to
> `/dev/full` it writes `vl: cannot write the program's standard output: …` to standard error and
> exits 1.
>
> > Why: A script whose output is consumed needs a second stream, and a stream as a value lets a
> > function take its destination, as Rust's `Write` and Go's `io.Writer` do. `print` is the short
> > form that Rust (`println!` beside `writeln!`), Kotlin (`println`), Swift (`print`) and OCaml
> > (`print_endline` beside `output_string stdout`) keep for the commonest write, defined by
> > `writeLine` so that a value has one text, the hole's: a `new` type prints through its
> > `toString`, and `null` is refused, as Rust's `{}` refuses an `Option`, where Kotlin and Swift
> > print `null`. Output is held by default because one host call per line is the cost of opt-in
> > buffering, Rust's `BufWriter` and Go's `bufio.Writer`: measured, a held write is about seven
> > times faster per line. Unlike Rust's `Stdout`, a `LineWriter` even into a pipe, VL holds a
> > pipe's output until a send, as Python's block-buffered `stdout` does, and sends a terminal's at
> > each line, as Python does. Sending before every other hand-off to the host keeps everything
> > the host does in the program's order, an extern's own logging and a file write to
> > `/dev/stdout` included; one held run for both streams keeps the interleaving an unbuffered pair
> > would give. A write to `stderr` never traps or answers an error, because a failed report must
> > not become a failure of its own (Zig's `std.debug.print`, not Rust's panicking `eprintln!`).
> > A producer whose reader has gone stops, as Go's SIGPIPE exit gives, with 141, the code a shell
> > reports for that signal, on every engine; that code outranks `exit`'s because the program
> > would have stopped at the write had the bytes not been held, and a trap's report outranks it
> > because a bug must not be hidden. The sending points, the order, the codes and the stop are
> > one-way: a program that calls `exit` after a write, or relies on `| head` ending it, depends
> > on them. So are the two changes to `print` for a program that compiles today: a `new` type
> > with a `toString` prints through it, not as its base, and one without is refused.
>
> > Status: not built ([`io`](io.md)). Today `print` is ambient, prints `null`, a nullable union and
> > a `new` type's base value, crosses one byte per host call, and each write reaches the OS at
> > once. A forged `Stream` is admitted today, and a write to it is dropped (the row the chapter cites today). The plain JS
> > loader's sinks take lines, so it ends a partial line when `stderr` is written or the program
> > ends (the row the chapter cites today).

**STD3.7** adds one sentence after "both read from one position, …": "A read of `stdin` first
sends what the program holds of its writes ([STD3.6](../../spec/std.md#std3-6)), so a prompt is
visible before the program waits."

**STD3** table row for `std:io`: `Stream` *(type)*; `stdin`, `stdout`, `stderr`, `write`,
`writeLine`, `print`, `flush`, `readAll`, `readLine`.

## `docs/spec/diagnostics.md`

**D5.2** gains: "When sending its held output fails, the program exits with the failure's code
instead ([std.md §STD3.6](../../spec/std.md#std3-6))."

**D6.1**'s "through an import of its own, apart from `print`'s" reads "apart from the program's
output", and it gains: "Output held before the trap is sent first; a failure to send it does not
change this report ([std.md §STD3.6](../../spec/std.md#std3-6))."

## `docs/spec/functions.md`

The two examples refused with `print expects a value` read `refused: an interpolation hole is
\`string\`, … — this one is void`, the hole's message.

## `docs/spec/modules.md`

**M5.3.** The ambient functions are `fromCodePoint`, `fromCodePoints`, `Map` and `Set`; `print` is
`std:io`'s. The **[planned]** bullet "`print` stays as the bootstrap output, and is retired once a
std io module exists" is deleted: it is in force.

## `docs/spec/lexical.md`

**L7.3b** reads "A float renders, in a hole and so in every write
([std.md §STD3.6](../../spec/std.md#std3-6)), as …": a write has no rendering of its own to name.
