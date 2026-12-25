# Numeric and GPU code

The tools for simulation, graphics and other number-heavy programs, and where each is described
in full: vector types with their own operators, rounding to an integer, tables of numbers, and
buffers a GPU API reads without a copy.

## Vectors with operators

A function named by a quoted operator declares that operator for your own type. Its first
parameter is `self`, the left operand ([operators](operators.md#operators-on-your-own-types)).
Named functions such as `dot` read as methods when their first parameter is `self`.

```vl
import { sqrt } from "std:math"

type Vec3 = { x: f64, y: f64, z: f64 }

function "+"(self: Vec3, o: Vec3): Vec3 {
  return { x: self.x + o.x, y: self.y + o.y, z: self.z + o.z }
}
function "-"(self: Vec3, o: Vec3): Vec3 {
  return { x: self.x - o.x, y: self.y - o.y, z: self.z - o.z }
}
function "*"(self: Vec3, k: f64): Vec3 {
  return { x: self.x * k, y: self.y * k, z: self.z * k }
}
function dot(self: Vec3, o: Vec3): f64 {
  return self.x * o.x + self.y * o.y + self.z * o.z
}
function normalized(self: Vec3): Vec3 {
  return self * (1.0 / sqrt(self.dot(self)))
}

const a: Vec3 = { x: 3.0, y: 0.0, z: 4.0 }
const b: Vec3 = { x: 1.0, y: 2.0, z: 3.0 }
print((a + b * 2.0).y) // prints 4
print(a.dot(b)) // prints 15
print(a.normalized().z) // prints 0.8
```

`std:math` has the scalar functions: `sin`, `cos`, `atan2`, `hypot`, `cbrt`, `pow`, `clamp`, `mix`,
`smoothstep`, `PI` and the rest. `sqrt`, `floor`, `abs`, `min` and `max` are also methods of a
number, with no import: `x.sqrt()`.

A vector built from literals and small operators, and only read or copied inside one function, is
held in local variables and costs no allocation. A vector is a record on the heap when it is
returned, stored in a list or a top-level variable, copied from a parameter, chosen by an `if`,
compared, passed to or built by a function too large to copy in, or both reassigned and written
through a field. `vl build -O` and `-O3` remove many of those too.

## Rounding to an integer

A cast to an integer is exact or fails, so round first and say which way: `floor`, `ceil`,
`trunc` or `nearest`. A small function names the step where a program needs it often.

```vl
import { filled } from "std:array"

function cell(x: f64, size: f64): i32 { return (x / size).floor() as! i32 }

const counts = filled(4, 0)
for x in [0.5, 1.9, 6.0] { counts[cell(x, 2.0)] += 1 }
print(counts[0]) // prints 2
print(counts[3]) // prints 1
print(cell(size: 2.0, x: -0.5)) // prints -1
```

The example also shows two things that help numeric code. `filled(n, v)` from `std:array` makes a
table of `n` slots to write by index. A call may name its arguments, in any order, which keeps
several numbers of one type from being swapped.

`i32 * f64` is an `f64`. Beside an `f32`, a float literal is an `f32`; see
[porting numeric code](operators.md#porting-numeric-code-from-jsts).

## Buffers of one number type

`Buffer(n)` from `std:buffer` is `n` bytes of linear memory, which a JavaScript host reads in
place. A view gives it an element type and is read and written by index, with a range check:
`f32view`, `i32view`, `u16view` and `u8view`. The arguments are the byte offset and the number of
elements.

```vl
import { Buffer, f32view, u16view } from "std:buffer"

const heights = Buffer(4 * 4).f32view(0, 4)
heights[2] = 1.5
heights[2] += 1
print(heights[2]) // prints 2.5

const indices = Buffer(3 * 2).u16view(0, 3)
for i in 0 until indices.length { indices[i] = 2 - i }
print(indices[0]) // prints 2
```

An `f32view` suits a WebGPU `float32` attribute buffer or a `Float32Array`, and a `u16view` a
`uint16` index buffer.

## Vertices and other mixed layouts

`flat type` declares a record with a byte layout. `Vertex.size` is its size in bytes, and
`Vertex.nx` is the byte offset of field `nx`. Fields sit in the declared order with no padding, so
where a format needs padding, declare a field for it
([spec T4.8](../spec/records.md#t4-8)). Use the offsets in place of numbers counted by hand:

```vl
import { Buffer, loadF32, storeF32, storeI32 } from "std:buffer"

flat type Vertex = {
  px: f32, py: f32, pz: f32,
  nx: f32, ny: f32, nz: f32,
  biome: i32,
}

const count = 3
const verts = Buffer(count * Vertex.size)

function putVertex(i: i32, x: f64, y: f64, z: f64, biome: i32) {
  const o = i * Vertex.size
  storeF32(verts, o + Vertex.px, x as f32)
  storeF32(verts, o + Vertex.py, y as f32)
  storeF32(verts, o + Vertex.pz, z as f32)
  storeF32(verts, o + Vertex.nx, 0)
  storeF32(verts, o + Vertex.ny, 1)
  storeF32(verts, o + Vertex.nz, 0)
  storeI32(verts, o + Vertex.biome, biome)
}
for i in 0 until count { putVertex(i, x: i * 0.5, y: 0.0, z: 1.0, biome: 7) }

export function vertsPtr(): i32 { return verts.base }
export function vertsLength(): i32 { return verts.length }
export function vertexStride(): i32 { return Vertex.size }
export function normalOffset(): i32 { return Vertex.nx }
export function biomeOffset(): i32 { return Vertex.biome }

print(Vertex.size) // prints 28
print(Vertex.biome) // prints 24
print(loadF32(verts, 2 * Vertex.size + Vertex.px)) // prints 1
```

Adding or moving a field changes every offset with it. Exporting the offsets keeps the host's
copy in step too:

```js
const layout = {
  arrayStride: vl.exports.vertexStride(),
  attributes: [
    { shaderLocation: 0, offset: 0, format: "float32x3" },
    { shaderLocation: 1, offset: vl.exports.normalOffset(), format: "float32x3" },
    { shaderLocation: 2, offset: vl.exports.biomeOffset(), format: "sint32" },
  ],
};
const bytes = vl.memory.u8().subarray(
  vl.exports.vertsPtr(),
  vl.exports.vertsPtr() + vl.exports.vertsLength(),
);
device.queue.writeBuffer(vertexBuffer, 0, bytes);
```

To hand the host every field at once, walk the type. The offsets are the widths added up, since a
flat type has no padding:

```vl
flat type Vertex = {
  px: f32, py: f32, pz: f32,
  biome: i32,
}

function widthOf<F>(): i32 {
  return match F {
    f32 => 4
    i32 => 4
    _ => refuse "no width for this field"
  }
}

function typeOf<F>(): string {
  return match F {
    f32 => "f32"
    i32 => "i32"
    _ => refuse "no name for this field"
  }
}

function layoutOf<T>(): string {
  const rows: string[] = []
  let at = 0
  for field f: F in T {
    rows.push("\"\{f.name}\":{\"offset\":\{at},\"type\":\"\{typeOf<F>()}\"}")
    at += widthOf<F>()
  }
  return "{\"stride\":\{at},\"fields\":{" + rows.join(",") + "}}"
}

export function vertexLayout(): string { return layoutOf<Vertex>() }

print(Vertex.size) // prints 16
```

`JSON.parse(vl.exports.vertexLayout())` gives the host `stride` and each field's `offset` and
`type`, enough to build the WebGPU attributes or a WGSL struct. A field of a type `widthOf` does
not list is refused when the program compiles.

`storeF32` and the other offset functions do not check the offset, so an index past the end
writes over whatever is there.

## Handing memory to the host

Allocating can grow the memory, which detaches views the host took before. Take the view after
the call that fills the buffer, or start the memory large enough
([host views](costs.md#host-views-of-linear-memory)). Running a module and passing it functions
is [calling host functions](extern.md#running-a-module-from-javascript).

For heavier work, `std:simd` computes on four floats or sixteen bytes at once, and
[workers](workers.md) share one memory between threads.
