// node --expose-gc size.mjs <wasm>: V8 heap bytes per union value, for a module generated with
// TV_RING=1048576 (fill retains that many values; the array itself is subtracted at 4 bytes/slot).
import { readFileSync } from "node:fs";
const [, , file] = process.argv;
const ring = 1 << 20;
const { instance } = await WebAssembly.instantiate(readFileSync(file), {
  imports: { __print_i32__: () => {} },
});
globalThis.gc();
const before = process.memoryUsage().heapUsed;
instance.exports.build(0); // fill: one value per slot, all retained by the ring global
globalThis.gc();
const after = process.memoryUsage().heapUsed;
const perValue = (after - before - 4 * ring) / ring;
console.log(JSON.stringify({ file, bytesPerValue: +perValue.toFixed(2) }));
