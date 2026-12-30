# Writing binary files from a VL tool — `u8[]`, `std:fs`, `Buf`

A VL program can write a binary file itself: a PNG, a glTF `.bin` or `.glb`, a packed table.
Build the bytes in a `u8[]` and pass them to `writeFile` from `std:fs`. `vl run tool.vl` then
writes the file, with no JavaScript or TypeScript host needed. Reading a binary file back is
[Reading binary data](bytes.md).

## Building the bytes

A `u8[]` is a list of bytes. Push into it, or make one of a known length with `zeroBytes(n)`
from `std:bytes` and fill it by index. `x as% u8` keeps the low 8 bits of an integer, which is
what you need to split a wider value into bytes. `>>>` shifts the next byte down without copying
the sign bit (see [operators](operators.md#unsigned-shift--logical-shift-right-)).

```vl
// Little-endian words and floats: the byte order of glTF and most GPU formats.
import { f32bits } from "std:math"

function put32le(out: u8[], v: i32) {
  out.push(v as% u8)
  out.push((v >>> 8) as% u8)
  out.push((v >>> 16) as% u8)
  out.push((v >>> 24) as% u8)
}
function putF32le(out: u8[], x: f64) { put32le(out, f32bits(x as f32)) }

const verts: u8[] = []
for p in [0.0, 1.5, -2.25] { putF32le(verts, p) }
print(verts.length) // prints 12
```

`f32bits` and `f64bits` from `std:math` give a float's bit pattern as an `i32` or
`i64`; `f32fromBits` and `f64fromBits` go back. Text goes in as UTF-8 with the string's own
`bytes()`. `std:bytes` has no multi-byte writes, so helpers like `put32le` live in your
program.

## Writing the file

`std:fs` has three ways to write bytes:

* `writeFile(path, data)` creates or replaces the file;
* `appendFile(path, data)` adds to its end;
* `writeFileRange(path, offset, data)` overwrites bytes in place, for example to fill in a
  length field once you know it. `offset` is an `i64`.

`data` is a `u8[]` or a `Buf`. Each answers `IoError | null`: `null` on success, and an
`IoError` (with `code` and `msg`) otherwise. Nothing traps. A relative path is relative to the
directory `vl run` was started in. For text, `writeTextFile(path, text)` writes UTF-8.

## Example: a 2×2 PNG

PNG needs a CRC-32 checksum per chunk and a zlib stream for the pixels. `crc32` is in `std:hash`
and `deflateZlib` in `std:compress`:

```vl
import { deflateZlib } from "std:compress"
import { IoError, writeFile } from "std:fs"
import { crc32 } from "std:hash"

// Append a 32-bit word, high byte first.
function put32be(out: u8[], v: i32) {
  out.push((v >>> 24) as% u8)
  out.push((v >>> 16) as% u8)
  out.push((v >>> 8) as% u8)
  out.push(v as% u8)
}

// One chunk: length, type, data, then the CRC of type and data.
function chunk(png: u8[], kind: string, data: u8[]) {
  put32be(png, data.length)
  for b in kind.bytes() { png.push(b) }
  for b in data { png.push(b) }
  put32be(png, data.crc32(kind.bytes().crc32()))
}

// A 2×2 RGB image: red, green / blue, white. Each row starts with filter type 0.
const w = 2
const h = 2
const px: u8[] = [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]
const raw: u8[] = []
for y in 0 until h {
  raw.push(0)
  for x in 0 until w * 3 { raw.push(px[y * w * 3 + x]) }
}
const ihdr: u8[] = []
put32be(ihdr, w)
put32be(ihdr, h)
for v in [8, 2, 0, 0, 0] { ihdr.push(v) }

const png: u8[] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
chunk(png, "IHDR", ihdr)
chunk(png, "IDAT", raw.deflateZlib())
chunk(png, "IEND", [])
const err = writeFile("out.png", png)
if err is IoError { print(err.msg) } else { print(png.length) }
```

`vl run png.vl` prints `74` and leaves a 74-byte `out.png` that image viewers open.

`std:compress` also has `gzip` for `.gz` files and `deflateRaw` for ZIP entries, and reads all
three. Reading answers the bytes or an `InflateError`. For data you don't trust, give a limit, so
that a small input can't fill the memory:

```vl
import { InflateError, gunzip, gzip } from "std:compress"

const packed = "hello hello hello".bytes().gzip()
const back = packed.gunzip(limit: 1000000)
if back is InflateError { print(back.msg) } else { print(back.length) } // prints 17
```

## Handing bytes to a JavaScript host

When a host is the destination instead of a file (a browser upload, a GPU buffer), put the
bytes in linear memory with `std:buffer` and export where they are. `Buffer(n)` allocates `n`
bytes and answers a `Buf`, a record with `base` (the address) and `length`.
`storeBytes(buf, off, bytes)` copies a `u8[]` in. `store8`, `store16`, `storeI32`, `storeI64`,
`storeF32` and `storeF64` each write one value at a byte offset. A `Buf` can also go straight
to `writeFile`.

```vl
import { Buffer, storeBytes } from "std:buffer"

const verts: u8[] = [1, 2, 3, 4]
let out = Buffer(0)

// Copy the bytes into linear memory and answer how many there are.
export function build(): i32 {
  out = Buffer(verts.length)
  storeBytes(out, 0, verts)
  return out.length
}

// Where the bytes start in linear memory.
export function outPtr(): i32 { return out.base }
```

The host calls `build()`, then reads the bytes:

```js
const len = instance.exports.build()
const bytes = new Uint8Array(instance.exports.memory.buffer, instance.exports.outPtr(), len)
```

Take that view after the call. Allocating can grow the memory, which detaches views taken
before ([costs.md](costs.md#host-views-of-linear-memory)).
