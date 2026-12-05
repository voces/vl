// The shared-instance differential over the corpus (tests/node/support/sharedInstanceDiff.ts): every
// import-free single-file case, each after its colliding predecessors and one random one, against
// its own fresh-instance compile. Exit 1 on any disagreement, naming the pair.
// Kind: harness
//
//   deno run -A scripts/shared-instance-diff.ts [--compiler <seed>] [--every N] [--k K] [--seed S]
//     [--jobs J | --shard I/J]
//
// `--every N` takes every Nth program (the gate's sample is the test's); the default is all.
// `--jobs J` runs J child processes, child I taking `--shard I/J`: every Jth sampled program.
// A program's predecessors depend only on its index, so the shards partition the serial run.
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
const jobs = Number(opt("--jobs", "1"));
const [shard, shards] = opt("--shard", "1/1").split("/").map(Number);

if (jobs > 1 && !args.includes("--shard")) {
  const t0 = performance.now();
  const kids = Array.from(
    { length: jobs },
    (_, j) =>
      new Deno.Command(Deno.execPath(), {
        args: [
          "run",
          "-A",
          new URL(import.meta.url).pathname,
          ...args,
          "--shard",
          `${j + 1}/${jobs}`,
        ],
        stdout: "piped",
      }).output(),
  );
  let checked = 0;
  let diffs = 0;
  let failed = false;
  for (const out of await Promise.all(kids)) {
    const text = new TextDecoder().decode(out.stdout);
    for (const line of text.split("\n")) {
      const m = line.match(
        /^shared-instance diff: (\d+) programs x \d+ predecessors, (\d+) disagreements/,
      );
      if (m) {
        checked += Number(m[1]);
        diffs += Number(m[2]);
      } else if (line !== "") console.log(line);
    }
    if (!out.success) failed = true;
  }
  const secs = ((performance.now() - t0) / 1000).toFixed(0);
  console.log(
    `shared-instance diff: ${checked} programs x ${k} predecessors, ${diffs} disagreements, ${secs}s (${jobs} jobs)`,
  );
  Deno.exit(failed ? 1 : 0);
}

const module = new WebAssembly.Module(Deno.readFileSync(seedPath));
const progs = corpus(`${root}/tests/cases`);
const t0 = performance.now();
let checked = 0;
const bad: string[] = [];
for (let i = 0, n = 0; i < progs.length; i += every, n++) {
  if (n % shards !== shard - 1) continue;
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
