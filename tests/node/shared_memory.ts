// `vl build --shared-memory=<pages>` in a JS embedder: one module in several Workers over one
// `WebAssembly.Memory({ shared: true })` — the half of `tests/vl-opt/shared_memory.test.vl` only a JS
// host can state. Only the memory is shared; each instance keeps its own GC heap and globals, and
// `std:buffer`'s allocator lives in the shared memory, so every instance allocates from one
// pointer (docs/cli.md). The Workers are `node:worker_threads` behind a web-Worker
// shim (`support/workers.ts`).
//
// Run: node --test tests/node/
import { test } from "node:test";
import { load } from "../../runtime/loader.js";
import type { Worker } from "node:worker_threads";
import { assertEq as eq, build, SKIP } from "./support/vl.ts";
import { call, withWorkers } from "./support/workers.ts";

// A unit that writes and reads raw guest addresses — the shape a transliterated guest thread is.
const POKE = `export function put(addr: i32, v: i32) { __store_i32__(addr, v) }
export function peek(addr: i32): i32 { return __load_i32__(addr) }
export function pages(): i32 { return __memory_size__() }
export function grow(n: i32): i32 { return __memory_grow__(n) }
`;

test("shared-memory: a defined shared memory is exported backed by a SharedArrayBuffer", { skip: SKIP }, async () => {
  const { instance } = await load(build(POKE, ["--shared-memory=4"]), { print: () => {} });
  const mem = instance.exports.memory as WebAssembly.Memory;
  if (!(mem.buffer instanceof SharedArrayBuffer)) {
    throw new Error("the exported memory is not backed by a SharedArrayBuffer");
  }
});

// ── 2. two Workers, one memory ───────────────────────────────────────────────

// One module, two instances, the reviewer's ordering: A writes and allocates, THEN B
// instantiates. VL emits no data segment, so B's instantiation writes nothing and A's plain
// stores survive; B reads them through its own instance. The `std:buffer` bump pointer lives in
// the shared memory, so B's first `Buffer` lands after A's.
//
// `fill` stamps every word of a new `Buf`; `stress` makes `count` of them back to back and
// answers where its record of them starts (the bases, then the lengths, in a `Buf` of its own).
const TWO = `import { Buffer, Buf, bufferMark, bufferPeak, bufferRelease, storeI32 } from "std:buffer"
let bumps = 0
export function put(addr: i32, v: i32) { __store_i32__(addr, v) }
export function peek(addr: i32): i32 { return __load_i32__(addr) }
function fill(n: i32, stamp: i32): Buf {
  const b = Buffer(n)
  let off = 0
  while off + 4 <= n {
    b.storeI32(off, stamp)
    off = off + 4
  }
  return b
}
export function alloc(n: i32, stamp: i32): i32 { return fill(n, stamp).base }
export function mark(): i32 { return bufferMark() }
export function peak(): i32 { return bufferPeak() }
export function release(m: i32) { bufferRelease(m) }
export function stress(count: i32, stamp: i32): i32 {
  const rec = Buffer(count * 8)
  let i = 0
  while i < count {
    const n = 4 + ((i * 7 + stamp) & 31) * 4
    const b = fill(n, stamp + i)
    rec.storeI32(i * 4, b.base)
    rec.storeI32(count * 4 + i * 4, n)
    i = i + 1
  }
  return rec.base
}
export function bump(): i32 {
  bumps = bumps + 1
  return bumps
}
`;

// Each worker instantiates the SAME compiled module over the memory it is handed, then runs
// one export per message. `wait` blocks on a flag word with `Atomics.wait` — JS atomics only;
// `stress`, `churn` and `flood` wait on the start flag first, so every worker allocates at once.
const WORKER_SRC = `
let inst, mem;
self.onmessage = async (e) => {
  const { op, module, memory, a, b, c } = e.data;
  if (op === "init") {
    mem = memory;
    const imports = new Proxy({}, { get: () => () => {} });
    inst = await WebAssembly.instantiate(module, { env: { memory }, imports });
    self.postMessage({ ok: true });
    return;
  }
  const x = inst.exports;
  const go = () => Atomics.wait(new Int32Array(mem.buffer), c >> 2, 0, 10000);
  if (op === "put") { x.put(a, b); self.postMessage({ ok: true }); }
  if (op === "peek") self.postMessage({ v: x.peek(a) });
  if (op === "alloc") self.postMessage({ v: x.alloc(a, b) });
  if (op === "mark") self.postMessage({ v: x.mark() });
  if (op === "peak") self.postMessage({ v: x.peak() });
  if (op === "release") { x.release(a); self.postMessage({ ok: true }); }
  if (op === "bump") self.postMessage({ v: x.bump() });
  if (op === "stress") { go(); self.postMessage({ v: x.stress(a, b) }); }
  if (op === "churn") {
    go();
    try { self.postMessage({ v: x.churn(a, b), r: x.reclaims() }); }
    catch (t) { self.postMessage({ err: String(t) }); }
  }
  if (op === "flood") {
    go();
    const bases = [];
    let err = "";
    try {
      for (;;) bases.push(x.alloc(a, b + bases.length));
    } catch (t) { err = String(t); }
    // The shared pointer just after this worker's trap (header low word + heap + 8).
    const after = 1024 + 8 + new Int32Array(mem.buffer)[1024 >> 2];
    self.postMessage({ v: bases, err, after });
  }
  if (op === "wait") {
    const flags = new Int32Array(mem.buffer);
    Atomics.wait(flags, a >> 2, 0, 10000);
    self.postMessage({ v: x.peek(b) });
  }
};
`;

type Call = (w: Worker, m: Record<string, unknown>) => Promise<Record<string, unknown>>;

/** `n` Workers over one module and one memory, torn down after `body`. */
const withModuleWorkers = (
  n: number,
  bytes: Uint8Array,
  memory: WebAssembly.Memory,
  body: (ws: Worker[], call: Call) => Promise<void>,
) =>
  withWorkers(n, WORKER_SRC, async (ws) => {
    const module = new WebAssembly.Module(bytes as BufferSource);
    for (const w of ws) await call(w, { op: "init", module, memory });
    await body(ws, call);
  });

// The start flag the racing workers wait on: below the heap, which starts at 1024. The
// shared allocator's header is the heap's first 8 bytes; its low word is the bytes handed out.
const GO = 64;
const HEAP = 1024;
const start = (memory: WebAssembly.Memory) => {
  const v = new Int32Array(memory.buffer);
  Atomics.store(v, GO >> 2, 1);
  Atomics.notify(v, GO >> 2);
};
const pointer = (memory: WebAssembly.Memory) =>
  HEAP + 8 + new Int32Array(memory.buffer)[HEAP >> 2];

/** Every extent (its length rounded up to 8, as `Buffer` does) is disjoint from the others. */
const disjoint = (xs: { base: number; n: number }[], what: string) => {
  const sorted = xs.map((x) => [x.base, x.base + ((x.n + 7) & ~7)]).sort((p, q) => p[0] - q[0]);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i][0] < sorted[i - 1][1]) {
      throw new Error(`${what}: [${sorted[i - 1]}) overlaps [${sorted[i]})`);
    }
  }
  return sorted.length ? sorted[sorted.length - 1][1] : 0;
};

test("shared-memory: one module in two Workers — B instantiated after A keeps A's writes, and allocates past A's Buffer", { skip: SKIP }, async () => {
  const bytes = build(TWO, ["--import-memory", "--shared-memory=16"]);
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 16, shared: true });
  await withModuleWorkers(1, bytes, memory, async ([A], call) => {
    const v = async (w: Worker, m: Record<string, unknown>) => (await call(w, m)).v;
    // A writes low (where a data segment would sit) and allocates, before B exists.
    await call(A, { op: "put", a: 16, b: 0x1111 });
    await call(A, { op: "put", a: 512, b: 0x2222 });
    const aAddr = await v(A, { op: "alloc", a: 64, b: 0xaaaa }) as number;
    eq([await v(A, { op: "bump" }), await v(A, { op: "bump" })], [1, 2], "A's own global");
    const view = new Int32Array(memory.buffer);
    eq(view[aAddr >> 2], 0xaaaa, "A's stamp");

    await withModuleWorkers(1, bytes, memory, async ([B]) => {
      eq([view[16 >> 2], view[512 >> 2]], [0x1111, 0x2222], "A's plain writes survive B's instantiation");
      eq(view[aAddr >> 2], 0xaaaa, "A's allocation survives B's instantiation");
      eq(await v(B, { op: "peek", a: 512 }), 0x2222, "B's instance reads A's store");
      eq(await v(B, { op: "bump" }), 1, "B's globals are its own");

      // The allocator is shared: B's first Buffer starts where A's ended.
      const bAddr = await v(B, { op: "alloc", a: 64, b: 0xbbbb }) as number;
      eq(bAddr, aAddr + 64, "B's first Buffer follows A's");
      eq(Array.from(new Int32Array(memory.buffer, aAddr, 16)), Array(16).fill(0xaaaa), "A's stamps are intact");
      eq(view[bAddr >> 2], 0xbbbb, "B's stamp");
      eq(await v(B, { op: "peak" }), bAddr + 64, "B's peak is its own Buffer's end");
      await call(B, { op: "release", a: bAddr });
      eq(await v(B, { op: "peak" }), bAddr + 64, "a release does not lower the peak");
      eq(await v(A, { op: "peak" }), aAddr + 64, "A's peak counts A's Buffer and the shared pointer now");

      // A cross-worker handoff through plain stores: B blocks, A writes and signals.
      const got = v(B, { op: "wait", a: GO, b: 4096 });
      await call(A, { op: "put", a: 4096, b: 0x5eed });
      Atomics.store(view, GO >> 2, 1);
      Atomics.notify(view, GO >> 2);
      eq(await got, 0x5eed, "B sees A's store after the signal");
    });
  });
});

// Each worker has records of its own; what the workers share is bytes. The main instance writes one
// row per unit, three workers each move a third of them, and the main instance reads the rows back.
const ROWS = `import { Buf, Buffer, loadRow, loadRows, rowSize, storeRow, storeRows } from "std:buffer"
type Unit = { id: i32, x: f64, hp: u8, name: string }
type Moved = { id: i32, x: f64, hp: u8 }
const units: Unit[] = []
export function write(n: i32): i32 {
  for i in 0 until n { units.push({ id: i, x: i as f64, hp: 200, name: "u" }) }
  const b = Buffer(n * rowSize<Moved>())
  storeRows<Moved>(b, 0, units)
  return b.base
}
export function move(base: i32, n: i32, from: i32, to: i32) {
  const size = rowSize<Moved>()
  const b: Buf = { base: base, length: n * size }
  const mine = loadRows<Moved>(b, from * size, to - from)
  for u in mine { u.x += 0.5; u.hp = (u.hp - u.id % 3) as% u8 }
  storeRows<Moved>(b, from * size, mine)
}
export function wrong(base: i32, n: i32): i32 {
  const size = rowSize<Moved>()
  const b: Buf = { base: base, length: n * size }
  let bad = 0
  for i in 0 until units.length {
    const r = loadRow<Moved>(b, i * size)
    if r.id != i || r.x != units[i].x + 0.5 || r.hp != 200 - i % 3 || units[i].hp != 200 { bad += 1 }
  }
  return bad
}
`;

const ROWS_WORKER = `
self.onmessage = async (e) => {
  const { module, memory, base, n, from, to, go } = e.data;
  const imports = new Proxy({}, { get: () => () => {} });
  const inst = await WebAssembly.instantiate(module, { env: { memory }, imports });
  Atomics.wait(new Int32Array(memory.buffer), go >> 2, 0, 10000);
  inst.exports.move(base, n, from, to);
  self.postMessage({ ok: true });
};
`;

test("shared-memory: rows of records go to three Workers and come back", { skip: SKIP }, async () => {
  const bytes = build(ROWS, ["--import-memory", "--shared-memory=16"]);
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 16, shared: true });
  const main = (await load(bytes, { memory, print: () => {} })).instance.exports as Record<
    string,
    (...a: number[]) => number
  >;
  const n = 9000;
  const base = main.write(n);
  await withWorkers(3, ROWS_WORKER, async (ws) => {
    const module = new WebAssembly.Module(bytes as BufferSource);
    const done = ws.map((w, k) =>
      call(w, { module, memory, base, n, from: k * 3000, to: (k + 1) * 3000, go: GO })
    );
    start(memory);
    await Promise.all(done);
  });
  eq(main.wrong(base, n), 0, "rows that a Worker did not move as asked");
});

// A release reclaims only the releasing instance's own allocations at the top.
test("shared-memory: bufferRelease keeps another instance's allocation, and reclaims an instance's own", { skip: SKIP }, async () => {
  const bytes = build(TWO, ["--import-memory", "--shared-memory=16"]);
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 16, shared: true });
  await withModuleWorkers(2, bytes, memory, async ([A, B], call) => {
    const v = async (w: Worker, m: Record<string, unknown>) => (await call(w, m)).v as number;
    const view = () => new Int32Array(memory.buffer);
    // A's temporaries with B's allocation between them: A cannot rewind past it.
    const m0 = await v(A, { op: "mark" });
    eq(m0, HEAP + 8, "the first Buf follows the header");
    const a1 = await v(A, { op: "alloc", a: 32, b: 0xa1 });
    const b1 = await v(B, { op: "alloc", a: 32, b: 0xb1 });
    const a2 = await v(A, { op: "alloc", a: 32, b: 0xa2 });
    eq([a1, b1, a2], [m0, m0 + 32, m0 + 64], "interleaved, back to back");
    await call(A, { op: "release", a: m0 });
    eq(await v(A, { op: "mark" }), m0 + 96, "A's release kept everything — B's Buf is in the range");
    // B cannot rewind A's allocation above its own either.
    await call(B, { op: "release", a: b1 });
    eq(await v(B, { op: "mark" }), m0 + 96, "B's release kept A's top allocation");
    // A's own run at the top goes, and the next Buf reuses it.
    const m1 = await v(A, { op: "mark" });
    await v(A, { op: "alloc", a: 48, b: 0xa3 });
    await v(A, { op: "alloc", a: 16, b: 0xa4 });
    await call(A, { op: "release", a: m1 });
    eq(await v(A, { op: "mark" }), m1, "A reclaimed its own run");
    eq(await v(B, { op: "alloc", a: 8, b: 0xb2 }), m1, "the next Buf reuses it");
    eq([view()[a1 >> 2], view()[b1 >> 2], view()[a2 >> 2]], [0xa1, 0xb1, 0xa2], "nothing live was touched");
  });
});

// Another instance may rewind the pointer below a mark this instance took, and the release that
// follows is still correct: it reclaims nothing rather than trapping. Two instances driven from
// one thread, so the order is exact (the #3123 review's witness).
test("shared-memory: a release to a mark another instance rewound below does not trap", { skip: SKIP }, async () => {
  const bytes = build(TWO, ["--import-memory", "--shared-memory=16"]);
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 16, shared: true });
  const mk = async () =>
    (await load(bytes, { memory, print: () => {} })).instance.exports as Record<
      string,
      (...a: number[]) => number
    >;
  const A = await mk(), B = await mk();
  const m0 = B.mark();
  B.alloc(32, 0xb);
  const m = A.mark();
  eq(m, m0 + 32, "A's mark is above B's Buf");
  B.release(m0);
  eq(B.mark(), m0, "B reclaimed its own run, below A's mark");
  const a = A.alloc(8, 0xa);
  eq(a, m0, "A's Buf reuses B's bytes");
  A.release(m); // the pointer (m0 + 8) is below m: keep everything, do not trap
  eq(A.mark(), m0 + 8, "A's release reclaimed nothing");
  eq(new Int32Array(memory.buffer)[a >> 2], 0xa, "A's Buf is intact");
});

// Mark/allocate/release loops, nested, beside plain allocators: `churn` checks its own live Bufs
// every iteration and answers how many words it found corrupted.
const ADV = `import { Buffer, Buf, bufferMark, bufferRelease, storeI32, loadI32 } from "std:buffer"
function fill(n: i32, stamp: i32): Buf {
  const b = Buffer(n)
  let off = 0
  while off + 4 <= n {
    b.storeI32(off, stamp)
    off = off + 4
  }
  return b
}
function bad(b: Buf, n: i32, stamp: i32): i32 {
  let k = 0
  let off = 0
  while off + 4 <= n {
    if b.loadI32(off) != stamp { k = k + 1 }
    off = off + 4
  }
  return k
}
export function stress(count: i32, stamp: i32): i32 {
  const rec = Buffer(count * 8)
  let i = 0
  while i < count {
    const n = 4 + ((i * 7 + stamp) & 31) * 4
    const b = fill(n, stamp + i)
    rec.storeI32(i * 4, b.base)
    rec.storeI32(count * 4 + i * 4, n)
    i = i + 1
  }
  return rec.base
}
let reclaimed = 0
export function reclaims(): i32 { return reclaimed }
export function churn(iters: i32, stamp: i32): i32 {
  let seed = stamp & 65535
  let wrong = 0
  const anchor = fill(64, stamp)
  let it = 0
  while it < iters {
    const m = bufferMark()
    const bs: Buf[] = []
    const ns: i32[] = []
    seed = (seed * 1103 + 12345) & 65535
    const k = 1 + (seed & 3)
    let j = 0
    while j < k {
      seed = (seed * 1103 + 12345) & 65535
      const n = 4 + (seed & 15) * 4
      bs.push(fill(n, stamp + it * 8 + j))
      ns.push(n)
      if (seed & 64) != 0 {
        const m2 = bufferMark()
        const t = fill(24, stamp + 0x7000 + j)
        wrong = wrong + bad(t, 24, stamp + 0x7000 + j)
        bufferRelease(m2)
      }
      j = j + 1
    }
    j = 0
    while j < k {
      wrong = wrong + bad(bs[j], ns[j], stamp + it * 8 + j)
      j = j + 1
    }
    bufferRelease(m)
    if bufferMark() == m { reclaimed = reclaimed + 1 }
    wrong = wrong + bad(anchor, 64, stamp)
    it = it + 1
  }
  return wrong
}
`;

test("shared-memory: mark/release loops beside allocating Workers never trap, corrupt or overlap", { skip: SKIP }, async () => {
  const bytes = build(ADV, ["--import-memory", "--shared-memory=1024"]);
  const COUNT = 20000, ITERS = 20000, ROUNDS = 5;
  let reclaimed = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 1024, shared: true });
    await withModuleWorkers(4, bytes, memory, async (ws, call) => {
      const jobs = [
        call(ws[0], { op: "churn", a: ITERS, b: 0x10000000, c: GO }),
        call(ws[1], { op: "churn", a: ITERS, b: 0x20000000, c: GO }),
        call(ws[2], { op: "stress", a: COUNT, b: 0x30000000, c: GO }),
        call(ws[3], { op: "stress", a: COUNT, b: 0x40000000, c: GO }),
      ];
      start(memory);
      const outs = await Promise.all(jobs);
      outs.forEach((o, k) => {
        if (o.err) throw new Error(`round ${round}: worker ${k} trapped: ${o.err}`);
      });
      eq([outs[0].v, outs[1].v], [0, 0], `round ${round}: corrupted words seen by the churners`);
      reclaimed += (outs[0].r as number) + (outs[1].r as number);
      const view = new Int32Array(memory.buffer);
      const all: { base: number; n: number }[] = [];
      [2, 3].forEach((k) => {
        const rec = outs[k].v as number, stamp0 = (k + 1) << 28;
        all.push({ base: rec, n: COUNT * 8 });
        for (let i = 0; i < COUNT; i++) {
          const base = view[(rec >> 2) + i], len = view[(rec >> 2) + COUNT + i];
          all.push({ base, n: len });
          for (let w = 0; w < len; w += 4) {
            if (view[(base + w) >> 2] !== stamp0 + i) {
              throw new Error(`round ${round}: allocator ${k} Buf ${i} at ${base}: word ${w} overwritten`);
            }
          }
        }
      });
      disjoint(all, `round ${round}`);
    });
  }
  // The churners do reclaim, some of the time: the test is not passing by never releasing.
  if (reclaimed === 0) throw new Error("no churn release ever reclaimed");
});

test("shared-memory: 2, 3 and 4 Workers × 10,000 concurrent Buffers — no two overlap and every stamp survives", { skip: SKIP }, async () => {
  const bytes = build(TWO, ["--import-memory", "--shared-memory=256"]);
  const COUNT = 10000;
  for (const n of [2, 3, 4]) {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 256, shared: true });
    await withModuleWorkers(n, bytes, memory, async (ws, call) => {
      const runs = ws.map((w, k) => call(w, { op: "stress", a: COUNT, b: (k + 1) << 24, c: GO }));
      start(memory);
      const recs = (await Promise.all(runs)).map((r) => r.v as number);
      const view = new Int32Array(memory.buffer);
      const all: { base: number; n: number }[] = [];
      recs.forEach((rec, k) => {
        const stamp0 = (k + 1) << 24;
        all.push({ base: rec, n: COUNT * 8 });
        for (let i = 0; i < COUNT; i++) {
          const base = view[(rec >> 2) + i], len = view[(rec >> 2) + COUNT + i];
          all.push({ base, n: len });
          for (let w = 0; w < len; w += 4) {
            if (view[(base + w) >> 2] !== stamp0 + i) {
              throw new Error(
                `${n} workers: worker ${k} Buf ${i} at ${base}: word ${w} is ${view[(base + w) >> 2]}`,
              );
            }
          }
        }
      });
      eq(all.length, n * (COUNT + 1), `${n} workers: every allocation is accounted for`);
      const end = disjoint(all, `${n} workers`);
      // Nothing was handed out twice or skipped: the Bufs tile the heap up to the pointer.
      eq(pointer(memory), end, `${n} workers: the shared pointer ends at the last Buf`);
      eq(
        all.reduce((t, x) => t + ((x.n + 7) & ~7), 0),
        end - HEAP - 8,
        `${n} workers: the Bufs tile the heap`,
      );
      const pages = memory.buffer.byteLength / 65536;
      if (pages < Math.ceil(end / 65536) || pages > 256) {
        throw new Error(`${n} workers: the memory is ${pages} pages for a pointer at ${end}`);
      }
    });
  }
});

test("shared-memory: Workers racing to grow up to the max each trap only when it is full, and lose nothing", { skip: SKIP }, async () => {
  // Two Bufs to a page and a small max, so the workers race for nearly every page and for
  // the last one; a round is cheap, so run many, each over a fresh memory.
  const MAX = 6;
  const SIZE = 30000;
  const ROUNDS = 30;
  const bytes = build(TWO, ["--import-memory", `--shared-memory=${MAX}`]);
  const module = await WebAssembly.compile(bytes as BufferSource);
  const fresh = () => new WebAssembly.Memory({ initial: 1, maximum: MAX, shared: true });
  await withModuleWorkers(4, bytes, fresh(), async (ws, call) => {
    for (let round = 0; round < ROUNDS; round++) {
      const memory = fresh();
      for (const w of ws) await call(w, { op: "init", module, memory });
      const runs = ws.map((w, k) => call(w, { op: "flood", a: SIZE, b: (k + 1) << 24, c: GO }));
      start(memory);
      const outs = await Promise.all(runs);
      const view = new Int32Array(memory.buffer);
      const all: { base: number; n: number }[] = [];
      outs.forEach((o, k) => {
        if (!/unreachable/.test(o.err as string)) {
          throw new Error(`round ${round}: worker ${k} did not trap cleanly: ${o.err}`);
        }
        // A trap is the max refusing, never a lost race: even read after the trap, the
        // pointer leaves no room for the Buf the worker asked for.
        if (MAX * 65536 - (o.after as number) >= SIZE) {
          throw new Error(`round ${round}: worker ${k} trapped with room left (pointer ${o.after})`);
        }
        (o.v as number[]).forEach((base, i) => {
          all.push({ base, n: SIZE });
          for (let w = 0; w + 4 <= SIZE; w += 4) {
            if (view[(base + w) >> 2] !== ((k + 1) << 24) + i) {
              throw new Error(`round ${round}: worker ${k} Buf ${i} at ${base}: word ${w} was overwritten`);
            }
          }
        });
      });
      const end = disjoint(all, `round ${round}`);
      eq(memory.buffer.byteLength, MAX * 65536, `round ${round}: grown to the max, and no further`);
      // A refused growth claims nothing: the pointer ends at the last Buf handed out.
      eq(pointer(memory), end, `round ${round}: no Buf was claimed past the max`);
      eq(all.length, Math.floor((MAX * 65536 - HEAP - 8) / SIZE), `round ${round}: every Buf that fits`);
    }
  });
});

// ── 3. growth stops at the declared max ──────────────────────────────────────

test("shared-memory: growth is in place up to the max, and -1 past it; a JS view is not detached", { skip: SKIP }, async () => {
  const bytes = build(POKE, ["--import-memory", "--shared-memory=3"]);
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 3, shared: true });
  const { instance } = await load(bytes, { memory, print: () => {} });
  const f = instance.exports as Record<string, (...a: number[]) => number>;
  const before = new Int32Array(memory.buffer);
  f.put(8, 77);
  eq(f.grow(2), 1, "grow 1 → 3 answers the old size");
  eq(f.pages(), 3, "size after growing");
  eq(f.grow(1), -1, "growing past the max answers -1");
  eq(f.pages(), 3, "a refused grow leaves the size alone");
  eq(before.length, 65536 / 4, "the old view keeps its length — a SharedArrayBuffer is not detached");
  eq(before[2], 77, "and still reads the memory");
  f.put(2 * 65536 + 16, 99);
  eq(new Int32Array(memory.buffer)[(2 * 65536 + 16) >> 2], 99, "the new page is addressable");
});
