# The standard library

This chapter says what std is, how a program reaches it, and what kind of promise it makes.
It does not restate std's API. Each module's own source is the contract for that module
([STD2.1](#std2-1)), and the table in STD3 is only an index of what each module exports.

## <a id="std1"></a>STD1. What std is

std can grow where the language stays small, so it has its own design principles:

* **Names follow one pattern.** `sort` is to `reverse` as `sorted` is to `reversed`. Another
  language's name is used where it fits the pattern.
* **It earns its place.** A function belongs in std when the obvious way to write it by hand is wrong
  or slow.
* **It states its accuracy.** A numeric function says how exact it is, and is that exact.
* **Free when unused.** An import that is not called adds nothing to the program.
* **Plain VL.** std is written as a user would write it.

<a id="std1-1"></a>**STD1.1** std is a set of VL modules that ship inside the `vl` binary. A program reaches
one by importing from `std:<name>`. There is no prelude: a free std name is in scope only when
imported ([modules.md §M5.3](modules.md#m5-3)). A method call resolves further: on a value of a named std type in
that type's declaring module ([modules.md §M5.4](modules.md#m5-4)), and on a list, a string or a
number in its home module, `std:array`, `std:str` or `std:math` ([STD1.3](#std1-3)). A `std:` name that is not one of the
modules in STD3 is refused.

std holds the stable promises. Compiler-provided mechanism that VL cannot express is not std: it
is the `__name__` intrinsics, whose module is the unstable `vl:intrinsics` (the numeric ones today), which std
wraps where it adds a contract and re-exports where it does not; the ambient set is planned to
shrink to the language's own names ([modules.md §M5.3](modules.md#m5-3)).

```vl
import { join, split } from "std:str"

print(join(split("a,b,c", ","), "-")) // prints a-b-c
```

```vl
import { x } from "std:nope" // refused: Cannot resolve import "std:nope"
```

> Why: One module per concern keeps each import narrow, and whole-program dead-code elimination
> leaves no size reason to bundle. With no prelude, every free std name a file uses is visible in
> its imports.

<a id="std1-2"></a>**STD1.2** std is ordinary VL. Its functions are called, imported, renamed on import and
re-exported like any module's ([modules.md](modules.md)). An export whose first parameter is `self` is
called as a method where it is in scope, on a value of the named type its module declares, and,
on a list, a string or a number from its home module ([expressions.md §E11.4](expressions.md#e11-4),
[modules.md §M5.4](modules.md#m5-4)).

```vl
import { Buffer } from "std:buffer"

const b = Buffer(8)
b.storeI32(0, 7)
print(b.loadI8(0)) // prints 7
```

```vl
print("a,b".split(",").length) // prints 2
```

```vl
import { split } from "std:str"

print("x;y".split(";").length) // prints 2
```

> Why: A name callable as a method must be one the reader can find: in scope, or in the one
> module that comes with the receiver's type. A list, a string and a number have no declaring
> module, so their std home module plays that part.

<a id="std1-3"></a>**STD1.3** The names that need no import (`print` and the rest of the ambient set,
[modules.md §M5.3](modules.md#m5-3)) are not std, and neither are the `__name__` intrinsics such as `__trap__`. Neither are the built-in methods on lists, strings,
maps and sets. The ruled set is storage operations only; today's built-in storage set is
`push`, `pop`, `clear`, `length`, indexing, and the map and set operations. Every other
operation on a built-in type is a std function. A free call needs its import. A method call on a
list, a string or a number finds the function in that type's std home module, `std:array`,
`std:str` or `std:math`, with no import ([expressions.md §E11.4](expressions.md#e11-4)). A `self`-function in scope
shadows a built-in method of its name; one found only in a std home module does not
([expressions.md §E11.6](expressions.md#e11-6)).

```vl
import { includes } from "std:array"

const xs = [1, 2, 3]
print(xs.includes(2)) // prints true
```

> Why: Only what VL cannot write itself is built in; everything else is ordinary std code, which
> is read, reviewed and changed like any module.

> Status: partial: lists keep built-in `map`, `filter`, `slice` and `get`, and strings built-in `indexOf`, `includes`, `cpAt`, `cpLen`, `isCharBoundary` and `charCodeAt`, with no import.

<a id="std1-4"></a>**STD1.4** `print` takes one value of a printable type. The printable types are `i32`, `i64`,
`f32`, `f64`, `boolean`, `string` and `null`, and a union is printable when every member is. A
list, a map, a record or a function value is not printable, nor is a union with such a member;
the caller formats it, by printing an element or a field, or by joining a list into a string.
That `null` and a union of printable members print is a fixed meaning; a container staying
unprintable is the part a later rule may relax. **[planned]** `print` is removed
([modules.md §M5.3](modules.md#m5-3)); what is printable becomes what a hole renders
([L7.3a](lexical.md#l7-3a)), which refuses a list, a map, a function value, and a record, newtype or union with no
`toString(self: T)` in its declaring module, and `null` no longer prints: a value of type `T | null` is written `e ?? "null"`.

```vl
const k = 1
const v: i32 | string = if k > 0 { 4 } else { "s" }
print(v) // prints 4
```

```vl
const k = 1
const v: i32 | i32[] = if k > 0 { 4 } else { [1] }
print(v) // refused: print expects one scalar or string value
```

```vl
print([1]) // refused: print expects one scalar or string value
```

> Why: The language fixes no output format for a container or a function value, so a print of one
> would be a format the compiler invents; the caller writes the one it wants.

## <a id="std2"></a>STD2. What std promises

<a id="std2-1"></a>**STD2.1** A module's contract is its source comments: the header at the top of the file,
which says what the module is for, how to import it and what it does not do, and the one
to four lines directly above each `export`, which say what it does, what its arguments
mean, what it returns, and the edge case a caller must know. Those comments are written
for a VL user, not for the compiler's maintainers. This chapter points to them and does
not repeat them. `vl std --dump <dir>` writes the sources out; in a VL checkout they are
`std/<name>.vl`.

<a id="std2-2"></a>**STD2.2** std is version-locked to the compiler. Each `vl` binary carries exactly one std,
and a program cannot ask for another version of it. `vl std` reports which std a run will
use, and `vl std --hash` names it.

> Why: A binary that took std from a nearby checkout or the current directory could pair a
> compiler with the wrong std without a word. So each binary carries its own copy, and an on-disk
> override, `$VL_STD`, is an explicit development choice that a released `vl` announces on stderr.

A `$VL_STD` that names no directory is an error when `vl` starts, naming the directory; it never
stands for an empty std.

> Status: partial: a missing `$VL_STD` directory is accepted: `vl std` reports `0 modules`, and a program fails at its first `std:` import.

<a id="std2-3"></a>**STD2.3** std has no deprecation mechanism: no annotation marks a name as going away, and
no version keeps an old name alive. A std name is expected to stay, except as [STD3.4](#std3-4) says. When one has been
removed, the compiler refuses the old spelling with a message that names the replacement, as a
migration note that is itself removed at v1 ([diagnostics.md](diagnostics.md)). **[planned]**
The first such note is `print`'s: a call of an unbound `print` is refused with "`print` was
removed: write `stdout.writeLine(v)` with `import { stdout } from "std:io"`".

```vl
print(toString(42)) // refused: undeclared identifier 'toString'
```

```vl
import { toString } from "std:fmt"

print(toString(42) + "!") // prints 42!
```

> Why: With no deprecation, the compiler carries the cost of a removal: the generic
> undeclared-identifier message would strand a reader who has no reason to suspect a rename.

<a id="std2-4"></a>**STD2.4** A std function never traps on an expected failure. Expected absence is a
`T | null` result, and a failure with a reason is a `T | E` result whose error type `E` the
caller narrows with `is`. A trap inside std is a bug in the program, for example an index
out of range, or a bug in std. `panic` ([statements.md §S8.2](statements.md#s8-2)) traps by
design: it is how a program reports a bug of its own.

```vl
import { IoError, errnoName, readTextFile } from "std:fs"

const r = readTextFile("no/such/file.txt")
if r is IoError {
  print(errnoName(r.code)) // prints ENOENT (no such file or directory)
} else {
  print(r)
}
```

```vl
import { parseI32 } from "std:fmt"

print(parseI32("42") ?? -1) // prints 42
print(parseI32("4x") ?? -1) // prints -1
```

**[planned]** Where the caller chooses the success type through a type argument, as
`fromJson<T>` does ([STD3.10](#std3-10)), the success is wrapped: `{ value: T } | E`, and `E` has no field named
`value`. A std error type is a plain record, not a `new` type ([functions.md §T10.2](functions.md#t10-2)).

> Why: A missing file or a malformed number is a normal program state the caller must handle, so
> it is a value whose type makes the caller look at it; a trap is kept for bugs, which no caller
> can handle ([diagnostics.md §D6.1](diagnostics.md#d6-1)).
>
> The wrapper is for a success type the caller chooses: `{ value: T }` and the error share no
> field, so `is` separates them at every `T` and no instance is refused. A bare `T | E` would make
> a `T` that fits `E` by width answer as the error. A brand would not fix that: it is erased at
> run time, so its exact base is refused at the instance, and a wider type of the same
> representation reads as the brand. Keeping every std error a plain record lets one
> `is` test serve every module. A union is untagged, so the
> wrapper tags the side whose type the caller chooses.

> Status: planned.

<a id="std2-5"></a>**STD2.5** A module whose fallible export carries an error type from another std module
also exports that type, so one import is enough to narrow the result. `std:env`,
`std:process` and `std:args` re-export the error types of their results this way.

```vl
import { IoError, getEnv } from "std:env"

const v = getEnv("VL_SPEC_UNSET_NAME")
if v is IoError {
  print(v.code)
} else if v == null {
  print("unset") // prints unset
} else {
  print(v)
}
```

> Why: A caller narrows the result with `is`, which needs the error type's name; without the
> re-export, handling one module's failure would take an import from a module the caller never
> chose.

<a id="std2-6"></a>**STD2.6** Findings that `vl check` reports inside std modules are hidden from a user's
check, and errors are not ([diagnostics.md §D4.2](diagnostics.md#d4-2)).

<a id="std2-7"></a>**STD2.7** A std module that reaches the host beyond `std:io` needs a host that provides it.
`vl run` and `vl test` provide every std module, and `vl run --engine=node|bun|deno` (or `js`)
every one but `std:wasm` ([STD3.8](#std3-8)). The JavaScript loader provides `std:io`, `std:time` and `std:random`, and
refuses `std:fs`, `std:process`, `std:env`, `std:args` and `std:wasm`. A program needs a module
from the host when code it can reach calls into that module's host functions; one that imports a
module only for a type, or only for exports that reach no host function, needs nothing from the
host for it. Code a program can reach ([diagnostics.md D4.7](diagnostics.md#d4-7)) is at most its top-level statements, its exports and every
function those reach by name or by type; a compiler may leave out code it proves never runs, and a
later compiler never leaves out less. A host
refuses a program that needs a module it does not provide when the program loads, naming the
module: loaded by the JavaScript loader, a program that calls `readTextFile` from `std:fs` is
refused, naming `std:fs`. No std host function calls back into the program: each returns to its
caller without running any of the program's exports, on every host, an embedder's included.

> Why: A program that needs a file system or a process can do nothing useful without one, and a
> refusal before it runs names the module the program asked for, not a host import it never
> wrote. A program that calls none of a module's host functions runs on any host, and declaring
> only what it can call keeps its module small and its host requirements exact. The reachable set
> may only shrink, so a program that loads on a host keeps loading there. A host function that never
> calls back lets start-up code call it before every binding an export reads is initialised
> ([statements.md S3.2](statements.md#s3-2)).

## <a id="std3"></a>STD3. The modules

The modules `vl std --list` names. A module's exports are the `export` declarations of its
source, which `vl std --dump <dir>` writes out.

| module | for |
| --- | --- |
| `std:args` | the program's command-line arguments |
| `std:array` | list helpers, generic in the element type |
| `std:atomic` | indivisible i32 reads, writes and waits on a `Buf`, for instances sharing one memory |
| `std:base64` | RFC 4648 base64, standard alphabet, padded |
| `std:buffer` | byte buffers ([STD3.3](#std3-3)) |
| `std:bytes` | a zeroed `u8[]`, integers read out of one, hex text, and bytes as text |
| `std:date` | instants, durations and civil dates, UTC conversion and ISO 8601 text |
| `std:env` | the environment the program started with |
| `std:fmt` | numbers as text, and parsing them back |
| `std:fs` | files and directories |
| `std:hash` | SHA-256, HMAC-SHA-256, a fast non-cryptographic 64-bit hash, constant-time comparison |
| `std:io` | this program's standard streams as values written to ([STD3.6](#std3-6)) and read from ([STD3.7](#std3-7)) |
| `std:json` | RFC 8259 JSON as a VL value tree, the value at a path in it ([STD3.9](#std3-9)), and JSON read as a type ([STD3.10](#std3-10)) |
| `std:map` | updating a map entry in place |
| `std:math` | deterministic trig and hyperbolics, length, cube root, exp, log and pow, equal on every host; the numeric intrinsics by their plain names (a NaN's bits from one are the engine's); `PI`, `INFINITY` and `NAN` are constants at their use's width ([expressions.md §E9.1](expressions.md#e9-1)), and its functions are generic over `f64` and `f32` |
| `std:options` | long command-line options read out of an argument list |
| `std:panic` | stopping this program on a bug |
| `std:path` | POSIX-style path text: the directory part, the file name, the extension, joining |
| `std:regex` | finding, taking apart and replacing text by a pattern, built from parts or written in regex syntax |
| `std:process` | running another program, and this program's id and exit |
| `std:random` | a seedable SplitMix64 generator, and bytes from the system's entropy source |
| `std:simd` | 128-bit vectors: four f32 lanes, or 16 u8, 8 u16, 8 i16 or 4 i32 lanes; its methods are keyed on the receiver's shape |
| `std:stats` | order statistics of an `f64` list |
| `std:str` | string operations the core does not have |
| `std:test` | the in-language test surface, driven by `vl test` |
| `std:time` | the host's wall clock and monotonic clock |
| `std:utf16` | strings as UTF-16 code units, and back |
| `std:utf8` | strings as UTF-8 bytes, and back |
| `std:wasm` | a WebAssembly module loaded into this program ([STD3.8](#std3-8)) |

<a id="std3-1"></a>**STD3.1** Two std modules may export functions of one name when their first parameters are
disjoint. A program may import both, and a method call picks by the receiver.

```vl
import { lastIndexOf } from "std:str"
import { lastIndexOf } from "std:array"

print("abcb".lastIndexOf("b")) // prints 3
print([1, 2, 1].lastIndexOf(1)) // prints 2
```

> Why: A method call picks by the receiver's type, so disjoint first parameters are never
> ambiguous, and modules such as `std:str` and `std:array` keep the names their users expect
> ([modules.md §M5.1](modules.md#m5-1)).

<a id="std3-2"></a>**STD3.2** A re-export is the same function, not a copy. `split` imported from `std:fmt`
is `std:str`'s `split` ([modules.md §M4.5](modules.md#m4-5)).

```vl
import { split } from "std:fmt"

print(split("a b", " ").length) // prints 2
```

A second name for one operation is not kept: `std:fmt`'s `padLeft`, the older spelling of
`std:str`'s `padStart`, is retired, and an import of it is refused with a message naming
`padStart` ([STD2.3](#std2-3)). A same-name re-export stays.

> Status: partial: `padLeft` still imports.

> Why: A second name for one operation is duplication a reader must learn is the same thing; a
> same-name re-export adds no second name, so it stays.

<a id="std3-3"></a>**STD3.3** A byte buffer (`std:buffer`'s `Buf`) is a run of bytes of a fixed length that a
program reads and writes by byte offset, as integers and floats of stated widths. The host may
read and write the same bytes. A buffer holds bytes, not values: what a range of it means is up to
the program, which may describe it with a flat record ([records.md §T4.8](records.md#t4-8)). The offset
accessors (`loadI32`, `storeI32` and the rest) do not check the offset: a read past the end reads
whatever bytes are there. The views, `window`, `storeBytes` and `loadBytes` check the range and
trap. `Buffer(n)` traps when `n` is negative or the memory cannot hold `n` more bytes.
`bufferRelease(mark)` invalidates every buffer made after `mark`.

```vl
import { Buffer, loadI32, storeI32 } from "std:buffer"

const b = Buffer(8)
storeI32(b, 4, 42)
print(loadI32(b, 4)) // prints 42
print(b.length) // prints 8
```

```vl
import { Buffer } from "std:buffer"

const n = 0 - 1
print(Buffer(n).length) // traps
```

> Why: Running out of the memory a build allows is a bug, not a result to narrow: a buffer is scratch that a correct program releases
> with `bufferMark`/`bufferRelease`, and a fallible `Buffer` would make every caller handle a case
> a correct program never reaches.

<a id="std3-4"></a>**STD3.4** `std:test`'s `vlt*` exports are the `vl test` runner's protocol. A program may
import them, but they are outside std's contract: they may change or go without the refusal
[STD2.3](#std2-3) promises. `std:seed`, with its `stdSmoke`, is retired, and an import of it no longer
resolves.

```vl
import { stdSmoke } from "std:seed" // refused: Cannot resolve import "std:seed"
```

> Why: `vl test` needs its protocol importable, but holding it to std's contract would freeze an
> internal, and a third visibility level for one consumer is not worth adding. `std:seed` has no
> user.

<a id="std3-5"></a>**STD3.5** `runProgram(cmd, args)` and `runProgramWith(cmd, args, opts)` run another program to
completion, with no shell, and answer its exit code, its two captured streams and the CPU time it
used; an `IoError` means it never ran. `opts` is a record of overrides, each `null` for "as this
program has it": `cwd` starts the child in a directory; `stdin` is the bytes it reads before end of
file (null or empty: an immediate end of file); `env` is a list of `{ name, value }` applied in
order to a copy of this program's environment, a later edit of a name winning and a `null` value
removing the variable. The program's own environment is never changed. `cpuMicros` is the child's
user plus system time in microseconds, or `null` on a host that cannot measure it, so a caller must
handle `null`; the field is permanent. An empty command, an empty `cwd`, an env `name` that is
empty or holds `=`, or a NUL byte in any field is `EINVAL`; a `cwd` that is missing or not a
directory is `ENOENT` or `ENOTDIR`.

```vl
import { IoError, errnoName, runProgramWith } from "std:process"
import { encodeUtf8 } from "std:utf8"

const r = runProgramWith(
  "cat",
  [],
  { cwd: null, stdin: encodeUtf8("hi"), env: null },
)
if r is IoError { print("no cat") } else { print(r.stdout.length) } // prints 2

const bad = runProgramWith(
  "cat",
  [],
  { cwd: null, stdin: null, env: [{ name: "A=B", value: "x" }] },
)
if bad is IoError { print(errnoName(bad.code)) } // prints EINVAL (invalid argument)
```

> Why: A test of another program needs to feed it input, set its environment and read what it cost,
> and each of those is a property of one spawn, not of the calling program, so each is an option of
> the call rather than ambient state set before it. The overrides are values, so a spawn's inputs
> are all visible at the call: an ordered edit list rather than a map (the caller owns the order,
> and a map would be a second type for one use), bytes rather than a string so input need not be
> UTF-8, and `null` rather than `0` for an unmeasured time so it cannot be mistaken for a fast one.

<a id="std3-6"></a>**STD3.6** `std:io` names the program's standard output and error as values of `Stream`, a
`new i32` ([functions.md §T10.2](functions.md#t10-2)): `stdout`, the stream `print` writes, and
`stderr`, the stream for what is not the program's output (a diagnostic, a refusal or progress).
`s.write(v)` writes `v`'s text and nothing after it; `s.writeLine(v)` writes the text and a
newline; `s.writeBytes(b)` writes the bytes of the `u8[]` `b` and nothing after them, and a host
that takes output as text decodes them as UTF-8. The text is what the hole in `"\{v}"` renders ([lexical.md §L7.3a](lexical.md#l7-3a)), so
`v` is any value a hole takes and nothing else: `stdout.writeLine(v)` writes exactly what
`print(v)` prints for a string, a number or a `boolean`, and a value of a declared type, a `new`
type included, needs its module's `toString(self: T)`. Writes reach the program's host in the
order they were made, across both streams and `print`, partial lines included, so on one terminal
the streams interleave in call order. The program may hold a write's bytes, and sends them before
it next hands control to its host for anything else: a `print`, a call into `std:fs`,
`std:process`, `std:env`, an extern or any other host import, a read of `stdin`, `exit`, the
return of a call the host made into the program, the end of the program, and a trap, before the
trap's reason ([diagnostics.md §D6.1](diagnostics.md#d6-1)). It also sends them at `s.flush()`, at
a write to the other stream, at the return of each write to `stderr`, and, while standard output
is a terminal, at the end of each line written to it. `stdout.flush()` and `stderr.flush()` each
send everything held, of both streams; `s.flush()` answers nothing, and does nothing on `stdin` or
a forged stream. The bytes are sent as written: a string sliced off a character boundary reaches
the host as its bytes. `print` is unchanged, and `stdout.writeLine` is a second spelling of it for a string, a number or
a `boolean`, chosen so that a function can take its destination as a value; `print` stays the
ambient one-line form until the io plan's step 2 removes it. **[planned]** After it, a write to
`stdout` is the only one-line form, and every rule here that names `print` reads for `stdout`. A write to `stderr` that cannot be made is dropped: it never traps and
answers nothing; so is a write to `stdin` ([STD3.7](#std3-7)) or to a forged stream. When a write to `stdout` fails, by `print` or a `stdout` write, the program
ends: quietly with exit 141 when its reader has gone (a closed pipe), and otherwise (a full
device) with the reason on standard error and exit 1 ([diagnostics.md §D5.1](diagnostics.md#d5-1)).
The failure is met when the bytes are sent, so a program writing into a closed pipe may run on
until its next send. When the send at `exit` fails, the failure's code, 141 or 1, replaces the code
passed to `exit`; when the send before a trap's reason fails, it is dropped, and the trap is
reported as [diagnostics.md §D6.1](diagnostics.md#d6-1) says.
**[planned]** A `Stream` is made only by `std:io`; `7 as Stream` outside it is refused.

```vl
import { stderr, stdout, write, writeLine } from "std:io"

type Meters = new f64
function toString(self: Meters): string { return "\{self as f64} m" }
const m: Meters = 2.5
stdout.write("length: ")
stdout.writeLine(m) // prints length: 2.5 m
stderr.writeLine("used the default unit") // to standard error, not the output
```

```vl
import { stderr, writeLine } from "std:io"

type Feet = new f64
const f: Feet = 3.0
stderr.writeLine(f) // refused: an interpolation hole is `string`, … — this one is Feet
```

```vl
import { stderr, writeLine } from "std:io"

stderr.writeLine([1]) // refused: an interpolation hole is `string`, … — this one is i32[]
```

```vl
import { flush, stdout, write } from "std:io"

stdout.write("starting")
stdout.flush() // prints starting
```

```vl
import { flush, stdout } from "std:io"

const r = stdout.flush() // refused: `.flush(…)` returns no value (`void`), so it cannot initialize `r`
```

```vl
let i = 0
while i < 1000000 {
  print(i)
  i = i + 1
}
```

`vl run` on this program, piped to `head -1`, prints `0` and exits 141; with its output sent to
`/dev/full` it writes `vl: cannot write the program's standard output: …` to standard error and
exits 1.

> Status: partial: a forged `Stream` is admitted, and a write to it is dropped.

> Why: A script whose output is consumed (a pipe, `$(...)`, a `--json` mode) needs a second
> stream, and a stream as a value lets a function take its destination, while rendering through
> the hole keeps one meaning for a value's text. A write to `stderr` never traps or answers an
> error, because a failed report must not become a failure of its own. A producer whose reader has gone
> stops, so `vl run gen.vl | head` ends; 141 is the code a shell
> reports for a process that signal ends, and `vl run` exits with it rather than dying of the
> signal so every engine, a JS one included, reports one code.
>
> Output is held by default because one host call per line is the cost of opt-in buffering: measured, a held write is about seven times faster per line.
> A pipe's output is held until a send, and a terminal's is sent at each line.
> Sending before every other hand-off to the host keeps everything the host does in the program's
> order, an extern's own logging and a file write to `/dev/stdout` included, and one held run for
> both streams keeps the interleaving an unbuffered pair would give. The 141 of a failed send at
> `exit` outranks `exit`'s code because the program would have stopped at the write had the bytes
> not been held; a trap's report outranks it because a bug must not be hidden.

<a id="std3-7"></a>**STD3.7** `std:io`'s `stdin` is the `Stream` the program reads: its standard input, whether
a pipe, a redirect or a terminal; a read waits until input or its end arrives. `s.readAll()`
answers everything left on `s` until the end of input, and `""` at the end. `s.readLine()`
answers the next line without its ending, `\n` or `\r\n` (a `\r` elsewhere is kept), and `null`
at the end; a last line with no `\n` is still a line, so `null` and an empty line `""` are
different answers. Both keep the input's bytes as given, those that are not UTF-8 included, so an
answer's `length` counts the bytes read ([types.md §T1.7](types.md#t1-7)); both read from one
position, so a `readLine` then a `readAll` answer the input in order. A read of `stdin` first
sends what the program holds of its writes ([STD3.6](#std3-6)), so a prompt is visible before the
program waits. A read never traps or
answers an error ([STD2.4](#std2-4)): a read that fails ends the program with the reason on standard error and
exit 1, as a failed `stdout` write does ([STD3.6](#std3-6),
[diagnostics.md §D5.1](diagnostics.md#d5-1)). `stdout`, `stderr` and a forged `Stream` read as
already at their end, and a write to `stdin` is dropped. Under `vl test` and `vl run --batch`,
and under `vl run` when the program's own source came on standard input, every read is at the
end; the JS loader reads its `stdin` option, empty unless given.

```vl
import { readAll, readLine, stdin, stdout } from "std:io"

print(stdin.readLine() == null) // prints true
print(stdin.readAll() == "") // prints true
print(stdout.readAll() == "") // prints true
```

```vl
import { readLine, stdin } from "std:io"

let n = 0
let l = stdin.readLine()
while l is string {
  n = n + 1
  l = stdin.readLine()
}
print(n) // prints 0
```

With `a\r\n\nb` piped to it, the second program prints `3`: the lines `a`, `""` and `b`.

```vl
import { readLine, stdin } from "std:io"

const t: string = stdin.readLine() // refused: `t`: expected string, got string | null
```

> Why: A script that consumes a pipe needs its input as text, by line or whole, and the
> line form answers `null` at the end and strips `\n` or `\r\n`, so an empty line is a line and a file written on Windows reads the same. Bytes
> are kept rather than checked, so a filter
> passes through text it does not decode, unlike `std:fs`'s `readTextFile`, which answers
> `EILSEQ`. A failed read is reported, by stopping, as a
> failed `stdout` write is: folded into the end of input it would be lost, and an error arm on
> every read would be handled alike by every caller.

<a id="std3-8"></a>**STD3.8** `std:wasm` loads a WebAssembly module into the running program and calls its
exports. `compileWasm(bytes)` validates and compiles a module. `instantiateWasm(m, kind)` makes
an instance with its own state and runs its start function, with its imports bound as the kind
says: `"none"` binds nothing; `"program"` binds the guest's `std:io` streams and `print`: standard
input is empty, standard output is kept (each `print` one line in it, as `vl run` prints it),
and standard error passes through to the program's; `"recorder"` binds every import, each an
`(i32) -> ()` function, to record the value it is called with. An import the kind does not bind answers `link`, naming it,
at instantiation. A trap in the start function answers `trap`; no instance is made, and what it
wrote to standard output is lost. `callWasm(i, name, args)`
calls an export that takes only `i32`s and answers one `i32`; `callWasmVoid` calls one that
answers nothing. `pushWasmCodePoints(i, name, text)` calls a one-`i32` export once per code point
of `text`. `readWasmBytes(i, len, at, args)` collects the bytes that a length export and a
per-byte export hand out. `readWasmGlobal(i, name)` reads an `i32` or `i64` exported global as an
`i64`. `wasmStdout(i)` answers the bytes a `"program"` instance wrote to standard output since it
was made, its start function included, as written; on an instance of another kind it traps.
`wasmRecorded(i)` answers the distinct values a `"recorder"` instance's imports were called with
since it was made, its start function included, in ascending order; how often and in what order
they arrived is not kept; on an instance of another kind it traps, as a call with a dropped handle
does: that is a bug in the program, not a guest failure. A `"recorder"` instance's imports share
one set, and an import that is not `(i32) -> ()` answers `link`. A guest's failure is a
`WasmError` whose `kind` says which: `compile`, `link`, `trap`, `export` or `value` ([STD2.4](#std2-4)). A guest's trap is not a trap of the program
([diagnostics.md §D6.1](diagnostics.md#d6-1)): the reason a `"program"` guest gives is the `msg`,
and is not written to the program's standard error. The instance stays usable after it.
`dropWasm(i)` frees an instance. Using a dropped or unknown handle is a bug in the program and
traps. `vl run` and `vl test` provide the module, and `vl run --engine=node|bun|deno` (or `js`)
and the JavaScript loader refuse a program that calls into it ([STD2.7](#std2-7)). **[planned]** A
`WasmModule` or `WasmInstance` is made only by `std:wasm`, and `7 as WasmInstance` outside it is
refused.

```vl
import { WasmError, callWasm, compileWasm, instantiateWasm } from "std:wasm"

// (module (func (export "answer") (result i32) i32.const 42))
const bytes: u8[] = [
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 10, 1, 6,
  97, 110, 115, 119, 101, 114, 0, 0, 10, 6, 1, 4, 0, 65, 42, 11,
]
const m = compileWasm(bytes)
if m is WasmError {
  print(m.msg)
} else {
  const i = m.instantiateWasm("none")
  if i is WasmError {
    print(i.msg)
  } else {
    const r = i.callWasm("answer", [])
    if r is WasmError { print(r.msg) } else { print(r) } // prints 42
    const s = i.callWasm("question", [])
    if s is WasmError { print(s.kind) } // prints export
  }
}
const bad = compileWasm([0, 97, 115, 109])
if bad is WasmError { print(bad.kind) } // prints compile
```

```vl
import {
  WasmError,
  compileWasm,
  instantiateWasm,
  readWasmGlobal,
  wasmStdout,
} from "std:wasm"

// A guest whose start function writes "hi\n" to standard output, with an exported `i64` global:
// (module (import "imports" "__io_write__" (func $w (param i32 i32 i32) (result i32)))
//   (memory (export "memory") 1) (data (i32.const 0) "hi\n")
//   (global (export "count") i64 (i64.const 7))
//   (func $s (drop (call $w (i32.const 1) (i32.const 0) (i32.const 3)))) (start $s))
const bytes: u8[] = [
  0, 97, 115, 109, 1, 0, 0, 0, 1, 11, 2, 96, 3, 127, 127, 127, 1, 127, 96, 0, 0,
  2, 24, 1, 7, 105, 109, 112, 111, 114, 116, 115, 12, 95, 95, 105, 111, 95, 119,
  114, 105, 116, 101, 95, 95, 0, 0, 3, 2, 1, 1, 5, 3, 1, 0, 1, 6, 6, 1, 126, 0,
  66, 7, 11, 7, 18, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 5, 99, 111, 117,
  110, 116, 3, 0, 8, 1, 1, 10, 13, 1, 11, 0, 65, 1, 65, 0, 65, 3, 16, 0, 26, 11,
  11, 9, 1, 0, 65, 0, 11, 3, 104, 105, 10,
]
const m = compileWasm(bytes)
if m is WasmError {
  print(m.msg)
} else {
  const i = m.instantiateWasm("program")
  if i is WasmError {
    print(i.msg)
  } else {
    print(i.wasmStdout().length) // prints 3
    const c = i.readWasmGlobal("count")
    if c is WasmError { print(c.msg) } else { print(c) } // prints 7
  }
  const n = m.instantiateWasm("none")
  if n is WasmError { print(n.kind) } // prints link
}
```

```vl
import { WasmError, compileWasm, instantiateWasm, wasmRecorded } from "std:wasm"

// (module (import "env" "log" (func $log (param i32)))
//   (func $s (call $log (i32.const 5)) (call $log (i32.const 3)) (call $log (i32.const 5)))
//   (start $s))
const bytes: u8[] = [
  0, 97, 115, 109, 1, 0, 0, 0, 1, 8, 2, 96, 1, 127, 0, 96, 0, 0, 2, 11, 1, 3,
  101, 110, 118, 3, 108, 111, 103, 0, 0, 3, 2, 1, 1, 8, 1, 1, 10, 16, 1, 14, 0,
  65, 5, 16, 0, 65, 3, 16, 0, 65, 5, 16, 0, 11,
]
const m = compileWasm(bytes)
if m is WasmError {
  print(m.msg)
} else {
  const i = m.instantiateWasm("recorder")
  if i is WasmError {
    print(i.msg)
  } else {
    for v in i.wasmRecorded() { print(v) }
    // prints:
    // 3
    // 5
  }
}
```

```vl
import { WasmInstance, callWasm } from "std:wasm"

function answer(i: WasmInstance): i32 {
  return i.callWasm("answer", []) // refused: return: expected i32, got i32 | WasmError
}
```

> Status: partial: a module `vl build` writes still imports `print`'s rows, through which a guest's `__trap__` reason reaches the `msg`, and a forged handle is admitted.

> Why: The compiler's own tools drive the seed through its exports, and a guest's failure is a
> value, and an instance stays usable after a trap, because a tool that drives a
> compiler over a corpus records a trap and goes on. `pushWasmCodePoints`, `readWasmBytes` and
> "program" do what `callWasm` and `runProgram` cannot do in one step: move a whole text or
> module across, and read a built program's globals after its run. A recorder keeps a set, not a
> log, because the tool it serves asks which values arrived; a set is bounded by the values seen,
> a log by every call. A "program" guest that reads input, or a caller that drains output as
> it comes, needs a kind of its own. A trap in a start function
> loses the instance, as it does under `vl run`, because deferring the start would add a second
> producer of the loader's start rewrite (if it is ever deferred, the emitter writes the body as
> an export). A guest's `print` joins its kept standard output, one-way, because `print` and
> `stdout` are one stream ([STD3.6](#std3-6)); the binding goes when `print` does.

<a id="std3-9"></a>**STD3.9** `at(j, ...path)` of `std:json` is the value `path` leads to in the tree `j`, itself
and not a copy: a string step names an object's member and an `i32` an array's element, from 0.
With no steps it is `j`. It is `null` when a step finds no such member or element, and always when
`j` is a `JsonError`.

```vl
import { at, parseJson } from "std:json"

const j = parseJson("{\"hosts\":[{\"name\":\"a\"},{\"name\":\"b\"}]}")
const name = j.at("hosts", 1, "name")
if name is string { print(name) } // prints b
print(j.at("hosts", -1) == null) // prints true
```

```vl
import { at, parseJson } from "std:json"

const n: f64 = parseJson("[3]").at(0) // refused: `n`: expected f64, got Json
```

<a id="std3-10"></a>**STD3.10** **[planned]** `fromJson<T>(text)` of `std:json` reads a JSON text as a `T`.
`fromJsonValue<T>(j)` reads a value that the program already holds, such as a part that `at` found.
The result is `{ value: T } | JsonError` ([STD2.4](#std2-4)). `fromJsonValue` hands on a `JsonError` it is given.

- **Types:** `T` is built of `string`, `boolean`, `i32`, `i64`, `f64`, `f32`, `null`, string and integer
  literals, lists, maps with `string` keys, records and `Json`.
- **Unions:** `T | null` is read for each of these. So is a union of literals of one type, and one
  whose members are string literals and members of `Json`, such as `"auto" | f64`.
- **Refused:** any other `T` is refused at the call. That is a `new` type, a small integer, a `Set`, a
  function, and any other union, records told apart by a literal field included.
- **Numbers:** a whole-number type or an integer literal takes a number by its value, however it is
  spelled: `8080.0` and `1e3` are `i32`s, and `2.0` is read as the literal `2`. A fraction or a value
  out of range is an error. An `f32` is rounded from the `f64`, and a number past its range is an error.
- **Exactness:** `fromJson` judges a whole number as it is written, so it reads an `i64` exactly.
  `fromJsonValue` judges the `f64` that a `Json` holds, after rounding, and gives an error for an
  `i64` past 2^53 - 1 in either direction.
- **Members:** a missing member is `null` where its field takes `null`, and an error elsewhere. A
  member that the record has no field for is dropped. A name given twice is an error, as it is for `parseJson`.
- **Strict:** both functions take a second argument, `mode`, which is `"lenient"` unless given. With
  `"strict"`, a member that a record has no field for is an error, and so it is in every record inside `T`,
  in a list or a map too. A map itself still takes any name and `Json` any value, and nothing else changes: `8080.0` is an `i32` in both modes.
- **Sharing:** a part that `fromJsonValue` reads as `Json`, or as a union of its members, is that part itself and not a copy.
  Every other list, map and record is new.

The error is the first one met. `fromJson` goes through the text, and looks for missing members at
the end of their object. `fromJsonValue` takes one record at a time: with `"strict"` it looks for that
record's unknown members first, and then goes through its fields in a field walk's order
([functions.md §T9.12](functions.md#t9-12)). So where several things are wrong it may give another of them.
- Its `kind` is `"mismatch"` for a value that doesn't fit, `"missing"` for a missing member, `"unknown"`
  for one that has no field, and otherwise one of `parseJson`'s. After any of these three the rest of the text may not be JSON.
- The `path` of those three is a JSON Pointer to the value, or to where a missing member would be.
- `at` is the byte offset of the value, of the unknown member's name, or of the object that lacks a member. It is 0 for an error that `fromJsonValue` finds.

```vl
// diverges: see Status
import { JsonError, at, fromJson, fromJsonValue, parseJson } from "std:json"

type Config = { port: i32, mode: "dark" | "light", host: string | null }
const c = fromJson<Config>(
  "{\"port\": 8080.0, \"mode\": \"dark\", \"extra\": 1}",
)
if c is JsonError { print(c.msg) } else { print(c.value.port) } // prints 8080
const d = fromJson<Config>("{\"port\": 1, \"mode\": \"dim\"}")
if d is JsonError { print("\{d.kind} \{d.path}") } // prints mismatch /mode
const e = fromJson<Config>("{\"prot\": 1}", "strict")
if e is JsonError { print("\{e.kind} \{e.path}") } // prints unknown /prot
const j = parseJson("{\"ports\": [80, null]}")
if j is JsonError { print(j.msg) } // `at` would make it `null`
const p = j.at("ports").fromJsonValue<i32[]>()
if p is JsonError { print("\{p.path}: \{p.msg}") }
// prints /1: expected a whole number that fits `i32`, found null
```

```vl
import { fromJson } from "std:json"

const r = fromJson<string | i32>("1") // refused: `fromJson` reads strings, numbers
```

> Why: A JSON number has no type, and writers print the same count as `8080`, `8080.0` or `8.08e3`, so
> the value decides. A missing member reads as `null` as in a record literal ([records.md §T4.4](records.md#t4-4)); an extra
> one is dropped, though a literal refuses it, because the writer of a text may be newer than the
> program's type, and so a misspelled optional member goes unnoticed unless the program asks for `"strict"`. A text can fit several records of a union, and
> reading it as the first would lose the fields of the others.

> Status: planned: a call of either function is refused with "need a newer compiler than this one".
