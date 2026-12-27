# Examples that go into docs/spec when the rule is built

Today's compiler does not follow these yet, and the spec can hold no `diverges` example.

## T9.14a: a function that fits an inferred type
```vl
// file: lib.vl
export const pages = [(q) => q]
export function first() { return pages[0]("hi") }
// file: main.vl
import { first, pages } from "./lib"

pages[0] = (x) => { print("log"); return x }
print(first()) // prints log, hi
```
```vl
// file: lib.vl
export const sums = [(a, b) => a + b]
// file: main.vl
import { sums } from "./lib"

sums.push((a, b) => a * b) // refused: strings can be added but not multiplied
```
## E17.1: a record field is no operator
```vl
const r = { "[]": (k: i32) => k }
print(r[1]) // refused: declare `function "[]"(self: …, k: i32)`
```
## N5.1a: a function from another module, whoever imports it
```vl
// file: lib.vl
export type O = { v: i32 | null }
export function get(o: O, f: () => void): i32 {
  if o.v != null { f(); return o.v } // refused
  return 0
}
```
The one test that changes: tests/cases/modules/fn-binding-setter-cross-module/ (its `show` needs `const m = b.m`). tests/cases/known/D21030 comes right.
## E8.6a: a cast never copies a list, map, set or record
```vl
type K = 1 | 2
const own: i32[] = [1, 2]
function get(): i32[] | K[] { return own }
const ks: K[] = get() as! K[] // refused: copy it, `[...(get() as! K[])]`
```
```vl
type K = 1 | 2
const own: i32[] = [1, 2]
function get(): i32[] | K[] { return own }
const ks: K[] = (get() as! K[]).map((v) => { own[1] = 9; return v }) // refused: the write may reach the list
```

# N2.3, T4.5b, T3.1a (approved 2026-12-26 18:41Z), for the build
```vl
function f(x: i32 | string): i32 {
  if x == 2 { return x + 1 }
  return 0
}
print(f(2)) // prints 3
```
```vl
function f(x: f64 | string): f64 {
  if x == 2.5 { return x }
  return 0.0
}
print(f(2.5)) // prints 2.5
```
```vl
function f(n: i32): i32 {
  if n is 0 {
    let acc = n
    acc += 3
    return acc
  }
  return n
}
print(f(0)) // prints 3
```
```vl
function clear(j: { f: i32 | null }) { j.f = null }
const r = { f: 7 }
print(r.f + 1)
clear(r)
print(r.f == null) // prints 8, true
```
```vl
type A = { x: i32 }
type B = { y: i32 }
const r: { x: i32, y: i32, z: i32 } = { x: 1, y: 2, z: 3 }
const v: A | B = r
print(v is A)
print(v is B) // prints true, true
```
```vl
const xs: (1 | 2)[] = [1, 2]
const ro: readonly i32[] = xs
print(ro[0]) // prints 1
```
```vl
function f(n: i64): i64 {
  if n == 0 {
    const m = n
    let acc = m
    acc += 5000000000
    return acc
  }
  return n
}
print(f(0)) // prints 5000000000
```
