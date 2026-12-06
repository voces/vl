// `js/loader.ts` against real `vl build` output: print reaches `stdout`, a trap's reason reaches a
// sink before the load rejects, a held loader's views follow memory growth inside a call, text
// round-trips as UTF-8, and an extern is called with its arguments. Missing imports are named.
//
// Run: node --test tests/node/js_loader.ts
import { test } from "node:test";
import { instantiate, type Loaded } from "../../js/loader.ts";
import { assertEq, build, SKIP } from "./support/vl.ts";

const quiet = { stdout: () => {}, stderr: () => {} };

test("loader: every print sink writes one line to stdout", { skip: SKIP }, async () => {
  const out: string[] = [];
  await instantiate(
    build(`print(7)\nprint(9000000000)\nprint(1.5)\nprint(0.1 as f32)\nprint(true)\nprint("héllo, 世界")\n`),
    { stdout: (l) => out.push(l) },
  );
  assertEq(out, ["7", "9000000000", "1.5", "0.1", "true", "héllo, 世界"], "print lines");
});

test("loader: a failed `as!` writes its reason, then the load rejects", { skip: SKIP }, async () => {
  const bytes = build(`const v: i32 | string = "x"\nprint(1)\nconst n = v as! i32\nprint(n)\n`);
  const out: string[] = [], err: string[] = [];
  let thrown: unknown;
  try {
    await instantiate(bytes, { stdout: (l) => out.push(l), stderr: (l) => err.push(l) });
  } catch (e) {
    thrown = e;
  }
  if (!(thrown instanceof WebAssembly.RuntimeError)) throw new Error(`want a RuntimeError, got ${thrown}`);
  // A module built with the error flush writes the reason to stderr; an older one through print.
  const reason = "as! i32 at 3:17: not exact";
  const hasErr = WebAssembly.Module.imports(new WebAssembly.Module(bytes as BufferSource))
    .some((i) => i.name === "__print_err_flush__");
  assertEq({ out, err }, hasErr ? { out: ["1"], err: [reason] } : { out: ["1", reason], err: [] }, "sinks");
});

const GROW = `
import { Buffer, Buf, store8 } from "std:buffer"
extern function seen(at: i32, n: i32): i32
// Allocates past the initial memory, writes there, and asks the host to read it back.
export function grow(n: i32): i32 {
  const b: Buf = Buffer(n)
  store8(b, n - 1, 42)
  return seen(b.base, n)
}
`;

test("loader: a view read through the loader follows growth inside a call", { skip: SKIP }, async () => {
  // The extern reads through the loaded module, which exists by the time the module calls it.
  const held: { vm?: Loaded<{ grow(n: number): number }> } = {};
  const vm = held.vm = await instantiate<{ grow(n: number): number }>(build(GROW), {
    ...quiet,
    externs: { seen: (at: number, n: number) => held.vm!.u8[at + n - 1] },
  });
  const before = vm.u8;
  const pages = vm.memory!.buffer.byteLength;
  const n = 4 * pages;
  assertEq(vm.exports.grow(n), 42, "the extern read the byte the module wrote past the old end");
  if (vm.memory!.buffer.byteLength <= pages) throw new Error("the call did not grow memory");
  assertEq(before.length, 0, "a Uint8Array taken before the growth is detached");
  assertEq(vm.u8.length, vm.memory!.buffer.byteLength, "vm.u8 covers the grown memory");
  assertEq(vm.view.byteLength, vm.memory!.buffer.byteLength, "vm.view covers the grown memory");
});

const SHOUT = `
import { Buffer, Buf } from "std:buffer"
import { decodeUtf8, Utf8Error } from "std:utf8"
const io: Buf = Buffer(65536)
export function base(): i32 { return io.base }
export function shout(n: i32): i32 {
  const s = decodeUtf8(io.loadBytes(0, n))
  if s is Utf8Error { return -1 }
  const b = "\\{s}!".bytes()
  io.storeBytes(0, b)
  return b.length
}
`;

test("loader: non-ASCII text round-trips through the module's buffer", { skip: SKIP }, async () => {
  const vm = await instantiate<{ base(): number; shout(n: number): number }>(build(SHOUT), quiet);
  const at = vm.exports.base();
  const text = "héllo, 世界 🌍";
  const n = vm.exports.shout(vm.writeString(at, text, 65536));
  assertEq(vm.readString(at, n), `${text}!`, "round trip");
  let refused = "";
  try {
    vm.writeString(at, "ü", 1);
  } catch (e) {
    refused = String(e);
  }
  assertEq(refused, "RangeError: 2 bytes of UTF-8 do not fit in 1", "past capacity");
});

test("loader: a caller's entry replaces each std extern", { skip: SKIP }, async () => {
  const src = `import { monotonicNanos, nowMillis } from "std:time"
import { randomBytes } from "std:random"
export function now(): i64 { return nowMillis() }
export function mono(): i64 { return monotonicNanos() }
export function ent(): i32 { return randomBytes(1)[0] as i32 }
`;
  const vm = await instantiate<{ now(): bigint; mono(): bigint; ent(): number }>(build(src), {
    ...quiet,
    externs: { nowMillis: () => 11n, monotonicNanos: () => 22n, entropyU64: () => 33n },
  });
  assertEq([vm.exports.now(), vm.exports.mono(), vm.exports.ent()], [11n, 22n, 33], "overrides");
});

test("loader: externs are called with their arguments; std externs default; missing ones are named", { skip: SKIP }, async () => {
  const src = `import { nowMillis } from "std:time"
extern function add(a: i32, b: i64): f64
extern function mark(on: boolean): void
extern function other(): i32
export function go(): f64 { mark(true); return add(2, 40) + ((nowMillis() > 0) as i32 as f64) }
`;
  const calls: unknown[] = [];
  const bytes = build(src);
  const vm = await instantiate<{ go(): number }>(bytes, {
    ...quiet,
    externs: {
      add: (a: number, b: bigint) => (calls.push([a, b]), a + Number(b)),
      mark: (on: number) => void calls.push(on),
      other: () => 0,
    },
  });
  assertEq(vm.exports.go(), 43, "result");
  assertEq(calls, [1, [2, 40n]], "calls in order");
  let err: unknown;
  try {
    await instantiate(bytes, { ...quiet, externs: { add: () => 0 } });
  } catch (e) {
    err = e;
  }
  if (!(err instanceof WebAssembly.LinkError)) throw new Error(`want a LinkError, got ${err}`);
  assertEq(err.message, "the module imports what was not provided: extern.mark, extern.other", "missing");
});

test("loader: a module built with --import-memory reads the memory it is given", { skip: SKIP }, async () => {
  const src = `import { Buffer, Buf, store8 } from "std:buffer"
const b: Buf = Buffer(4)
store8(b, 0, 77)
export function at(): i32 { return b.base }
`;
  const bytes = build(src, ["--import-memory", "--heap-base=4096"]);
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 16 });
  const vm = await instantiate<{ at(): number }>(bytes, { ...quiet, memory });
  assertEq([vm.memory === memory, vm.u8[vm.exports.at()]], [true, 77], "the imported memory");
  let err = "";
  try {
    await instantiate(bytes, quiet);
  } catch (e) {
    err = String(e);
  }
  assertEq(err, "LinkError: the module imports what was not provided: env.memory", "no memory given");
});
