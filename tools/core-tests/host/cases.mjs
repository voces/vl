// Programs whose host matters: exports, `extern`, and exports the host calls back. A line marked `//!`
// must be refused there; otherwise `want` is every line printed or said by the host, in order.
// `externs(say, exports)` gives the host's functions, `use(exports, say, stops)` runs after the top level.
const n = (g) => g instanceof WebAssembly.Global ? g.value : g
export const cases = [
  { name: "scalars", vl: `
export function a(x: i32, y: i32): i32 { return x + y }
export function b(x: i64): i64 { return x * 2 }
export function c(x: f32): f32 { return x / 2 }
export function d(x: f64): f64 { return x + 0.1 }
export function e(x: boolean): boolean { return !x }
`, use: (x, say) => { say(x.a(2147483647, 1), x.b(4294967296n), x.c(0.5), x.d(0.2), x.e(true)); say(x.a(-1, 1), x.b(-1n), x.e(false)); },
    want: `-2147483648 8589934592n 0.25 0.30000000000000004 false
    0 -2n true` },
  { name: "strings", vl: `
export function shout(s: string): string { return s + "!" }
export function size(s: string): i32 { return s.length }
export function twice(s: string, n: i32): string { return if n > 0 { s + twice(s, n - 1) } else { "" } }
`, use: (x, say) => say(x.shout("hé"), x.shout(""), x.size("hé"), x.twice("ab", 3)), want: `"hé!" "!" 3 "ababab"` },
  { name: "bytes", vl: `
export function sum(bs: u8[]): i32 {
  let t = 0
  for b in bs { t += b }
  return t
}
export function back(bs: u8[]): u8[] {
  const o: u8[] = []
  for i in 0 until bs.length { o.push(bs[bs.length - 1 - i] + 1) }
  return o
}
`, use: (x, say) => say(x.sum(new Uint8Array([1, 2, 255])), x.back(new Uint8Array([1, 2, 255])), x.back(new Uint8Array())), want: "258 [0,3,2] []" },
  { name: "opaque-record", vl: `
type P = { x: i32, tag: string | null }
export function make(x: i32): P { return { x, tag: null } }
export function bump(p: P): P { p.x += 1; p.tag = "t\\{p.x}"; return p }
export function show(p: P): string { return "\\{p.x} \\{p.tag ?? "none"}" }
`, use: (x, say) => { const p = x.make(4), q = x.make(4); say(x.show(p)); say(x.bump(p) === p, p === q, x.show(p), x.show(q)); },
    want: `"4 none"
    true false "5 t5" "4 none"` },
  { name: "opaque-list-map-union", vl: `
type A = { a: i32 }
type B = { b: string }
export function xs(): i32[] { return [1, 2] }
export function push(l: i32[], x: i32): i32 { l.push(x); return l.length }
export function m(): {[string]: i32} { const r: {[string]: i32} = Map(); r["k"] = 7; return r }
export function get(r: {[string]: i32}, k: string): i32 { return r[k] ?? -1 }
export function pick(n: i32): A | B | null { return if n == 0 { { a: 1 } } else if n == 1 { { b: "s" } } else { null } }
export function say(v: A | B | null): string { return if v is A { "A" } else if v is B { "B" } else { "null" } }
`, use: (x, say) => { const l = x.xs(); say(x.push(l, 5), x.push(l, 6), x.push(x.xs(), 0)); const r = x.m(); say(x.get(r, "k"), x.get(r, "z")); say(x.say(x.pick(0)), x.say(x.pick(1)), x.say(x.pick(2))); },
    want: `3 4 3
    7 -1
    "A" "B" "null"` },
  { name: "function-value-out-and-back", vl: `
export function adder(n: i32): (x: i32) => i32 { return (x) => x + n }
export function run(f: (x: i32) => i32, x: i32): i32 { return f(x) }
`, use: (x, say) => { const f = x.adder(10), g = x.adder(20); say(x.run(f, 1), x.run(g, 1)); }, want: "11 21" },
  { name: "state-between-calls", vl: `
let n = 0
const seen: i32[] = []
export function next(): i32 { n += 1; seen.push(n); return n }
export function count(): i32 { return seen.length }
next()
print(count())
`, use: (x, say) => { x.next(); say(x.next(), x.count()); }, want: `1
    3 3` },
  { name: "void-export", vl: `
export function hi(n: i32) { print("hi \\{n}") }
`, use: (x, say) => { say(x.hi(3) === undefined); }, want: `hi 3
    true` },
  { name: "export-nobody-calls-uses-generics", vl: `
function first<T>(xs: T[]): T { return xs[0] }
function id(x) { return x }
export function f(): i32 { return first([3, 4]) }
export function g(): string { return first([id("s")]) }
`, use: (x, say) => say(x.f(), x.g()), want: `3 "s"` },
  { name: "mutual-exports", vl: `
export function even(n: i32): boolean { return n == 0 || odd(n - 1) }
export function odd(n: i32): boolean { return n != 0 && even(n - 1) }
`, use: (x, say) => say(x.even(10), x.odd(10)), want: "true false" },
  { name: "only-the-entry-exports", vl: { lib: `
export function hidden(): i32 { return 1 }
export function f(): i32 { return hidden() + 1 }
`, main: `
import { hidden } from "./lib"
export { f, f as g } from "./lib"
export function own(): i32 { return hidden() + 10 }
` }, use: (x, say) => { say(typeof x.hidden, typeof x.own); say(x.own()); }, want: `"undefined" "function"
    11` },
  { name: "export-shares-imported-state", vl: { lib: `
export let n = 1
export function up() { n = n * 2 }
`, main: `
import { n, up } from "./lib"
up()
export function step(): i32 { up(); return n }
export function put(x: i32) { n = x }
print(n)
` }, use: (x, say) => { say(x.step()); x.put(5); say(x.step()); }, want: `2
    4
    10` },
  { name: "stop-and-go-on", vl: `
const xs = [1, 2]
let n = 0
export function at(i: i32): i32 { n += 1; return xs[i] }
export function count(): i32 { return n }
export function div(a: i32, b: i32): i32 { return a / b }
`, use: (x, say, stops) => { say(x.at(1)); try { x.at(2); say("did not stop"); } catch { say("stopped"); } try { x.div(1, 0); say("did not stop"); } catch { say("stopped"); } say(x.count()); }, want: `2
    "stopped"
    "stopped"
    2` },
  { name: "error-in-an-export-nobody-calls", vl: `
print("a")
export function f(x: i32): string {
  return x //!
}
` },
  // Host functions
  { name: "extern-scalars", vl: `
extern function i(x: i32): i32
extern function l(x: i64): i64
extern function s(x: f32): f32
extern function d(x: f64): f64
extern function b(x: boolean): boolean
print(i(-1))
print(l(4294967296))
print(s(0.5))
print(d(0.1))
print(b(true))
if b(false) { print("yes") }
`, externs: (say) => ({ i: (x) => { say("i", x); return x - 1; }, l: (x) => { say("l", x); return x + 1n; }, s: (x) => x * 2, d: (x) => x + 0.2, b: (x) => !x }),
    want: `i -1
    -2
    l 4294967296n
    4294967297
    1
    0.30000000000000004
    false
    yes` },
  { name: "extern-order", vl: `
extern function h(x: i32): i32
extern function log(x: i32): void
function f(a: i32, b: i32, c: i32): i32 { print("f"); return a * 100 + b * 10 + c }
print(f(h(1), h(2), h(3)))
const each = (x: i32) => log(x)
each(h(4))
print("end")
`, externs: (say) => ({ h: (x) => { say("h", x); return x; }, log: (x) => say("log", x) }), want: `h 1
    h 2
    h 3
    f
    123
    h 4
    log 4
    end` },
  { name: "extern-as-a-value", vl: `
extern function h(x: i32): i32
extern function log(x: i32): void
function twice(f: (x: i32) => i32, x: i32): i32 { return f(f(x)) }
print(twice(h, 5))
print([1, 2].map(h)[1])
const o = { run: h }
print(o.run(7))
function each(xs: i32[], f: (x: i32) => void) { for x in xs { f(x) } }
each([8, 9], log)
`, externs: (say) => ({ h: (x) => x * 3, log: (x) => say("log", x) }), want: `45
    6
    21
    log 8
    log 9` },
  { name: "extern-from-two-modules", vl: { host: `
export extern function h(x: i32): i32
`, other: `
extern function h(x: i32): i32
export function viaOther(): i32 { return h(1) }
`, main: `
import { h as call } from "./host"
import { viaOther } from "./other"
print(call(2) + viaOther())
` }, externs: () => ({ h: (x) => x * 10 }), want: "30" },
  { name: "extern-never", vl: `
extern function leave(code: i32): never
export function half(x: i32 | null): i32 {
  if x == null { leave(2) }
  return x / 2
}
export function tryIt(n: i32): i32 { return half(if n < 0 { null } else { n }) }
`, externs: (say) => ({ leave: (c) => { say("leave", c); throw new Error("left"); } }),
    use: (x, say) => { say(x.tryIt(8)); try { x.tryIt(-1); say("came back"); } catch { say("left"); } }, want: `4
    leave 2
    "left"` },
  { name: "extern-globals", vl: `
extern let n: i64
extern const w: i32
function step() { n = n + (w as i64) }
step()
print(n)
export function read(): i64 { step(); return n }
`, externs: () => { const n = new WebAssembly.Global({ value: "i64", mutable: true }, 5n); globalThis.coreHostN = n; return { n, w: new WebAssembly.Global({ value: "i32", mutable: false }, 3) }; },
    use: (x, say) => { say(globalThis.coreHostN.value); globalThis.coreHostN.value = 100n; say(x.read()); }, want: `8
    8n
    103n` },
  // The host calls back
  { name: "callback-in-an-export", vl: `
extern function ask(x: i32): i32
const log: string[] = []
export function answer(x: i32): i32 { log.push("a\\{x}"); return x * 2 }
export function start(x: i32): string {
  log.push("s")
  const r = ask(x) + ask(x + 1)
  let o = "\\{r}"
  for l in log { o += " " + l }
  return o
}
`, externs: (_say, x) => ({ ask: (n) => x().answer(n) }), use: (x, say) => say(x.start(4)), want: `"18 s a4 a5"` },
  { name: "callback-nested", vl: `
extern function ask(x: i32): i32
let depth = 0
export function down(x: i32): i32 {
  depth += 1
  const r = if x == 0 { depth } else { ask(x - 1) }
  depth -= 1
  return r
}
export function now(): i32 { return depth }
`, externs: (_say, x) => ({ ask: (n) => x().down(n) }), use: (x, say) => say(x.down(5), x.now()), want: "6 0" },
  { name: "callback-at-the-top-all-ready", vl: `
extern function go(): void
const xs = [1]
let n: i32
n = 2
export function add(): i32 { xs.push(n); return xs.length }
go()
print(xs.length)
`, externs: (say, x) => ({ go: () => say("add", x().add()) }), want: `add 2
    2` },
  { name: "callback-changes-an-imported-list", vl: { lib: `
export const xs: i32[] = []
export function size(): i32 { return xs.length }
`, main: `
import { size, xs } from "./lib"
extern function go(): void
export function add(n: i32) { xs.push(n) }
print(size())
go()
print(size())
` }, externs: (_say, x) => ({ go: () => { x().add(1); x().add(2); } }), want: `0
    2` },
  { name: "callback-too-early", vl: `
extern function go(): void
function make(): i32[] { print("make"); return [1] }
export function size(): i32 { return xs.length }
go() //!
const xs = make()
` },
  { name: "callback-too-early-through-a-function", vl: `
extern function go(): void
function make(): i32[] { print("make"); return [1] }
export function size(): i32 { return xs.length }
function a() { b() }
function b() { if false { go() } }
a() //!
const xs = make()
` },
  { name: "callback-too-early-by-value", vl: `
extern function go(x: i32): i32
function make(): i32[] { print("make"); return [1] }
export function size(): i32 { return xs.length }
const r = [1].map(go) //!
const xs = make()
print(r.length)
` },
  { name: "callback-too-early-in-a-lambda", vl: `
extern function go(x: i32): i32
function make(): i32[] { print("make"); return [1] }
export function size(): i32 { return xs.length }
const r = [1].map((x) => go(x)) //!
const xs = make()
print(r.length)
` },
  { name: "callback-too-early-in-a-module", vl: { lib: `
extern function go(): void
export function start() { go() }
`, main: `
import { start } from "./lib"
function make(): i32[] { print("make"); return [1] }
export function size(): i32 { return xs.length }
start() //!
const xs = make()
` } },
  { name: "callback-const-moves-up", vl: `
extern function go(): void
export function size(): i32 { return xs.length }
go()
const xs = [1, 2, 3]
print("end")
`, externs: (say, x) => ({ go: () => say("size", x().size()) }), want: `size 3
    end` },
  { name: "no-export-reads-it", vl: `
extern function go(): void
function make(): i32[] { print("make"); return [1] }
function size(): i32 { return xs.length }
export function one(): i32 { return 1 }
go()
const xs = make()
print(size())
`, externs: (say, x) => ({ go: () => say("one", x().one()) }), want: `one 1
    make
    1` },
  { name: "only-another-modules-export-reads-it", vl: { lib: `
extern function go(): void
function make(): i32[] { print("make"); return [1] }
export function size(): i32 { return xs.length }
go()
const xs = make()
`, main: `
import { size } from "./lib"
print(size())
` }, externs: (say) => ({ go: () => say("go") }), want: `go
    make
    1` },
  { name: "std-host-functions-call-nothing-back", vl: `
import { nowMillis } from "std:time"
export function get(): i32 { return n }
const t = nowMillis()
const n = [t > 0].length
print(n)
`, use: (x, say) => say(x.get()), want: `1
    1` },
  { name: "end-of-top-level-never-assigned", vl: `
let n: i32 //!
export function get(): i32 { return n } //!
print("a") //!
` },
  { name: "end-of-top-level-sometimes-assigned", vl: `
extern function flag(): boolean
let n: i32 //!
if flag() { n = 1 } //!
export function get(): i32 { return n } //!
` },
  { name: "end-of-top-level-assigned", vl: `
let n: i32
export function get(): i32 { return n }
n = 4
`, use: (x, say) => say(x.get()), want: "4" },
  // What a test proved does not survive a call that can run an export that writes it
  { name: "fact-lost-over-a-host-call", vl: `
extern function go(): void
type P = { v: string | null }
const p: P = { v: "a" }
export function clear() { p.v = null }
export function f(): i32 {
  if p.v != null {
    go()
    return p.v.length //!
  }
  return 0
}
` },
  { name: "fact-kept-when-no-export-writes", vl: `
extern function go(): void
type P = { v: string | null }
const p: P = { v: "abc" }
export function read(): boolean { return p.v == null }
export function f(): i32 {
  if p.v != null {
    go()
    return p.v.length
  }
  return 0
}
`, externs: (say, x) => ({ go: () => say("null", x().read()) }), use: (x, say) => say(x.f()), want: `null false
    3` },
  { name: "fact-on-a-let-lost-over-a-host-call", vl: `
extern function go(): void
let v: string | null = "a"
export function clear() { v = null }
export function f(): i32 {
  if v != null {
    go()
    return v.length //!
  }
  return 0
}
` },
  // Declarations that must be refused
  { name: "extern-string", vl: `
extern function show(s: string): void //!
show("a")
` },
  { name: "extern-no-result", vl: `
extern function log(x: i32) //!
log(1)
` },
  { name: "extern-void-value", vl: `
extern function log(x: i32): void
const x = log(1) //!
` },
  { name: "extern-disagree", vl: { a: `
extern function h(x: i32): i32 //!
export function f(): i32 { return h(1) }
`, main: `
import { f } from "./a"
extern function h(x: i32): f64 //!
print(f())
print(h(1))
` } },
  { name: "extern-const-assigned", vl: `
extern const w: i32
w = 2 //!
print(w)
` },
  { name: "export-types-from-its-body", vl: `
function shout(s: string) { return s + "!" }
export function f(x) { return shout(x) }
export function g(x) {
  const y: f64 = x
  return y / 2.0
}
`, use: (x, say) => say(x.f("a"), x.g(3)), want: `"a!" 1.5` },
  { name: "export-variables", vl: `
export const n = 3
export const on = true
export let k: i32 = 1
export function bump() { k += 1 }
`, use: (x, say) => { x.bump(); say(x.bump === undefined, n(x.n), n(x.k)); }, want: "false 3 2" },
  { name: "export-nominal", vl: `
type Metres = new f64
type Name = new string
export function far(m: Metres): Metres { return m * 2.0 }
export function hi(s: Name): Name { return s }
type Raw = new u8[]
export function same(b: Raw): Raw { return b }
export const far0: Metres = 2.5
`, use: (x, say) => say(x.hi("bo"), x.same(new Uint8Array([7])), typeof x.far0), want: `"bo" [7] "undefined"` },
  { name: "vectors-inside", vl: `
export function sum(a: f32): f32 {
  const v = __splat_f32x4__(a)
  const w = __add_f32x4__(v, v)
  return __extract_lane_f32x4__(w, 0) + __extract_lane_f32x4__(w, 3)
}
`, use: (x, say) => say(x.sum(1.5)), want: "6" },
  // Neither the operator nor the getter is an export.
  { name: "declared-for-a-type", vl: `
export type V = new { x: i32 }
export function "+"(self: V, o: V): V { return { x: self.x + o.x } }
export get dbl(self: V): i32 { return self.x * 2 }
function where(at: { file: string, line: i32, col: i32 } = __callsite__): i32 { return at.col }
export function twice(n: i32): i32 {
  const v: V = { x: n }
  return (v + v).dbl + where()
}
`, use: (x, say) => say(Object.keys(x).join(" "), x.twice(5)), want: `"twice" 44` },
];
