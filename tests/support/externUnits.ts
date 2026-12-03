// The separately built units the extern-link suites build: `tests/vl_extern_link_test.ts` merges
// them into one module and runs it natively, `tests/node/extern.ts` links them in a JS embedder.
// Both expect the same logs. Plain TypeScript, so Deno and Node's type stripping both load it.

export type Unit = { name: string; src: string };

// The D1999 witness: unit A exports TWO functions, which is what put `f` in a rec group.
export const WITNESS: Unit[] = [
  {
    name: "a",
    src: "export function f(a: i32): i32 {\n  print(a * 2)\n  return a\n}\n" +
      "export function other(a: i32): i32 { return a + 1 }\n",
  },
  { name: "b", src: "extern function f(a: i32): i32\nf(21)\nf(5)\n" },
];

// A four-unit chain. `a` declares a struct, so its heap-type rec group is non-empty, and
// exports zero to four params over every extern scalar; `b` imports them all and exports
// its own; `c` uses a closure (the env-carrying convention whose exports go through a
// wrapper) and re-exports; `d` imports from `c`.
export const CHAIN: Unit[] = [
  {
    name: "a",
    src: `type P = { x: i32, name: string }
export function z0(): i32 { return 7 }
export function a1(a: i32): i64 { return (a as i64) * 1000000000000 }
export function a2(a: i64, b: f32): f32 { return (a as f32) + b }
export function a3(a: f64, b: i32, c: i64): f64 { return a * (b as f64) + (c as f64) }
export function a4(a: f32, b: f64, c: i32, d: i64): i32 {
  const p: P = { x: c, name: "q" }
  return p.x + (a as! i32) + (b as! i32) + (d as! i32)
}
export function b1(a: boolean): boolean { return !a }
export function z1(): f64 { return 2.5 }
`,
  },
  {
    name: "b",
    src: `extern function z0(): i32
extern function a1(a: i32): i64
extern function a2(a: i64, b: f32): f32
extern function a3(a: f64, b: i32, c: i64): f64
extern function a4(a: f32, b: f64, c: i32, d: i64): i32
extern function b1(a: boolean): boolean
extern function z1(): f64
print(z0())
print(a1(3))
print(a2(4 as i64, 0.5 as f32))
print(a3(1.5, 2, 10 as i64))
print(a4(1.0 as f32, 2.0, 3, 4 as i64))
print(b1(false))
print(z1())
export function mid(a: i32): i32 { return z0() + a }
export function mid2(a: f64): f64 { return a * 2.0 }
`,
  },
  {
    name: "c",
    src: `extern function mid(a: i32): i32
extern function mid2(a: f64): f64
extern function a1(a: i32): i64
const k = mid(1)
const xs = [1, 2, 3].map((v) => v + k)
print(xs[2])
print(mid2(1.25))
print(a1(1))
export function last(a: i32): i32 { return a * 3 }
export function last2(a: i32): i32 { return a - 1 }
`,
  },
  {
    name: "d",
    src: "extern function last(a: i32): i32\nextern function last2(a: i32): i32\n" +
      "print(last(10))\nprint(last2(10))\n",
  },
];
export const CHAIN_LOGS = "7,3000000000000,4.5,13,10,true,2.5,11,2.5,1000000000000,30,9";

// D2618 (plumb PL-042): an extern taken as a VALUE — in a list beside a local function, bound,
// passed, returned, stored in a field, and called through each — over params of every scalar
// and a void result. `b` is PL-042's own witness, widened to one row per delivery position.
export const VALUES: Unit[] = [
  {
    name: "a",
    src: `export function g1(): i32 { return 1 }
export function add(a: i32, b: i64): i64 { return (a as i64) + b }
export function half(x: f64): f64 { return x / 2.0 }
export function neg(b: boolean): boolean { return !b }
export function say(n: i32) { print(n * 100) }
`,
  },
  {
    name: "b",
    src: `extern function g1(): i32
extern function add(a: i32, b: i64): i64
extern function half(x: f64): f64
extern function neg(b: boolean): boolean
extern function say(n: i32): void
function h(): i32 { return 2 }
function pick(i: i32): i32 {
  const fs = [g1, h]
  return fs[i]()
}
print(pick(1))
print(pick(0))
const f = add
print(f(3, 4000000000 as i64))
function apply(k: (f64) => f64, v: f64): f64 { return k(v) }
print(apply(half, 5.0))
function give(): (boolean) => boolean { return neg }
print(give()(false))
type Hooks = { out: (i32) => void }
const hk: Hooks = { out: say }
hk.out(7)
const run = () => {
  const s = say
  s(8)
}
run()
`,
  },
];
export const VALUES_LOGS = "2,1,4000000003,2.5,true,700,800";
