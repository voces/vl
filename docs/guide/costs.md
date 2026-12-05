# What collections cost

Every collection in VL states the complexity of its operations, and **that statement is part
of the contract**, like the type. A later compiler may make an operation faster. It may not
make it slower in complexity, and it may never change what a program prints to do so.

The **complexity** column below is the promise. The **measured** column is what one machine
read on 2026-09-25, as a guide to size and not as a promise: `vl build -O`, run with `vl run`,
the fastest of five runs, program startup subtracted, divided by the number of operations.
Where two numbers are given, the smaller table came first; a hash table's per-operation time
rises as it outgrows the processor's caches, while its complexity stays the same.

## Lists — `T[]`

| operation | complexity | measured |
| --- | --- | --- |
| `xs.push(v)` | amortised O(1): the storage doubles when full, so it can hold up to twice the elements | 4.6–4.8 ns |
| `xs.pop()` | O(1) | 3.3–3.7 ns |
| `xs[i]`, `xs[i] = v` | O(1); an index out of range traps | 1.3–1.6 ns (`i32[]`) |
| `xs.get(i)` | O(1); `null` out of range | |
| `xs.length` | O(1) | |
| `xs.slice(a, b)` | O(b − a): a new list | 24 ns for 10 elements, 440 ns for 1,000 |
| `xs.includes(v)`, `xs.indexOf(v)` | O(n) | 0.6–0.8 ns per element compared |
| `for x in xs`, `==` | O(n) | |

A list is shared, not copied: `const b = a` is a second name for the same list, and a push
through either is seen through both.

An empty `[]` (and a `Map()`) allocates only its own small header: it starts on a zero-length
storage that every empty value of its type shares, and its first push allocates storage of its
own. A lambda that captures nothing is a constant, so passing `(a, b) => a < b` allocates
nothing either; one that captures allocates each time it is evaluated.

A list literal of constants that a `for` iterates, `for side in [1.0, -1.0]`, is built once
for the whole program, so entering the loop allocates nothing. Its elements must be `i32`, `f64`,
boolean or string literals, or `const`s holding one; `for p in [a, b, c]` builds its list on
every entry.

### The element type sets the cost

The element type decides how each element is stored, and that matters more than any other
choice here:

| element type | stored as | read, per element (in order) |
| --- | --- | --- |
| `i32[]` | 4 bytes per element | 1.3–1.6 ns |
| `u8[]` | 1 byte per element | 1.1 ns |
| `P[]` (a record) | a reference per element | 4.1–7.0 ns |
| `(P \| null)[]` | a reference per element; `null` is free | 4.6–5.6 ns |
| `(i32 \| null)[]` | **a separate heap box per element, `null` included** | 6.1–9.2 ns, about **5×** `i32[]` |

**A nullable number costs a box.** In `(i32 | null)[]` every element is its own small heap
object. The times above read the list in order; reading a million-element list at scattered
indices measured 59 ns per read against 4.3 ns for `i32[]`, about **14×**, since each read follows a
pointer to its own box. `(f64 | null)[]` is the same (7.2–10.5 ns a read, against 2.2–3.0 ns for `f64[]`);
`(boolean | null)[]` is not boxed (3.0–3.3 ns, against 1.8–2.2 ns). A boxed list allocates for
every `null` you push too:
`xs.push(null)` in a loop measured 16 ns per push at 2 million elements and 61 ns at 8 million,
because each push allocates. Pushing one `null` value you made once
(`const none: i32 | null = null`, then `xs.push(none)`) measured 5–6 ns at both sizes. In a hot
loop, prefer a plain `i32[]` with a value you never store (`-1`), or a separate `u8[]` saying
which slots are filled. A nullable *record* element, `(P | null)[]`, has no such cost.

## Maps — `{[K]: V}`, also spelled `Map<K, V>`

A map is a hash table keyed by `string`, `i32` or `i64`.

| operation | complexity | measured, `i32` key | `i64` key | `string` key |
| --- | --- | --- | --- | --- |
| `m[k] = v`, `m[k]`, `m.get(k)`, `m.has(k)` | O(1) expected | 15–43 ns | 19–61 ns | 70–107 ns |
| `m.delete(k)` | O(1) expected | 46–88 ns | | |
| `m.length` | O(1) | | | |
| `m.clear()` | O(capacity), allocates nothing; capacity is kept | | | |
| `for k, v in m`, `m.keys()`, `m.values()` | O(n), in **insertion order** | 7–10 ns per entry | | |

Insertion order is part of the contract: iterating a map visits keys in the order they were
first inserted, whatever the key type, and deleting and re-inserting a key moves it to the end.
A miss (`m[k]` for an absent key) is `null`, and a stored `0` is not a miss.

A map read of a number (`m.get(k)`, `m[k]`), like a number list's `xs.get(i)` and `xs.pop()`,
is `T | null`. Read with `?? d`, it allocates nothing. Held in a `const` and then only tested
for `null` and read where it is known not to be, it allocates nothing either. If the `const` is
also passed on, returned, stored or captured as `T | null`, it is a box.

## Sets — `Set<T>`

A set costs what a map costs: `s.add(x)` and `s.has(x)` are
O(1) expected (13.6–43 ns with `i32` elements), `s.length` is O(1), and `for x in s` is O(n)
in insertion order.

## Strings — `string`

A string is immutable UTF-8, indexed by **byte**.

| operation | complexity | measured |
| --- | --- | --- |
| `s[i]` (a byte, 0–255) | O(1) | 1.2–1.9 ns |
| `s.length` (bytes) | O(1) | |
| `s.slice(a, b)` | O(1): a view that shares the bytes | 3 ns, whether 10 or 10,000 bytes long |
| `a + b` | at most O(len a + len b) | |
| `s = s + piece` in a loop | amortised O(len piece) per append | 15–16 ns per one-byte append |
| `==`, `for cp in s`, `s.cpAt(i)`, `s.cpLen()` | O(n) | |

Because a slice shares its bytes, a small slice of a large string keeps the whole large string
alive. A string remembers its hash once computed, so using the same string as a map key again
does not rehash it.

## `readonly T[]` — what it does and does not promise

`readonly T[]` is a **view** of an ordinary list, stored the same way, so passing a `T[]` where a
`readonly T[]` is expected costs nothing and copies nothing. It promises one thing: **you cannot
write through this handle** (`push`, `pop`, `xs[i] = v` and the other writers are refused).

It does not promise that the list stays the same. Any other handle on the same list can still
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
print(total(v))        // 6: the view sees the push made through `a`
```

So `readonly` is not immutability, and it is not a snapshot. For a copy you can rely on, build
a new list (`xs.slice(0, xs.length)`).

## The linear-memory tier — `u8[]`, `Buf` and views

`u8[]` and `Buf` both hold bytes, and they are for different jobs.

**`u8[]`** is an ordinary list, one byte per element (a quarter of an `i32[]`), with every list
operation and the same costs. It is the right tool for bytes that stay inside your program: a
file you read with `std:fs`, a format you decode with `std:bytes`, a buffer you build and
write out.

**`Buf`** (`std:buffer`) is a range of linear memory, the flat memory a host such as a browser
or a GPU API reads directly. Reading through a typed view (`i32view(b, off, n)`, then `v[i]`)
is O(1) with a range check, and measured 1.0–1.2 ns per element, the same as an `i32[]`.
Reach for it when:

* a host must read or write the bytes in place, without a copy: a GPU upload, a shared audio
  buffer, memory shared between workers;
* you want SIMD, which works only on linear memory;
* you hold a large array of numbers and nothing else, and want it outside the garbage
  collector's heap.

A `Buf` can hold only numbers and bytes, never a reference to a list, record or string, and
its memory is managed by you: `bufferRelease(mark)` frees every `Buf` made after the mark, and
a `Buf` used after that reads whatever is there now. Copying between a `u8[]` and a `Buf` is
O(n).

## A dense table keyed by small ids

For ids your program hands out itself, such as object handles or entity numbers, a list with
one slot per id beats a map: a read is a list access with no hashing. std has no type for it;
it is a few lines of your own code:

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
print(lookup(3)?.a ?? 0)   // prints 1
store(3, null)             // delete: the slot stays
print(lookup(3) == null)   // prints true
```

| operation | complexity |
| --- | --- |
| `lookup(id)` | O(1); `null` for a negative or unset id |
| `store(id, v)` | O(1), amortised O(id) when `id` is past the end; a negative `id` traps |
| walking the ids present | O(highest id): visit each slot and skip the `null`s |
| memory | one slot per id from 0 to the highest id ever stored; the list never shrinks |

Measured against a map on the same work (one million objects given ascending ids 7 apart in
one shared id space, each deleted 2,000 objects later, 32 lookups per object, about one in ten
missing; `bench/collections/id-table/`):

| value type | `(V \| null)[]` | `{[i32]: V}` |
| --- | --- | --- |
| a record | 6.2–6.8 ns per operation | 10.6 ns |
| `i32` | 12.3 ns at 250,000 objects, 42.8 at 1,000,000 | 13.4–19.2 ns |

With a number as the value, each stored `null` and value is boxed (see "A nullable number costs
a box" above), so the list gains little over a map and loses at size. Use the list for dense or
mostly dense ids with record or list values. Use a map when ids are large, negative, or sparse
enough that one slot per id wastes memory, or when you need insertion order.

## Running a whole program as one call

When a VL module runs under a V8 embedder (Deno, Node or a browser; the `vl` host itself uses
wasmtime and is not affected), V8 compiles wasm per function and tiers up per function: a call
that is already running stays in the baseline tier (Liftoff). A program shaped as one big export
(a bake, a build tool) runs its first long call there. A consumer measured the first call of one
hot function at 1.3 s against 0.48 s afterwards, and 0.52 s with V8's `--no-liftoff` (Deno:
`--v8-flags=--no-liftoff`), which is one workaround.
Most programs call their hot functions many times and barely notice.

## Host views of linear memory

A JS host reads a `Buf` through a typed array over `memory.buffer`. When wasm memory grows,
that buffer is **detached**: every view taken before reads `undefined` and has `byteLength` 0.
`Buffer(n)` grows the memory whenever an allocation passes its current size, so any export
that allocates can detach views the host took before calling it. The first symptom is often
far from the cause, such as a GPU call failing on an `undefined` field a few calls later.

Two patterns avoid it. For a game or any program with a known memory budget, the first is the
whole fix:

* **Start the memory large enough.** `vl build --initial-memory=8MiB` (bytes, or `KiB`, `MiB`,
  `GiB`, a whole number of 64 KiB pages) declares the memory at that size, so allocations that
  stay under it never grow it and never detach anything. Add `--max-memory=<size>` to make an
  allocation past a budget trap instead of growing. Emscripten (`-sINITIAL_MEMORY`), Rust and
  Zig (`--initial-memory`) and AssemblyScript (`--initialMemory`) offer the same setting.
* **Re-take views after any call that may allocate.** Build each typed array from
  `memory.buffer` after the call returns, or check `view.byteLength === 0` and rebuild it.
  wasm-bindgen's generated glue and Go's `wasm_exec.js` both do this. A lazy accessor keeps it
  to one place, and is cheap enough to call before every use:

  ```js
  let u8 = null
  // The current byte view of the instance's memory, rebuilt only after a growth detached it.
  const bytes = () =>
    u8 !== null && u8.byteLength !== 0 ? u8 : (u8 = new Uint8Array(instance.exports.memory.buffer))
  ```

  JS evaluates arguments left to right, so `gpu.write(bytes(), vl.render())` takes the view
  BEFORE `render` runs and may hand over a detached one. Call the export first and take the
  view in the call that uses it.

A memory built with `--shared-memory` never detaches: it is backed by a `SharedArrayBuffer`,
which grows in place, but a view taken before a growth still covers only the old length. The
`bytes()` accessor above never sees a zero length there, so it would keep the stale view: for a
shared memory compare `u8.length` with `instance.exports.memory.buffer.byteLength` instead.
Running one module in several workers over one shared memory, and the `std:atomic` operations
that coordinate them, is [workers.md](workers.md).

`memory.toResizableBuffer()` returns a buffer that grows in place instead of detaching. It is a
JS API extension, shipping in V8; check support in the engines you target. It requires the memory
to declare a maximum (V8 throws "Memory must have a maximum" otherwise), so build with
`--max-memory=<size>`, or `--shared-memory=<pages>` for a shared memory.

## Memory across passes

Observation from a consumer, not yet measured here and with no mechanism claimed: a program that
allocates many large `f32[]`/`i32[]`/`u8[]` arrays per pass peaked at about 2.7 times the
resident memory of the same program on typed arrays (2.58 GB against 0.96 GB at 11 M cells).
Reusing scratch arrays across passes avoids it. For profiling, build with `--names` so profilers
show function names instead of `wasm-function[N]`; it is kept through `-O3`.

## The rules the compiler keeps

These are owner rulings, and they are what makes the tables above safe to rely on:

* No automatic change of representation is ever slower than the collection's own baseline
  representation, and none changes what a program prints.
* A representation may be chosen by the **type** (as `u8[]` is today) at any time. One chosen by
  **size** alone must depend only on `.length`, must not flip back and forth, and must fall back
  exactly to the baseline. One chosen by the **pattern of the data** is allowed only when a named
  type already offers the same representation (a dense integer-keyed mode inside `{[i32]: V}` is
  exempt from this one condition), its exit back to the baseline is one-way, `vl run --stats`
  reports each exit, and this page names what triggers it. None exists today.
* No build flag selects a representation.
* A dense integer-keyed table is a list you write yourself ("A dense table keyed by small ids"
  above); a mode a map switches into would be tier 3, with an observable and a named trigger.
