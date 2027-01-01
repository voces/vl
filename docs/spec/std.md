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

The comments in a module's source are its contract. What holds for one module alone is described
there. The comment at the top says what the module is for, how to import it and what it does not do. A section between
the exports says what several of them have in common, with examples. The one to four lines above each `export` say what it
does, what its arguments mean, what it returns, and what a caller must watch out for. They are
written for people who use VL.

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

`readJson<T>` of `std:http` ([STD3.13b](#std3-13b)) is the exception: it gives `T | JsonError`, and refuses a `T` that is
a record whose field names include all of `JsonError`'s or are all among them, or a union with one.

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
| `vl run`, `vl test` | every std module but `std:net` ([STD3.12](#std3-12)), `std:timer` ([STD3.11](#std3-11)) and `serve` of `std:http` ([STD3.13](#std3-13)) |
| `vl run --engine=node`, `bun`, `deno` or `js` | those of `vl run` and `std:timer`, but not `std:wasm` |
| the JavaScript loader | `std:io`, `std:time`, `std:random` and `std:timer`, but not `std:fs`, `std:process`, `std:env`, `std:args`, `std:wasm`, `std:net` or `serve` of `std:http` |
| a program from `vl build --target=linux-x64` | every one but `std:wasm` |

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
program's exports, on every host, also on one that you write. What `std:timer` and `std:net` call later,
std calls once the top-level code has ended, one call at a time ([STD3.11](#std3-11)).

> Why: A program that needs files can do nothing without them, so it is best to know before it starts, by the
> name of the module that you imported. A program that loads on a host today still loads there later, because
> what it can reach only gets smaller. Since no host function calls back before it returns,
> and std calls nothing until the top-level code has ended, you can call them while the program starts, before every
> variable has its value ([statements.md §S3.2a](statements.md#s3-2a)).

> Status: partial: `std:time` and `std:random` need their host functions as soon as anything is imported from them,
> also if it is not used, in a build without `-O`. A build for a target names the start of the file, not the `export`,
> where a program only exports a function of std again.

## <a id="std3"></a>STD3. The modules

`vl std --list` names them. What each exports is in its source, which `vl std --dump <dir>` writes out.

| module | for |
| --- | --- |
| `std:args` | the program's command-line arguments |
| `std:array` | list helpers, for any element type |
| `std:atomic` | reads and writes of an `i32` in a `Buf` that nothing can interrupt, and waits on one, for instances that share one memory |
| `std:base64` | base64 as in RFC 4648, with the standard alphabet and padding |
| `std:buffer` | byte buffers, and records as rows of bytes in one |
| `std:bytes` | a `u8[]` of zeros, reading integers from one, hex text, and bytes as text |
| `std:compress` | compressing bytes and back: gzip, zlib and bare DEFLATE |
| `std:date` | points in time, durations and calendar dates, conversion to and from UTC, and ISO 8601 text |
| `std:debug` | any value as text, for whoever writes the program |
| `std:env` | the environment that the program started with |
| `std:fmt` | numbers as text, and text as numbers |
| `std:fs` | files and directories |
| `std:hash` | SHA-256, HMAC-SHA-256, CRC-32, a fast 64-bit hash that is not for security, and comparison in constant time |
| `std:http` | an HTTP server ([STD3.13](#std3-13)) |
| `std:io` | the program's standard streams, to write to and read from |
| `std:json` | JSON as in RFC 8259: as a tree of values, the value at a path in it, read as a type, and written from a value |
| `std:map` | changing a map entry in place |
| `std:math` | trigonometric and hyperbolic functions, length, cube root, exp, log and pow, with the same results on every host; the number operations of [modules.md §M5.3](modules.md#m5-3) by their plain names (the bits of a NaN from one depend on the engine). `PI`, `INFINITY` and `NAN` are constants with the size of the place where they are used ([expressions.md §E9.1](expressions.md#e9-1)), and its functions take `f64` and `f32` |
| `std:net` | connections between programs over TCP and Unix sockets ([STD3.12](#std3-12)) |
| `std:options` | long command-line options, read from a list of arguments |
| `std:panic` | stopping the program on a bug |
| `std:path` | POSIX-style paths as text: directory, file name, extension, joining |
| `std:regex` | finding, taking apart and replacing text by a pattern, built from parts or written as a regular expression |
| `std:process` | running another program, and this program's id and exit |
| `std:random` | a SplitMix64 generator that you can seed, and random bytes from the system |
| `std:simd` | vectors of 128 bits: four f32, or 16 u8, 8 u16, 8 i16 or 4 i32; its methods depend on the fields of the value |
| `std:stats` | median, percentiles and the like for a list of `f64` |
| `std:str` | string operations that are not built in |
| `std:test` | writing tests in VL, run by `vl test` |
| `std:time` | the host's clock, and one that never goes back |
| `std:timer` | functions that are called later ([STD3.11](#std3-11)) |
| `std:utf16` | strings as UTF-16 code units, and back |
| `std:utf8` | UTF-8 bytes to strings, checked or repaired |
| `std:wasm` | loading a WebAssembly module into this program |
| `std:websocket` | WebSockets for an HTTP server ([STD3.14](#std3-14)) |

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

**[planned]** Only `std:io` can make a `Stream`, and only `std:wasm` a `WasmModule` or a `WasmInstance`.
`7 as Stream` elsewhere is refused.

> Why: A script whose output is read by another program needs a second stream for its messages. As a stream is
> a value, a function can take the place to write to.

> Status: partial: a `Stream`, `WasmModule` or `WasmInstance` made elsewhere is accepted, and what is written to such a
> `Stream` is dropped.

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

### <a id="std3-11"></a>**STD3.11** Calling a function later

`after(ms, f)` from `std:timer` calls `f` once, `ms` milliseconds from now. `every(ms, f)` calls it every
`ms` milliseconds, the first time `ms` from now. Both return a `Timer`, and `f` receives it.

```vl
import { after, every } from "std:timer"

let n = 0
every(1000, (t) => {
  n += 1
  if n == 3 { t.cancel() }
})
after(500, (_) => { print("half a second") })
print("first")
```

**When the calls come.** Nothing that is called later runs while the top-level code does. Once that has
ended, std makes the calls, of `std:timer` and `std:net` alike:
- one at a time, each to its end, so no call comes while another one waits;
- a timer never before its time, and timers that are due in the order of their times, and of their
  making where these are equal;
- until no timer is left and no listener or connection of `std:net` is open. Then the program ends. A
  connection that was ended counts as open until the other side has closed too, but, once everything is
  sent, for 2 seconds at most ([STD3.12b](#std3-12b)).

In a program that JavaScript loaded, the page can still call the exports after that ([STD3.11a](#std3-11a)).

`exit` and an error that stops the program end it at once.

**`t.cancel()`** ends the calls of a timer, also inside its own `f`. After the last call it does nothing.

**A call that comes late** doesn't move the later ones of `every`. Times that have passed by then are
skipped: `every(100, f)` behind code that runs for 250 milliseconds calls `f` at 250, 300 and 400.

**An `ms` below 0** counts as 0, and `every(0, f)` calls `f` again and again, with the other calls in between.

**`f` can't read a variable that has no value yet where `f` is written**
([statements.md §S3.2a](statements.md#s3-2a)), also where it would run later:

```vl
import { every } from "std:timer"

const t = every(50, (_) => { t.cancel() }) // refused: `t` may be read before its initializer runs
```

**Two functions named `every`**: if a file also imports that of `std:array`, one of them needs another name:
`import { every as repeat } from "std:timer"`.

> Why: Top-level code often makes several things that belong together, and a call before all of them are there
> would find some missing. `f` receives the timer, since it can't read the variable that `every` is to fill.

### <a id="std3-11a"></a>**STD3.11a** Timers under JavaScript

In a web page, and under Node, Bun or Deno, std makes the calls of [STD3.11](#std3-11) from the host's own event loop, in
the same order.

```vl
import { Timer, every } from "std:timer"

let t: Timer | null = null
let n = 0
export function start() {
  t?.cancel()
  t = every(1000, (_) => { n += 1; print("\{n}") })
}
export function stop() { t?.cancel() }
```

- **The first call** comes after the JavaScript loader's `load` has returned.
- **Exports** that the page calls by itself run between the calls, and may make and cancel timers. Timers that are due
  together may be called without a pause.
- **When no timer is left**, the page can still call the program's exports, and these may make new timers.
  `vl run --engine=node` ends then, as a native program does.
- **An error in a call** is reported like one in the top-level code, and std makes no more calls, also none of timers that
  an export makes later. The page can still call the exports.
- **An error in an export** goes to the page that called it, and the timers go on.
- **A browser may call later than asked:** timers that follow each other come at most about every 4 milliseconds, and in a
  tab that is hidden they may be late by a minute or more.

### <a id="std3-12"></a>**STD3.12** Connections to other programs

`listen(at, start)` from `std:net` takes connections from other programs, and `connect(at, start)`
makes one. `start` receives each connection and returns the functions to call for it. `connect` calls
`start` before it returns, and `listen` when a connection comes, as [STD3.11](#std3-11) says.

```vl
import { IoError, connect, listen } from "std:net"

const l = listen(
  { port: 9000 },
  (c) => ({ data: (bytes) => { c.send(bytes) } }),
)
if l is IoError { print(l.msg) }

connect({ port: 9000 }, (c) => {
  c.send("hello".bytes())
  return { data: (bytes) => { c.end() }, close: (error) => { print("over") } }
})
```

**The address** is a TCP port, `{ port, host }`, or the path of a Unix socket, `{ path }`.
- `host` is `localhost` if it is left out, which only programs on the same machine reach. Otherwise it is
  an IPv4 or IPv6 address in numbers. Listening at `0.0.0.0` or `::` takes connections from other machines.
  Listening at `localhost` takes IPv4 connections alone, and `::1` the IPv6 ones.
- Port 0 has the system choose one, which is the listener's `port`.
- A socket's file that no program listens at any more is replaced. Any other file is left, and is an error.
  To tell them apart, `listen` connects to a socket that is there, which a program that listens at it sees as
  a connection that ends at once.

**Errors** are of the type `IoError`. `listen` returns one. `connect` always returns the connection, and
`close` receives the reason if the other side can't be reached.

**`l.close()`** ends a listener, and removes the file of its Unix socket, unless another file has taken its
place. Its connections stay. `start` also receives the listener, as `(c, l) => …`.

Clients can connect as soon as `listen` has returned. They wait until the top-level code has ended. Those
that still wait when the listener is closed are refused.

> Why: Most programs want to serve their own machine first, and a port that is open to all by mistake is a
> danger.

### <a id="std3-12a"></a>**STD3.12a** What is called for a connection

`start` ([STD3.12](#std3-12)) returns these functions. Only `data` is required. They are called as
[STD3.11](#std3-11) says:

| function | called |
| --- | --- |
| `open()` | when `connect` has reached the other side |
| `data(bytes)` | with bytes that came; where one `send` ended doesn't show |
| `drained()` | when bytes had to wait, and all are sent |
| `close(error)` | once, when the connection is over, and nothing after it; `error` is `null` unless it broke |

Once the program has called `c.end()` or `c.drop()`, only `close` is called.

When the other side has sent everything and ends, the connection ends as by `c.end()`.

```vl
import { connect } from "std:net"

let n = 0
connect(
  { path: "log.sock" },
  (_) => ({
    open: () => { print("there") },
    data: (bytes) => { n += bytes.length },
    close: (error) => { print(error?.msg ?? "\{n} bytes") },
  }),
)
```

```vl
import { connect } from "std:net"

connect({ port: 1 }, (_) => ({ open: () => {} })) // refused: this object literal leaves out `data`
```

### <a id="std3-12b"></a>**STD3.12b** Sending, pausing and ending

- **`c.send(bytes)`** sends, and never waits. What the other side doesn't take yet is kept, and
  `c.unsent` counts it. There is no limit, so a program that sends much has to look at `c.unsent`. The list
  may be changed afterwards.
- **`c.end()`** closes the connection once everything is sent, and **`c.drop()`** at once. After either,
  `send` does nothing. There is no limit to how long the other side takes to read what is sent: if it
  reads nothing, the connection stays open until `c.drop()`.
- **Once everything is sent** after `c.end()`, `close` is called, and the other side has 2 seconds to close
  too, or until `c.drop()`. If it still sends after that, it may not receive the rest.
- **`c.pause()`** has `data` not called until **`c.resume()`**. That the other side has ended also shows only
  then, or if it has closed fully, after something is sent: then the connection is over, and what came during
  the pause is lost.

```vl
import { connect, listen } from "std:net"

listen({ port: 9000 }, (from) => {
  const to = connect(
    { path: "app.sock" },
    (_) => ({
      data: (bytes) => { from.send(bytes) },
      drained: () => { from.resume() },
      close: (_) => { from.end() },
    }),
  )
  return {
    data: (bytes) => {
      to.send(bytes)
      if to.unsent > 1000000 { from.pause() }
    },
    close: (_) => { to.end() },
  }
})
```

> Why: `send` that waited would stop every other connection. A limit would have to throw bytes away or end the
> connection, which only the program can choose.

### <a id="std3-13"></a>**STD3.13** An HTTP server

`serve(options)` from `std:http` starts a server. Its `request` is a function from a request to a response:

```vl
import { JsonError, Request, Response, json, serve, text } from "std:http"

type Note = { title: string, stars: i32 }
const notes: Note[] = []

function app(q: Request): Response | JsonError {
  if q.path != "/notes" { return text("nothing here", status: 404) }
  if q.method == "GET" { return json(notes) }
  if q.method != "POST" { return text("GET or POST", status: 405) }
  const note = q.readJson<Note>()
  if note is JsonError { return note } // the client gets status 400 and the reason
  notes.push(note)
  return json(note, status: 201)
}

const server = serve({ port: 8080, request: app })
print("http://localhost:\{server.port}")
```

- **`serve` returns at once.** `request` is called as [STD3.11](#std3-11) says, for one request at a time, and the
  program stays until the server is closed and its connections are over.
- **A returned `JsonError`** is answered with status 400 and its path and message, such as `/stars: missing member`.
- **`port` and `host`** are those of `listen` ([STD3.12](#std3-12)): without a `host`, only programs on the same
  machine reach the server. If the port can't be opened, the program ends with exit code 1 and the reason.
- **`server.close()`** takes no more connections, and ends those that wait for a request. On each of the others, the first
  request that has begun to come is still answered. What is left after `requestSeconds` ends, except
  connections that were handed over ([STD3.13b](#std3-13b)).
- **The requests of one connection** are answered in their order, also if they come at once.
- **An error that stops the program** in `request` stops the whole server.

Clients speak HTTP/1.1, or 1.0 with one request for each connection. For `HEAD`, `request` gets the method `"GET"`, and
the client gets the headers of the response alone. So a handler can't tell the two apart. `serve` answers `Expect: 100-continue` before the body comes.

A handler can't read the variable that `serve` is to fill ([STD3.11](#std3-11)). One that closes its server takes
another variable:

```vl
import { Server, close, serve, text } from "std:http"

let running: Server | null = null
running = serve(
  {
    port: 8080,
    request: (q) => {
      if q.path == "/stop" { running?.close() }
      return text("bye")
    },
  },
)
```

> Why: Nearly every test of a server needs only its function, which takes a value and gives one. A server that
> went on without an answer to one request would hide the bug. A `HEAD` asks for what `GET` would give, and a handler that
> tests only for `"GET"` would take it for something else.

### <a id="std3-13a"></a>**STD3.13a** What a server refuses

A request that two programs could read in two ways is refused, and never repaired. `serve` answers with a status
and the reason, and ends the connection:

| request | status |
| --- | --- |
| a first line that isn't a method, an address and a version with one space between them, or an address that begins neither with `/` nor as `http://` or `https://` with a host, or has a `#` (`OPTIONS` may also have `*`) | 400 |
| a line that ends in a line feed or a carriage return alone, not in both; a header that goes on in the next line; a space before its colon; a control character | 400 |
| two of one of the headers `Authorization`, `Content-Range`, `Content-Type`, `From`, `If-Modified-Since`, `If-Range`, `If-Unmodified-Since`, `Max-Forwards`, `Origin`, `Proxy-Authorization`, `Range`, `Referer` or `User-Agent` | 400 |
| `Content-Length` twice, not a whole number, or beside `Transfer-Encoding` | 400 |
| a `Host` that comes twice, that is neither empty nor a host, that differs from the one in a whole address, or that is missing in HTTP/1.1 | 400 |
| a path, query or header that is not UTF-8, or a `%` without two hexadecimal digits | 400 |
| a `Transfer-Encoding` that doesn't end in `chunked`, or in HTTP/1.0, or chunks that are not right, with their extensions and the headers behind them | 400 |
| an `Expect` other than `100-continue`, in HTTP/1.1 | 417 |
| a `Transfer-Encoding` with another coding before `chunked`; the method `CONNECT` | 501 |
| a version of HTTP other than 1.1 and 1.0 | 505 |

`limits` changes how much a client may take. Each is at least 1, `bodyBytes` at least 0, and anything else stops the
program. What is left out is as here:

| limit | without it | past it |
| --- | --- | --- |
| `headerBytes` | 16384 for the first line and the headers together, and for what stands beside the chunks of a body, without the first 16 bytes or more for each chunk | status 431, or 414 for the first line alone |
| `bodyBytes` | 1048576 | status 413 |
| `headerSeconds` | 60 from the first byte until the headers are there | status 408 |
| `requestSeconds` | 300 until the body is there | status 408 |
| `requestSeconds` | as counted below, 300 for a client to read all that waits for it, or 1000 bytes a second of it | the end |
| `idleSeconds` | 75 without a request | the end |
| `connections` | 10000 sockets at once | see below |

More than 100 headers are refused with status 431, whatever `limits` says, and so are more than 100 behind a body in chunks.

**How fast a client has to read** is counted by what the system takes for it. The system keeps some megabytes on their way,
and tells of them only in large steps. So a client that gets a response of many megabytes may need several thousand
bytes a second. If yours are slower, set `requestSeconds` higher.

**When the last of `connections` is taken**, the server makes room before the next client comes:
- It ends some connections that have had no request for about 2 seconds or longer.
- If there are none, new clients wait, and each response ends its connection.
- A connection also counts after its end, until the client has closed it too, or for 2 seconds.

The system has a limit of its own on the files and connections of a program, often 1024 (`ulimit -n`). At that limit, connections
without a request are ended too, but a handler can open no file. So set `connections` below it.

**How much memory clients can take** follows from these limits: for each connection about twice `bodyBytes`, and 1 MB and a
response that it has yet to read. A WebSocket has limits of its own ([STD3.14](#std3-14)). For a server that everyone can reach,
set `connections` to what the machine has room for.

```vl
import { RequestError, readRequest } from "std:http"

function told(head: string): string {
  const r = readRequest("\{head}\r\n\r\n".bytes())
  if r == null { return "more has to come" }
  return if r is RequestError { "\{r.status} \{r.msg}" } else { r.request.path }
}
print(told("GET /a HTTP/1.1\r\nHost: x")) // prints /a
print(told("GET /a HTTP/1.1")) // prints 400 no `host` header
print(told("GET /a HTTP/1.1\r\nHost: x\r\nRange: a\r\nRange: b")) // prints 400 two `range` headers
```

> Why: Two programs that disagree about where a request ends let one client put a request into another's
> connection. Without limits, one client can take all the memory.

### <a id="std3-13b"></a>**STD3.13b** Requests and responses

**A `Request`** has `method`, `path`, `query`, `headers`, `body` and `target`:
- `path` and `query` are decoded: `/a%20b?c=d+e` gives `"/a b"`, and `"d e"` for `c`. `target` is as it was sent.
  `query` has the first value of a name, and `q.queryAll(name)` gives all. A `path` may hold `..`, control characters and,
  from `%2F`, a `/` inside a part, so it is no safe file name.
- `headers` has the names in lower case. Values sent under one name are joined with `, `, and those of `cookie` with `; `.
- `body` is the bytes, all of them. `q.readText()` gives `string | Utf8Error`.
- `q.readJson<T>()` gives `T | JsonError`, and takes `strict`, by the rules of `fromJson` of `std:json`. Bytes that
  aren't UTF-8 are a `"syntax"` error. A record `T` is refused if it has all of the fields `at`, `kind`, `path` and `msg`, or no
  others, and so is a union with one: an error could be taken for it, or it for an error ([STD2.4a](#std2-4a)). `readJson`
  doesn't look at the content type. So a server that knows its users by cookies has to check `q.headers["content-type"]` or
  `origin` itself.
- There is no address of the client. A proxy in front can send it in a header.

```vl
import { testRequest } from "std:http"

type Place = { at: i32, kind: string, path: string, msg: string }
const q = testRequest("POST", "/places?near=a&near=b", "[1, 2]")
print("\{q.path} \{q.queryAll("near").length}") // prints /places 2
const p = q.readJson<Place>() // refused: `readJson` gives `T | JsonError`, and this record has only field names of a `JsonError`
```

**A `Response`** is a record with `status`, `headers`, `cookies` and `body`, which is bytes. `text(body)` and `json(value)`
make one, both with `status` by name, and `text` also with `contentType`:

```vl
import { Response, json, text } from "std:http"

const page = text("<p>hi</p>", contentType: "text/html; charset=utf-8")
const made = json([1, 2], status: 201)
made.headers["location"] = "/lists/7"
const headers = Map<string, string>()
headers["content-type"] = "image/gif"
const image: Response = {
  status: 200,
  headers,
  cookies: [],
  body: [71, 73, 70],
}
```

Write header names in lower case. Each of `cookies` is sent as a `set-cookie` header of its own. `serve` adds the length
and the date. If the program has made a mistake, the client gets status 500, and stderr says why:
- `json` gets a value that JSON can't hold, such as a NaN.
- The response can't be sent. Its status isn't 200 to 599, or 101 with `takeOver`. Or it has a body with status 204, 205 or 304. Or a
  header has a name with other characters than HTTP allows, a control character in its value, the name of another in upper
  case, or the name `content-length`, `connection`, `transfer-encoding` or `date`, which only `serve` sets.

**A response can hand the connection over** to another protocol, as `upgrade` of `std:websocket` does
([STD3.14](#std3-14)). It has the field `takeOver`, which may be left out, status 101, no body, and a header `upgrade` that names
a protocol which the request's `upgrade` names too. Otherwise the client gets status 500. `serve` sends the headers and calls
`takeOver` with a `RawConnection`, a record of the functions `send`, `unsent`, `end` and `drop`. From then on it calls what
`takeOver` gave: `data`, and where they are there `drained`, `close` and, once a second, `everySecond`.

```vl
import { Request, Response, serve, text } from "std:http"

function app(q: Request): Response {
  if q.headers["upgrade"] != "echo" {
    return text("only for echo", status: 400)
  }
  const headers = Map<string, string>()
  headers["upgrade"] = "echo"
  return {
    status: 101,
    headers,
    cookies: [],
    body: [],
    takeOver: (c) => ({ data: (bytes) => { c.send(bytes) } }),
  }
}
const _ = serve({ port: 8080, request: app })
```

- The time limits of `serve` no longer count, but the connection counts among `connections`. `server.close()` leaves it
  open, and the program with it.
- `q.headers` has `upgrade` only if `connection` names it too, and never for `HEAD` or HTTP/1.0.
- **Two responses can't be compared** with `==` or `toEqual`, since a function has no value to compare. Compare their fields.

**For tests**, on any host:
- **`testRequest(method, target, body)`** makes a request, with a `host` and, if there is a body, a `content-length`. It
  stops the program where `serve` would refuse the first line. The length of the body isn't checked.
- **`readRequest(bytes)`** reads one from the bytes that a client would send, with the limits of
  [STD3.13a](#std3-13a). It gives `{ request, used }`, where `used` is how many bytes it takes, a `RequestError`,
  `{ status, msg }`, or `null` if more has to come.

Both keep the method `HEAD`, which `serve` gives to `request` as `GET`.

> Why: Asking for a content type would refuse what many tools send. But a page on another site can send text to a
> server without the browser asking first, which matters where the browser adds cookies.

### <a id="std3-14"></a>**STD3.14** WebSockets

A WebSocket is a connection that stays open after an HTTP request, and both sides send messages at any time. In a handler
of `serve` ([STD3.13](#std3-13)), `upgrade(q, start)` from `std:websocket` gives the response that opens one:

```vl
import { Request, Response, serve, text } from "std:http"
import { Socket, upgrade } from "std:websocket"

const players = IdentitySet<Socket>()

function app(q: Request): Response {
  if q.path != "/play" { return text("nothing here", status: 404) }
  const name = q.query["name"] ?? "guest"
  return upgrade(q, (s) => {
    players.add(s)
    s.send("welcome, \{name}")
    return {
      message: (m) => {
        if !(m is string) { s.close(1003, "text only"); return }
        for p in players { p.send("\{name}: \{m}") }
      },
      close: (_) => { players.delete(s) },
    }
  })
}

const _ = serve({ port: 8080, request: app })
```

- **`start`** is called once the response is sent, with the `Socket`. It gives what to call: `message` with a `string` or a
  `u8[]`, as the client sent it, and `close` once, when the socket has ended. Each may be left out. Neither is called
  inside a call of `s.send` or `s.close`.
- **`s.send(message)`** sends a `string` or a `u8[]`, and never waits. What the client hasn't taken yet is kept, and
  `s.unsent()` gives the number of its bytes. So a game can skip a client that is behind. Bytes of a `string` that aren't
  UTF-8 are sent as U+FFFD.
- **`s.close(code, reason)`** says goodbye after what is sent already. No message comes any more, and `send` does nothing.
  The connection ends when the client has answered, or 2 to 3 seconds after all has left. `code` is 1000 if left out. It may
  be 1000 to 1003, 1007 to 1014 but not 1010, 3000 to 3999 for a registered meaning, or 4000 to 4999 for one of your own.
  Another one stops the program. A `reason` is cut after 123 bytes.
- **`close` gets a `Closed`**, `{ code, reason }`. Both are the client's, with 1005 if it gave no code, or what a client was
  sent that broke a rule of the protocol. If the connection ended without a goodbye, the code is 1006, and the
  reason says why as far as it is known.
- **Cookies and headers** can be added to the response, such as `sec-websocket-protocol` where the client offers protocols.
- `std` answers pings, and joins the parts of a split message.

**A request that can't be taken** gets a response as any other: status 426 if it asks for no WebSocket of version 13, 400 if
its key is wrong, and 403 for a page of another website. That is a request whose `origin` neither has the host and port of
`host`, nor is in `origins`. One without `origin` is taken, since every browser sends it. Behind a proxy that changes `host`,
`origins` has to have the public address:

```vl
import { Request, serve } from "std:http"
import { upgrade } from "std:websocket"

// The page comes from another port while it is developed.
const dev = ["http://localhost:5173"]
const app = (q: Request) => upgrade(q, (s) => ({ message: (m) => { s.send(m) } }), origins: dev)
const _ = serve({ port: 8080, request: app })
```

`limits` changes what a client may take. Each is at least 1, and anything else stops the program:

| limit | without it | past it |
| --- | --- | --- |
| `messageBytes` | 1048576 for one message | the client gets code 1009 |
| `unsentBytes` | 16777216 that still wait when another message is sent | the connection ends at once, with 1006 |
| `pingSeconds` | 30 from one ping to the next | if nothing came from the client in this time, the connection ends, with 1006. While bytes wait for it, it has to take all of them in this time instead, or 1000 bytes a second |

The system itself keeps some megabytes on their way to a client, and tells of them only in large steps. So for slow
clients that get much at once, set `pingSeconds` higher.

An app with sockets is tested as any other, on any host: `app` gives the response, and `start` isn't called:

```vl
import { testRequest } from "std:http"
import { upgrade } from "std:websocket"

const q = testRequest("GET", "/play")
print(upgrade(q, (_) => ({})).status) // prints 426
q.headers["upgrade"] = "websocket"
q.headers["sec-websocket-version"] = "13"
q.headers["sec-websocket-key"] = "dGhlIHNhbXBsZSBub25jZQ=="
q.headers["origin"] = "http://localhost"
print(upgrade(q, (_) => ({})).status) // prints 101
q.headers["origin"] = "https://other.example"
print(upgrade(q, (_) => ({})).status) // prints 403
```

> Why: A browser lets each page open a WebSocket to each server and sends the user's cookies along, so a server that
> took every page would let other websites act for its users. Functions for `message` and `close`, and not a loop that waits,
> are what `std:net` and `std:timer` have too.
