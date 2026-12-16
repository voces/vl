# The spec text `io` changes (`io`)

[Architecture](../README.md) › [Proposals](README.md) › [`io`](io.md) › spec text

**Status:** planned

The text below stays here until [`io`](io.md)'s step 2 adds it to the chapters. That PR also
deletes it from this page, turns the links into the chapters' own anchors, and adds the import
of `print` to every spec example that prints (open question 3 on the design page). Step 1 changes
no rule; step 4 brings its own text for the extern crossing.

## `docs/spec/std.md`

**STD1.3.** Its first sentence names the ambient set without `print`: "The names that need no
import (the ambient set, [modules.md §M5.3](../../spec/modules.md#m5-3)) are not std, …".

**STD1.4** is deleted. Which values `print` takes is the string hole's rule, stated once in
[lexical.md §L7.3a](../../spec/lexical.md#l7-3a) and applied by STD3.6.

**STD3.2** gains, after "A same-name re-export stays.": "A form that fixes an argument of another
is not a second name: `print(v)` is `stdout.writeLine(v)` ([STD3.6](../../spec/std.md#std3-6))."

**STD3.6** reads:

> **STD3.6** `std:io` names the program's standard output and error as values of `Stream`, a
> `new i32` ([functions.md §T10.2](../../spec/functions.md#t10-2)): `stdout`, the program's output,
> and `stderr`, for what is not the program's output (a diagnostic, a refusal or progress).
> `s.write(v)` writes `v`'s text and nothing after it; `s.writeLine(v)` writes the text and a
> newline; `print(v)` is `stdout.writeLine(v)`. The text is what the hole in `"\{v}"` renders
> ([lexical.md §L7.3a](../../spec/lexical.md#l7-3a)), so `v` is any value a hole takes and nothing
> else: a value of a declared type, a `new` type included, needs its module's
> `toString(self: T)`, and a value whose type admits `null` is refused.
>
> Writes reach the program's host in the order they were made, across both streams, partial lines
> included, so on one terminal the streams interleave in call order. The program may hold a
> write's bytes, and sends them no later than the first of: a write to the other stream;
> `s.flush()`, which answers nothing and does nothing on `stdin`; a read of `stdin` ([STD3.7](../../spec/std.md#std3-7)); a call of `runProgram`, `runProgramWith` or
> `exit`; the return of an exported function to its host; the end of the program, a trap included, before the trap's reason
> ([diagnostics.md §D6.1](../../spec/diagnostics.md#d6-1)); for `stderr`, the return of the write;
> and, while standard output is a terminal, the end of each line written to it.
>
> A write to `stderr` that cannot be made is dropped: it never traps and answers nothing; so is a
> write to `stdin` or to a forged stream. When standard output cannot be written, the program
> ends: quietly with exit 141 when its reader has gone (a closed pipe), and otherwise (a full
> device) with the reason on standard error and exit 1
> ([diagnostics.md §D5.1](../../spec/diagnostics.md#d5-1)). The failure is met when the bytes are
> sent, so a program writing into a closed pipe may run on until its next send.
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
> > function take its destination, as Rust's `Write` and Go's `io.Writer` do. `print` is the
> > one-word form every reference language keeps for the commonest write (Rust's `println!` beside
> > `writeln!`, OCaml's `print_string` beside `output_string stdout`, Swift's `print`), defined by
> > `writeLine` so that a value has one text, the hole's. Output is held by the program by default
> > because one host call per line is the cost a program pays when buffering is opt-in, as with
> > Rust's `BufWriter` and Go's `bufio.Writer`: measured, a held write is about seven times faster
> > per line. The sending points are the ones a program relies on to see its output in time: C and
> > Python send a terminal's output at each line and a pipe's when full, and send stdout before
> > reading stdin. Holding both streams' bytes in call order, rather than one buffer per stream,
> > keeps the interleaving that an unbuffered pair would give. A write to `stderr` never traps or
> > answers an error, because a failed report must not become a failure of its own (Zig's
> > `std.debug.print`, not Rust's panicking `eprintln!`). A producer whose reader has gone stops,
> > as Go's SIGPIPE exit gives, with 141, the code a shell reports for that signal, on every
> > engine. The sending points, the order, the code and the stop are one-way: a program that calls
> > `exit` after a write, or relies on `| head` ending it, depends on them.
>
> > Status: not built. `print` is ambient, takes `null` and nullable unions
> > ([STD1.4](../../spec/std.md#std1-4)), crosses one byte per host call, and each write reaches the OS at once.

**STD3.7** adds one sentence after "both read from one position, …": "A read of `stdin` first
sends what the program holds of its writes ([STD3.6](../../spec/std.md#std3-6)), so a prompt is visible before the
program waits."

**STD3** table row for `std:io`: `Stream` *(type)*; `stdin`, `stdout`, `stderr`, `write`,
`writeLine`, `print`, `flush`, `readAll`, `readLine`.

## `docs/spec/modules.md`

**M5.3.** The ambient functions are `fromCodePoint`, `fromCodePoints`, `Map` and `Set`; `print` is
`std:io`'s. The **[planned]** bullet "`print` stays as the bootstrap output, and is retired once a
std io module exists" is deleted: it is in force.

## `docs/spec/lexical.md`

**L7.3b** reads "A float renders, in a hole and so in every write ([std.md §STD3.6](../../spec/std.md#std3-6)), as …": a
write has no rendering of its own to name.
