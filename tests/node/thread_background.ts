// `background` of `std:thread` in the JS loader (docs/architecture/core/jobs.md). TypeScript, not VL: it makes the workers.
//
//   1. Jobs bring the same on 0, 1 and 3 helpers: what each got of an input that changes meanwhile, and which objects of a result
//      are one. A cancelled one brings nothing, and every task ends once.
//   2. Helpers do run the jobs, and the program goes on meanwhile.
//   3. A job that stops the program stops it with its own reason.
//   4. A job without an end costs its helper alone once it is cancelled, and then nothing is left to wait for.
//   5. Bytes that outgrow their room, and helpers that can't be had.
//   6. What is one object stays one, and a record of a union the same member of it.
//   7. Constants that a helper makes for itself.
//   8. Which jobs the compiler lets go to a helper.
//
// @test-timing native

import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { load } from "../../runtime/loader.js";
import assert from "node:assert/strict";
import { assertEq, build, SKIP } from "./support/vl.ts";

const MIXED = `
import { background, parallel } from "std:thread"
import { Task } from "std:task"
import { panic } from "std:panic"

type P = { x: f64, y: f64 }
type Kind = { a: i32 } | { b: i32 } | { t: string } | null
type In = { ps: P[], n: i32, name: string, m: Map<string, i32[]>, s: Set<i32>, k: Kind, o: u8[] }
type Out = { path: P[], best: P | null, name: string, m: Map<string, i32[]>, ks: Kind[], deep: { l: P[][] }, sum: f64 }

function spin(n: i32): f64 {
  let t = 0.5
  for i in 0 until n * 3000 { t = t * 1.0000001 + 0.1 }
  return t
}
function work(q: In): Out {
  const s = spin(q.n % 7)
  if q.n % 50 == 49 { spin(200) }
  const path: P[] = []
  for p, i in q.ps { path.push({ x: p.x + i, y: p.y * 2 }) }
  const shared: P = { x: 1, y: 2 }
  // Some answers have one point in two places.
  const best = if q.n % 5 == 0 { path.get(0) ?? null } else if q.n % 5 == 1 { shared } else { null }
  const deep = if q.n % 11 == 0 { [path, path] } else { [[shared]] }
  const m = Map<string, i32[]>()
  for k, v in q.m { m[k + "!"] = v }
  const ks: Kind[] = [q.k, { a: q.n }, { b: q.n }, { t: q.name }, null]
  let c = 0
  for v in parallel(40, { z: q.n }, (r, i) => r.z + i) { c += v }
  return { path, best, name: q.name + "é", m, ks, deep: { l: deep }, sum: s + c }
}
function told(o: Out): string {
  let t = "\\{o.name} \\{o.sum} "
  for p in o.path { t += "(\\{p.x},\\{p.y})" }
  for k, v in o.m { t += "\\{k}\\{v.length}\\{v.get(0) ?? -1}" }
  for k in o.ks { t += if k == null { "-" } else if k is { t: string } { k.t } else if k is { b: i32 } { "b\\{k.b}" } else { "a\\{k.a}" } }
  const b = o.best
  const first = o.path.get(0)
  // Which are one object.
  if b != null && first != null {
    first.x = 99
    t += " best \\{b.x}"
  }
  const d = o.deep.l
  if d.length == 2 { t += " \\{d[0] === d[1]} \\{d[0] === o.path}" }
  return t
}
const open: Map<i32, Task<Out>> = Map()
let ends = 0
let seed = 1
function random(n: i32): i32 {
  seed = ((seed as i64 * 1103515245 + 12345) & 0x7fffffff) as% i32
  return (seed >> 8) % n
}
export function start(n: i32, s: i32) {
  seed = s + 1
  for id in 0 until n {
    const ps: P[] = []
    for i in 0 until random(6) { ps.push({ x: i, y: random(9) }) }
    const m = Map<string, i32[]>()
    m["k"] = [id, 2]
    const u: P = { x: 5, y: 5 }
    // One point in two places of some inputs.
    ps.push(u)
    if id % 3 == 0 { ps.push(u) }
    const q: In = { ps, n: id, name: "n\\{id}", m, s: Set(), k: if id % 2 == 0 { { b: 2 } } else { { t: "x" } }, o: [1, 2] }
    const t = background(work, q)
    t.onDone((o) => {
      print("\\{id}: \\{told(o)}")
      // One that runs, one that waits, or none.
      if id % 9 == 4 { open[id + 1 + id % 3]?.cancel() }
    })
    t.onEnd(() => { ends += 1; open.delete(id) })
    open[id] = t
    // The job has the input as it was.
    q.name = "late"
    u.x = -1
    m["k"]?.push(3)
    if random(8) == 0 {
      const k = random(n)
      if k <= id { open[k]?.cancel() }
    }
  }
}
export function ended(): i32 { return ends }
export function trap(n: i32) {
  background((n) => { if n > 3 { panic("no more than 3") }; return n }, n).onDone((r) => { print("\\{r}") })
}
let endless: Task<i32> | null = null
export function forever() {
  endless = background((n) => { let i = n; while i >= 0 { i = (i + 1) & 1023 }; return i }, 1)
}
export function stop() { endless?.cancel() }
export function large(n: i32) {
  const l: f64[] = []
  for i in 0 until n { l.push(i) }
  background((l: f64[]) => l.map((x) => ({ x, y: x })), l).onDone((r) => { print("\\{r.length} \\{r[r.length - 1].y}") })
}
`;

const pause = (ms: number) => new Promise((go) => setTimeout(go, ms));

const loaded = async (helpers: number, more: object = {}) => {
  const out: string[] = [];
  const why: string[] = [];
  const vl = await load(await bytes(), { helpers, print: (l: string) => out.push(l), trap: (r: string) => why.push(r), ...more });
  return { vl, out, why };
};
let made: Uint8Array | null = null;
const bytes = async () => (made ??= await build(MIXED));

test("std:thread: jobs in the background bring the same on any number of helpers", { skip: SKIP }, async () => {
  const all = WebAssembly.Module.exports(new WebAssembly.Module(await bytes() as BufferSource));
  assertEq(all.filter((e) => e.name.startsWith("__vl_job")).length, 4, "each job has an entry");
  for (let seed = 0; seed < 8; seed++) {
    const want = new Map<string, string>();
    for (const helpers of [0, 1, 3]) {
      const { vl, out } = await loaded(helpers);
      vl.exports.start(120, seed);
      await vl.ended;
      assertEq(vl.exports.ended(), 120, "each task ends once");
      assert(out.length > 60 && out.length < 120, `${out.length} results`);
      for (const line of out) {
        const id = line.slice(0, line.indexOf(":"));
        if (!want.has(id)) want.set(id, line);
        assertEq(line, want.get(id), `${helpers} helpers, seed ${seed}`);
      }
      assertEq(new Set(out).size, out.length, "no result comes twice");
    }
  }
});

test("std:thread: a job in the background leaves the program its thread", { skip: SKIP }, async () => {
  const { vl, out } = await loaded(2);
  vl.exports.trap(1);
  await vl.ended;
  vl.exports.forever();
  vl.exports.trap(2);
  for (let i = 0; i < 1000 && out.length < 2; i++) await pause(10);
  // Before any check, since the process lives as long as the job does.
  vl.exports.stop();
  assertEq(out.join(), "1,2", "the job behind it has the other helper");
  await vl.ended;
  const one = await loaded(1);
  one.vl.exports.forever();
  one.vl.exports.trap(3);
  await pause(50);
  const early = one.out.join();
  one.vl.exports.stop();
  await one.vl.ended;
  assertEq(early, "", "the job waits for the helper");
  assertEq(one.out.join(), "3", "the job behind a cancelled one runs");
});

test("std:thread: a job in the background that stops the program", { skip: SKIP }, async () => {
  for (const helpers of [0, 2]) {
    const { vl, why } = await loaded(helpers);
    vl.exports.trap(5);
    await assert.rejects(vl.ended, WebAssembly.RuntimeError);
    assert(why.join().endsWith("no more than 3"), why.join());
  }
});

test("std:thread: jobs in the background with much to carry, and without helpers to be had", { skip: SKIP }, async () => {
  for (const helpers of [0, 2]) {
    const { vl, out } = await loaded(helpers);
    for (const n of [10, 1000, 2000000, 5]) vl.exports.large(n);
    await vl.ended;
    assertEq(out.sort().join("; "), "10 9; 1000 999; 2000000 1999999; 5 4", `${helpers} helpers`);
  }
  for (const makeWorker of [
    () => { throw new Error("not here"); },
    () => new Worker("throw new Error('no such luck')", { eval: true }),
    () => new Worker("0", { eval: true }),
  ]) {
    const { vl, out } = await loaded(2, { makeWorker });
    for (const n of [0, 1, 2, 3]) vl.exports.trap(n);
    await vl.ended;
    assertEq(out.sort().join(), "0,1,2,3", "the program runs them");
  }
});

const SHARED = `
import { background } from "std:thread"
type P = { x: f64 }
type Unit = { id: i32, at: P }
type World = { units: Unit[], chosen: Unit | null, byName: Map<string, Unit> }
type A = { a: i32 }
type B = { a: i32, b: i32 }
type U = A | B
type Id = new i32
type Name = new string
type Point = new { x: f64, id: Id }
type Q = { id: Id, at: Point, names: Map<Id, Name>, last: Id | null, or: Id | string }
const q: Q = { id: 4 as Id, at: { x: 1.5, id: 6 as Id } as Point, names: Map<Id, Name>(), last: 3 as Id, or: 8 as Id }
q.names[q.id] = "n" as Name
const p: P = { x: 1 }
const a: Unit = { id: 1, at: p }
const w: World = { units: [a], chosen: a, byName: Map<string, Unit>() }
w.byName["a"] = a
const row = [1, 2]
const b: U = { a: 1, b: 2 }
export function run() {
  background((q: P[]) => ({ a: q[0], b: q[1] }), [p, p]).onDone((o) => { o.a.x = 9; print("pair \\{o.a === o.b} \\{o.b.x}") })
  background((q: P[]) => q.map((r) => ({ at: r, by: 1 })), [p, p]).onDone((o) => { print("map \\{o[0].at === o[1].at}") })
  background((q: i32[][]) => q, [row, row]).onDone((o) => { o[0].push(3); print("rows \\{o[1].length}") })
  background((q: World) => ({ best: q.chosen, all: q.units.filter((u) => u.id > 0) }), w).onDone((o) => {
    const c = o.best
    if c != null { c.at.x = 5 }
    print("world \\{o.all[0].at.x}")
  })
  background((q: P[]) => { const n: P = { x: 7 }; return { a: q[0], b: q[1], c: n, d: n } }, [p, p]).onDone((o) => {
    o.a.x = 9
    o.c.x = 8
    print("both \\{o.b.x} \\{o.d.x}")
  })
  background((q: P[]) => ({ a: q[0], b: q[0] }), [{ x: 1 }]).onDone((o) => { print("twice \\{o.a === o.b}") })
  background((q: i32): U[] => [{ a: q, b: 2 }, { a: q }], 1).onDone((o) => { print("union \\{o[0] is B} \\{o[1] is B}") })
  background((q: U[]) => ({ k: q[0] }), [b]).onDone((o) => { print("field \\{o.k is B}") })
  background((q: U) => { const r: U = { a: 1, b: 3 }; return { k: r, l: r, n: q is B } }, b).onDone((o) => { print("one \\{o.k === o.l} \\{o.n}") })
  background((q: Q) => ({ id: q.id, at: q.at, name: q.names[q.id], last: q.last, or: q.or }), q).onDone((o) => {
    const or = o.or
    print("new \\{o.id as i32} \\{o.at.x} \\{o.at.id as i32} \\{o.name == q.names[q.id]} \\{o.last == null} \\{if or is string { 0 } else { or as i32 }}")
  })
  background((n: i32) => n as Id, 5).onDone((id) => { print("id \\{id as i32}") })
  // What was looked through for sharing can still grow.
  row.push(4)
  print("row \\{row.length} \\{row[2]}")
}
`;

test("std:thread: a result has the same objects in two places with and without helpers", { skip: SKIP }, async () => {
  const module = await build(SHARED);
  for (const helpers of [0, 2]) {
    const out: string[] = [];
    const vl = await load(module, { helpers, print: (l: string) => out.push(l) });
    vl.exports.run();
    await vl.ended;
    assertEq(
      out.sort().join("; "),
      "both 9 8; field true; id 5; map true; new 4 1.5 6 true false 8; one true true; pair true 9; row 3 4; rows 3; twice true; union true false; world 5",
      `${helpers} helpers`,
    );
  }
});

// Trees, rings, chains and identity: a helper has what `clone` gives.
const LINKED = `
import { background, parallel } from "std:thread"
import { clone } from "std:copy"
type Tree = { v: i32, kids: Tree[] }
type Link = { v: i32, next: Link | null }
type Seen = { all: readonly Seen[] }
type Ring = { v: i32, by: Side }
type Side = { of: Ring }
type Own = { units: Unit[], byUnit: IdentityMap<Unit, i32> }
type Unit = { id: i32, target: Unit | null }
const leaf: Tree = { v: 1, kids: [] }
const tree: Tree = { v: 2, kids: [leaf, { v: 3, kids: [leaf] }] }
const ring: Link = { v: 1, next: { v: 2, next: null } }
if ring.next != null { ring.next.next = ring }
let chain: Link | null = null
for v in 0 until 2000 { chain = { v, next: chain } }
const a: Unit = { id: 1, target: null }
const b: Unit = { id: 2, target: a }
a.target = b
const own: Own = { units: [a, b, a], byUnit: IdentityMap() }
own.byUnit.set(b, 7)
function sum(t: Tree): i32 { return t.kids.reduce((n, k) => n + sum(k), t.v) }
function spin(n: i32): i32 {
  let h = n
  for k in 0 until 20000 { h = (h * 31 + k) ^ (h >>> 7) }
  return h & 1
}
function place(x: readonly Seen[], l: (readonly Seen[])[]): i32 { return l.findIndex((y) => y === x) }
export function run() {
  background((t: Tree) => ({ n: sum(t), t }), tree).onDone((r) => { print("tree \\{r.n} \\{r.t.kids[0] === r.t.kids[1].kids[0]} \\{r.t === tree}") })
  background((l: Link) => l, ring).onDone((l) => { print("ring \\{l.next?.next === l} \\{l === ring}") })
  background((l: Link | null) => {
    let n = 0
    let at = l
    while at != null {
      n += 1
      at = at.next
    }
    return { n, l }
  }, chain).onDone((r) => { print("chain \\{r.n} \\{r.l?.next?.v ?? 0}") })
  background((o: Own) => ({ same: o.units[0] === o.units[2], by: o.byUnit.get(o.units[1]) ?? 0, o }), own).onDone((r) => {
    print("own \\{r.same} \\{r.by} \\{r.o.units[0].target === r.o.units[1]} \\{r.o.byUnit.get(r.o.units[1]) ?? 0} \\{r.o.byUnit.get(b) ?? 0}")
  })
  background((l: Link) => {
    const c = l.clone()
    c.v = 9
    return [l, c]
  }, ring).onDone((r) => { print("clone \\{r[0].v} \\{r[1].v} \\{r[1].next?.next === r[1]}") })
  const loop = parallel(12, own, (o, i) => ({ n: spin(i) * 0, u: o.units[i % 3], v: o.units[(i + 2) % 3], c: o.units.clone()[0] }))
  print("loop \\{loop.map((r) => if r.u === r.v { "1" } else { "0" }).join("")} \\{loop.every((r) => r.c.target?.target === r.c)} \\{loop[0].u === loop[3].u}")
  print("place \\{parallel(4, [{ all: [] }], (q: Seen[], i) => place(q, [[], q]) + i).map((n) => "\\{n}").join(" ")}")
}
`;

test("std:thread: trees, rings and identity with and without helpers", { skip: SKIP }, async () => {
  const module = await build(LINKED);
  for (const helpers of [0, 2]) {
    const out: string[] = [];
    let brought = 0;
    const makeWorker = () => {
      const w = new Worker(`import(${JSON.stringify(new URL("../../runtime/loader.js", import.meta.url).href)}).then((m) => m.runThreadHelper())`, { eval: true });
      w.on("message", (d: unknown) => {
        if (d && d !== "ready") brought++;
      });
      return w;
    };
    const vl = await load(module, { helpers: helpers && { count: helpers, always: true }, makeWorker, print: (l: string) => out.push(l) });
    vl.exports.run();
    await vl.ended;
    assertEq(
      out.sort().join("; "),
      "chain 2000 1998; clone 1 9 true; loop 100100100100 true false; own true 7 true 7 0; place 1 2 3 4; ring true false; tree 7 true false",
      `${helpers} helpers`,
    );
    assert(brought >= (helpers ? 5 : 0), `${brought} jobs of helpers`);
  }
});

// A helper makes the constants for itself, in the order of the program and of its modules.
test("std:thread: jobs in the background that read constants", { skip: SKIP }, async () => {
  const text = `import { background } from "std:thread"
type R = { readonly name: string, readonly all: readonly i32[] }
function grow(n: i32): i32[] {
  const out: i32[] = []
  for i in 0 until n { out.push(i * i) }
  return out
}
function table(a: i32): Map<string, i32> {
  const m = Map<string, i32>()
  m.set("a", a)
  return m
}
const SQUARES: readonly i32[] = grow(6)
print("once")
const LAST = SQUARES[5]
const ROWS: readonly R[] = [{ name: "x\\{LAST}", all: SQUARES.map((x) => x + 1) }, { name: "y", all: [LAST] }]
const NAMES = table(ROWS[0].all[2])
const WORDS: readonly string[] = if LAST > 9 { ["big", ROWS[0].name] } else { [] }
background((q: i32) => "\\{SQUARES[q]} \\{LAST}", 3).onDone((r) => { print(r) })
background((q: i32) => ROWS[q].name + "\\{ROWS[0].all[5]}", 1).onDone((r) => { print(r) })
background((q: string) => "\\{NAMES[q] ?? 0}" + WORDS[1], "a").onDone((r) => { print(r) })
`;
  const bytes = await build(text);
  for (const helpers of [0, 2]) {
    const out: string[] = [];
    let brought = 0;
    const makeWorker = () => {
      const w = new Worker(`import(${JSON.stringify(new URL("../../runtime/loader.js", import.meta.url).href)}).then((m) => m.runThreadHelper())`, { eval: true });
      w.on("message", (d: unknown) => {
        if (d && d !== "ready") brought++;
      });
      return w;
    };
    const vl = await load(bytes, { helpers, makeWorker, print: (line: string) => out.push(line) });
    await vl.ended;
    assertEq(out.sort().join("; "), "5x25; 9 25; once; y26", `${helpers} helpers`);
    assertEq(brought, helpers ? 3 : 0, "jobs of helpers");
  }
});

test("std:thread: which jobs in the background may go to a helper", { skip: SKIP }, async () => {
  const P = "type P = { x: f64 }\nconst p: P = { x: 1.0 }";
  const SHOWN = `type Seen = { readonly tags: readonly string[], readonly id: i32 }
type Own = { readonly tags: string[], readonly id: i32 }
type Item = { readonly id: i32 }
function load(): readonly Item[] {
  const a: Seen = { tags: ["a"], id: 1 }
  return [a]
}
const ITEMS = load()
function tags(x: Item | Seen): i32 { return if x is Seen { x.tags.length } else { -1 } }
`;
  // What writes a constant list that a test finds is an error (T6.2), so no job has to wait for it.
  const WRITTEN = `${SHOWN}function tag(x: Item | Own) { if x is Own { x.tags.push("b") } }\n`;
  // Its type holds itself.
  const MENU = `type Menu = { readonly title: string, readonly keys: readonly string[], readonly items: readonly Menu[] }
type Draft = { readonly title: string, readonly keys: string[] }
type Head = { readonly title: string }
const MENU: Menu = { title: "file", keys: ["f"], items: [{ title: "open", keys: ["o"], items: [] }] }
function add(x: Head | Draft) { if x is Draft { x.keys.push("alt") } }
`;
  const UNITS = "type Unit = { readonly cost: readonly i32[] }\n";
  // A constant list that other code puts into a record.
  const LISTS = `const TAGS: readonly string[] = ["a"].map((x) => x + "!")
const BY: readonly Map<string, i32> = Map<string, i32>()
type Held = { readonly m: readonly Map<string, i32>, readonly id: i32 }
function size(t: readonly string[]): i32 { return t.length }
`;
  const HANDED = `${WRITTEN}${LISTS}function wrap(t: readonly string[]) {
  const w: Seen = { tags: t, id: 1 }
  tag(w)
}
`;
  for (const [isSent, top, input, body] of [
    [true, P, "p", "({ a: { x: q.x }, b: [q, q] })"],
    [true, P, "[p, p]", "q.map((r) => ({ at: r, by: 1 }))"],
    [true, `${P}\ntype Id = new i32`, "{ id: 1 as Id, ps: [p] }", "({ id: q.id, n: q.ps.length })"],
    [true, P, "[p, p]", "q.slice(0)"],
    [true, P, "[p, p]", "q[0] === q[1]"],
    [true, "type N = { next: N | null, v: i32 }\nconst n: N = { next: null, v: 1 }", "n", "q.v"],
    [true, P, "p", "q"],
    [true, P, "[p, p]", "q[0]"],
    [true, "const T: readonly i32[] = [1, 2]", "1", "T[q]"],
    [false, "let n = 1\nconst T: readonly i32[] = [n]\nn = 2", "0", "T[q]"],
    ["refused", WRITTEN + "tag(ITEMS[0])", "0", "tags(ITEMS[q])"],
    ["refused", WRITTEN + "const held: (Item | Own)[] = [ITEMS[0]]\nfor e in held { if e is Own { e.tags.push(\"b\") } }", "0", "tags(ITEMS[q])"],
    ["refused", MENU + "add(MENU)", "0", "MENU.keys.length + q"],
    ["refused", WRITTEN + "function any(x) { if x is Own { x.tags.push(\"b\") } }\nany(ITEMS[0])", "0", "tags(ITEMS[q])"],
    ["refused", HANDED + "const w: Seen = { tags: TAGS, id: 1 }\ntag(w)", "0", "TAGS.length + q"],
    ["refused", HANDED + "wrap(TAGS)", "0", "TAGS.length + q"],
    ["refused", HANDED + "const SEEN: readonly Seen[] = [{ tags: [\"a\"], id: 1 }]\nwrap(SEEN[0].tags)", "0", "SEEN[q].tags.length"],
    [false, SHOWN + LISTS + "const h: Held = { m: BY, id: 1 }\nprint(\"\\{h.id}\")", "0", "BY.length + q"],
    [true, SHOWN + LISTS + "print(\"\\{size(TAGS)}\")", "0", "TAGS.length + q"],
    [true, "export const TABLE: readonly i32[] = [1, 2].map((x) => x + 1)", "0", "TABLE[q]"],
    [true, `${UNITS}const COSTS: readonly Unit[] = [{ cost: [1, 2] }]`, "0", "COSTS[q].cost[1]"],
    [false, `${UNITS}export const COSTS: readonly Unit[] = [{ cost: [1, 2] }]`, "0", "COSTS[q].cost[1]"],
  ] as [boolean | "refused", string, string, string][]) {
    const text = `import { background } from "std:thread"\n${top}\nexport function run() { background((q) => ${body}, ${input}).detach() }\n`;
    if (isSent === "refused") {
      assert.throws(() => build(text), /is only read, and this may write to it/, body);
      continue;
    }
    const module = new WebAssembly.Module(await build(text) as BufferSource);
    assertEq(WebAssembly.Module.exports(module).some((e) => e.name === "__vl_job0__"), isSent, `${input}: ${body}`);
  }
});
