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
or join a list into a string. To see a whole value while you write the program, use `debug`
([STD3.6c](#std3-6c)):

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

The comments in a module's source are its contract. The one at the top says what the module is for,
how to import it and what it does not do. The one to four lines above each `export` say what it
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
([STD3.10](#std3-10)), a success is wrapped: `{ value: T } | E`. `E` has no field `value`.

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
| `vl run`, `vl test` | every std module but `std:net` ([STD3.12](#std3-12)), `std:timer` ([STD3.11](#std3-11)), `serve` of `std:http` ([STD3.13](#std3-13)) and `connect` of `std:websocket` ([STD3.14](#std3-14)) |
| `vl run --engine=node`, `bun`, `deno` or `js` | those of `vl run`, `std:timer` and `connect` of `std:websocket`, but not `std:wasm` ([STD3.8](#std3-8)) |
| the JavaScript loader | `std:io`, `std:time`, `std:random`, `std:timer` and `connect` of `std:websocket`, but not `std:fs`, `std:process`, `std:env`, `std:args`, `std:wasm`, `std:net` or `serve` of `std:http` |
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
program's exports, on every host, also on one that you write. What `std:timer`, `std:net` and `std:websocket` call later,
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
| `std:buffer` | byte buffers ([STD3.3](#std3-3)) |
| `std:bytes` | a `u8[]` of zeros, reading integers from one, hex text, and bytes as text |
| `std:compress` | compressing bytes and back: gzip, zlib and bare DEFLATE |
| `std:copy` | copies of a value, as it is or with changes, and changes written into a record ([STD3.15](#std3-15) to [STD3.15c](#std3-15c)) |
| `std:date` | points in time, durations and calendar dates, conversion to and from UTC, and ISO 8601 text |
| `std:debug` | any value as text, for whoever writes the program ([STD3.6c](#std3-6c)) |
| `std:env` | the environment that the program started with |
| `std:fmt` | numbers as text, and text as numbers |
| `std:fs` | files and directories |
| `std:hash` | SHA-256, HMAC-SHA-256, CRC-32, a fast 64-bit hash that is not for security, and comparison in constant time |
| `std:http` | an HTTP server ([STD3.13](#std3-13)) |
| `std:io` | the program's standard streams, to write to ([STD3.6](#std3-6)) and read from ([STD3.7](#std3-7)) |
| `std:json` | JSON as in RFC 8259: as a tree of values, the value at a path in it ([STD3.9](#std3-9)), read as a type ([STD3.10](#std3-10)), and written from a value ([STD3.10a](#std3-10a)) |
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
| `std:thread` | loops whose calls may run on several threads at once ([STD3.16](#std3-16) to [STD3.16b](#std3-16b)) |
| `std:time` | the host's clock, and one that never goes back |
| `std:timer` | functions that are called later ([STD3.11](#std3-11)) |
| `std:utf16` | strings as UTF-16 code units, and back |
| `std:utf8` | UTF-8 bytes to strings, checked or repaired |
| `std:wasm` | loading a WebAssembly module into this program ([STD3.8](#std3-8)) |
| `std:websocket` | WebSockets, for an HTTP server and for a program that connects to one ([STD3.14](#std3-14)) |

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

### <a id="std3-3"></a>**STD3.3** Byte buffers

A `Buf` from `std:buffer` is a fixed number of bytes that you read and write by position, as
integers and floats of a size that you choose:

```vl
import { Buffer, loadI32, storeI32 } from "std:buffer"

const b = Buffer(8)
storeI32(b, 4, 42)
print(loadI32(b, 4)) // prints 42
print(b.length) // prints 8
```

The host can read and write the same bytes. What they mean is up to your program. You can describe
them with a `flat` record ([records.md §T4.8](records.md#t4-8)).

- **`loadI32`, `storeI32` and the others like them do not check the position.**
- **`window`, `storeBytes`, `loadBytes` and the functions for rows ([STD3.3a](#std3-3a))** check it, and stop the program if it is out of range.
- **`Buffer(n)`** stops the program if `n` is negative or the memory cannot hold `n` more bytes:

```vl
import { Buffer } from "std:buffer"

const n = 0 - 1
print(Buffer(n).length) // traps
```

- **`bufferRelease(mark)`** makes every buffer invalid that was made after `mark`. `mark` is what `bufferMark()`
  gave.

**Using a position outside the buffer, or a buffer after its release,** is a bug that VL may not report:

- **A read** gives whatever bytes are there.
- **A write** changes them. They can belong to another buffer, also to one that a std module uses, such as the
  output that `std:io` still holds.
- **Outside the whole memory**, both stop the program. Where the memory ends is not fixed.
- **Your variables, lists, strings and records** cannot change. They are not in this memory.

The checks of `window` and the others are against the buffer's own length, so they do not notice a release. A
buffer that you make later can get the same bytes, and it then starts with what was in them. A new buffer holds
zeros only if nothing has written to its bytes before.

```vl
import {
  Buffer,
  bufferMark,
  bufferRelease,
  loadI32,
  storeI32,
} from "std:buffer"

const mark = bufferMark()
const old = Buffer(8)
storeI32(old, 0, 7)
bufferRelease(mark)
const b = Buffer(8)
print(loadI32(b, 0)) // prints 7
storeI32(old, 0, 9)
print(loadI32(b, 0)) // prints 9
```

> Why: Running out of memory here is a bug. A buffer is for temporary use, and a correct program releases it
> with `bufferMark` and `bufferRelease`. If `Buffer` could fail with a value, every caller would have to
> deal with something that a correct program never sees.

### <a id="std3-3a"></a>**STD3.3a** Records in a byte buffer

`storeRows<T>` copies the fields of each record in a list into a buffer, as one row of bytes each. The host,
or another thread that shares the memory, can then read them there.
`loadRows<T>` makes new records from such rows:

```vl
import { Buffer, loadI32, loadRows, rowSize, storeRows } from "std:buffer"

type Unit = { name: string, x: f32, y: f32, hp: i32 }
type Shown = { x: f32, y: f32, hp: i32 }
const units: Unit[] = [
  { name: "a", x: 1.5, y: 2.0, hp: 90 },
  { name: "b", x: 3.5, y: 4.0, hp: 80 },
]

const b = Buffer(units.length * rowSize<Shown>())
storeRows<Shown>(b, 0, units)
print(loadI32(b, 12)) // prints 80

const copies = loadRows<Shown>(b, 0, 2)
copies[0].hp = 1
print(units[0].hp) // prints 90
```

- **`T` says what is copied.** The records can have more fields, which are left out. `storeRows` and the loads
  always need `T`. If you leave it out of `storeRow`, it is the type of the argument, with all its fields:
  `storeRow` takes the row as a `T`, so that `storeRow<u8>(b, 0, 7)` can store a plain number.
- **Read rows with the type that wrote them.** The bytes do not say what they are.
- **`rowSize<T>()`** is the size of a row in bytes, and the rows follow each other without a gap. For a `flat` type
  it is `T.size`.
- **`storeRow` and `loadRow`** copy one record at a byte position.
- **The order of the fields** is the byte order of their names, as in a walk ([functions.md §T9.12](functions.md#t9-12)):
  `hp`, `x`, `y` above. For a `flat` type it is the declared order, so `T.f` is where field `f` starts
  ([records.md §T4.8](records.md#t4-8)). There is nothing between two fields, so a field can start at a position
  that is not a multiple of its size.
- **A field** is a number type, a `new` type over one, or a record of such fields, which is laid out in place.
  Anything else is refused. `T` can also be a number type itself, so `storeRows<u16>` copies a list of them.
  The list has to hold that type: an `i32[]` goes into `f64` rows as `xs.map((x): f64 => x)`.
- **Rows that are not wholly inside the buffer** stop the program, and nothing is written.

```vl
import { rowSize } from "std:buffer"

print(rowSize<{ x: f32, alive: boolean }>()) // refused: a row holds numbers, and records of numbers
```

```vl
import { Buffer, storeRows } from "std:buffer"

const units = [{ x: 1.5, hp: 90 }]
storeRows(Buffer(64), 0, units) // refused: cannot infer type parameter `T`
```

Rows are copies. Changing a record does not change its row, nor the other way around.

> Why: A record and its bytes cannot be one thing, because records are shared, hold other records, and can have
> types that not every byte pattern fits. So copying is a step that you can see.

> Status: partial: a `new` type is refused, both for a field and as `T`, and so is loading a record that has no
> fields or holds such a record. A list written in the call of `storeRows` is refused where an `f32` field has both
> `1.5` and `2`: write `2.0`.

### <a id="std3-4"></a>**STD3.4** Names that may change

The exports of `std:test` that start with `vlt` are for `vl test` itself. You can import them, but
they may change or go without the note that [STD2.3](#std2-3) promises.

`std:seed`, with its `stdSmoke`, is gone:

```vl
import { stdSmoke } from "std:seed" // refused: Cannot resolve import "std:seed"
```

> Why: `vl test` must be able to import them, but a promise would fix something internal. It is not worth
> another level of visibility.

### <a id="std3-5"></a>**STD3.5** Running another program

`runProgram(cmd, args)` from `std:process` runs another program and waits for it to end. No shell is
used. You get its exit code, what it wrote to its two output streams, and the CPU time that it took.
An `IoError` means that it never ran.

```vl
import { IoError, errnoName, runProgram } from "std:process"

const r = runProgram("cat", [], stdin: "hi".bytes())
if r is IoError { print("no cat") } else { print(r.stdout.length) } // prints 2

const bad = runProgram("cat", [], env: [{ name: "A=B", value: "x" }])
if bad is IoError { print(errnoName(bad.code)) } // prints EINVAL (invalid argument)
```

**Three more parameters** can be left out. Pass them by name, as above. `null`, their default, means
"as in this program", except for `stdin`:

| parameter | what it does |
| --- | --- |
| `cwd` | the directory that it starts in |
| `stdin` | the bytes that it can read; with `null` or an empty list, its input is at the end at once |
| `env` | a list of `{ name, value }`, applied in order to a copy of this program's environment; a later one with the same name wins, and `null` removes the variable |

This program's own environment never changes.

**`cpuMicros`** is the CPU time, user and system together, in millionths of a second. It is `null`
if the host cannot measure it, so you must test for that. The field will stay.

**Errors:**
- `EINVAL` for an empty command or `cwd`, a `name` in `env` that is empty or contains `=`, and a NUL
  byte anywhere.
- `ENOENT` or `ENOTDIR` for a `cwd` that does not exist or is not a directory.

> Why: Input, environment and directory belong to one run, so you pass them with the call and can see them
> there. `env` is a list, because the order is yours to choose. `stdin` is bytes, so it need not be UTF-8.
> `null` for a time that was not measured cannot be mistaken for a fast one.

### <a id="std3-6"></a>**STD3.6** Writing to standard output and error

`std:io` has `stdout`, which `print` writes to as well, and `stderr`, for what is not the program's
output, such as errors and progress. Both are values of the type `Stream`, a `new i32`
([functions.md §T10.2](functions.md#t10-2)), so you can pass one to a function.

```vl
import { stderr, stdout, write, writeLine } from "std:io"

type Meters = new f64
function toString(self: Meters): string { return "\{self as f64} m" }
const m: Meters = 2.5
stdout.write("length: ")
stdout.writeLine(m) // prints length: 2.5 m
stderr.writeLine("used the default unit") // to standard error, not the output
```

- **`s.write(v)`** writes `v` as text, and nothing after it.
- **`s.writeLine(v)`** writes the text and a new line.
- **`s.writeBytes(b)`** writes the bytes of a `u8[]`, and nothing after them. A host that takes text
  reads them as UTF-8.
- **`s.flush()`** sends what is held ([STD3.6a](#std3-6a)). It returns nothing:

```vl
import { flush, stdout } from "std:io"

const r = stdout.flush() // refused: `.flush(…)` returns no value (`void`), so it cannot initialize `r`
```

**What `v` can be.** Exactly what a string takes in `\{v}`, and it is written in the same way
([lexical.md §L7.3a](lexical.md#l7-3a)). A value of a declared type, a `new` type too, needs a
`toString(self: T)` in its module:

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

For a string, a number or a `boolean`, `stdout.writeLine(v)` writes the same as `print(v)`. `print`
stays as the short form until step 2 of the io plan removes it. **[planned]** After that, writing to
`stdout` is the only way, and what the rules here say about `print` goes for `stdout`.

**The bytes are sent as they are.** If you cut a string in the middle of a character, the host gets
those bytes.

**[planned]** Only `std:io` can make a `Stream`. `7 as Stream` elsewhere is refused.

> Why: A script whose output is read by another program needs a second stream for its messages. As a stream is
> a value, a function can take the place to write to. Values look the same there as in a string.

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

### <a id="std3-6b"></a>**STD3.6b** When output cannot be written

**To `stderr`:** what cannot be written is dropped. It never stops the program, and you are not
told. The same goes for a write to `stdin` ([STD3.7](#std3-7)) or to a `Stream` that `std:io` did
not make. `flush` does nothing on those two.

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

> Why: A failed message must not become a failure itself. When nobody reads the output any more, the program
> stops, so `vl run gen.vl | head` ends. 141 is what a shell reports in that case, and it is an exit code so
> that every engine can give it. It replaces the code of `exit`, because without holding output back, the
> program would have stopped at the write. It does not replace a trap, because a bug must not be hidden.

### <a id="std3-6c"></a>**STD3.6c** Showing any value while you debug

`inspect(x)` from `std:debug` gives the text of any value. `debug(x)` writes that text to standard error, with the
place and the source text of `x`, and gives `x` back.

```vl
import { inspect } from "std:debug"

type User = { name: string, hp: i32, items: string[] }
const u: User = { name: "Ann", hp: 3, items: ["bow"] }
print(inspect(u)) // prints { hp: 3, items: ["bow"], name: "Ann" }
print(inspect("a\nb")) // prints "a\nb"
```

```vl
import { debug } from "std:debug"

function area(w: i32, h: i32): i32 { return debug(w * h) } // to standard error: main.vl:3: w * h = 12
print(area(3, 4)) // prints 12
```

**Both take every value.** Only a `toString` that they call can fail ([STD3.6d](#std3-6d)).

**Each call of `debug` writes one line**, always in the form `file:line: source text = value`. So `debug(1)` writes
`1 = 1`. Of a value with a text of more than 4,000 bytes it writes the start, `…` and the rest's size, as in
`… (8210 more bytes)`. `inspect` gives much more of it ([STD3.6d](#std3-6d)).

```vl
import { debug } from "std:debug"

type Note = { text: string }
function toString(self: Note): string { return self.text }
const n: Note = { text: "a\nb" }
print("\{debug(n)}".length) // to standard error: main.vl:6: n = a\nb
// prints 3
```

**A call of `debug` is a warning** ([diagnostics.md §D3.1](diagnostics.md#d3-1)), so that it is not left in a finished
program. A call of `inspect` is not.

> Why: `\{x}` and `print` take only values whose text someone has decided on, so a record with a password does not end
> up in a log by accident. While you look for a bug you want to see everything. That has a name of its own, so a reader
> sees which of the two is meant.

> Status: partial: an empty list, map or set is refused if nothing in the program says what it holds. Write its type.

### <a id="std3-6d"></a>**STD3.6d** How `inspect` writes a value

| value | text |
| --- | --- |
| a number, `boolean` or `null` | `3`, `NaN`, `true`, `null` |
| a string | in quotes, with escapes: `"a\nb"` |
| a list | `[1, 2]` |
| a record | `{ hp: 3, name: "Ann" }`, with the fields in the order of a walk ([functions.md §T9.12](functions.md#t9-12)) |
| a map or a set | `Map { "a": 1 }`, `Set { 1, 2 }`, and so for `IdentityMap` and `IdentitySet` |
| a value of a `new` type | as the value it holds |
| a function, or a vector | `<function>`, `<vector>` |

**A type's own `toString` writes its values** ([lexical.md §L7.3a](lexical.md#l7-3a)), also inside another value. So what
a type hides in a string is hidden here too:

```vl
import { inspect } from "std:debug"

type Password = new string
function toString(self: Password): string { return "***" }
print(inspect({ user: "ann", pw: "secret" as Password })) // prints { pw: ***, user: "ann" }
```

- That of a declared union also writes its members in a wider union, as a `Secret` in a `Secret | null`.
- A union that has no `toString` of its own is written by that of another union with the same members, or of one inside
  it, if there is one. So `inspect` can use a `toString` that `\{x}` does not. If two fit, which one is not promised.
- A `toString(self: T)` that calls `inspect(self)` calls itself without end. Call `inspect` on the fields there.

**The type of `x` decides.** Fields that it does not name are not shown, and a value that you pass on as another type is
written as that type. If a test rules out some of a union's own members, its `toString` no longer writes the value, and
what it hides is shown. Ruling out a type beside the union changes nothing, nor does ruling out `null`, unless one member
is all that is left.

**The text is one line.** A line end or another control character that a `toString` gives is written as an escape, such
as `\n`. A `\` in it stays as it is.

**A long value is cut off with `…`:** a record inside itself, whatever is more than 100 levels deep, and the rest after
about a million bytes, counted before escapes.

```vl
import { inspect } from "std:debug"

type Node = { v: i32, next: Node | null }
const n: Node = { v: 1, next: null }
n.next = n
print(inspect(n)) // prints { next: …, v: 1 }
```

**The text is for reading.** It may change with any release, so do not read it back or compare it. To store a value,
use JSON ([STD3.10a](#std3-10a)).

> Why: A string is in quotes also by itself, since `debug` would not show an empty one otherwise.

### <a id="std3-7"></a>**STD3.7** Reading standard input

`stdin` from `std:io` is the program's input: a pipe, a file or a terminal. A read waits until there
is input or it has ended.

- **`s.readLine()`** gives the next line without its ending, `\n` or `\r\n`. It gives `null` at the
  end. An empty line is `""`, and a last line without `\n` is still a line. A `\r` anywhere else is
  kept.
- **`s.readAll()`** gives everything that is left, and `""` at the end.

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

With `a\r\n\nb` piped to it, this program prints `3`, for the lines `a`, `""` and `b`.

```vl
import { readLine, stdin } from "std:io"

const t: string = stdin.readLine() // refused: `t`: expected string, got string | null
```

**Both read on from the same place**, so a `readLine` and then a `readAll` give the input in order.

**The bytes are kept as they are**, also if they are not UTF-8. So `length` counts the bytes that
were read ([types.md §T1.7](types.md#t1-7)).

**Output is sent first** ([STD3.6a](#std3-6a)), so a question is on the screen before the program
waits for the answer.

**If reading fails**, the program ends with the reason on standard error and the exit code 1
([diagnostics.md §D5.1](diagnostics.md#d5-1)). A read never traps, and never gives you an error.

**There is nothing to read:**
- from `stdout`, `stderr` or a `Stream` that `std:io` did not make;
- under `vl test` and `vl run --batch`;
- under `vl run`, if the program's own source came from standard input;
- in the JavaScript loader, unless you give it the `stdin` option.

```vl
import { readAll, readLine, stdin, stdout } from "std:io"

print(stdin.readLine() == null) // prints true
print(stdin.readAll() == "") // prints true
print(stdout.readAll() == "") // prints true
```

What you write to `stdin` is dropped.

> Why: A script reads its input by line or whole. `null` at the end keeps an empty line apart from the end, and
> dropping `\r\n` makes a file from Windows read the same. The bytes are not checked, so a program can pass
> on text that it does not understand. `readTextFile` in `std:fs` differs, and gives `EILSEQ`. If a failed
> read looked like the end of the input, you would never know, and an error to test for at every read would
> always be handled in the same way.

### <a id="std3-8"></a>**STD3.8** Running a WebAssembly module

`std:wasm` loads a WebAssembly module, the guest, into your program and calls its exports.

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

| function | what it does |
| --- | --- |
| `compileWasm(bytes)` | checks and compiles a module |
| `instantiateWasm(m, kind)` | makes an instance with its own state, and runs its start function; for `kind`, see [STD3.8a](#std3-8a) |
| `callWasm(i, name, args)` | calls an export that takes only `i32`s and gives one `i32` |
| `callWasmVoid` | the same for an export that gives nothing |
| `pushWasmCodePoints(i, name, text)` | calls an export that takes one `i32`, once for each code point of `text` |
| `readWasmBytes(i, len, at, args)` | collects the bytes that one export gives the number of and another gives one by one |
| `readWasmGlobal(i, name)` | reads an exported `i32` or `i64` global, as an `i64` |
| `dropWasm(i)` | frees an instance |

**If the guest fails**, you get a `WasmError` ([STD2.4](#std2-4)). Its `kind` is `compile`, `link`,
`trap`, `export` or `value`:

```vl
import { WasmInstance, callWasm } from "std:wasm"

function answer(i: WasmInstance): i32 {
  return i.callWasm("answer", []) // refused: return: expected i32, got i32 | WasmError
}
```

**A trap in the guest does not stop your program** ([diagnostics.md §D6.1](diagnostics.md#d6-1)),
and you can go on using the instance. The reason that a `"program"` guest gives is the `msg` of the
error. It is not written to your standard error.

**Using an instance after it was dropped**, or an instance or module that never existed, is a bug in
your program and stops it.

**Hosts.** `vl run` and `vl test` provide this module. `vl run --engine=node`, `bun`, `deno` or `js`
and the JavaScript loader refuse a program that calls into it ([STD2.7](#std2-7)).

**[planned]** Only `std:wasm` can make a `WasmModule` or a `WasmInstance`. `7 as WasmInstance`
elsewhere is refused.

> Why: VL's own tools use this to run a compiler over many programs. So a trap is a value, and the instance can
> still be used after it. `pushWasmCodePoints`, `readWasmBytes` and the kind `"program"` move a whole text or
> module across, and read the globals of a program after it has run, which neither `callWasm` nor `runProgram`
> can do in one step.

> Status: partial: a module `vl build` writes still imports `print`'s functions, through which a guest's `__trap__` reason reaches the `msg`, and an instance or module made elsewhere is accepted.

### <a id="std3-8a"></a>**STD3.8a** What the guest can import

The `kind` that you give to `instantiateWasm` says what the guest's imports are connected to. If the
guest imports something else, you get a `link` error that names it.

**`"none"`** provides nothing.

**`"program"`** is for a program that VL built. It provides `print` and the streams of `std:io`:
- Its standard input is empty.
- Its standard output is kept. `wasmStdout(i)` gives the bytes written since the instance was made,
  its start function included. Each `print` is one line in it, as `vl run` prints it.
- Its standard error goes to your program's.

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

**`"recorder"`** provides every import that is a function `(i32) -> ()`, and records the values it
is called with. An import of another type gives a `link` error. `wasmRecorded(i)` gives the
different values since the instance was made, its start function included, from low to high. All
imports share one set. How often and in what order the values came is not kept.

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

**If the start function traps**, you get a `trap` error and no instance. What it wrote to standard
output is lost.

`wasmStdout` stops the program for an instance that is not a `"program"`, and `wasmRecorded` for one
that is not a `"recorder"`. That is a bug in your program.

> Why: A recorder keeps a set and not a list, because the tool that uses it asks which values came. A list
> would grow with every call. A guest that reads input, or one whose output you read while it runs, would
> need a kind of its own. A trap in the start function loses the instance, as it does with `vl run`. Running
> that function later would need a second place that changes how a module starts. `print` and `stdout` are one
> stream ([STD3.6](#std3-6)), so the guest's `print` goes there too, until `print` is removed.

### <a id="std3-9"></a>**STD3.9** Finding a value in JSON

`at(j, ...path)` from `std:json` follows a path into a JSON value. A string names a member of an
object, and an `i32` an element of an array, counted from 0.

```vl
import { at, parseJson } from "std:json"

const j = parseJson("{\"hosts\":[{\"name\":\"a\"},{\"name\":\"b\"}]}")
const name = j.at("hosts", 1, "name")
if name is string { print(name) } // prints b
print(j.at("hosts", -1) == null) // prints true
```

- **It is `null`** if there is no such member or element, and always if `j` is a `JsonError`.
- **Without a path**, it is `j`.
- **You get the value itself**, not a copy.

```vl
import { at, parseJson } from "std:json"

const n: f64 = parseJson("[3]").at(0) // refused: `n`: expected f64, got Json
```

### <a id="std3-10"></a>**STD3.10** Reading JSON as a type

`fromJson<T>(text)` from `std:json` reads a JSON text as a `T`. `fromJsonValue<T>(j)`
does the same for a value that you already have, such as one that `at` found. The result is
`{ value: T } | JsonError` ([STD2.4a](#std2-4a)). If you give `fromJsonValue` a `JsonError`, you get
it back.

```vl
import { JsonError, at, fromJson, fromJsonValue, parseJson } from "std:json"

type Config = { port: u16, mode: "dark" | "light", host: string | null }
const c = fromJson<Config>(
  "{\"port\": 8080.0, \"mode\": \"dark\", \"extra\": 1}",
)
if c is JsonError { print(c.msg) } else { print(c.value.port) } // prints 8080
const d = fromJson<Config>("{\"port\": 1, \"mode\": \"dim\"}")
if d is JsonError { print("\{d.kind} \{d.path}") } // prints mismatch /mode
const e = fromJson<Config>("{\"prot\": 1}", strict: true)
if e is JsonError { print("\{e.kind} \{e.path}") } // prints unknown /prot
const f = fromJson<Config>("{\"port\": 65536, \"mode\": \"dark\"}")
if f is JsonError { print("\{f.path}: \{f.msg}") }
// prints /port: expected a whole number that fits `u16`, found 65536
const j = parseJson("{\"ports\": [80, null]}")
if j is JsonError { print(j.msg) } // `at` would make it `null`
const p = j.at("ports").fromJsonValue<i32[]>()
if p is JsonError { print("\{p.path}: \{p.msg}") }
// prints /1: expected a whole number that fits `i32`, found null
```

**What `T` can be:**
- `string`, `boolean`, `i32`, `i64`, `f64`, `f32`, a small integer such as `u8` ([types.md §T1.3](types.md#t1-3)),
  `null`, a literal, `Json`, and lists, maps with `string` keys and records of these;
- a union of these, such as `string[] | "auto" | null`, if JSON can tell its members apart.

Any other `T` is refused at the call: a `new` type, a `u32`, a `u64`, a `Set` or a function, also as a part of `T`.

**Unions.** The text decides which member it is. So a union can have only one number type, one list type, and
either one map type or any number of record types. A literal counts as its type, and a small integer as an `i32`: so
`1 | f64` and `u8 | f64` have two number types. `Json` counts as an `f64`, a `Json[]` and a `Map<string, Json>`.
The same type twice counts once, so `u8 | i32` is fine, but `u8[] | i32[]` has two list types.

For any two records, one of these must hold, or the union is refused at the call:
- **A literal tells them apart.** Both have a field of the same name whose type is a literal or a union of
  literals, without `null`; `boolean` does not count as one. The two have no value in common, and at least one
  of them is a single literal.
- **Each has a field of its own**, which the other lacks and which can't be `null`.

```vl
import { JsonError, fromJson } from "std:json"

type Added = { kind: "added", path: string }
type Renamed = { kind: "renamed", path: string, to: string }
const r = fromJson<Added | Renamed>(
  "{\"kind\": \"renamed\", \"path\": \"a\", \"to\": \"b\"}",
)
if r is JsonError { print(r.msg) }
else if r.value is Renamed { print(r.value.to) } // prints b
const s = fromJson<Added | Renamed>("{\"kind\": \"moved\", \"path\": \"a\"}")
if s is JsonError { print("\{s.kind} \{s.path}") } // prints mismatch /kind
```

```vl
import { fromJson } from "std:json"

type Person = { name: string, email: string | null }
type Company = { name: string, website: string | null }
const r = fromJson<Person | Company>("{\"name\": \"Ann\"}") // refused: JSON can't tell two records
```

An object is read as the one record whose literals it matches and whose needed members it has. The types of the
other fields do not count, and a member that is `null` counts as missing. An object that fits more than one record
is a `"mismatch"`. For an object that fits none, the error is `"missing"` if it matches a literal of exactly one
record, contradicts none of that record's literals, and only lacks members, and else `"mismatch"`.

```vl
import { JsonError, fromJson } from "std:json"

const r = fromJson<{ a: i32 } | { b: i32 }>("{\"a\": 1, \"b\": 2}")
if r is JsonError { print(r.msg) } // prints the value fits more than one record that the type lists
```

**Numbers:**
- **For an integer type or an integer literal**, the value counts and not how it is written:
  `8080.0` and `1e3` can be `i32`s, and `2.0` is read as the literal `2`. A fraction or a value out
  of range is an error, such as `256` for a `u8`.
- **An `f32`** is rounded from the `f64`. A number past its range is an error.
- **An `i64`** is read exactly by `fromJson`, since it looks at the text. `fromJsonValue` looks at
  the `f64` that a `Json` holds, which is already rounded, and gives an error for an `i64` past
  `2^53 - 1` in either direction.

**Objects:**
- A missing member is `null` if its field can be `null`, and otherwise an error.
- A member that the record has no field for is dropped.
- A name that comes twice is an error, as for `parseJson`.

**Strict reading.** Both functions have a parameter `strict`, which is `false` if you leave it out. Pass it
by name: with `strict: true`, a member that the record has no field for is an error. This holds for every record
inside `T`, also one in a list or a map. A map still takes any name and a `Json` any value, and nothing
else changes: `8080.0` can be an `i32` either way.

**What is shared.** A part that `fromJsonValue` reads as `Json`, or as a union of members of `Json` that has both
`Json[]` and `Map<string, Json>`, is that part itself and not a copy. Every other list, map and record is new.

**The error** is the first one found:
- **`kind`** is `"mismatch"` for a value that does not fit, `"missing"` for a missing member,
  `"unknown"` for a member that has no field, and otherwise one of `parseJson`'s. After any of these
  three, the rest of the text may not even be JSON.
- **`path`**, for these three, is a JSON Pointer to the value, or to where a missing member would be.
- **`at`** is the position in bytes of the value, of the unknown member's name, or of the object that
  lacks a member or is none of a union's records. From `fromJsonValue` it is 0.

If several things are wrong, the two functions may give different errors, because they look in a different
order:
- **`fromJson`** goes through the text, and looks for missing members at the end of each object.
- **`fromJsonValue`** takes one record at a time. With `strict: true` it first looks for members that the
  record has no field for. Then it goes through the fields, missing ones included, in the order of a field
  walk ([functions.md §T9.12](functions.md#t9-12)).

For a union of records, both first choose the record, so an error in that choice comes before one inside a field,
and in `fromJson` before a name that comes twice.
`fromJson` can choose by the first literal field in the text, and `fromJsonValue` looks at all of them, so the `path`
can differ if two literal fields disagree.

> Why: JSON numbers have no type, and programs write the same count as `8080`, `8080.0` or `8.08e3`. A missing
> member is `null` as in a record literal ([records.md §T4.4](records.md#t4-4)). An extra one is refused there but
> dropped here, because whoever wrote the text may have a newer version of the type. The price is that a
> misspelled optional member goes unnoticed, unless you pass `strict: true`. If a text fits several records of a
> union, reading it as the first would lose the fields of the others.

> Status: partial: a whole-number literal that does not fit an `i32` does not tell two records apart.

### <a id="std3-10a"></a>**STD3.10a** Writing a value as JSON

`toJson(x)` from `std:json` writes `x` as JSON text without spaces. The type of `x` says what is
written. The result is `string | JsonError`.

```vl
import { JsonError, toJson } from "std:json"

type User = { name: string, age: i32, tags: string[], boss: User | null }
const ann: User = { name: "Ann", age: 40, tags: ["a"], boss: null }
const t = toJson(ann)
if t is JsonError { print(t.msg) } else { print(t) }
// prints {"age":40,"boss":null,"name":"Ann","tags":["a"]}
const bad = toJson({ sizes: [1.5, 0.0 / 0.0] })
if bad is JsonError { print("\{bad.kind} \{bad.path}") } // prints nonfinite /sizes/1
ann.boss = ann
const ring = toJson(ann)
if ring is JsonError { print(ring.kind) } // prints depth
```

**What it takes:**
- every type that `fromJson` reads ([STD3.10](#std3-10));
- a union with several number types.

Any other type is refused at the call:

```vl
import { toJson } from "std:json"

type Meters = new f64
const m = 1.5 as Meters
const t = toJson(m) // refused: `toJson` writes strings, numbers
```

```vl
import { toJson } from "std:json"

type Person = { name: string, email: string | null }
type Company = { name: string, website: string | null }
const p: Person | Company = { name: "Ann", email: "a@b.c" }
const t = toJson(p) // refused: argument 1: JSON can't tell two records
```

A literal without records that has an empty list or map, or different ones, can say that it is a `Json`:

```vl
import { Json, JsonError, toJson } from "std:json"

const t = toJson<Json>(["a", [1, 2], ["x"], []])
if t is JsonError { print(t.msg) } else { print(t) } // prints ["a",[1,2],["x"],[]]
```

- **A record** has the members that its type names, in the byte order of their names, or for a `flat` type in the
  order that it declares. This order is provisional: it may change. A field that only the value has is left out. A
  field that is `null` is written as `null`.
- **A string** that is not valid UTF-8 has U+FFFD in place of each bad character.
- **A map** has its entries in the order of the map.
- **An `i64`** is written with all its digits. Some readers, such as JavaScript's, round a number past
  `2^53`.
- **An `f64` or `f32`** has the fewest digits that tell it from every other number of its type, and `-0.0` is `-0`.
- **A union** is written as the member that the value is, and nothing is added to the text. So test for an error
  first: in a `string | E`, an `E` is written like any record.
- **An error** has the `kind` `"nonfinite"` for a NaN or an infinity, `"depth"` for lists, maps and records
  nested more than 128 deep, such as a value that contains itself, and `"mismatch"` for a value that fits more than
  one record of a union, since it has the fields of both. `path` leads to the value, and `at` is 0.

If `fromJson` reads the text as the type of `x`, it gives a value with the same content, unless a string is not
valid UTF-8. In very rare cases an `f32` comes back as its neighbour, because `fromJson` rounds it from an `f64`.

> Why: Except for `flat` ones, records with the same fields in another order are one type, so the text cannot
> simply follow the order in which a type is written. JSON gives the order no meaning, and a map keeps one that
> you choose. A `null` field is written because a missing member and a `null` one are different texts. JSON has
> no way to refer to a value again, so a value that contains itself has no text.

> Status: partial: `toJson` refuses some unions of two records where a field, or one inside it, is `readonly` in one and
> has another number type in the other, such as `{ readonly n: f64 | string }` and `{ n: i32 | string }`, as a test
> between them is ([records.md §T4.9](records.md#t4-9)). The error names a line of `std:json` and not the call.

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
ended, std makes the calls, of `std:timer`, `std:net` and `std:websocket` alike:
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
- **WebSockets** that `connect` of `std:websocket` opened are called in the same way, and count as timers do below.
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
- `q.readJson<T>()` gives `T | JsonError`, and takes `strict`, by the rules of `fromJson` ([STD3.10](#std3-10)). Bytes that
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

**To connect to a server**, call `connect(url, start)`, in a web page, in Node and in a native program. `start` is called at
once and gives the same functions as for `upgrade`, and `open`, which is called once the server has agreed:

```vl
import { connect } from "std:websocket"

const s = connect(
  "ws://127.0.0.1:8080/play?name=Ann",
  (_) => ({
    open: () => { print("open") },
    message: (m) => {
      if m is string { print(m) }
    },
    close: (c) => { print("closed: \{c.code}") },
  }),
)
s.send("hello") // goes out once it is open
```

If there is no connection, or `s.close` comes before `open`, `close` gets 1006, and what was sent before is lost. `s.close` takes
only the codes 1000 and 3000 to 4999 here. A native program can't
open `wss:` addresses so far, and a page that came over `https:` can open no others. Only a native program keeps to
`messageBytes` and `pingSeconds`. In a page and in Node a server that broke a rule gives 1006.

> Why: A browser lets each page open a WebSocket to each server and sends the user's cookies along, so a server that
> took every page would let other websites act for its users. Functions for `message` and `close`, and not a loop that waits,
> are what `std:net` and `std:timer` have too.

### <a id="std3-15"></a>**STD3.15** Copying a value, with changes

`x.clone()` from `std:copy` is a copy of `x` all the way down. `x.clone(changes)` is a copy with some fields changed.
Neither writes `x`.

```vl
import { clone } from "std:copy"

type Unit = {
  hp: i32,
  pos: { x: f64, y: f64 },
  tags: string[],
  target: string | null,
}
const base: Unit = { hp: 10, pos: { x: 1, y: 2 }, tags: ["a"], target: "z" }
const a = base.clone()
a.pos.x = 9
print(base.pos.x) // prints 1
const b = base.clone({ hp: 0, pos: { x: 5 }, target: null })
print("\{b.hp} \{b.pos.x} \{b.pos.y} \{b.target == null}") // prints 0 5 2 true
```

**Changes.** In a record, the changes give some of its fields:
- A record that leaves out a field of the one that is there is merged into it: what it leaves out keeps its value,
  also a field that can be `null`. The same goes for one whose inner record leaves out a field.
- Any other value replaces the old one and goes in as it is. So `world.clone({ player: world.units[1] })` has that very
  unit as its player.
- A whole record that exists already has to fit its field as anywhere. It is refused if it stores a field differently, as an
  `i32` for an `f64`, unless that field is `readonly` ([records.md §T4.5](records.md#t4-5)).
- A record of a `new` type is never merged into one of another type, and replaces one only with `as`
  ([functions.md §T10.2](functions.md#t10-2)).
- A list, a map, a set, a union and a record that may be `null` are never merged, so the changes give them whole. If `x` itself is
  no record, the changes are its new value.

The result itself is always a new record. Each value has to fit its field, and an error is at the field, or at the
argument where the changes are a variable. Changes cannot name a field that the record does not have, also not in a
variable. Only a whole record that replaces a field may have more fields ([records.md §T4.6](records.md#t4-6)).

```vl
import { clone } from "std:copy"

type Unit = { hp: i32, pos: { x: f64, y: f64 } | null }
const base: Unit = { hp: 10, pos: null }
const a = base.clone({ hq: 0 }) // refused: this object literal sets `hq`, which Unit does not declare
const b = base.clone({ hp: "x" }) // refused: field `hp`: expected i32, got "x"
const c = base.clone({ pos: { x: 5 } }) // refused: this object literal leaves out `y`
```

```vl
import { clone } from "std:copy"

const base: { pos: { x: f64, y: f64 } } = { pos: { x: 1, y: 2 } }
const v: { x: i32, y: i32 } = { x: 7, y: 8 }
const b = base.clone({ pos: v }) // refused: they store field `x` differently
```

The changes can also be a variable or a parameter without a type, for a function that makes test values:

```vl
import { clone } from "std:copy"

const base = { hp: 10, name: "n" }
function unit(changes) { return base.clone(changes) }
print(unit({ hp: 3 }).hp) // prints 3
```

**What `clone` copies.** Every record, list, map and set that `x` holds, and the keys of maps, however far away: a unit
that refers to another is copied with that one. A value in the changes is not copied, so they can say where the copy ends.
A function is shared, with the variables that it uses, and a `Buf` is an address, so its bytes are shared. A record has the
fields that its type names: one that only the value has is left out, as in `toJson` ([STD3.10a](#std3-10a)), and then the
copy is not `==` to `x`.

```vl
import { clone } from "std:copy"

type Unit = { name: string, target: Unit | null }
const enemy: Unit = { name: "e", target: null }
const unit: Unit = { name: "u", target: enemy }
print(unit.clone().target === enemy) // prints false
print(unit.clone({ target: unit.target }).target === enemy) // prints true
```

> Why: Records are shared and can be written, so a copy of one level would still share what is inside it. Merging stops at a
> union and at `null`, because there may be no record to merge into. No type says "any of these fields", so only
> `clone`, `with` and `assign` ([STD3.15c](#std3-15c)) check changes like this. A function of yours takes them as a parameter without a type.

> Status: partial: a call with the changes first, as `clone(changes: c, self: x)`, is refused for some changes that fit, and so
> may be changes in a variable that hold a function. In changes that are a variable or a parameter, and in a record that an
> `if` or a `match` gives, if it has some of the fields or holds one of a `new` type, what you write out has the type that it
> would have alone. So it may be refused where its field has another: `"b"` for `"a" | "b"`, `1` for a `u8`, `[1]` for an
> `f64[]`, a record for a `new` type, or a whole record with `1` for an `f64` or an `i32 | null`. Write it in the call of
> `clone`, `with` or `assign` itself, or give it its type first.
> A value with a field whose type is a union of a list and a `readonly` list of the same elements cannot be copied.

### <a id="std3-15a"></a>**STD3.15a** What a value holds in two places, copied

A record, list, map or set that `x` holds in two places is one value in the copy by `clone` ([STD3.15](#std3-15)) too, and a
value may contain itself. So in a copied world, a unit's target is still one of its units:

```vl
import { clone } from "std:copy"

type Unit = { name: string, target: Unit | null }
const a: Unit = { name: "a", target: null }
const b: Unit = { name: "b", target: a }
a.target = b
const world = { units: [a, b] }
const copy = world.clone()
print(copy.units[0].target === copy.units[1]) // prints true
print(copy.units[1] === b) // prints false
```

A change that is merged into such a record shows in both places. A whole record replaces it only in the place that the
changes name:

```vl
import { clone } from "std:copy"

const p = { x: 1, y: 2 }
const t = { a: p, b: p }
print(t.clone({ a: { x: 5 } }).b.x) // prints 5
print(t.clone({ a: { x: 5, y: 2 } }).b.x) // prints 1
```

- If the changes merge two values into one field of such a record, either may count.
- An `IdentityMap` or `IdentitySet` finds the copies of its keys, and not the keys of the original.
- A chain of many thousand records, each in the one before, stops the program, as other functions that call themselves do.

> Status: partial: a value that two places give different types is copied once for each type, such as a list that one place
> has as `i32[]` and another as `readonly i32[]`, or a record that one place has with fewer fields. A record that is two members of a union of records, neither of which has
> all fields of the other, is copied as the first.

### <a id="std3-15b"></a>**STD3.15b** A value with changes, sharing the rest

`x.with(changes)` from `std:copy` gives `x` with the changes, merged as by `clone` ([STD3.15](#std3-15)). Only `x` and the
records on the way to a change are new. Everything else is shared with `x`, which is not written:

```vl
import { with } from "std:copy"

const state = { pos: { x: 1, y: 2 }, tags: ["a"] }
const next = state.with({ pos: { x: 5 } })
print("\{next.pos.x} \{next.pos.y} \{state.pos.x}") // prints 5 2 1
print(next.pos === state.pos) // prints false
print(next.tags === state.tags) // prints true
```

- If `x` has one record type, the result is a new record, also if no field gets another value.
- Each new record has only the fields that its type names, as with `clone`. A shared one keeps all of its own.
- A record that `x` holds in two places changes only in the place that the changes name.

> Why: `with` is for state that is replaced and never written, where `===` then finds what may have changed.

### <a id="std3-15c"></a>**STD3.15c** Changes written into a record

`x.assign(changes)` from `std:copy` writes the changes into `x` itself, and returns nothing. Use it to set several fields at
once, also further in, or to apply changes that a function gets as a parameter. For one field, write `x.hp = 0`.

The changes are read as by `clone` ([STD3.15](#std3-15)): a record that leaves out a field is merged into the one that is
there, so everything that holds that record sees the change:

```vl
import { assign } from "std:copy"

const unit = { hp: 10, pos: { x: 1, y: 2 } }
const pos = unit.pos
unit.assign({ hp: 0, pos: { x: 5 } })
print("\{unit.hp} \{pos.x} \{pos.y}") // prints 0 5 2
```

- The fields of `x` are always written, also if the changes name all of them. Further in, a record that gives every field, also
  in the records inside it, replaces the one that is there, which isn't written. So other names for the old record don't see the
  change, as when its only field is given. To write a record further in whatever the changes give, call `assign` on it:
  `unit.pos.assign({ x: 5, y: 6 })`.
- All changes are worked out before the first is written: `t.assign({ a: t.b, b: t.a })` swaps two fields.
- If `x` holds one record in two places and changes reach it through both, they are written one after the other, in an order
  that may change. Where both name a field, either may count. Where one replaces a record and the other is merged there, the
  merge may go into the old record or into the new one, which is the one that you gave.
- `x` needs one record type: a list, a union or a value that may be `null` is refused.
- After a test that narrows what the fields of `x` hold, as `x is { n: i32 }` for an `{ n: i32 | string }`, `x` can't be passed on
  ([narrowing.md §N1.2](narrowing.md#n1-2)), so `x.assign(…)` is refused. Don't copy `x`, as the error proposes, because the
  copy would get the changes. Test the field instead: `x.n is i32`. A test for `null` or for a member of a union is fine.

A change can't replace a `readonly` field. It can be merged into a record that such a field holds, if the fields that it
names there aren't `readonly`, as `t.at.x = 5` can be written. A record given whole may replace one that has `readonly`
fields, because the old one isn't written:

```vl
import { assign } from "std:copy"

const t: { readonly id: i32, readonly at: { x: i32, y: i32 } } = {
  id: 1,
  at: { x: 1, y: 2 },
}
t.assign({ at: { x: 5 } })
print(t.at.x) // prints 5
t.assign({ id: 2 }) // refused: `id` is read-only
t.assign({ at: { x: 5, y: 6 } }) // refused: `at` is read-only
```

> Why: `clone` and `with` may set a `readonly` field, because the record that they set it in is new. `assign` writes a
> record that others may hold, so it may do what an assignment may ([functions.md §T9.12b](functions.md#t9-12b)).

### <a id="std3-16"></a>**STD3.16** A loop over several threads

`parallel(n, input, job)` from `std:thread` gives the list of `job(input, i)` for each `i` from 0 until `n`, in that order.
Several threads may share the calls. The result doesn't depend on how many did:

```vl
import { parallel } from "std:thread"

type Unit = { x: f64, y: f64 }
type World = { units: readonly Unit[], reach: f64 }

function nearby(w: World, i: i32): i32 {
  const me = w.units[i]
  let n = 0
  for u in w.units {
    if (u.x - me.x).abs() + (u.y - me.y).abs() <= w.reach { n += 1 }
  }
  return n
}
const units: Unit[] = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 9, y: 9 }]
const counts = parallel(units.length, { units, reach: 3 }, nearby)
print("\{counts[0]} \{counts[1]} \{counts[2]}") // prints 2 2 1
```

- `job` is a function that only calculates ([STD3.16a](#std3-16a)).
- The jobs read a copy of `input` as `clone` makes it ([STD3.15](#std3-15)), from the time of the call. So a record in it
  has only the fields that its type names.
- Each result is a copy too, made on its own. Two results share no record, list, map or set, also where both jobs gave the
  same part of the input. What one result holds in two places is one value in it ([STD3.15a](#std3-15a)).
- `parallel` returns when all results are there. No other code of the program runs in the meantime.
- If a job stops the program, the program stops as in a loop: on the first such `i`, with the same message, once all jobs
  before it have ended.
- With an `n` of 0 or less, `job` isn't called, and the list is empty.
- When the program runs out of stack or memory isn't fixed ([diagnostics.md §D6.6](diagnostics.md#d6-6)). Copies and more
  threads can make that happen sooner.

> Why: How many threads there are differs from one computer to the next. A program that is right on one has to be right on
> all.

> Status: partial: all calls run on the thread of the caller. An input or a result that `clone` can't copy is refused with
> an error that points into `std`, and so is a job that gives no value.

### <a id="std3-16a"></a>**STD3.16a** What a job may do

The result of a job rests only on its input, its number and constants. So neither it nor a function that it calls may:

- write to the input, or to a variable outside the job;
- read a `let` of a module, or a `const` with a list, map, set or record that other code could write to;
- print, read a clock or a file, or call the host in any other way;
- ask whether an object of the input is one that a constant holds, by `===` or in an identity map, as it never is in a copy.

The input and the result hold no function, and a job that is a lambda uses no variable of the function around it. Otherwise a
job is a function as any other: it changes what it made, passes lambdas that use its variables to other functions, calls
itself, and calls `parallel`:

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

The call has to name the function or hold a lambda. A value of a written function type is refused, since it may be any
function:

```vl
import { parallel } from "std:thread"

function total(job: (i32, i32) => i32): i32 {
  let sum = 0
  for x in parallel(3, 1, job) { sum += x } // refused: a job has to be a function that the call names
  return sum
}
print(total((q, i) => q + i))
```

A function of yours can pass a job on if its parameter for the job has no type, or one with type parameters. Each call of it
is then checked by itself.

> Status: partial: some functions that only calculate are refused, among them those that use `std:regex`.

### <a id="std3-16b"></a>**STD3.16b** Writing results to the items of a list

`list.parallelInto(input, job)` from `std:thread` writes the result of `job(input, i)` to item `i` of `list`, for each item:

```vl
import { parallelInto } from "std:thread"

type Unit = { name: string, x: f64, vx: f64 }
const units: Unit[] = [{ name: "a", x: 1, vx: 2 }, { name: "b", x: 5, vx: -1 }]
units.parallelInto({ units, dt: 0.5 }, (w, i) => {
  const u = w.units[i]
  return { x: u.x + u.vx * w.dt }
})
print("\{units[0].name} \{units[0].x} \{units[1].x}") // prints a 2 4.5
```

- If the job's result type is a record, each item has to be one too. The result sets the fields that this type names, and the
  item keeps the others and stays the same record. A field that the item's type lacks or has as `readonly` is an error.
- With any other result type, also a union or `Unit | null`, the result takes the item's place in the list.
- Nothing is written until all results are there. So `input` may hold the list, and each job sees every item as it was.
- The writes go in the order of the list. A record that is in the list twice keeps the later result.

```vl
import { parallelInto } from "std:thread"

type Unit = { name: string, hp: i32 }
const units: Unit[] = [{ name: "a", hp: 3 }]
units.parallelInto(2, (q, _i) => ({ mana: q })) // refused: no field 'mana' on Unit
```

A result is a copy ([STD3.16](#std3-16)), with all that it holds. So an item can't get a reference to another item this way.
Give its place in the list or its id instead:

```vl
import { parallelInto } from "std:thread"

type Unit = { hp: i32, target: Unit | null }
const units: Unit[] = [{ hp: 5, target: null }, { hp: 5, target: null }]
units.parallelInto(units, (us, i) => ({ target: us[1 - i] }))
print(units[0].target === units[1]) // prints false
```

> Why: Every job sees the same input and the caller alone writes, so the order in which the jobs ran never shows.
