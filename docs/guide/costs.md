# What collections cost

Every collection in VL states the complexity of its operations, and that statement is part of
the contract, like the type. A later compiler may make an operation faster. It may not make it
slower in complexity, and it may never change what a program prints to do so.

This page is about cost. How to use lists, maps and sets is in
[Lists, maps and sets](collections.md).

## Lists — `T[]`

| operation | complexity |
| --- | --- |
| `xs.push(v)` | amortised O(1): when the storage is full it doubles |
| `xs.pop()` | O(1); `null` on an empty list |
| `xs[i]`, `xs[i] = v` | O(1); an index out of range traps |
| `xs.get(i)` | O(1); `null` out of range |
| `xs.length` | O(1) |
| `xs.slice(a, b)` | O(b − a): a new list |
| `a + b`, `xs.map(f)`, `xs.filter(f)` | O(n): a new list |
| `xs.includes(v)`, `xs.indexOf(v)` | O(n) |
| `for x in xs`, `==` | O(n) |

A list is shared, not copied: `const b = a` is a second name for the same list, and a push
through either is seen through both.

An empty `[]` or `Map()` allocates only a small header. Its first push allocates its storage.
A lambda that captures nothing is a constant, so passing `(a, b) => a < b` allocates nothing.
A lambda that captures variables allocates each time it is evaluated.

A list literal of constants that a `for` walks, as in `for side in [1.0, -1.0]`, is built once
for the whole program, so entering the loop allocates nothing. This holds when every element is
an `i32`, `f64`, boolean or string literal, or a `const` holding one. `for p in [a, b, c]` builds
its list each time the loop starts.

### The element type sets the cost

The element type decides how each element is stored:

| element type | stored as |
| --- | --- |
| `i32[]`, `f64[]` | the number itself, 4 or 8 bytes |
| `u8[]` | 1 byte per element |
| `P[]` (a record) | a reference per element; `-O` may store small records of numbers in the list itself |
| `(P \| null)[]` | a reference per element; `null` costs nothing extra |
| `(i32 \| null)[]`, `(f64 \| null)[]` | **a separate heap object (a box) per element** |

A nullable number costs a box. In `(i32 | null)[]` each element is its own small heap object,
so every read follows a pointer and every push of a fresh value allocates. As an indicative
figure, reading such a list in order is several times slower than reading an `i32[]`, and
reading it at scattered indices is slower still. In a hot loop, use a plain `i32[]` with a value
you never store (such as `-1`), or keep a separate `u8[]` that says which slots are filled. A
nullable record element, `(P | null)[]`, has no such cost.

## Maps — `Map<K, V>`

A map is a hash table. Hashing or comparing a string, record or list key reads its contents.
Comparing records that several others link to, in a ring or not, is slower if many of them hold the same content: about
a second for 10,000, and the time grows with the square of their number.

| operation | complexity |
| --- | --- |
| `m[k] = v`, `m[k]`, `m.get(k)`, `m.has(k)` | O(1) expected |
| `m.delete(k)` | O(1) expected |
| `m.length` | O(1) |
| `m.clear()` | O(capacity); allocates nothing and keeps the capacity |
| `for k, v in m`, `m.keys()`, `m.values()` | O(n), in insertion order |

Insertion order is part of the contract. A walk visits keys in the order they were first
inserted, and deleting a key and inserting it again moves it to the end. Reading an absent key
gives `null`, and a stored `0` is not a miss.

Reading a number from a map (`m[k]`, `m.get(k)`) gives `T | null`, as do a number list's
`xs.get(i)` and `xs.pop()`. Read with `?? d`, this allocates nothing. Inside a function, kept in a
`const` that is only tested for `null` and then read, it allocates nothing either. If that `const`
is at top level, or is passed on, returned, stored or captured as `T | null`, it becomes a box.

## Sets — `Set<T>`

A set costs what a map costs. `s.add(x)`, `s.has(x)` and `s.delete(x)` are O(1) expected,
`s.length` is O(1), and `for x in s` is O(n) in insertion order.

## Strings — `string`

A string is immutable UTF-8, indexed by byte ([T1.7](../spec/types.md#t1-7)).

| operation | complexity |
| --- | --- |
| `s[i]` (a byte, 0 to 255) | O(1) |
| `s.length` (in bytes) | O(1) |
| `s.slice(a, b)` | O(1): a view that shares the bytes |
| `s.bytes()` | O(n): a new `u8[]` |
| `a + b` | at most O(length of a + length of b) |
| `s = s + piece` in a loop | amortised O(length of piece) per append |
| `==`, `for cp in s`, `s.cpLen()` | O(n) |

Because a slice shares its bytes, a small slice of a large string keeps the whole large string
alive. A string remembers its hash once computed, so using the same string as a map key again
does not hash it again.

## `readonly T[]` — what it does and does not promise

`readonly T[]` is a view of an ordinary list, stored the same way, so passing a `T[]` where a
`readonly T[]` is expected costs nothing and copies nothing. A view at another element type, such
as an `i32[]` passed as a `readonly f64[]`, allocates O(n) each time it is made. A view promises
one thing: you cannot write through this name.

It does not promise that the list stays the same. Another name for the same list can still
change it, and the view sees the change:

```vl
function total(xs: readonly i32[]): i32 {
  let s = 0
  for x in xs { s += x }
  return s
}
const a = [1, 2]
const v: readonly i32[] = a
a.push(3)
print(total(v)) // prints 6
```

So `readonly` is not a snapshot. For a copy you can rely on, build a new list
(`xs.slice(0, xs.length)`).

## The linear-memory tier — `u8[]`, `Buf` and views

`u8[]` and `Buf` both hold bytes, and they are for different jobs.

A `u8[]` is an ordinary list with one byte per element, a quarter of the size of an `i32[]`. It
has the list operations and the list costs. Use it for bytes that stay inside your program: a
file you read with `std:fs`, a format you decode with `std:bytes`
([Reading binary data](bytes.md)), or bytes you build and write out
([Writing binary files](writing-bytes.md)).

A `Buf` from `std:buffer` is a range of linear memory: the flat memory that a host, such as a
browser or a GPU API, reads directly. A typed view over it (`i32view`, `f32view`, `u8view`,
`u16view`) reads and writes one element in O(1), with a range check:

```vl
import { Buffer, bufferMark, bufferRelease, i32view } from "std:buffer"

const mark = bufferMark()
const b = Buffer(16)
const v = b.i32view(0, 4)
v[2] = 7
print(v[2] + v.length) // prints 11
bufferRelease(mark)
```

Reach for a `Buf` when:

* a host must read or write the bytes in place, without a copy: a GPU upload, a shared audio
  buffer, memory shared between workers;
* you want SIMD, which works only on linear memory;
* you hold a large array of numbers and nothing else, and want it outside the garbage-collected
  heap.

A `Buf` holds only numbers and bytes, never a list, record or string. You manage its memory
yourself: `bufferRelease(mark)` frees every `Buf` made after `bufferMark()` returned `mark`, and
a `Buf` used after that reads whatever is there now. Copying between a `u8[]` and a `Buf`
(`storeBytes`, `loadBytes`) is O(n).

## A dense table keyed by small ids

For ids your program hands out itself, such as object handles or entity numbers, a list with
one slot per id can replace a map: a read is a list access with no hashing. std has no type for
it; it is a few lines of your own code:

```vl
type Obj = { a: i32, b: i32 }
const table: (Obj | null)[] = []

function lookup(id: i32): Obj | null {
  return if id < 0 || id >= table.length { null } else { table[id] }
}

function store(id: i32, v: Obj | null) {
  while table.length <= id { table.push(null) }
  table[id] = v
}

store(3, { a: 1, b: 2 })
print(lookup(3)?.a ?? 0) // prints 1
store(3, null) // delete: the slot stays
print(lookup(3) == null) // prints true
```

| operation | complexity |
| --- | --- |
| `lookup(id)` | O(1); `null` for a negative or unset id |
| `store(id, v)` | O(1), or amortised O(id) when `id` is past the end; a negative `id` traps |
| walking the ids present | O(highest id): visit each slot and skip the `null`s |
| memory | one slot per id from 0 to the highest id ever stored; the list never shrinks |

Use this list when ids are dense, or mostly dense, and the values are records or lists. With a
number as the value, every slot is a box (see above), so the list gains little over a map. Use
a map when ids are large, negative, or so sparse that one slot per id wastes memory, or when you
need insertion order.

## Running a whole program as one call

This applies when a VL module runs under V8: in Deno, Node or a browser, or with
`vl run --engine=node` or `--engine=deno`. The default `vl run` uses wasmtime and is not
affected.

V8 compiles wasm one function at a time and first uses a fast, unoptimised tier. It moves a
function to the optimised tier only between calls, so a call that is already running stays
unoptimised. A program shaped as one big export, such as a build tool, can therefore run its
first long call two or three times slower than later calls. Most programs call their hot functions
many times and do not notice. If yours does not, V8's `--no-liftoff` flag (in Deno,
`--v8-flags=--no-liftoff`) compiles optimised code from the start.

## Profiling and peak memory

To find where a program spends its time:

1. Run it with `vl run main.vl --profile`.
2. Read the stderr line: the compile time, the run time, and the GC collections and peak live set.
3. Open the `vl-profile.json` it wrote at [profiler.firefox.com](https://profiler.firefox.com).
4. In the Call Tree tab, invert the call stack to see the functions that take the most samples.
5. Change the hot function and run step 1 again to compare.

`vl run -O main.vl --profile=lines` prints a report by source line instead: the time, the objects
made there with their sizes, and why a list of records is not stored flat. On Linux that takes the download whose name ends
in `-rust`.

`--profile=perf` serves Linux `perf` instead; [`docs/cli.md`](../cli.md) has the details. For a
module you ship, build with `--names` so that any profiler shows function names instead of
`wasm-function[N]`. The names are kept through `-O` and `-O3`.

A program that allocates many large number lists on every pass of a loop can reach a much
higher peak memory than one that allocates them once. Reuse scratch lists across passes.

## Host views of linear memory

A JS host reads a `Buf` through a typed array over `memory.buffer`. When the wasm memory grows,
that buffer is **detached**: every view taken before reads `undefined` and has `byteLength` 0.
`Buffer(n)` grows the memory whenever an allocation passes its current size, so any export that
makes a `Buf`, directly or inside a std function, can detach views the host took before calling
it. The first symptom is often far from the cause, such as a GPU call failing on an `undefined`
field a few calls later.

Two patterns avoid it. For a game, or any program with a known memory budget, the first is the
whole fix:

* **Start the memory large enough.** `vl build --initial-memory=8MiB` (bytes, or `KiB`, `MiB`,
  `GiB`; a whole number of 64 KiB pages) declares the memory at that size. Allocations that stay
  under it never grow it and never detach anything. Add `--max-memory=<size>` to make an
  allocation past the budget trap instead of growing. Emscripten (`-sINITIAL_MEMORY`), Rust and
  Zig (`--initial-memory`) and AssemblyScript (`--initialMemory`) have the same setting.
* **Take views again after any call that may allocate.** Build each typed array from
  `memory.buffer` after the call returns, or check `view.byteLength === 0` and rebuild it.
  wasm-bindgen's generated glue and Go's `wasm_exec.js` both do this. A lazy accessor keeps it
  in one place, and is cheap enough to call before every use:

  ```js
  let u8 = null
  // The current byte view of the instance's memory, rebuilt only after a growth detached it.
  const bytes = () =>
    u8 !== null && u8.byteLength !== 0 ? u8 : (u8 = new Uint8Array(instance.exports.memory.buffer))
  ```

  JS evaluates arguments left to right, so `gpu.write(bytes(), vl.render())` takes the view
  before `render` runs and may hand over a detached one. Call the export first, then take the
  view in the call that uses it.

A memory built with `--shared-memory` never detaches. It is backed by a `SharedArrayBuffer`,
which grows in place, but a view taken before a growth still covers only the old length. The
`bytes()` accessor above never sees a zero length there, so it would keep the stale view. For a
shared memory, compare `u8.length` with `instance.exports.memory.buffer.byteLength` instead.
Running one module in several workers over one shared memory is [workers.md](workers.md).

`memory.toResizableBuffer()` returns a buffer that grows in place instead of detaching. It is a
newer JS API; check that the engines you target support it. It requires the memory to declare a
maximum (V8 throws "Memory must have a maximum" otherwise), so build with `--max-memory=<size>`,
or `--shared-memory=<pages>` for a shared memory.

## The rules the compiler keeps

These rules are what make the tables above safe to rely on:

* A compiler may store a collection in a different way than described here, but never in a way
  that is slower in complexity, and never in a way that changes what a program prints.
* The element type may choose how a list is stored, as `u8[]` does.
* No build flag chooses how a collection is stored.
* A dense integer-keyed table is a list you write yourself
  ([A dense table keyed by small ids](#a-dense-table-keyed-by-small-ids)).
