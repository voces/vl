# The standard library

This chapter says what std is, how a program reaches it, and what it promises. It does not describe
each function. That is in the source of each module ([STD2.1](#std2-1)), and the table in STD3 only
lists what the modules are for.

## <a id="std1"></a>STD1. What std is

std can grow where the language stays small, so it has its own design principles:

* **Names follow one pattern.** `sort` is to `reverse` as `sorted` is to `reversed`. Another
  language's name is used where it fits the pattern.
* **It earns its place.** A function belongs in std when the obvious way to write it by hand is
  wrong or slow.
* **It states its accuracy.** A numeric function says how exact it is, and is that exact.
* **Free when unused.** An import that is not called adds nothing to the program.
* **Plain VL.** std is written as a user would write it.

### <a id="std1-1"></a>**STD1.1** Importing from std

std is a set of modules that come with the `vl` program. You import from them as `std:<name>`:

```vl
import { join, split } from "std:str"

print(join(split("a,b,c", ","), "-")) // prints a-b-c
```

Nothing in std can be called by its plain name without an import ([modules.md
§M5.3](modules.md#m5-3)). Methods can ([STD1.2](#std1-2)).

A module that is not in the table in STD3 does not exist:

```vl
import { x } from "std:nope" // refused: Cannot resolve import "std:nope"
```

**What is not std.** What VL code cannot express is built into the compiler, as intrinsics with
names like `__name__`. Their module is `vl:intrinsics`, today with only those for numbers, and it is
not stable. std is where the promises are: it puts a function around an intrinsic where it promises
more, and re-exports it where it does not. A number intrinsic that does what an operator does is not
re-exported. Fewer names are planned to be there without an import ([modules.md
§M5.3a](modules.md#m5-3a)).

> Why: You can see in a file's imports every std name that it calls. Each import stays small, with one module
> for each subject. Code that you do not use is left out, so there is no reason to put more in one module.

### <a id="std1-2"></a>**STD1.2** std is ordinary VL

You call, import, rename and re-export its functions like those of any module
([modules.md](modules.md)).

**As methods.** A function whose first parameter is `self` can be called with a dot
([expressions.md §E11.4](expressions.md#e11-4), [modules.md §M5.4](modules.md#m5-4)):
- on a value of a type that its module declares:

```vl
import { Buffer } from "std:buffer"

const b = Buffer(8)
b.storeI32(0, 7)
print(b.loadI8(0)) // prints 7
```

- on a list, a string or a number, if it is in `std:array`, `std:str` or `std:math`, in that order:

```vl
print("a,b".split(",").length) // prints 2
```

- anywhere that it is in scope:

```vl
import { split } from "std:str"

print("x;y".split(";").length) // prints 2
```

> Why: You must be able to find every method: in scope, or in the one module that belongs to the value's
> type. No module declares lists, strings and numbers, so a std module takes that part.

### <a id="std1-3"></a>**STD1.3** What is built in

These need no import and are not std:
- `print` and the other names in [modules.md §M5.3](modules.md#m5-3);
- the intrinsics, such as `__trap__`;
- the built-in methods of lists, strings, maps and sets.

**Built-in methods only store and read.** Today they are `push`, `pop`, `clear`, `length`, the
index, and the operations of maps and sets.

**Everything else** that you can do with a built-in type is a std function. You need an import for it,
except for a call with a dot in these cases ([STD1.2](#std1-2)):
- on a list, a function from `std:array`;
- on a string, one from `std:str`;
- on a number, one from `std:math`.

```vl
import { includes } from "std:array"

const xs = [1, 2, 3]
print(xs.includes(2)) // prints true
```

A function with `self` that is in scope hides the built-in method with its name. One that is only in
the std module of the type does not ([expressions.md §E11.6](expressions.md#e11-6)).

> Why: Only what cannot be written in VL is built in. The rest is ordinary code that anyone can read, review
> and change.

> Status: partial: lists keep built-in `map`, `filter`, `slice` and `get`, and strings built-in `bytes`, `slice`, `cpAt`, `cpLen`, `isCharBoundary` and `charCodeAt`, with no import.

### <a id="std1-4"></a>**STD1.4** What `print` takes

`print` takes one value: an `i32`, `i64`, `u32`, `u64`, `f32`, `f64`, `boolean`, `string` or `null`. It also takes
a union if it takes every member:

```vl
const k = 1
const v: i32 | string = if k > 0 { 4 } else { "s" }
print(v) // prints 4
```

A list, map, record or function is refused, and so is a union with one. Print an element or a field,
or join a list into a string. To see a whole value while you write the program, use `debug` of `std:debug`:

```vl
print([1]) // refused: print expects one scalar or string value
```

```vl
const k = 1
const v: i32 | i32[] = if k > 0 { 4 } else { [1] }
print(v) // refused: print expects one scalar or string value
```

That it prints `null` and such unions will not change. That it refuses the others may.

**[planned]** `print` is removed ([modules.md §M5.3a](modules.md#m5-3a)). You can then write out
what a string takes in `\{…}` ([lexical.md §L7.3a](lexical.md#l7-3a)). That refuses a list, a map
and a function, and a record or `new` type without a `toString(self: T)` in the module that declares
it. It also refuses `null`, so for a `T | null` you write `e ?? "null"`. A union without a `toString`
of its own is refused if one of its members is, and only then.

> Why: VL has no text for a list or a record that is fit for users, only one for debugging, which may change. You
> write what you want.

## <a id="std2"></a>STD2. What std promises

### <a id="std2-1"></a>**STD2.1** The source says what a module does

The comments in a module's source are its contract. What a module can't do by its own code, because
the compiler checks it or the whole program takes part, is a rule in [STD3](#std3). The comment at
the top says what the module is for, how to import it and what it does not do. A section between the
exports says what several of them have in common, with examples. The one to four lines above each
`export` say what it does, what its arguments mean, what it returns, and what a caller must watch
out for. They are written for people who use VL.

`vl std --dump <dir>` writes the sources out. In a copy of VL's own repository they are in
`std/<name>.vl`.

### <a id="std2-2"></a>**STD2.2** One std for each compiler

Each `vl` program carries one std, and you cannot ask for another version. `vl std` says which std
is used, and `vl std --hash` names it.

If you work on std itself, `$VL_STD` can name a directory to use instead. A released `vl` says so on
standard error. If the directory does not exist, `vl` stops at once with an error that names it.

> Why: If `vl` took std from a directory that happens to be near, compiler and std might not fit together, and
> nobody would notice.

> Status: partial: a missing `$VL_STD` directory is accepted: `vl std` reports `0 modules`, and a program fails at its first `std:` import.

### <a id="std2-3"></a>**STD2.3** When a name goes away

A name in std is expected to stay, except those in [STD3.4](#std3-4). There is no way to mark a name
as going away, and no version keeps an old one.

If one has been removed, the error for the old name says what to use instead. These notes go at v1
([diagnostics.md](diagnostics.md)).

```vl
print(toString(42)) // refused: undeclared identifier 'toString'
```

```vl
import { toString } from "std:fmt"

print(toString(42) + "!") // prints 42!
```

**[planned]** The first such note is for `print`: "`print` was removed: write `stdout.writeLine(v)` with
`import { stdout } from "std:io"`". It is shown if the module has no `print` of its own.

> Why: Without the note, you would only read that the name does not exist, and would not think of a new name.

> Status: partial: the error for `space` read without an import does not say what to use instead.

### <a id="std2-4"></a>**STD2.4** Failures are values

A std function does not stop the program for a failure that can be expected. If something can be
missing, the result is `T | null`:

```vl
import { parseI32 } from "std:fmt"

print(parseI32("42") ?? -1) // prints 42
print(parseI32("4x") ?? -1) // prints -1
```

If it can fail for a reason, the result is `T | E`, and you test for the error `E` with `is`:

```vl
import { IoError, errnoName, readTextFile } from "std:fs"

const r = readTextFile("no/such/file.txt")
if r is IoError {
  print(errnoName(r.code)) // prints ENOENT (no such file or directory)
} else {
  print(r)
}
```

If std stops the program, that is a bug: in your program, such as an index out of range, or in std.
`panic` ([statements.md §S8.2a](statements.md#s8-2a)) stops it because your program reports a bug of
its own.

A std error type is an ordinary record and not a `new` type ([functions.md §T10.2](functions.md#t10-2)).

> Why: A missing file or a malformed number is normal, and the type makes you deal with it. Nobody can deal
> with a bug, so the program stops ([diagnostics.md §D6.1](diagnostics.md#d6-1)).

### <a id="std2-4a"></a>**STD2.4a** Results whose type you choose

If you choose the type of the result with a type argument, as in `fromJson<T>`
of `std:json`, a success is wrapped: `{ value: T } | E`. `E` has no field `value`.

`readJson<T>` of `std:http` is the exception: it gives `T | BadBody`, where `BadBody` is `{ badBody: JsonError }`, and
refuses a `T` that is a record with a field `badBody`, or a union with one.

> Why: With `T | E`, a `T` with all the fields of `E` would look like the error. `{ value: T }` and the error
> share no field, so `is` can tell them apart for every `T`. A `new` type would not help: it does not exist
> when the program runs, so its base type is refused as a `T`, and other types that are stored the same way
> would be taken for it. And with ordinary records, one `is` test works for the errors of every module.

### <a id="std2-5"></a>**STD2.5** Error types come with the module

If a function can fail with an error type from another std module, its own module exports that type
too. So one import is enough. `std:env`, `std:process` and `std:args` do this.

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

> Why: You need the type's name for the `is` test, and should not have to find out which module it is from.

### <a id="std2-6"></a>**STD2.6** Messages about std

`vl check` does not show you findings inside std, but it does show errors ([diagnostics.md
§D4.2](diagnostics.md#d4-2)).

### <a id="std2-7"></a>**STD2.7** Which hosts provide std

Some std modules need something from the host, such as files.

| host | provides |
| --- | --- |
| `vl run`, `vl test` | every std module but `std:c`, `std:net`, `std:signature`, `std:sqlite`, `std:timer`, `startProgram` and `onStop` of `std:process`, `await`, `onDone`, `serve` and `fetch` of `std:http`, `connect` of `std:websocket` and `background` of `std:thread` |
| `vl run --engine=node`, `bun`, `deno` or `js` | those of `vl run`, `std:timer`, `startProgram` and `onStop` of `std:process`, `await`, `onDone`, `fetch` of `std:http`, `connect` of `std:websocket` and `background` of `std:thread` |
| the JavaScript loader | `std:io`, `std:time`, `std:random`, `std:timer`, `std:task`, `fetch` of `std:http`, `connect` of `std:websocket` and `background` of `std:thread`, but not `std:c`, `std:fs`, `std:process`, `std:env`, `std:args`, `std:net`, `std:signature`, `std:sqlite` or `serve` of `std:http` |
| a program from `vl build --target=linux-x64` | every one; `fetch` of `std:http` needs the system's OpenSSL for `https:`, and so does `connect` of `std:websocket` for `wss:`, and `std:signature`; `std:sqlite` needs its SQLite |

Every other std module works on any host.

**A program needs a module from the host** if code that it can reach calls a host function of that
module. Importing the module only for a type, or for functions that do not use the host, needs
nothing.

**What a program can reach** ([diagnostics.md §D4.7](diagnostics.md#d4-7)) is at most its top-level
statements, its exports, and every function that those reach by name or by type. A compiler may
leave out code that it can prove never runs. A later compiler never leaves out less.

**If the host does not provide it**, the program is refused when it is loaded, or built where it
is a native one, and the error names the module. So the JavaScript loader refuses a program that
calls `readTextFile`, and names `std:fs`.

**To find this out while you build**, use `vl build --target=browser` or `--target=node`. They build for the JavaScript
loader, in a web page or in Node, and refuse such a program where your code uses the std module:

```text
[ERROR]: `readTextFile` needs `std:fs`, which a web page doesn't have: declare an `extern function` and have the page provide it
```

A program that only takes `errnoName` from `std:fs` builds, since that needs no host. Both targets refuse the same calls,
because the loader gives a program no more in Node than in a page; `vl run --engine=node` gives it more. What the program can
reach is decided before `-O` removes code. A program that is not refused becomes the same WebAssembly module as without a target.

**No std host function calls back into your program** before it returns. It runs none of the
program's exports, on every host, also on one that you write. What `std:timer`, `std:net`, `std:websocket`, `std:task` and `background` of `std:thread` call later,
std calls once the top-level code has ended, one call at a time.

> Why: A program that needs files can do nothing without them, so it is best to know before it starts, by the
> name of the module that you imported. A program that loads on a host today still loads there later, because
> what it can reach only gets smaller. Since no host function calls back before it returns,
> and std calls nothing until the top-level code has ended, you can call them while the program starts, before every
> variable has its value ([statements.md §S3.2a](statements.md#s3-2a)).

> Status: partial: `std:time` and `std:random` need their host functions as soon as anything is imported from them,
> also if it is not used, in a build without `-O`. A build for a target names the start of the file, not the `export`,
> where a program only exports a function of std again. On Windows, `isRunning` and `sendSignal` of `std:process` stop a program under `vl run`.

## <a id="std3"></a>STD3. The modules

`vl std --list` names them. What each exports is in its source, which `vl std --dump <dir>` writes out.

| module | for |
| --- | --- |
| `std:args` | the program's command-line arguments |
| `std:array` | list helpers, for any element type |
| `std:atomic` | reads and writes of an `i32` in a `Buf` that nothing can interrupt, and waits on one, for instances that share one memory |
| `std:base64` | base64 as in RFC 4648, with the standard alphabet and padding, and decoding of the alphabet for URLs |
| `std:buffer` | byte buffers, and records as rows of bytes in one |
| `std:bytes` | a `u8[]` of zeros, reading integers from one, hex text, and bytes as text |
| `std:c` | calling C libraries, whose functions and types the program declares. What C does is outside this spec: a wrong declaration may end the program or change any of its memory |
| `std:compress` | compressing bytes and back: gzip, zlib and bare DEFLATE |
| `std:copy` | copies of a value, as it is or with changes, and changes written into a record ([STD3.15](#std3-15)) |
| `std:date` | points in time, durations and calendar dates, conversion to and from UTC, and ISO 8601 text |
| `std:debug` | any value as text, for whoever writes the program |
| `std:env` | the environment that the program started with |
| `std:fmt` | numbers as text, and text as numbers |
| `std:fs` | files and directories |
| `std:hash` | SHA-256, HMAC-SHA-256, CRC-32, a fast 64-bit hash that is not for security, and comparison in constant time |
| `std:http` | requests to a server with `fetch`, and an HTTP server |
| `std:io` | the program's standard streams, to write to and read from |
| `std:json` | JSON as in RFC 8259: as a tree of values, the value at a path in it, read as a type, and written from a value |
| `std:map` | changing a map entry in place |
| `std:math` | trigonometric and hyperbolic functions, length, cube root, exp, log and pow, with the same results on every host; the number operations of [modules.md §M5.3](modules.md#m5-3) by their plain names (the bits of a NaN from one depend on the engine). `PI`, `INFINITY` and `NAN` are constants with the size of the place where they are used ([expressions.md §E9.1](expressions.md#e9-1)), and its functions take `f64` and `f32` |
| `std:net` | connections between programs over TCP and Unix sockets |
| `std:options` | long command-line options, read from a list of arguments |
| `std:panic` | stopping the program on a bug |
| `std:path` | POSIX-style paths as text: directory, file name, extension, joining |
| `std:regex` | finding, taking apart and replacing text by a pattern, built from parts or written as a regular expression |
| `std:process` | running other programs: wait for one, run it beside this one, or let it outlive this one; signals to a process; this program's id, directory and exit |
| `std:random` | a SplitMix64 generator that you can seed, and random bytes from the system |
| `std:simd` | vectors of 128 bits: four f32, or 16 u8, 8 u16, 8 i16 or 4 i32; its methods depend on the fields of the value |
| `std:signature` | checks of ECDSA P-256 and RSA signatures, by the system's OpenSSL |
| `std:sqlite` | databases in a file or in memory, by the system's SQLite |
| `std:stats` | median, percentiles and the like for a list of `f64` |
| `std:str` | string operations that are not built in |
| `std:task` | `Task`, work that runs already and gives its answer later; you import it only to write the type ([statements.md §S1.2a](statements.md#s1-2a)) |
| `std:test` | writing tests in VL, run by `vl test` |
| `std:thread` | loops whose calls may run on several threads at once, and long calls in the background ([STD3.16](#std3-16)) |
| `std:time` | the host's clock, and one that never goes back |
| `std:timer` | functions that are called later |
| `std:utf16` | strings as UTF-16 code units, and back |
| `std:utf8` | UTF-8 bytes to strings, checked or repaired |
| `std:websocket` | WebSockets, for an HTTP server and for a program that connects to one |

### <a id="std3-1"></a>**STD3.1** The same name in two modules

Two std modules can export functions with one name, if these are for different kinds of values. You
can import both, and a method call chooses by the value ([modules.md §M5.1a](modules.md#m5-1a)):

```vl
import { lastIndexOf } from "std:str"
import { lastIndexOf } from "std:array"

print("abcb".lastIndexOf("b")) // prints 3
print([1, 2, 1].lastIndexOf(1)) // prints 2
```

> Why: The choice is always clear, and each module can keep the names that people expect.

### <a id="std3-2"></a>**STD3.2** Re-exports in std

A re-export is the same function and not a copy. `split` from `std:fmt` is the `split` of `std:str`
([modules.md §M4.5](modules.md#m4-5)).

```vl
import { split } from "std:fmt"

print(split("a b", " ").length) // prints 2
```

std does not keep a second name for one of its operations. A re-export under the same name stays.

std has no function for what a string can do without an import. The bytes of a string `s` are
`s.bytes()`, and `s.length` is how many there are. Importing the older `encodeUtf8` or `utf8Length` is refused,
and the error says what to use instead ([STD2.3](#std2-3)):

```vl
import { encodeUtf8 } from "std:utf8" // refused: "encodeUtf8" is not exported by "std:utf8" — std has no `encodeUtf8` any more: use `s.bytes()`
```

> Why: With two names, you would have to learn that they mean the same.

### <a id="std3-3"></a>**STD3.3** What a wrong use of a buffer can change

Using a position outside a `Buf` of `std:buffer`, or a `Buf` after its release, is a bug that VL may not report. A read
gives whatever bytes are there, and a write changes them. They can belong to another buffer, also to one that a std module
uses, such as the output that `std:io` still holds. Outside the whole memory, both stop the program. Your variables, lists,
strings and records cannot change. They are not in this memory.

### <a id="std3-4"></a>**STD3.4** Names that may change

The exports of `std:test` that start with `vlt` are for `vl test` itself. You can import them, but
they may change or go without the note that [STD2.3](#std2-3) promises.

`std:seed`, with its `stdSmoke`, is gone:

```vl
import { stdSmoke } from "std:seed" // refused: Cannot resolve import "std:seed"
```

> Why: `vl test` must be able to import them, but a promise would fix something internal. It is not worth
> another level of visibility.

### <a id="std3-6"></a>**STD3.6** Writing to standard output and error

`std:io` has `stdout`, which `print` writes to as well, and `stderr`, for what is not the program's
output, such as errors and progress. Both are values of the type `Stream`, so you can pass one to a function.

```vl
import { stderr, stdout, writeLine } from "std:io"

stdout.writeLine(3) // prints 3
stderr.writeLine("working") // to standard error, not the output
```

For a string, a number or a `boolean`, `stdout.writeLine(v)` writes the same as `print(v)`. `print`
stays as the short form until step 2 of the io plan removes it. **[planned]** After that, writing to
`stdout` is the only way, and what the rules here say about `print` goes for `stdout`.

**[planned]** Only `std:io` can make a `Stream`.
`7 as Stream` elsewhere is refused.

> Why: A script whose output is read by another program needs a second stream for its messages. As a stream is
> a value, a function can take the place to write to.

> Status: partial: a `Stream` made elsewhere is accepted, and what is written to it is dropped.

### <a id="std3-6a"></a>**STD3.6a** When output is sent

**The order is kept.** What you write reaches the host in the order you wrote it, over both streams
and `print`, parts of lines included. On one terminal, the two streams appear in that order.

**The program may hold output back** and send it later. It sends everything it holds, of both streams:

- before it hands control to the host for anything else: a `print`, a call into `std:fs`,
  `std:process` or `std:env`, an `extern` or any other host function, a read of `stdin`, or `exit`;
- when a call that the host made into the program returns, and when the program ends;
- before the reason of a trap ([diagnostics.md §D6.1](diagnostics.md#d6-1));
- at `s.flush()`, of either stream;
- before a write to the other stream;
- after each write to `stderr`;
- at the end of each line written to standard output, if that is a terminal.

```vl
import { flush, stdout, write } from "std:io"

stdout.write("starting")
stdout.flush() // prints starting
```

> Why: Asking the host for each line is slow: holding lines back is about seven times as fast. Sending before
> anything else that the host does keeps all its work in your program's order, such as what an `extern`
> prints or a file write to `/dev/stdout`.

### <a id="std3-6b"></a>**STD3.6b** When output cannot be written, or input read

**To `stderr`:** what cannot be written is dropped. It never stops the program, and you are not
told.

**To `stdout`,** also by `print`: the program ends ([diagnostics.md §D5.1](diagnostics.md#d5-1)).
- If whatever reads the output has gone, as with a closed pipe, it ends without a message, with the
  exit code 141.
- Otherwise, as with a full disk, it gives the reason on standard error, with the exit code 1.

```vl
let i = 0
while i < 1000000 {
  print(i)
  i = i + 1
}
```

If you pipe the output of this program to `head -1`, `vl run` prints `0` and exits with 141. If you
send it to `/dev/full`, it writes `vl: cannot write the program's standard output: …` to standard
error and exits with 1.

**The failure shows when the output is sent**, so a program may go on for a while after the pipe was
closed.
- If it shows at `exit`, the code 141 or 1 replaces the one that you gave.
- If it shows before the reason of a trap, it is dropped, and the trap is reported as usual
  ([diagnostics.md §D6.1](diagnostics.md#d6-1)).

**If reading standard input fails,** the program ends with the reason on standard error and the exit
code 1. A read never traps, and never gives you an error.

> Why: A failed message must not become a failure itself. When nobody reads the output any more, the program
> stops, so `vl run gen.vl | head` ends. 141 is what a shell reports in that case, and it is an exit code so
> that every engine can give it. It replaces the code of `exit`, because without holding output back, the
> program would have stopped at the write. It does not replace a trap, because a bug must not be hidden.

### <a id="std3-15"></a>**STD3.15** Changes to a record

`clone`, `with` and `assign` of `std:copy` take changes for a value `x`. No other function checks an argument like this.
In a record, the changes give some of its fields:
- A record that leaves out a field of the one that is there is merged into it: what it leaves out keeps its value,
  also a field that can be `null`. The same goes for one whose inner record leaves out a field.
- Any other value replaces the old one and goes in as it is. So `world.clone({ player: world.units[1] })` has that very
  unit as its player.
- A whole record that exists already has to fit its field as anywhere. It is refused if it stores a field differently, as an
  `i32` for an `f64`, unless that field is `readonly` ([records.md §T4.5](records.md#t4-5)).
- A record of a `new` type is never merged into one of another type, and replaces one only with `as`
  ([functions.md §T10.2](functions.md#t10-2)).
- A list, a map, a set, a union and a record that may be `null` are never merged, so the changes give them whole. If `x` itself is
  no record, the changes are its new value for `clone` and `with`, and `assign` refuses it.
- Changes for `x` itself are merged also if they give every field: `clone` and `with` make a new record, and `assign` writes `x`.
- `assign` refuses a change that would replace a `readonly` field.

Each value has to fit its field, and an error is at the field, or at the
argument where the changes are a variable. Changes cannot name a field that the record does not have, also not in a
variable. Only a whole record that replaces a field may have more fields ([records.md §T4.6](records.md#t4-6)).

```vl
import { clone, with } from "std:copy"

type Unit = { hp: i32, pos: { x: f64, y: f64 } | null }
const base: Unit = { hp: 10, pos: null }
const a = base.clone({ hq: 0 }) // refused: this object literal sets `hq`, which Unit does not declare
const b = base.clone({ hp: "x" }) // refused: field `hp`: expected i32, got "x"
const c = base.with({ pos: { x: 5 } }) // refused: this object literal leaves out `y`
```

```vl
import { clone } from "std:copy"

const base: { pos: { x: f64, y: f64 } } = { pos: { x: 1, y: 2 } }
const v: { x: i32, y: i32 } = { x: 7, y: 8 }
const b = base.clone({ pos: v }) // refused: they store field `x` differently
```

The changes can also be a variable or a parameter without a type.

> Why: Merging stops at a union and at `null`, because there may be no record to merge into. No type says "any of these
> fields". A function of yours takes them as a parameter without a type.

> Status: partial: a call with the changes first, as `clone(changes: c, self: x)`, is refused for some changes that fit, and so
> may be changes in a variable that hold a function. In changes that are a variable or a parameter, and in a record that an
> `if` or a `match` gives, if it has some of the fields or holds one of a `new` type, what you write out has the type that it
> would have alone. So it may be refused where its field has another: `"b"` for `"a" | "b"`, `1` for a `u8`, `[1]` for an
> `f64[]`, a record for a `new` type, or a whole record with `1` for an `f64` or an `i32 | null`. Write it in the call of
> `clone`, `with` or `assign` itself, or give it its type first.

### <a id="std3-16"></a>**STD3.16** What a job of `std:thread` may do

`parallel`, `parallelInto` and `background` call a function, the job, which may run on another thread. The result of
a job rests only on its input, its number in a loop, and constants. So neither it nor a function that it calls may:

- write to the input, or to a variable outside the job;
- read a `let` of a module, or a `const` with a list, map, set or record that other code could write to;
- print, read a clock or a file, or call the host in any other way;
- ask whether an object of the input is one that a constant holds, by `===` or in an identity map, as it never is in a copy.

The input and the result hold no function, and a job that is a lambda uses no variable of the function around it. Otherwise a
job is a function as any other: it changes what it made, passes lambdas that use its variables to other functions, calls
itself, and calls `parallel`. It can't call `background`:

```vl
import { parallel } from "std:thread"

const LIMIT = 10
const scores = [[3, 12], [7, 8, 20]]
const tops = parallel(scores.length, scores, (all, i) => {
  const low = all[i].filter((x) => x < LIMIT + i)
  low.push(i)
  return low
})
print("\{tops[0].length} \{tops[1].length}") // prints 2 3
```

A call with any other function is refused, and the message says what the job does:

```vl
import { parallel } from "std:thread"

let bonus = 0
bonus += 1
function score(points: readonly i32[], i: i32): i32 { return points[i] + bonus }
print(parallel(2, [3, 4], score)[0]) // refused: `score` can't be a job: it reads `bonus`, which can change
```

The call names the function, holds a lambda, or has a value of which vl can tell which function it is, such as a `const` set to
a lambda. Where vl can't tell, the call is refused. That can happen with each variable, parameter or result that has a written
function type, since it may be any function:

```vl
import { parallel } from "std:thread"

function total(job: (i32, i32) => i32): i32 {
  let sum = 0
  for x in parallel(3, 1, job) { sum += x } // refused: a job has to be a function that the call names
  return sum
}
print(total((q, i) => q + i))
```

A function of yours can pass a job on if its parameter for the job has no type, or one with type parameters, and if vl can tell
which function it is given, as with a function's name or a lambda. Each call of it is then checked by itself:

```vl
import { parallel } from "std:thread"

function pair<R>(job: (input: i32, i: i32) => R): R[] {
  return parallel(2, 5, job)
}
print("\{pair((q, i) => q + i)[1]} \{pair((_q, i) => "no. \{i}")[1]}") // prints 6 no. 1
```

> Why: A program that is right on one thread is then right on any number of them, and a mistake shows when it is compiled.

> Status: partial: some functions that only calculate are refused, among them those that use `std:regex`.
