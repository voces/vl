// The shared-instance differential over the corpus (tests/node/support/sharedInstanceDiff.ts): every
// import-free single-file case, each after its colliding predecessors and one random one, against
// its own fresh-instance compile. Exit 1 on any disagreement, naming the pair.
// Kind: harness
//
//   deno run -A scripts/shared-instance-diff.ts [--compiler <seed>] [--every N] [--k K] [--seed S]
//
// `--every N` takes every Nth program (the gate's sample is the test's); the default is all.
import {
  corpus,
  diffAfter,
  predecessors,
} from "../tests/node/support/sharedInstanceDiff.ts";

const args = [...Deno.args];
const opt = (name: string, dflt: string): string => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : dflt;
};
const root = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const seedPath = opt("--compiler", `${root}/build/vl-compiler.wasm`);
const every = Number(opt("--every", "1"));
const k = Number(opt("--k", "3"));
const seed = Number(opt("--seed", "1"));

const module = new WebAssembly.Module(Deno.readFileSync(seedPath));
const progs = corpus(`${root}/tests/cases`);
const t0 = performance.now();
let checked = 0;
const bad: string[] = [];
for (let i = 0; i < progs.length; i += every) {
  checked++;
  for (
    const d of diffAfter(module, progs, i, predecessors(progs, i, k, seed))
  ) {
    bad.push(d);
    console.log(`DIFF ${d}`);
  }
}
const secs = ((performance.now() - t0) / 1000).toFixed(0);
console.log(
  `shared-instance diff: ${checked} programs x ${k} predecessors, ${bad.length} disagreements, ${secs}s`,
);
if (bad.length > 0) Deno.exit(1);
