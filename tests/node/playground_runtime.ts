// The playground's runtime (`playground/src/runtime.ts`), the browser half of its Run path, answers
// `std:time`'s two clocks itself. The same program runs on the native hosts in
// `tests/vl/std_time.test.vl`; `std:random`'s entropy on every host is `tests/node/std_random.ts`.
import { test } from "node:test";
import { runWasmBytes } from "../../playground/src/runtime.ts";
import { build, SKIP } from "./support/vl.ts";

// `tests/vl/std_time.test.vl`'s CLOCKS_SRC: the wall clock, then how often the monotonic clock
// went backwards over a spin, and how far it advanced.
const CLOCKS_SRC = `import { nowMillis, monotonicNanos } from "std:time"
import { toString } from "std:fmt"

print(toString(nowMillis()))
const first = monotonicNanos()
let prev = first
let back = 0
let spin = 0
let i = 0
while i < 2000 {
  let k = 0
  while k < 2000 {
    spin = spin + k
    k = k + 1
  }
  const t = monotonicNanos()
  if t < prev { back = back + 1 }
  prev = t
  i = i + 1
}
print(toString(back))
print(toString(prev - first))
print(toString(spin))
`;

test("std:time: both clocks through the playground's runtime", { skip: SKIP }, async () => {
  const wasm = build(CLOCKS_SRC);
  const before = Date.now();
  const out = await runWasmBytes(wasm);
  const after = Date.now();
  const [wall, back, advanced] = [Number(out[0]), Number(out[1]), BigInt(out[2])];
  if (!(wall >= before - 1000 && wall <= after + 1000)) {
    throw new Error(`nowMillis want within [${before}, ${after}], got ${out[0]}`);
  }
  if (back !== 0) throw new Error(`monotonicNanos went backwards ${back} times`);
  if (advanced <= 0n) throw new Error(`monotonicNanos did not advance (${out[2]})`);
});

test("std:timer: a run in the playground goes on until no timer is left", { skip: SKIP }, async () => {
  const src = `import { after } from "std:timer"\nafter(20, (_) => { print("later") })\nprint("top")\n`;
  const out = await runWasmBytes(build(src));
  if (out.join() !== "top,later") throw new Error(`want top and later, got ${out}`);
});
