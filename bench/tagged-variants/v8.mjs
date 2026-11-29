// node v8.mjs <wasm> <op> <n> <reps>: median ns per iteration of run(n) or build(n) on V8.
import { readFileSync } from "node:fs";
const [, , file, op, n0, reps0] = process.argv;
const n = Number(n0), reps = Number(reps0);
const imports = { imports: { __print_i32__: () => {} } };
const { instance } = await WebAssembly.instantiate(readFileSync(file), imports);
const f = instance.exports[op];
f(1 << 16); // warm up: tiers up the loop and the dispatch
const ts = [];
let r = 0;
for (let k = 0; k < reps; k++) {
  const t0 = process.hrtime.bigint();
  r = f(n);
  ts.push(Number(process.hrtime.bigint() - t0) / n);
}
ts.sort((a, b) => a - b);
console.log(
  JSON.stringify({
    file,
    op,
    n,
    nsPerIter: +ts[reps >> 1].toFixed(3),
    result: r,
  }),
);
