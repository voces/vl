# The standard library

This chapter says what std is, how a program reaches it, and what kind of promise it makes.
It does not restate std's API. Each module's own source is the contract for that module
([STD2.1](#std2-1)), and the table in STD3 is only an index of what each module exports.

## <a id="std1"></a>STD1. What std is

<a id="std1-1"></a>**STD1.1** std is a set of VL modules that ship inside the `vl` binary. A program reaches
one by importing from `std:<name>`. There is no prelude: a free std name is in scope only when
imported ([modules.md §M5.3](modules.md#m5-3)). A method call resolves further: on a value of a named std type in
that type's declaring module ([modules.md §M5.4](modules.md#m5-4)), and, **[planned]**, on a list or a string
in its home module, `std:array` or `std:str` ([STD1.3](#std1-3)). A `std:` name that is not one of the
modules in STD3 is refused.

std holds the stable promises. Compiler-provided mechanism that VL cannot express is not std: it
is the `__name__` intrinsics, planned to move to the unstable module `vl:intrinsics`, which std
wraps where it adds a contract and re-exports where it does not; the ambient set is planned to
shrink to the language's own names ([modules.md §M5.3](modules.md#m5-3); [DECISIONS.md §"The intrinsic surface"](../../DECISIONS.md#the-intrinsic-surface-coordinator-rulings-2026-12-05-one-owner-direction)).

```vl
import { join, split } from "std:str"

print(join(split("a,b,c", ","), "-")) // prints a-b-c
```

```vl
import { x } from "std:nope"   // refused: Cannot resolve import "std:nope"
```

> Ruling: owner 2026-06-06, [DECISIONS.md §"The module system's eight decided directions"](../../DECISIONS.md#the-module-systems-eight-decided-directions-owner-review-2026-06-06--modules-design-5)
> (directions 1 and 3); owner 2026-10-07 (O7), no default or configurable prelude.

<a id="std1-2"></a>**STD1.2** std is ordinary VL. Its functions are called, imported, renamed on import and
re-exported like any module's ([modules.md](modules.md)). An export whose first parameter is `self` is
called as a method where it is in scope, on a value of the named type its module declares, and,
**[planned]**, on a list or a string from its home module ([expressions.md §E11.4](expressions.md#e11-4),
[modules.md §M5.4](modules.md#m5-4)).

```vl
import { Buffer } from "std:buffer"

const b = Buffer(8)
b.storeI32(0, 7)
print(b.loadI8(0)) // prints 7
```

```vl
// diverges: D18522
print("a,b".split(",").length) // prints 2
```

> Status: a list's or a string's std method needs its import today: `"a,b".split(",")` is refused,
> "'split' is not imported" (D18522).

```vl
import { split } from "std:str"

print("x;y".split(";").length) // prints 2
```

> Ruling: owner 2026-09-02, [DECISIONS.md §"UFCS is never implicit"](../../DECISIONS.md#ufcs-is-never-implicit-the-compiler-resolves-xf-only-against-names-in-scope-the-lsp-surfaces-the-import-owner-2026-09-02).
> Type-bound reach (a method found in its named type's own module): 2026-09-07, the same section's
> "partly superseded" note. Home modules for a list's and a string's methods: owner 2026-12-05,
> [DECISIONS.md §"A list's and a string's methods come from their std home module"](../../DECISIONS.md#a-lists-and-a-strings-methods-come-from-their-std-home-module-owner-rulings-2026-12-05).

<a id="std1-3"></a>**STD1.3** The names that need no import (`print` and the rest of the ambient set,
[modules.md §M5.3](modules.md#m5-3)) are not std, and neither are the `__name__` intrinsics such as `__trap__`. Neither are the built-in methods on lists, strings,
maps and sets. The ruled set is storage operations only; today's built-in storage set is
`push`, `pop`, `clear`, `length`, indexing, and the map and set operations. Every other
operation on a built-in type is a std function. A free call needs its import. A method call on a
list or a string finds the function in that type's std home module, `std:array` or `std:str`,
with no import (**[planned]**, [expressions.md §E11.4](expressions.md#e11-4)).

```vl
import { includes } from "std:array"

const xs = [1, 2, 3]
print(xs.includes(2)) // prints true
```

> Ruling: owner 2026-10-03 (A′, answering sunpa SP-003), recorded in
> `docs/internals/builtin-methods-to-std.md`. Owner 2026-12-05, [DECISIONS.md §"A list's and a string's methods come
> from their std home module"](../../DECISIONS.md#a-lists-and-a-strings-methods-come-from-their-std-home-module-owner-rulings-2026-12-05) (home modules for method calls).

> Status: not yet in force. Lists still have built-in `map`, `filter`, `slice` and `get`,
> and strings built-in `indexOf`, `includes`, `cpAt`, `cpLen`, `isCharBoundary` and
> `charCodeAt`, so `[1, 2, 3].filter((x: i32) => x > 1)` and `"abc".includes("b")` run
> with no import. The move to std is sequenced behind six prerequisites listed in that
> document.

## <a id="std2"></a>STD2. What std promises

<a id="std2-1"></a>**STD2.1** A module's contract is its source comments: the header at the top of the file,
which says what the module is for, how to import it and what it does not do, and the one
to four lines directly above each `export`, which say what it does, what its arguments
mean, what it returns, and the edge case a caller must know. Those comments are written
for a VL user, not for the compiler's maintainers. This chapter points to them and does
not repeat them. `vl std --dump <dir>` writes the sources out; in a VL checkout they are
`std/<name>.vl`.

> Ruling: owner 2026-09-03, recorded in CLAUDE.md §"`std:*` changes get a second pass":
> a std comment is API surface, written for a consumer of VL.

<a id="std2-2"></a>**STD2.2** std is version-locked to the compiler. Each `vl` binary carries exactly one std,
and a program cannot ask for another version of it. `vl std` reports which std a run will
use, and `vl std --hash` names it.

> Ruling: owner 2026-09-03, [DECISIONS.md §"std ships inside the binary; a pin is one file;
> development overrides are explicit and announced"](../../DECISIONS.md#std-ships-inside-the-binary-a-pin-is-one-file-development-overrides-are-explicit-and-announced-owner-question-2026-09-03--d1573d1574-built). `$VL_STD` replaces the embedded std
> for development and is announced on stderr by a released `vl`.

A `$VL_STD` that names no directory is an error when `vl` starts, naming the directory; it never
stands for an empty std.

> Status: a missing `$VL_STD` directory is accepted: `vl std` reports `0 modules`, and a program
> fails only at its first `std:` import (D18603).

<a id="std2-3"></a>**STD2.3** std has no deprecation mechanism: no annotation marks a name as going away, and
no version keeps an old name alive. A std name is expected to stay, except as [STD3.4](#std3-4) says. When one has been
removed, the compiler refuses the old spelling with a message that names the replacement, as a
migration note that is itself removed at v1 ([diagnostics.md](diagnostics.md)).

```vl
print(toString(42))   // refused: undeclared identifier 'toString'
```

```vl
import { toString } from "std:fmt"

print(toString(42) + "!") // prints 42!
```

> Ruling: [DECISIONS.md §"`toString` is std's name, not the compiler's — the ambient
> builtin is retired"](../../DECISIONS.md#tostring-is-stds-name-not-the-compilers--the-ambient-builtin-is-retired-owner-2026-09-01) (owner, 2026-09-01): "std has no deprecation story, so the compiler
> pays instead".

<a id="std2-4"></a>**STD2.4** A std function never traps on an expected failure. Expected absence is a
`T | null` result, and a failure with a reason is a `T | E` result whose error type `E` the
caller narrows with `is`. A trap inside std is a bug in the program, for example an index
out of range, or a bug in std.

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

> Ruling: owner 2026-07-26, `docs/error-handling-design.md` (errors as values: `T | null`
> for absence, `T | E` for a reasoned failure, `__trap__` for bugs); [diagnostics.md §D6.1](diagnostics.md#d6-1).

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

> Source: the std review rubric, `docs/internals/std-api-review.md` §3 ("Can the
> caller spell the error arm?"), which every std export passes before it merges. No owner
> ruling states it.

<a id="std2-6"></a>**STD2.6** Findings that `vl check` reports inside std modules are hidden from a user's
check, and errors are not ([diagnostics.md §D4.2](diagnostics.md#d4-2)).

## <a id="std3"></a>STD3. The modules

The modules `vl std --list` names, with the exports each declares in its source. A name
marked *(type)* is a type; *(re)* means the module re-exports it from the module named.

| module | for | exports |
| --- | --- | --- |
| `std:args` | the program's command-line arguments | `programArgs`; `Utf8Error` *(re, std:utf8)* |
| `std:array` | list helpers, generic in the element type | `filled`, `indexOf`, `lastIndexOf`, `includes`, `count`, `reduce`, `reverse`, `mapIndexed`, `extend`, `concat`, `sort`, `sorted` |
| `std:atomic` | indivisible i32 reads, writes and waits on a `Buf`, for instances sharing one memory | `atomicLoadI32`, `atomicStoreI32`, `atomicAddI32`, `atomicSubI32`, `atomicAndI32`, `atomicOrI32`, `atomicExchangeI32`, `atomicCompareExchangeI32`, `atomicWaitI32`, `atomicNotify` |
| `std:base64` | RFC 4648 base64, standard alphabet, padded | `Base64Error` *(type)*, `encodeBase64`, `decodeBase64` |
| `std:buffer` | byte buffers ([STD3.3](#std3-3)) | `Buf`, `F32View`, `I32View`, `U8View`, `U16View`, `F32Base`, `I32Base`, `U8Base`, `U16Base` *(types)*; `Buffer`, `bufferMark`, `bufferRelease`; `loadI8`, `loadU8`, `loadI16`, `loadU16`, `loadI32`, `loadI64`, `loadF32`, `loadF64`; `store8`, `store16`, `storeI32`, `storeI64`, `storeF32`, `storeF64`; `fill`, `copyFrom`, `storeBytes`, `loadBytes`, `window`; `f32view`, `i32view`, `u8view`, `u16view`, `getF32`, `setF32`, `getI32`, `setI32`, `getU8`, `setU8`, `getU16`, `setU16`, `byteAddrF32`, `byteAddrI32`, `byteAddrU8`, `byteAddrU16`, `f32base`, `i32base`, `u8base`, `u16base`, `getF32At`, `setF32At`, `getI32At`, `setI32At`, `getU8At`, `setU8At`, `getU16At`, `setU16At` |
| `std:bytes` | a zeroed `u8[]`, integers read out of one, and hex text | `HexError` *(type)*; `zeroBytes`, `u16le`, `u16be`, `i16le`, `i16be`, `i32le`, `i32be`, `i64le`, `i64be`; `encodeHex`, `decodeHex`, `encodeHexI32`, `encodeHexI64` |
| `std:date` | instants, durations and civil dates, UTC conversion and ISO 8601 text | `Instant`, `Duration` *(i64 nanosecond brands)*, `PlainDate`, `PlainTime`, `PlainDateTime`, `DateError` *(types)*; `plus`, `minus`, `since`, `instantFromEpochMillis`, `epochMillis`, `durationFromMillis`, `totalMillis`, `toPlainDateTimeUtc`, `toInstantUtc`, `toIso`, `toIsoUtc`, `parsePlainDate`, `parseInstant` |
| `std:env` | the environment the program started with | `getEnv`; `EILSEQ`, `EINVAL`, `IoError`, `errnoName` *(re, std:fs)* |
| `std:fmt` | numbers as text, and parsing them back | `toString`, `padLeft`, `parseI64`, `parseI32`, `toFixed`, `parseF64`; `join`, `repeat`, `split` *(re, std:str)* |
| `std:fs` | files and directories | `IoError`, `IoResult`, `FileKind` *(types)*; `EACCES`, `EILSEQ`, `EINVAL`, `EIO`, `EISDIR`, `ENOENT`, `ENOSPC`, `ENOTDIR`, `EPERM`; `errnoName`, `readFile`, `readTextFile`, `readFileRange`, `fileSize`, `readFileInto`, `readFileRangeInto`, `writeFile`, `writeFileRange`, `appendFile`, `writeTextFile`, `appendTextFile`, `listDir`, `pathKind`, `pathExists`; `Buf` *(re, std:buffer)* |
| `std:hash` | SHA-256, HMAC-SHA-256, a fast non-cryptographic 64-bit hash, constant-time comparison | `Sha256` *(type and constructor)*, `update`, `digest`, `sha256`, `hmacSha256`, `constantTimeEquals`, `xxh64` |
| `std:json` | RFC 8259 JSON as a VL value tree | `Json`, `JsonError` *(types)*, `toJson`, `parseJson` |
| `std:math` | deterministic trig, length, exp, log and pow, equal on every host | `PI`, `PI_F32`, `INFINITY`, `INFINITY_F32`, `NAN`, `NAN_F32`; `hypot`, `atan2`, `atan`, `asin`, `acos`, `sin`, `cos`, `exp`, `log`, `pow`, each as an `F64` and an `F32` variant |
| `std:process` | running another program, and ending this one | `ProcessOutput` *(type)*, `runProgram`, `exit`; `EACCES`, `EINVAL`, `ENOENT`, `EPERM`, `IoError`, `errnoName` *(re, std:fs)* |
| `std:random` | a seedable SplitMix64 generator, and bytes from the system's entropy source | `Rng` *(type and constructor)*, `nextI64`, `nextBelow`, `nextF64`, `randomBytes` |
| `std:simd` | 128-bit vectors: four f32 lanes, or 16 u8, 8 u16, 8 i16 or 4 i32 lanes | `F32x4`, `U8x16`, `U16x8`, `I16x8`, `I32x4`, `Mask32x4`, `Mask8x16`, `Mask16x8`, `Lane4` *(types)*; shape-suffixed `splatF32`/`splatU8`/`splatU16`/`splatI16`/`splatI32`, `f32x4`, `load<Shape>`, `store<Shape>`; methods keyed on the receiver's shape (receiver overloading): `add`, `sub`, `min`, `max`, `lt`, `le`, `gt`, `ge`, `eq`, `ne`, `select(m, other)`, `and`, `or`, `xor`, `andNot`, plus `addSat`/`subSat` on the integer shapes, `mul`, `div`, `abs`, `sqrt`, `reduceAdd`, `lane`, `withLane`, `dot`, `cross`, `normalize` on `F32x4`, `widenLow`/`widenHigh`, `narrowSatToU8x16`/`narrowSatToI16x8`/`narrowSatToU16x8`, and `not`, `anyTrue`, `allTrue`, `bitmask` on the masks; getters `x`, `y`, `z`, `w` |
| `std:str` | string operations the core does not have | `startsWith`, `endsWith`, `lastIndexOf`, `split`, `join`, `replace`, `replaceAll`, `trimStart`, `trimEnd`, `trim`, `repeat`, `padStart`, `padEnd`, `toUpperAscii`, `toLowerAscii`, `toUpperLatin1`, `backwards`, `codePoints`, `indexOfFrom`, `startsWithAt`, `isAsciiSpace`, `isAsciiDigit`, `isAsciiAlpha`, `isAsciiAlnum`, `isAsciiHexDigit` |
| `std:test` | the in-language test surface, driven by `vl test` | `CallerLoc` *(type)*, `describe`, `it`, `itSkip`, `beforeEach`, `afterEach`, `expect`, `not`, `toEqual`, `toBeCloseTo`, `toBeTrue`, `toBeFalse`, `fail`, `done`; `vltCount`, `vltNameLen`, `vltNameAt`, `vltSkipped`, `vltRun`, `vltFailLen`, `vltFailAt` |
| `std:time` | the host's wall clock and monotonic clock | `now`; `nowMillis`, `monotonicNanos` *(host imports)*; `Instant`, `Duration` *(re, std:date)* |
| `std:utf16` | strings as UTF-16 code units, and back | `Utf16Error` *(type)*, `utf16Length`, `encodeUtf16`, `decodeUtf16`, `decodeUtf16Lossy` |
| `std:utf8` | strings as UTF-8 bytes, and back | `Utf8Error` *(type)*, `utf8Length`, `encodeUtf8`, `decodeUtf8`, `decodeUtf8At`, `decodeUtf8Lossy` |

<a id="std3-1"></a>**STD3.1** Two std modules may export functions of one name when their first parameters are
disjoint. A program may import both, and a method call picks by the receiver.

```vl
import { lastIndexOf } from "std:str"
import { lastIndexOf } from "std:array"

print("abcb".lastIndexOf("b"))  // prints 3
print([1, 2, 1].lastIndexOf(1)) // prints 2
```

> Ruling: owner 2026-10-07 (O1), receiver overloading; [modules.md §M5.1](modules.md#m5-1).

<a id="std3-2"></a>**STD3.2** A re-export is the same function, not a copy. `split` imported from `std:fmt`
is `std:str`'s `split` ([modules.md §M4.5](modules.md#m4-5)).

```vl
import { split } from "std:fmt"

print(split("a b", " ").length) // prints 2
```

A second name for one operation is not kept: `std:fmt`'s `padLeft`, the older spelling of
`std:str`'s `padStart`, is retired, and an import of it is refused with a message naming
`padStart` ([STD2.3](#std2-3)). A same-name re-export stays.

> Status: not yet retired; `padLeft` still imports and runs.

> Ruling: coordinator 2026-12-05 ([DECISIONS.md §"OPEN-QUESTIONS batch 1: five spec questions"](../../DECISIONS.md#open-questions-batch-1-five-spec-questions-coordinator-rulings-2026-12-05), Q15 (c)).

<a id="std3-3"></a>**STD3.3** A byte buffer (`std:buffer`'s `Buf`) is a run of bytes of a fixed length that a
program reads and writes by byte offset, as integers and floats of stated widths. The host may
read and write the same bytes. A buffer holds bytes, not values: what a range of it means is up to
the program, which may describe it with a flat record ([types.md §T4.8](types.md#t4-8)). The offset
accessors (`loadI32`, `storeI32` and the rest) do not check the offset: a read past the end reads
whatever bytes are there. The views, `window`, `storeBytes` and `loadBytes` check the range and
trap. `bufferRelease(mark)` invalidates every buffer made after `mark`.

```vl
import { Buffer, loadI32, storeI32 } from "std:buffer"

const b = Buffer(8)
storeI32(b, 4, 42)
print(loadI32(b, 4)) // prints 42
print(b.length)      // prints 8
```

> Source: the `std:buffer` module header.

<a id="std3-4"></a>**STD3.4** `std:test`'s `vlt*` exports are the `vl test` runner's protocol. A program may
import them, but they are outside std's contract: they may change or go without the refusal
[STD2.3](#std2-3) promises. `std:seed`, with its `stdSmoke`, is retired, and an import of it no longer
resolves.

```vl
import { stdSmoke } from "std:seed"   // refused: Cannot resolve import "std:seed"
```

> Ruling: coordinator 2026-12-05 ([DECISIONS.md §"OPEN-QUESTIONS batch 1: five spec questions"](../../DECISIONS.md#open-questions-batch-1-five-spec-questions-coordinator-rulings-2026-12-05), Q14 (b) for `vlt*`); the owner retired `std:seed` the same day ("std:seed seems useless now?").
