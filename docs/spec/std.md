# The standard library

This chapter says what std is, how a program reaches it, and what kind of promise it makes.
It does not restate std's API. Each module's own source is the contract for that module
([STD2.1](#std2-1)), and the table in STD3 is only an index of what each module exports.

## <a id="std1"></a>STD1. What std is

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
import { stdout } from "std:io"
import { join, split } from "std:str"

stdout.writeLine(join(split("a,b,c", ","), "-")) // prints a-b-c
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
import { stdout } from "std:io"
import { Buffer } from "std:buffer"

const b = Buffer(8)
b.storeI32(0, 7)
stdout.writeLine(b.loadI8(0)) // prints 7
```

```vl
import { stdout } from "std:io"
stdout.writeLine("a,b".split(",").length) // prints 2
```

```vl
import { stdout } from "std:io"
import { split } from "std:str"

stdout.writeLine("x;y".split(";").length) // prints 2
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
import { stdout } from "std:io"
import { includes } from "std:array"

const xs = [1, 2, 3]
stdout.writeLine(xs.includes(2)) // prints true
```

> Why: Only what VL cannot write itself is built in; everything else is ordinary std code, which
> is read, reviewed and changed like any module.

> Status: not yet in force. Lists still have built-in `map`, `filter`, `slice` and `get`,
> and strings built-in `indexOf`, `includes`, `cpAt`, `cpLen`, `isCharBoundary` and
> `charCodeAt`, so `[1, 2, 3].filter((x: i32) => x > 1)` and `"abc".includes("b")` run
> with no import. The move to std is sequenced behind six prerequisites
> (`docs/internals/builtin-methods-to-std.md`).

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
import { stdout } from "std:io"
const k = 1
const v: i32 | string = if k > 0 { 4 } else { "s" }
stdout.writeLine(v) // prints 4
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
> would be a format the compiler invents; the caller writes the one it wants. Rust draws the same
> line: `{}` needs `Display`, which `Vec` does not implement, while Swift and Kotlin print any value
> through a derived description.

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

> Status: a missing `$VL_STD` directory is accepted: `vl std` reports `0 modules`, and a program
> fails only at its first `std:` import (D18603).

<a id="std2-3"></a>**STD2.3** std has no deprecation mechanism: no annotation marks a name as going away, and
no version keeps an old name alive. A std name is expected to stay, except as [STD3.4](#std3-4) says. When one has been
removed, the compiler refuses the old spelling with a message that names the replacement, as a
migration note that is itself removed at v1 ([diagnostics.md](diagnostics.md)). **[planned]**
The first such note is `print`'s: a call of an unbound `print` is refused with "`print` was
removed: write `stdout.writeLine(v)` with `import { stdout } from "std:io"`".

```vl
import { stdout } from "std:io"
stdout.writeLine(toString(42)) // refused: undeclared identifier 'toString'
```

```vl
import { stdout } from "std:io"
import { toString } from "std:fmt"

stdout.writeLine(toString(42) + "!") // prints 42!
```

> Why: With no deprecation, the compiler carries the cost of a removal: the generic
> undeclared-identifier message would strand a reader who has no reason to suspect a rename.

<a id="std2-4"></a>**STD2.4** A std function never traps on an expected failure. Expected absence is a
`T | null` result, and a failure with a reason is a `T | E` result whose error type `E` the
caller narrows with `is`. A trap inside std is a bug in the program, for example an index
out of range, or a bug in std. `panic` ([statements.md §S8.2](statements.md#s8-2)) traps by
design: it is how a program reports a bug of its own.

```vl
import { stdout } from "std:io"
import { IoError, errnoName, readTextFile } from "std:fs"

const r = readTextFile("no/such/file.txt")
if r is IoError {
  stdout.writeLine(errnoName(r.code)) // prints ENOENT (no such file or directory)
} else {
  stdout.writeLine(r)
}
```

```vl
import { stdout } from "std:io"
import { parseI32 } from "std:fmt"

stdout.writeLine(parseI32("42") ?? -1) // prints 42
stdout.writeLine(parseI32("4x") ?? -1) // prints -1
```

**[planned]** Where the caller chooses the success type through a type argument, as
`fromJson<T>` does, the success is wrapped: `{ value: T } | E`, and `E` has no field named
`value`. A std error type is a plain record, not a `new` type ([functions.md §T10.2](functions.md#t10-2)).

```vl
// diverges: D18835
import { stdout } from "std:io"
import { JsonError, fromJson } from "std:json"

const r = fromJson<{ n: i32 }>("{\"n\": 3}")
if r is JsonError { stdout.writeLine(r.msg) } else { stdout.writeLine(r.value.n) } // prints 3
```

> Why: A missing file or a malformed number is a normal program state the caller must handle, so
> it is a value whose type makes the caller look at it; a trap is kept for bugs, which no caller
> can handle ([diagnostics.md §D6.1](diagnostics.md#d6-1)).
>
> The wrapper is for a success type the caller chooses: `{ value: T }` and the error share no
> field, so `is` separates them at every `T` and no instance is refused. A bare `T | E` would make
> a `T` that fits `E` by width answer as the error. A brand would not fix that: it is erased at
> run time, so its exact base is refused at the instance, and a wider type of the same
> representation reads as the brand (D18926). Keeping every std error a plain record lets one
> `is` test serve every module. Rust and OCaml tag both sides of a result; VL's union is
> untagged, so the wrapper tags the side whose type the caller chooses. The door is one-way once
> a wrapped export ships: dropping the wrapper breaks every `r.value`, and making a std error a
> `new` type breaks a program that builds one as a record literal.

> Status: `fromJson<T>` is not in `std:json` yet; it is built with the shape functions (D18835).

<a id="std2-5"></a>**STD2.5** A module whose fallible export carries an error type from another std module
also exports that type, so one import is enough to narrow the result. `std:env`,
`std:process` and `std:args` re-export the error types of their results this way.

```vl
import { stdout } from "std:io"
import { IoError, getEnv } from "std:env"

const v = getEnv("VL_SPEC_UNSET_NAME")
if v is IoError {
  stdout.writeLine(v.code)
} else if v == null {
  stdout.writeLine("unset") // prints unset
} else {
  stdout.writeLine(v)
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
function they call; a compiler may leave out code it proves never runs, and a later compiler never
leaves out less. A host
refuses a program that needs a module it does not provide when the program loads, naming the
module: loaded by the JavaScript loader, a program that calls `readTextFile` from `std:fs` is
refused, naming `std:fs`.

> Why: A program that needs a file system or a process can do nothing useful without one, and a
> refusal before it runs names the module the program asked for, not a host import it never
> wrote. A program that calls none of a module's host functions runs on any host, and declaring
> only what it can call keeps its module small and its host requirements exact, as Zig analyses
> only the declarations a program uses and TypeScript drops a type-only import. The reachable set
> may only shrink, so a program that loads on a host keeps loading there.

## <a id="std3"></a>STD3. The modules

The modules `vl std --list` names, with the exports each declares in its source. A name
marked *(type)* is a type; *(re)* means the module re-exports it from the module named.

| module | for | exports |
| --- | --- | --- |
| `std:args` | the program's command-line arguments | `programArgs`; `Utf8Error` *(re, std:utf8)* |
| `std:array` | list helpers, generic in the element type | `filled`, `indexOf`, `lastIndexOf`, `includes`, `count`, `reduce`, `reverse`, `mapIndexed`, `extend`, `concat`, `sort`, `sorted`; `join` *(re, std:str)* |
| `std:atomic` | indivisible i32 reads, writes and waits on a `Buf`, for instances sharing one memory | `atomicLoadI32`, `atomicStoreI32`, `atomicAddI32`, `atomicSubI32`, `atomicAndI32`, `atomicOrI32`, `atomicExchangeI32`, `atomicCompareExchangeI32`, `atomicWaitI32`, `atomicNotify` |
| `std:base64` | RFC 4648 base64, standard alphabet, padded | `Base64Error` *(type)*, `encodeBase64`, `decodeBase64` |
| `std:buffer` | byte buffers ([STD3.3](#std3-3)) | `Buf`, `F32View`, `I32View`, `U8View`, `U16View`, `F32Base`, `I32Base`, `U8Base`, `U16Base` *(types)*; `Buffer`, `bufferMark`, `bufferRelease`; `loadI8`, `loadU8`, `loadI16`, `loadU16`, `loadI32`, `loadI64`, `loadF32`, `loadF64`; `store8`, `store16`, `storeI32`, `storeI64`, `storeF32`, `storeF64`; `fill`, `copyFrom`, `storeBytes`, `loadBytes`, `window`; `f32view`, `i32view`, `u8view`, `u16view`, `getF32`, `setF32`, `getI32`, `setI32`, `getU8`, `setU8`, `getU16`, `setU16`, `byteAddrF32`, `byteAddrI32`, `byteAddrU8`, `byteAddrU16`, `f32base`, `i32base`, `u8base`, `u16base`, `getF32At`, `setF32At`, `getI32At`, `setI32At`, `getU8At`, `setU8At`, `getU16At`, `setU16At` |
| `std:bytes` | a zeroed `u8[]`, integers read out of one, hex text, and bytes as text | `HexError` *(type)*; `zeroBytes`, `u16le`, `u16be`, `i16le`, `i16be`, `i32le`, `i32be`, `i64le`, `i64be`; `encodeHex`, `decodeHex`, `encodeHexI32`, `encodeHexI64`; `decodeUtf8Unchecked` |
| `std:date` | instants, durations and civil dates, UTC conversion and ISO 8601 text | `Instant`, `Duration` *(i64 nanosecond brands)*, `PlainDate`, `PlainTime`, `PlainDateTime`, `DateError` *(types)*; `plus`, `minus`, `since`, `instantFromEpochMillis`, `epochMillis`, `durationFromMillis`, `totalMillis`, `toPlainDateTimeUtc`, `toInstantUtc`, `toIso`, `toIsoUtc`, `parsePlainDate`, `parseInstant` |
| `std:env` | the environment the program started with | `getEnv`; `EILSEQ`, `EINVAL`, `IoError`, `errnoName` *(re, std:fs)* |
| `std:fmt` | numbers as text, and parsing them back | `toString`, `toStringInto`, `padLeft`, `parseI64`, `parseI32`, `toFixed`, `parseF64`; `join`, `repeat`, `split` *(re, std:str)* |
| `std:fs` | files and directories | `IoError`, `IoResult`, `FileKind`, `FileStat` *(types)*; `EACCES`, `EEXIST`, `EILSEQ`, `EINVAL`, `EIO`, `EISDIR`, `ENOENT`, `ENOSPC`, `ENOTDIR`, `EPERM`; `errnoName`, `readFile`, `readTextFile`, `readFileRange`, `fileSize`, `readFileInto`, `readFileRangeInto`, `writeFile`, `writeFileRange`, `appendFile`, `writeTextFile`, `appendTextFile`, `listDir`, `ensureDir`, `removeTree`, `removeFile`, `pathKind`, `pathExists`, `stat`; `Buf` *(re, std:buffer)*, `Instant` *(re, std:date)* |
| `std:hash` | SHA-256, HMAC-SHA-256, a fast non-cryptographic 64-bit hash, constant-time comparison | `Sha256` *(type and constructor)*, `update`, `digest`, `sha256`, `hmacSha256`, `constantTimeEquals`, `xxh64` |
| `std:io` | this program's standard streams as values written to ([STD3.6](#std3-6)) and read from ([STD3.7](#std3-7)) | `Stream` *(type)*; `stdin`, `stdout`, `stderr`, `write`, `writeLine`, `flush`, `readAll`, `readLine` |
| `std:json` | RFC 8259 JSON as a VL value tree | `Json`, `JsonError` *(types)*, `toJson`, `parseJson` |
| `std:map` | updating a map entry in place | `update` |
| `std:math` | deterministic trig, length, exp, log and pow, equal on every host; the numeric intrinsics by their plain names (a NaN's bits from one are the engine's) | `PI`, `INFINITY`, `NAN`, each a constant at its use's width ([expressions.md §E9.1](expressions.md#e9-1)); `hypot`, `atan2`, `atan`, `asin`, `acos`, `sin`, `cos`, `sinPi`, `cosPi`, `exp`, `log`, `pow`, `clamp`, `mix`, `smoothstep`, each generic over `f64` and `f32`; the 24 numeric intrinsics of [modules.md §M5.3](modules.md#m5-3), each under its plain name *(re, vl:intrinsics, from `__name__`)* |
| `std:options` | long command-line options read out of an argument list | `OptionSpec`, `ParsedOptions`, `OptionError` *(types)*; `parseOptions` |
| `std:panic` | stopping this program on a bug | `panic`, `PanicSite` *(type)* |
| `std:process` | running another program, and ending this one | `ProcessOutput`, `ProcessOptions`, `EnvOverride` *(types)*, `runProgram`, `runProgramWith`, `exit`; `EACCES`, `EINVAL`, `ENOENT`, `EPERM`, `IoError`, `errnoName` *(re, std:fs)* |
| `std:random` | a seedable SplitMix64 generator, and bytes from the system's entropy source | `Rng` *(type and constructor)*, `nextI64`, `nextBelow`, `nextF64`, `randomBytes` |
| `std:simd` | 128-bit vectors: four f32 lanes, or 16 u8, 8 u16, 8 i16 or 4 i32 lanes | `F32x4`, `U8x16`, `U16x8`, `I16x8`, `I32x4`, `Mask32x4`, `Mask8x16`, `Mask16x8`, `Lane4` *(types)*; shape-suffixed `splatF32`/`splatU8`/`splatU16`/`splatI16`/`splatI32`, `f32x4`, `load<Shape>`, `store<Shape>`; methods keyed on the receiver's shape (receiver overloading): `add`, `sub`, `min`, `max`, `lt`, `le`, `gt`, `ge`, `eq`, `ne`, `select(m, other)`, `and`, `or`, `xor`, `andNot`, plus `addSat`/`subSat` on the integer shapes, `mul`, `div`, `abs`, `sqrt`, `reduceAdd`, `lane`, `withLane`, `dot`, `cross`, `normalize` on `F32x4`, `widenLow`/`widenHigh`, `narrowSatToU8x16`/`narrowSatToI16x8`/`narrowSatToU16x8`, and `not`, `anyTrue`, `allTrue`, `bitmask` on the masks; getters `x`, `y`, `z`, `w` |
| `std:stats` | order statistics of an `f64` list | `median`, `percentile` |
| `std:str` | string operations the core does not have | `startsWith`, `endsWith`, `lastIndexOf`, `split`, `join`, `replace`, `replaceAll`, `trimStart`, `trimEnd`, `trim`, `repeat`, `padStart`, `padEnd`, `toUpperAscii`, `toLowerAscii`, `toUpperLatin1`, `backwards`, `codePoints`, `indexOfFrom`, `startsWithAt`, `isAsciiSpace`, `isAsciiDigit`, `isAsciiAlpha`, `isAsciiAlnum`, `isAsciiHexDigit` |
| `std:test` | the in-language test surface, driven by `vl test` | `CallerLoc` *(type)*, `describe`, `it`, `itSkip`, `beforeEach`, `afterEach`, `expect`, `not`, `toEqual`, `toBeCloseTo`, `toBeTrue`, `toBeFalse`, `fail`, `done`; `vltCount`, `vltNameLen`, `vltNameAt`, `vltSkipped`, `vltRun`, `vltFailLen`, `vltFailAt` |
| `std:time` | the host's wall clock and monotonic clock | `now`; `nowMillis`, `monotonicNanos` *(host imports)*; `Instant`, `Duration` *(re, std:date)* |
| `std:utf16` | strings as UTF-16 code units, and back | `Utf16Error` *(type)*, `utf16Length`, `encodeUtf16`, `decodeUtf16`, `decodeUtf16Lossy` |
| `std:utf8` | strings as UTF-8 bytes, and back | `Utf8Error` *(type)*, `utf8Length`, `encodeUtf8`, `decodeUtf8`, `decodeUtf8At`, `decodeUtf8Lossy` |
| `std:wasm` | a WebAssembly module loaded into this program ([STD3.8](#std3-8)) | `WasmModule`, `WasmInstance`, `WasmImportKind`, `WasmErrorKind`, `WasmError` *(types)*; `compileWasm`, `instantiateWasm`, `callWasm`, `callWasmVoid`, `pushWasmCodePoints`, `readWasmBytes`, `readWasmGlobal`, `wasmRecorded`, `wasmStdout`, `dropWasm` |

<a id="std3-1"></a>**STD3.1** Two std modules may export functions of one name when their first parameters are
disjoint. A program may import both, and a method call picks by the receiver.

```vl
import { stdout } from "std:io"
import { lastIndexOf } from "std:str"
import { lastIndexOf } from "std:array"

stdout.writeLine("abcb".lastIndexOf("b")) // prints 3
stdout.writeLine([1, 2, 1].lastIndexOf(1)) // prints 2
```

> Why: A method call picks by the receiver's kind alone, so disjoint first parameters are never
> ambiguous, and modules such as `std:str` and `std:array` keep the names their users expect
> ([modules.md §M5.1](modules.md#m5-1)).

<a id="std3-2"></a>**STD3.2** A re-export is the same function, not a copy. `split` imported from `std:fmt`
is `std:str`'s `split` ([modules.md §M4.5](modules.md#m4-5)).

```vl
import { stdout } from "std:io"
import { split } from "std:fmt"

stdout.writeLine(split("a b", " ").length) // prints 2
```

A second name for one operation is not kept: `std:fmt`'s `padLeft`, the older spelling of
`std:str`'s `padStart`, is retired, and an import of it is refused with a message naming
`padStart` ([STD2.3](#std2-3)). A same-name re-export stays.

> Status: not yet retired; `padLeft` still imports and runs.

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
import { stdout } from "std:io"
import { Buffer, loadI32, storeI32 } from "std:buffer"

const b = Buffer(8)
storeI32(b, 4, 42)
stdout.writeLine(loadI32(b, 4)) // prints 42
stdout.writeLine(b.length) // prints 8
```

```vl
import { stdout } from "std:io"
import { Buffer } from "std:buffer"

const n = 0 - 1
stdout.writeLine(Buffer(n).length) // traps
```

> Why: Running out of the memory a build allows is a bug, as Rust and Swift treat it, not a result
> to narrow, as Zig's `error.OutOfMemory` is: a buffer is scratch that a correct program releases
> with `bufferMark`/`bufferRelease`, and a fallible `Buffer` would make every caller handle a case
> a correct program never reaches. The door is one-way: a fallible `Buffer` would break every
> caller, though a fallible variant can be added beside it.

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
import { stdout } from "std:io"
import { IoError, errnoName, runProgramWith } from "std:process"
import { encodeUtf8 } from "std:utf8"

const r = runProgramWith(
  "cat",
  [],
  { cwd: null, stdin: encodeUtf8("hi"), env: null },
)
if r is IoError { stdout.writeLine("no cat") } else { stdout.writeLine(r.stdout.length) } // prints 2

const bad = runProgramWith(
  "cat",
  [],
  { cwd: null, stdin: null, env: [{ name: "A=B", value: "x" }] },
)
if bad is IoError { stdout.writeLine(errnoName(bad.code)) } // prints EINVAL (invalid argument)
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
newline. The text is what the hole in `"\{v}"` renders ([lexical.md §L7.3a](lexical.md#l7-3a)), so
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
import { stdout } from "std:io"
let i = 0
while i < 1000000 {
  stdout.writeLine(i)
  i = i + 1
}
```

`vl run` on this program, piped to `head -1`, prints `0` and exits 141; with its output sent to
`/dev/full` it writes `vl: cannot write the program's standard output: …` to standard error and
exits 1.

> Status: a forged `Stream` is admitted today, and a write to it is dropped (D19671).

> Why: A script whose output is consumed (a pipe, `$(...)`, a `--json` mode) needs a second
> stream, and a stream as a value lets a function take its destination, as Rust's `Write` and Go's
> `io.Writer` do and OCaml's `output_string stdout` beside `print_string`, while rendering through
> the hole keeps one meaning for a value's text. A write to `stderr` never traps or answers an
> error, because a failed report must not become a failure of its own (Zig's `std.debug.print`, not
> Rust's panicking `eprintln!`), and that meaning is one-way. A producer whose reader has gone
> stops, as Go's SIGPIPE exit gives, so `vl run gen.vl | head` ends; 141 is the code a shell
> reports for a process that signal ends, and `vl run` exits with it rather than dying of the
> signal so every engine, a JS one included, reports one code. The code and the stop are one-way: a
> script that reads 141 from `$?` or `PIPESTATUS`, or relies on `| head` ending the producer,
> depends on them.
>
> Output is held by default because one host call per line is the cost of opt-in buffering, Rust's
> `BufWriter` and Go's `bufio.Writer`: measured, a held write is about seven times faster per line.
> Unlike Rust's `Stdout`, a `LineWriter` even into a pipe, a pipe's output is held until a send, as
> Python's block-buffered `stdout` does, and a terminal's is sent at each line, as Python does.
> Sending before every other hand-off to the host keeps everything the host does in the program's
> order, an extern's own logging and a file write to `/dev/stdout` included, and one held run for
> both streams keeps the interleaving an unbuffered pair would give. The 141 of a failed send at
> `exit` outranks `exit`'s code because the program would have stopped at the write had the bytes
> not been held; a trap's report outranks it because a bug must not be hidden. The sending points
> are one-way: a program that calls `exit` after a write depends on them.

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
end; the JS loader reads its `stdin` option, empty unless given. The signatures, the line ending,
the kept bytes and one `Stream` type for both directions are one-way: an error arm breaks
`const l: string | null = stdin.readLine()`, and a reader type of its own breaks
`stdout.readAll()`.

```vl
import { readAll, readLine, stdin, stdout } from "std:io"

stdout.writeLine(stdin.readLine() == null) // prints true
stdout.writeLine(stdin.readAll() == "") // prints true
stdout.writeLine(stdout.readAll() == "") // prints true
```

```vl
import { readLine, stdin, stdout } from "std:io"

let n = 0
let l = stdin.readLine()
while l is string {
  n = n + 1
  l = stdin.readLine()
}
stdout.writeLine(n) // prints 0
```

With `a\r\n\nb` piped to it, the second program prints `3`: the lines `a`, `""` and `b`.

```vl
import { readLine, stdin } from "std:io"

const t: string = stdin.readLine() // refused: `t`: expected string, got string | null
```

> Why: A script that consumes a pipe needs its input as text, by line or whole, as Rust's
> `read_line` and `read_to_string`, Go's `bufio.Scanner` and Python's `sys.stdin` give it, and the
> line form answers `null` at the end and strips `\n` or `\r\n`, as Swift's `readLine` and Kotlin's
> `readlnOrNull` do, so an empty line is a line and a file written on Windows reads the same. Bytes
> are kept rather than checked, as Go's `Scanner` and OCaml's `input_line` keep them, so a filter
> passes through text it does not decode, unlike `std:fs`'s `readTextFile`, which answers
> `EILSEQ`. A failed read is reported, as Rust, Go, OCaml and Zig report it, but by stopping, as a
> failed `stdout` write is: folded into the end of input it would be lost, and an error arm on
> every read would be handled alike by every caller.

<a id="std3-8"></a>**STD3.8** `std:wasm` loads a WebAssembly module into the running program and calls its
exports. `compileWasm(bytes)` validates and compiles a module. `instantiateWasm(m, kind)` makes
an instance with its own state and runs its start function, with its imports bound as the kind
says: `"none"` binds nothing; `"program"` binds the guest's `std:io` streams: standard input is
empty, standard output is kept, and standard error passes through to the program's; `"recorder"`
binds every import, each an `(i32) -> ()` function, to record the value it is called with. An
import the kind does not bind answers `link`, naming it, at instantiation or, for
one the kind links but refuses, at its first call. A trap in the start function answers `trap`;
no instance is made, and what it wrote to standard output is lost. `callWasm(i, name, args)`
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
import { stdout } from "std:io"
import { WasmError, callWasm, compileWasm, instantiateWasm } from "std:wasm"

// (module (func (export "answer") (result i32) i32.const 42))
const bytes: u8[] = [
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 7, 10, 1, 6,
  97, 110, 115, 119, 101, 114, 0, 0, 10, 6, 1, 4, 0, 65, 42, 11,
]
const m = compileWasm(bytes)
if m is WasmError {
  stdout.writeLine(m.msg)
} else {
  const i = m.instantiateWasm("none")
  if i is WasmError {
    stdout.writeLine(i.msg)
  } else {
    const r = i.callWasm("answer", [])
    if r is WasmError { stdout.writeLine(r.msg) } else { stdout.writeLine(r) } // prints 42
    const s = i.callWasm("question", [])
    if s is WasmError { stdout.writeLine(s.kind) } // prints export
  }
}
const bad = compileWasm([0, 97, 115, 109])
if bad is WasmError { stdout.writeLine(bad.kind) } // prints compile
```

```vl
import { stdout } from "std:io"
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
  stdout.writeLine(m.msg)
} else {
  const i = m.instantiateWasm("program")
  if i is WasmError {
    stdout.writeLine(i.msg)
  } else {
    stdout.writeLine(i.wasmStdout().length) // prints 3
    const c = i.readWasmGlobal("count")
    if c is WasmError { stdout.writeLine(c.msg) } else { stdout.writeLine(c) } // prints 7
  }
  const n = m.instantiateWasm("none")
  if n is WasmError { stdout.writeLine(n.kind) } // prints link
}
```

```vl
import { stdout } from "std:io"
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
  stdout.writeLine(m.msg)
} else {
  const i = m.instantiateWasm("recorder")
  if i is WasmError {
    stdout.writeLine(i.msg)
  } else {
    for v in i.wasmRecorded() { stdout.writeLine(v) }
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

> Status: until `print` is removed
> (the `io` design's step 2), a module `vl build` writes still imports
> `print`'s rows; `"program"` links them so the module links, a guest's `print` answers `link` at
> its first call, not at instantiation, and a guest's `__trap__` reason reaches the `msg` through
> them. A forged handle is admitted today, as a forged `Stream` is (D19671).

> Why: The compiler's own tools drive the seed through its exports, and a guest's failure is a
> value, one-way for an instance that stays usable after a trap, because a tool that drives a
> compiler over a corpus records a trap and goes on. `pushWasmCodePoints`, `readWasmBytes` and
> "program" do what `callWasm` and `runProgram` cannot do in one step: move a whole text or
> module across, and read a built program's globals after its run. A recorder keeps a set, not a
> log, because the tool it serves asks which values arrived; a set is bounded by the values seen,
> a log by every call. A "program" guest's empty
> standard input and its standard output kept from its start function on are one-way: a guest
> that reads input, or a caller that drains output as it comes, needs a kind of its own. A trap in a start function
> loses the instance, as it does under `vl run`, because deferring the start would add a second
> producer of the loader's start rewrite (if it is ever deferred, the emitter writes the body as
> an export).
