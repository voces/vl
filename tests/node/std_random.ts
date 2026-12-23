// `randomBytes` on every host `vl` ships: wasmtime (`vl run`), a JavaScript engine
// (`vl run --engine=node`) and the playground's runtime. The seeded `Rng` is
// `tests/vl/std_random.test.vl`.
import { writeFileSync } from "node:fs";
import { test } from "node:test";
import { runWasmBytes } from "../../playground/src/runtime.ts";
import { build, COMPILER, mustExec, SKIP, VL, withDir } from "./support/vl.ts";

// Two draws of a length that is no multiple of 8, so the tail path runs, and the edges.
const SRC = `import { randomBytes } from "std:random"
const a = randomBytes(4099)
const b = randomBytes(4099)
let same = 0
let ones = 0
for i in 0 until a.length {
  if a[i] == b[i] { same += 1 }
  for k in 0 until 8 { ones += (a[i] >> k) & 1 }
}
for n in [a.length, randomBytes(0).length, randomBytes(1).length, same, ones] { print(n) }
`;

const vlRun = (flags: string[]) =>
  withDir("vl-random-", (dir) => {
    writeFileSync(`${dir}/p.vl`, SRC);
    return mustExec(VL, ["run", `${dir}/p.vl`, ...flags, "--compiler", COMPILER]).trim().split("\n");
  });
const HOSTS: [string, () => Promise<string[]>][] = [
  ["vl run", () => vlRun([])],
  ["vl run --engine=node", () => vlRun(["--engine=node"])],
  ["the playground's runtime", () => runWasmBytes(build(SRC))],
];

for (const [host, run] of HOSTS) {
  test(`std:random: randomBytes on ${host}`, { skip: SKIP }, async () => {
    const [len, zero, one, same, ones] = (await run()).map(Number);
    // Two independent draws agree on about 16 of 4,099 bytes, and about half of 32,792 bits are
    // set; both bounds are many standard deviations wide.
    if (len !== 4099 || zero !== 0 || one !== 1 || same > 200 || ones < 15000 || ones > 17800) {
      throw new Error(`lengths ${len}/${zero}/${one}, ${same} bytes agree, ${ones} bits set`);
    }
  });
}
