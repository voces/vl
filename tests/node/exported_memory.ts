// A module's exported linear memory, read from the host side: a JS embedder overlays typed arrays on
// `exports.memory.buffer` and reads in place what the program wrote. `memory.grow` detaches every
// view taken before it, and a detached view reads `undefined` rather than throwing, so an embedder
// re-reads `.buffer` after any call that can grow the memory.
import { test } from "node:test";
import { load } from "../../runtime/loader.js";
import { assertEq, build, SKIP } from "./support/vl.ts";

type Fns = Record<string, (...a: number[]) => number>;
const PAGE = 65536;

/** Builds and loads `src`: its memory, its exported functions and what it printed. */
const run = async (src: string) => {
  const logs: string[] = [];
  const { instance } = await load(build(src), { print: (l) => logs.push(l) });
  return { mem: instance.exports.memory as WebAssembly.Memory, fns: instance.exports as unknown as Fns, logs };
};

test("exported-memory: a module that uses no memory exports none", { skip: SKIP }, async () => {
  const { mem, fns, logs } = await run("export function add(a: i32, b: i32): i32 { return a + b }\nprint(add(2, 3))\n");
  assertEq([mem === undefined, fns.add(2, 3), logs], [true, 5, ["5"]], "no memory, and the program still runs");
});

test("exported-memory: host and guest read and write one buffer", { skip: SKIP }, async () => {
  const { mem, fns } = await run(`
export function sumBytes(base: i32, n: i32): i32 {
  let total = 0
  for i in 0 until n { total = total + __load_u8__(base + i) }
  __store_i32__(1024, total)
  return total
}
__store_i32__(0, 0x0000BEEF)
__store_i32__(16, 0x3F800000)
__store_i32__(20, 0x3FC00000)
__store_i32__(24, 0xC0100000)
`);
  assertEq([mem instanceof WebAssembly.Memory, mem.buffer.byteLength], [true, PAGE], "one page");
  assertEq(new DataView(mem.buffer).getUint32(0, true), 0xBEEF, "a word");
  assertEq([...new Float32Array(mem.buffer, 16, 3)], [1, 1.5, -2.25], "an f32 column");
  assertEq([...new Uint8Array(mem.buffer, 20, 4)], [0, 0, 0xC0, 0x3F], "its bytes, little-endian");
  new Uint8Array(mem.buffer, 64, 5).set([1, 2, 3, 250, 255]);
  assertEq(fns.sumBytes(64, 5), 511, "the guest reads the host's bytes unsigned");
  assertEq(new DataView(mem.buffer).getInt32(1024, true), 511, "the guest's answer in memory");
});

test("exported-memory: a narrow store changes one or two bytes", { skip: SKIP }, async () => {
  const { mem, fns } = await run(`
export function poke(base: i32) {
  __store_i8__(base, 0xAB)
  __store_i16__(base + 4, 0xBEEF)
  __store_i16__(base + 11, 0x1234)
}
`);
  // Painted by the host, so an untouched byte is a value and not a zero.
  const bytes = new Uint8Array(mem.buffer, 256, 16).fill(0x5A);
  fns.poke(256);
  assertEq(Buffer.from(bytes).toString("hex"), "ab5a5a5aefbe5a5a5a5a5a34125a5a5a", "the bytes around each store");
});

test("exported-memory: a grow detaches the host's views, and a failed one does not", { skip: SKIP }, async () => {
  const { mem, fns } = await run(`
export function grow(pages: i32): i32 { return __memory_grow__(pages) }
export function pages(): i32 { return __memory_size__() }
__store_i32__(0, 11223344)
`);
  const stale = new Int32Array(mem.buffer);
  assertEq(fns.grow(70000), -1, "past the 65,536 pages of wasm32");
  assertEq([stale.byteLength, stale[0]], [PAGE, 11223344], "the view after a failed grow");
  assertEq([fns.grow(15), fns.pages()], [1, 16], "the old and the new page count");
  assertEq([stale.byteLength, stale[0]], [0, undefined], "the view after a grow");
  const fresh = new Int32Array(mem.buffer);
  assertEq([fresh.byteLength, fresh[0]], [16 * PAGE, 11223344], "a view taken again");
});
