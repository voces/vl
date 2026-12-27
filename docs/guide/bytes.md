# Reading binary data — `std:bytes` over a `u8[]`

A binary format is integers packed into bytes at known offsets. In VL the bytes are a `u8[]`,
and `std:bytes` has eight reads that take an integer out of one. It also has `zeroBytes(n)`,
which makes a zeroed `u8[]` to fill, and hex encoding.

```vl
import { i32le, u16le } from "std:bytes"

// A made-up header: a 2-byte version, then a 4-byte count, both low byte first.
const b: u8[] = [3, 0, 0x10, 0x27, 0, 0]
print(b.u16le(0)) // prints 3
print(b.i32le(2)) // prints 10000
```

Each read takes the list first, so you can call it as a method: `b.u16le(0)`. Every read you use
must be in the `import` list: with no import, a list finds only the methods of `std:array`
([methods](methods.md)).

`readFile` from `std:fs` gives you the same kind of `u8[]`. This example writes a small file
first so that it runs on its own:

```vl
import { u16le } from "std:bytes"
import { IoError, ensureDir, readFile, removeTree, writeFile } from "std:fs"

ensureDir("bytes-demo")
writeFile("bytes-demo/v.bin", [0x34, 0x12])
const b = readFile("bytes-demo/v.bin")
if b is IoError { print(b.msg) } else { print(b.u16le(0)) } // prints 4660
removeTree("bytes-demo")
```

`readFile` answers `u8[] | IoError`, so the program checks for an error before it reads.
`readFile(path, offset: 100, length: 50)` reads part of a file.

To replace a file that others may be reading, write a new one beside it and `rename` it over the
old one. A reader then finds the old file or the new one, never half of it:

```vl
import { readTextFile, removeFile, rename, writeTextFile } from "std:fs"

writeTextFile("lib.json", "old")
writeTextFile("lib.json.tmp", "new")
const e = rename("lib.json.tmp", "lib.json")
if e != null { print(e.msg) }
const now = readTextFile("lib.json")
if now is string { print(now) } // prints new
removeFile("lib.json")
```

`stdout.writeBytes(b)`, from `std:io`, sends bytes to the program's output as they are.
A web page takes output as text, so there only UTF-8 comes through.

## The eight reads

| export | bytes | order | returns | range |
| --- | --- | --- | --- | --- |
| `u16le(self, off)` | 2 | low byte first | `i32` | 0 to 65535 |
| `u16be(self, off)` | 2 | high byte first | `i32` | 0 to 65535 |
| `i16le(self, off)` | 2 | low byte first | `i32` | −32768 to 32767 |
| `i16be(self, off)` | 2 | high byte first | `i32` | −32768 to 32767 |
| `i32le(self, off)` | 4 | low byte first | `i32` | the whole 32-bit pattern |
| `i32be(self, off)` | 4 | high byte first | `i32` | the whole 32-bit pattern |
| `i64le(self, off)` | 8 | low byte first | `i64` | the whole 64-bit pattern |
| `i64be(self, off)` | 8 | high byte first | `i64` | the whole 64-bit pattern |

`le` (little-endian) means the lowest byte comes first, which is the order of most file formats
and GPUs. `be` (big-endian) means the highest byte comes first, which is the order of network
protocols and some containers.

`off` is a byte offset into the list, so `b.i32le(1)` is a legal read that does not start on a
multiple of 4.

## Why there is no `u32le`

Two bytes fit in an `i32` two ways, unsigned (0 to 65535) or signed (−32768 to 32767), so both
16-bit reads exist. Four bytes fill an `i32` exactly, so there is one 32-bit read, and it
returns the whole bit pattern. A word at or above 2^31 therefore reads as a negative number:

```vl
import { i16le, i32le, u16le } from "std:bytes"

const b: u8[] = [0xFF, 0xFF, 0xFF, 0xFF]
print(b.u16le(0)) // prints 65535
print(b.i16le(0)) // prints -1
print(b.i32le(0)) // prints -1
print((b.i32le(0) as i64) & 0xffffffff) // prints 4294967295
```

The last line is how to read a 32-bit field as an unsigned number, such as a file offset, a size
or an address. **Widen first, then mask.** The order matters, and getting it wrong gives no
error:

```vl
import { i32le } from "std:bytes"

const b: u8[] = [0xFF, 0xFF, 0xFF, 0xFF]
print(b.i32le(0) & 0xffffffff) // prints -1
print((b.i32le(0) as i64) & 0xffffffff) // prints 4294967295
```

At `i32`, `0xffffffff` is all ones, so masking an `i32` with it changes nothing. The mask only
works once the value is in an `i64`. There it clears the copies of the sign bit that the cast
added.

There is nothing wider than `i64`, so a 64-bit field at or above 2^63 always reads negative.
`i64le` gives you the bits; compare them as unsigned when that is what the field means.

## Floats

There is no `f32le` or `f64le`. Read the bits as an integer, then turn them into a float with
`f32fromBits` or `f64fromBits` from `std:math`:

```vl
import { f32fromBits, f64fromBits } from "std:math"
import { i32le, i64le } from "std:bytes"

const b: u8[] = [
  0x00, 0x00, 0x80, 0x3F, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xF0, 0x3F,
]
print(f32fromBits(b.i32le(0))) // prints 1
print(f64fromBits(b.i64le(4))) // prints 1
```

`f32bits` and `f64bits` go the other way. None of the four changes a bit; they only change the
type the same 32 or 64 bits are read as.

## Out of range

An offset that runs off either end of the list, past the last byte or below 0, traps:

```vl
import { i32le } from "std:bytes"

const b: u8[] = [1, 2, 3]
print(b.i32le(0)) // traps
```

The message starts with `index 3 is out of range for length 3`. A short read never answers `0`, because
that would be a wrong number rather than a failure. Check `b.length` at your record boundaries,
as a parser does anyway.

## Single bytes

There is no 8-bit read, because indexing already is one. A `u8[]` element reads as 0 to 255, so
an unsigned byte needs no function. For a signed byte, shift left by 24 and back:

```vl
const b: u8[] = [0xFF, 0x80, 0x7F]
print(b[0]) // prints 255
print((b[0] << 24) >> 24) // prints -1
print((b[1] << 24) >> 24) // prints -128
```

## Hex

`encodeHex` writes a `u8[]` as lowercase hex, two digits per byte. `decodeHex` reads hex back,
in either case, and answers a `HexError` for an odd number of digits or a character that is not
a hex digit (a `0x` prefix or a space included). `encodeHexI32` and `encodeHexI64` write a
number's bit pattern as 8 or 16 digits.

```vl
import { HexError, decodeHex, encodeHex, encodeHexI32 } from "std:bytes"

const b: u8[] = [1, 171, 255]
print(b.encodeHex()) // prints 01abff
print(encodeHexI32(-1)) // prints ffffffff
const d = decodeHex("0x1")
if d is HexError { print(d.kind) } else { print(d.length) } // prints character
```

## What is not here

**Writing.** `std:bytes` has no multi-byte writes. One byte is `b[off] = v`, and building a
`u8[]` to write to a file or a host is [Writing binary files](writing-bytes.md).

**A cursor.** The reads take an explicit offset. A type that carries a position and advances it
is easy to write on top of them. `std:buffer`'s `Buf` is for bytes that go to a host rather than
stay in VL ([costs.md](costs.md#the-linear-memory-tier--u8-buf-and-views)).

**General list helpers.** `std:array`'s generic helpers do not take a `u8[]`, because `u8` is a
storage type and a type parameter never stands for it. `std:utf8` decodes a `u8[]` to text,
`std:base64` encodes one, and this module reads integers from one. To make a `u8[]` of a length
known only at run time, use `zeroBytes(n)`: it allocates once, where a `push(0)` loop grows the
list again and again. Then fill it by index (`b[i] = v`).
