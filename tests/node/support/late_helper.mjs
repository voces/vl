// A helper of `std:thread` that is late at random: before and after each step of what it has in common with the caller, and for
// whole calls before it joins one, so that it comes to a slot that the caller is writing again. `workerData` is its seed.

import { workerData } from "node:worker_threads";
import { runThreadHelper } from "../../../runtime/loader.js";

let seed = workerData;
const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
const cell = new Int32Array(new SharedArrayBuffer(4));
const { wait, add } = Atomics;
const late = () => {
  const r = random();
  if (r < 0.02) wait(cell, 0, 0, random() * 1.5);
  const until = performance.now() + (r < 0.3 ? random() * 0.01 : 0);
  while (performance.now() < until);
};
for (const name of ["load", "store", "add", "sub"]) {
  const step = Atomics[name];
  Atomics[name] = (...a) => {
    late();
    const r = step(...a);
    late();
    return r;
  };
}
const set = Uint8Array.prototype.set;
Uint8Array.prototype.set = function (...a) {
  late();
  set.apply(this, a);
  late();
};
// The second number of a slot's head says how many helpers are at it.
Atomics.add = (a, i, n) => {
  if (i === 1 && n === 1 && random() < 0.1) wait(cell, 0, 0, random() * 4);
  return add(a, i, n);
};
runThreadHelper();
