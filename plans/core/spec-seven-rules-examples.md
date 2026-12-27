# Examples that go into docs/spec at the switch to the new core (PR 14107)

Each is the spec's own example for its rule. The spec tests run on today's compiler, which answers these differently, so add them when the new core becomes the default. Until then, the PR that builds a rule keeps the same results in its own tests.

## E1.1

```vl
print(6 & 3 == 2) // prints true
```

## E1.2

```vl
const m = Map<string, i32>()
print(m["a"] ?? 0 > 3) // refused: unparenthesized `??` mixed with `>` — add parentheses to make the grouping explicit
```

## T9.5

```vl
type W = { x: f64 }
function widen<T>(p: T): f64 {
  const w: W = p
  return w.x
}
print(widen({ x: 1 })) // prints 1
```

## T9.5a

```vl
function next<T>(x: T): T {
  const b: i64 = x
  return x + 1
}
print(next(2147483647)) // prints 2147483648
```

## M2.3a

```vl
// file: counter.vl
export readonly let count = 0
export function bump() { count = count + 1 }
// file: main.vl
import { bump, count } from "./counter"

bump()
print(count) // prints 1
```

## M2.3a

```vl
// file: counter.vl
export readonly let count = 0
// file: main.vl
import { count } from "./counter"

count = 5 // refused: `count` can't be assigned here: ./counter exports it as `readonly let`
```

## T4.4

```vl
type Box = { h: i32, width: i32 | null }
function show(b: Box) { print(b.width ?? "none") }
show({ h: 1, widht: 3 }) // refused: this object literal sets `widht`, which Box does not declare
```

## T4.5

```vl
function same(x) { return x }
const w: { x: f64 } = same({ x: 7 })
print(w.x / 2) // prints 3.5
```

## T4.10

```vl
type A = { r: i32 }
type B = { r: string }
function pick(c: boolean, a: A, b: B) { return if c { a } else { b } }
print(pick(false, { r: 1 }, { r: "x" }).r) // prints x
```

## T3.6

```vl
function half(c: boolean, a: i32, b: f64) {
  const v = if c { a } else { b }
  return v / 2
}
print(half(true, 3, 0.5)) // prints 1.5
const m = Map<string, i32>()
m["tea"] = 3
const usual: f64 = 2.5
print((m["tea"] ?? usual) / 2) // prints 1.5
```

## T3.6

```vl
function inc(a) { return a + 1 }
function half(a) { return a / 2.0 }
function g() {
  const xs = [inc, half] // a call through xs is an f64
  print(xs[0](4) / 2) // prints 2.5
}
g()
```

## T7.3

```vl
type P = { x: i32 }
type A = { x: i32, z: i32 }
type B = { x: i32, z: i32 | null }
const a: A = { x: 7, z: 9 }
const b: B = { x: 7, z: 9 }
const keys = Set<P>()
keys.add(a)
keys.add(b)
print(keys.length) // prints 1
```
