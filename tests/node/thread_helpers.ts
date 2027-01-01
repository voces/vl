// The helpers of `std:thread` in the JS loader (docs/architecture/core/jobs.md). TypeScript, not VL: it makes the workers.
//
//   1. Calls give the same on 0, 1, 2, 3 and 7 helpers, which are late at random and of which one is ended on the way: the
//      results, the list that they are written into, the reason of a stop, and the list after a stop that JS catches.
//   2. Helpers do take part, and the calls after a stop have them too.
//   3. A helper in a job without an end costs one helper, and then all get a new start.
//   4. Bytes that outgrow their room, and a program whose memory can't grow.
//   5. Which jobs the compiler lets go to a helper, also in a build that reuses an earlier one's modules, and calls that no
//      helper can have.
//   6. The program finds the raw memory as one thread leaves it, also after a stop.
//   7. Loading fails where helpers are asked for and can't be had.
//
// @test-timing native

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { load, VlLoadError } from "../../runtime/loader.js";
import assert from "node:assert/strict";
import { assertEq, build, buildFile, SKIP, withDir } from "./support/vl.ts";

const MIXED = `
import { parallel, parallelInto } from "std:thread"
import { panic } from "std:panic"
import { Buffer, bufferMark, bufferPeak, bufferRelease } from "std:buffer"
type Order = { kind: "stay" } | { kind: "go", to: i32[], name: string } | { kind: "hit", at: { x: f32, by: u8 } | null }
type Unit = { x: f64, hp: i64, team: "red" | "blue", order: Order }
type World = { units: readonly Unit[], seen: Map<string, i32>, out: Set<i32>, stop: i32, work: i32 }
type Step = { x: f64, team: "red" | "blue" }
type Told = { at: i32, text: string, far: boolean | null }
const LONG = "a text that is longer than what the code of a function holds"
const units: Unit[] = []
// Each helper makes these for itself.
const TABLE: readonly i32[] = [3, 5, 9].map((x) => x * x)
const NAMED: readonly { readonly n: i32, readonly of: readonly i32[] }[] = TABLE.map((n) => ({ n, of: [n, TABLE[1]] }))

function reach(w: World, i: i32): i32 {
  const u = w.units[i % w.units.length]
  let h = (w.seen["k\\{i % 7}"] ?? 3) + TABLE[i % 3] + NAMED[i % 2].of[1]
  if w.out.has(i) { h += 11 }
  const o = u.order
  if o.kind == "stay" { h += 1 }
  if o.kind == "go" { h += o.to.length + o.name.length * 3 }
  if o.kind == "hit" {
    const at = o.at
    if at != null { h += at.by as i32 }
  }
  for k in 0 until w.work { h = (h * 31 + k) ^ (h >>> 7) }
  if w.stop > 0 && i % w.stop == w.stop - 1 { panic("stopped at \\{i} with \\{h}") }
  return h
}
function inner(k: i32, i: i32): i32 { return k + i }
function tell(w: World, i: i32): Told {
  const h = reach(w, i)
  let more = 0
  for v in parallel(3, h, inner) { more += v & 7 }
  return { at: h, text: if h % 3 == 0 { LONG } else { "é\\{more}" }, far: if h % 2 == 0 { null } else { h > 0 } }
}
function step(w: World, i: i32): Step {
  return { x: w.units[i].x + (reach(w, i) % 1000) as f64 / 7.0, team: if i % 3 == 0 { "red" } else { "blue" } }
}
function world(stop: i32, work: i32): World {
  const seen: Map<string, i32> = Map()
  const out: Set<i32> = Set()
  for i in 0 until 5 {
    seen["k\\{i}"] = i * i
    out.add(i * 3)
  }
  return { units, seen, out, stop, work }
}
export function fill(n: i32) {
  while units.length > 0 { units.pop() }
  for i in 0 until n {
    const order: Order = match i % 4 {
      0 => { kind: "stay" }
      1 => { kind: "go", to: [i, i + 1], name: "née" }
      2 => { kind: "hit", at: { x: 1.5, by: i as% u8 } }
      _ => { kind: "hit", at: null }
    }
    units.push({ x: i as f64, hp: i as i64, team: "blue", order })
  }
}
export function told(n: i32, stop: i32, work: i32): string {
  let all = ""
  for t in parallel(n, world(stop, work), tell) { all += "\\{t.at} \\{t.text} \\{t.far ?? false};" }
  return all
}
export function steps(stop: i32, work: i32) { parallelInto(units, world(stop, work), step) }
export function shown(): string {
  let all = ""
  for u in units { all += "\\{u.x} \\{u.team} \\{u.hp};" }
  return all
}
function endless(stop: i32, i: i32): i32 {
  let n = i
  if stop > 0 && i > 20 { while n >= 0 { n = (n + 1) & 1023 } }
  for _ in 0 until 100000 { n = (n * 31 + 7) & 1023 }
  if stop > 0 && i == 0 { panic("first") }
  return n
}
export function first(stop: i32): i32 {
  let t = 0
  for v in parallel(32, stop, endless) { t += v }
  return t
}
type Row = { a: i64, b: i64, c: i64, d: i64 }
function wide(all: i64[], i: i32): Row { return { a: all[i], b: 2, c: 3, d: all[all.length - 1 - i] } }
export function large(n: i32): i64 {
  const all: i64[] = []
  for i in 0 until n { all.push(i as i64) }
  let t = 0 as i64
  for r in parallel(n, all, wide) { t += r.a * r.b + r.d }
  const rows: Row[] = all.map((v): Row => { return { a: v, b: 0, c: 0, d: 0 } })
  parallelInto(rows, all, wide)
  for r in rows { t += r.a + r.b * r.d }
  return t
}
let size = 0
// Each time the buffer reaches further than any before it, so that it has bytes that the program never had.
export function traces(): i32 {
  size += 1000
  let h = bufferPeak()
  const mark = bufferMark()
  const b = Buffer(size * 4)
  for i in 0 until size { h = h * 31 + b.loadI32(i * 4) }
  for i in 0 until 1000 { b.storeI32(i * 4, i * 77 + 1) }
  bufferRelease(mark)
  return h
}
`;

const pause = (ms: number) => new Promise((go) => setTimeout(go, ms));

/** `bytes` loaded with `count` helpers that always take part, and how many parts each side ran. */
const loaded = async (bytes: Uint8Array, count: number, isLate: boolean) => {
  const workers: Worker[] = [];
  const why: string[] = [];
  const makeWorker = () => {
    const w = new Worker(new URL("./support/late_helper.mjs", import.meta.url), { workerData: workers.length * 7919 + 1 });
    workers.push(w);
    return w;
  };
  const vl = await load(bytes, { helpers: { count, always: true }, trap: (r: string) => why.push(r), ...(isLate ? { makeWorker } : {}) });
  const call = (name: string, ...a: number[]) => {
    why.length = 0;
    try {
      return String(vl.exports[name](...a));
    } catch (e) {
      return `${(e as Error).message}: ${why.join()}`;
    }
  };
  return { call, workers, why };
};

test("std:thread: any number of helpers gives what one thread gives", { skip: SKIP }, async () => {
  const bytes = await build(MIXED);
  let want: string[] = [];
  for (const count of [0, 1, 2, 3, 7]) {
    const { call, workers } = await loaded(bytes, count, true);
    const got: string[] = [];
    for (let k = 0; k < 60; k++) {
      const n = [1, 2, 31, 33, 100][k % 5];
      const stop = k % 4 === 3 ? 1 + (k * 7) % 90 : 0;
      const work = [30, 3000, 9000][k % 3];
      call("fill", n);
      got.push(call("told", n, stop, work), call("traces"), call("steps", stop, work), call("shown"), call("traces"));
      if (k === 30 && count > 1) workers[0].terminate();
      if (k % 9 === 0) await pause(1);
    }
    for (const w of workers) w.terminate();
    if (count === 0) want = got;
    assert(got.some((t) => t.includes("stopped at")), "no job stopped");
    for (const [i, t] of got.entries()) assertEq(t, want[i], `${count} helpers, answer ${i}`);
  }
});

test("std:thread: helpers take part, and a call that stops leaves the next ones theirs", { skip: SKIP }, async () => {
  const bytes = await build(MIXED);
  const alone = await loaded(bytes, 0, false);
  const { call } = await loaded(bytes, 3, false);
  const time = (c: typeof call) => {
    const from = performance.now();
    c("told", 32, 0, 400000);
    return performance.now() - from;
  };
  for (const c of [alone.call, call]) {
    c("fill", 32);
    for (let i = 0; i < 5; i++) c("told", 32, 5, 1000);
  }
  // Busy machines make single calls slow, so the best of some counts.
  const best = (c: typeof call) => Math.min(...Array.from({ length: 8 }, () => time(c)));
  const [one, many] = [best(alone.call), best(call)];
  assert(many < one * 0.9, `${many.toFixed(1)} ms with helpers, ${one.toFixed(1)} without`);
});

test("std:thread: a job without an end that the loop never comes to", { skip: SKIP }, async () => {
  const { call } = await loaded(await build(MIXED), 2, false);
  const want = (await loaded(await build(MIXED), 0, false)).call("first", 0);
  for (let i = 0; i < 12; i++) {
    assert(call("first", 1).endsWith(": first"), "the first job stops the call");
    assertEq(call("first", 0), want, `call ${i}`);
    if (i % 4 === 0) await pause(400);
  }
});

test("std:thread: bytes that outgrow their room, and a memory that can't grow", { skip: SKIP }, async () => {
  for (const flags of [[], ["--max-memory=262144"]]) {
    const bytes = await build(MIXED, flags);
    const alone = await loaded(bytes, 0, false);
    const { call } = await loaded(bytes, 3, false);
    for (const n of [10, 3000, 100000, 100000, 100000, 20]) assertEq(call("large", n), alone.call("large", n), `${n} ${flags}`);
  }
});

test("std:thread: which jobs may go to a helper", { skip: SKIP }, async () => {
  const program = (top: string, input: string, body: string) =>
    `import { parallel } from "std:thread"\n${top}\nexport function run(): i32 { return parallel(4, ${input}, (q, i) => ${body}).length }\n`;
  const P = "type P = { x: f64 }\nconst p: P = { x: 1.0 }";
  for (const [isSent, top, input, body] of [
    [true, "const G = 9.8", "2.0", "q * G"],
    [true, 'import { sin } from "std:math"', "2.0", "sin(q)"],
    // A record that the program makes may hold the list itself, and a test for a type may let code write it there.
    [false, "const T: readonly i32[] = [1, 2].map((x) => x + 1)\nconst R: readonly { readonly of: readonly i32[] }[] = T.map((_n) => ({ of: T }))", "0", "T[q] + R[i % 2].of[0]"],
    [true, P, "[p, p]", "q[i % 2].x"],
    // The bytes say which objects are one.
    [true, P, "[p, p]", "q[0] === q[1]"],
    [true, P, "[p, p]", "{ const s = IdentitySet<P>()\ns.add(q[0])\nreturn s.has(q[1]) }"],
    [true, "type N = { next: N | null, v: i32 }\nconst n: N = { next: null, v: 1 }", "n", "q.v + i"],
    [true, P, "p", "({ a: { x: q.x }, b: { x: q.x } })"],
    [true, 'import { clone } from "std:copy"\ntype T = { a: i32[], b: i32[] }\nconst l: i32[] = [1]\nconst t: T = { a: l, b: l }', "t", "{ const c = q.clone()\nc.a[0] = 9\nreturn c.b[0] }"],
    // A helper makes the constants for itself, but not one that rests on a variable.
    [true, "const T: readonly i32[] = [1, 2]", "1", "T[(q + i) % 2]"],
    [false, "let n = 1\nconst T: readonly i32[] = [1, n]\nn = 2", "1", "T[(q + i) % 2]"],
  ] as [boolean, string, string, string][]) {
    const module = new WebAssembly.Module(await build(program(top, input, body)) as BufferSource);
    assertEq(WebAssembly.Module.exports(module).some((e) => e.name === "__vl_job0__"), isSent, `${input}: ${body}`);
  }
});

// A job that has an object both by its input and by a constant. Each part has to say the same of it.
const TWICE = `
import { parallel } from "std:thread"
import { clone } from "std:copy"
type P = { readonly x: i32 }
type Q = { readonly p: P, readonly l: readonly P[] }
const ORIGIN: P = { x: 1 }
const q: Q = { p: ORIGIN, l: [ORIGIN] }
function spin(n: i32): i32 {
  let h = n
  for k in 0 until 100000 { h = (h * 31 + k) ^ (h >>> 7) }
  return h & 7
}
function given(q: Q, i: i32): { a: P, b: P, n: i32 } { return { a: q.p, b: ORIGIN, n: spin(i) } }
function asked(q: Q, i: i32): i32 {
  const c = clone([q.l[0], ORIGIN])
  return if spin(i) < 9 && c[0] === c[1] { 1 } else { 0 }
}
export function run() {
  print(parallel(32, q, given).map((r) => if r.a === r.b { "1" } else { "0" }).join(""))
  print(parallel(32, q, asked).map((n) => "\\{n}").join(""))
}
`;

test("std:thread: an object of the input that a constant has too", { skip: SKIP }, async () => {
  const module = await build(TWICE);
  for (const helpers of [0, { count: 3, always: true }]) {
    const out: string[] = [];
    const vl = await load(module, { helpers, print: (l: string) => out.push(l) });
    for (let k = 0; k < 4; k++) vl.exports.run();
    assertEq(out.join(""), "0".repeat(256), JSON.stringify(helpers));
  }
});

test("std:thread: a build on top of an earlier one's modules", { skip: SKIP }, () =>
  withDir("vl-thread-", (dir) => {
    writeFileSync(join(dir, "jobs.vl"), `import { parallel } from "std:thread"
type In = { a: readonly i32[], by: i32 }
function one(q: In, i: i32): i32 { return q.a[i % 2] * q.by + i }
export function all(): i32 {
  let t = 0
  for v in parallel(40, { a: [1, 2], by: 3 }, one) { t += v }
  return t
}
`);
    for (const k of [1, 2]) {
      writeFileSync(join(dir, "t.vl"), `import { all } from "./jobs"\nexport function run(): i32 { return all() + ${k} }\n`);
      const module = new WebAssembly.Module(readFileSync(buildFile(join(dir, "t.vl"), join(dir, "t.wasm"))));
      assert(WebAssembly.Module.exports(module).some((e) => e.name === "__vl_job0__"), `build ${k}`);
    }
    for (const flags of [["--max-memory=1MiB"], []]) {
      const module = new WebAssembly.Module(readFileSync(buildFile(join(dir, "jobs.vl"), join(dir, "t.wasm"), flags)));
      assert(WebAssembly.Module.exports(module).some((e) => e.name === "__vl_job0__"), `with ${flags}`);
    }
  }));

test("std:thread: calls that no helper can have", { skip: SKIP }, async () => {
  const head = 'import { parallel } from "std:thread"\nimport { panic } from "std:panic"\n';
  const end = 'export function run(): i32 { return 7 }\n';
  for (const text of [
    "function unused(): i32 { return parallel(3, 1, (n, i) => n + i).length }\n",
    "function unused<I>(x: I, f: (x: I, i: i32) => i32): i32 { return parallel(40, x, f).length }\n",
    "import { parallelInto } from \"std:thread\"\nfunction unused<T, I>(self: T[], x: I, f) { self.parallelInto(x, f) }\n",
    'function stops(): i32 { return parallel(3, 1, (_n, _i) => panic("x")).length }\nexport function other() { stops() }\n',
  ]) assertEq((await loaded(build(head + text + end), 1, false)).call("run"), "7", text);
});

test("std:thread: loading fails without the helpers that `always` asks for", { skip: SKIP }, async () => {
  const bytes = build(MIXED);
  const fails = (options: object, why: RegExp) =>
    assert.rejects(load(bytes, options), (e: Error) => e instanceof VlLoadError && why.test(e.message));
  const broken = () => new Worker("throw new Error('no such luck')", { eval: true });
  await fails({ helpers: { count: 2, always: true }, makeWorker: broken }, /no such luck/);
  await fails({ helpers: { count: 2, always: true }, makeWorker: () => { throw new Error("not here"); } }, /not here/);
  await fails({ helpers: { count: 2, always: true }, makeWorker: () => new Worker("0", { eval: true }) }, /has ended/);
  await fails({ helpers: { count: 2, always: true }, deferStart: false }, /deferStart/);
  for (const helpers of [null, 0, { count: 0, always: true }]) await load(bytes, { helpers } as object);
});
