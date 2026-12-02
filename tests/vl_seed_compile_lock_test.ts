// CONCURRENT COLD RUNS COMPILE THE SEED ONCE — on a seed cache miss `vl` compiles under the
// cache directory's `seed-compile.lock`, and a process that takes the lock second finds the
// first one's entry and loads it instead of compiling again (#11489):
//
//   1. Four `vl run`s started together against an empty seed cache all print the right
//      answer, and exactly one of them compiles the seed (`VL_CACHE_TRACE=1`'s
//      `vl: seed cache compile:` line). A process that waited says so in one line.
//   2. The cache then holds one entry, and a fifth run compiles nothing.
//
// Evidence is the trace line, never timing. Compiles the seed once.
//
// @test-timing native

import { COMPILER, exists, nativeEnv, VL } from "./support/tree.ts";

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn(
    "[vl-seed-compile-lock] skipped — missing vl binary or seed wasm.",
  );
}

const COMPILE = "vl: seed cache compile:";
const WAIT = "vl: waiting for another vl to finish compiling the compiler";
const N = 4;

const run = async (dir: string, cache: string) => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args: ["run", "--compiler", COMPILER, `${dir}/main.vl`],
    stdout: "piped",
    stderr: "piped",
    env: nativeEnv({
      VL_NO_CACHE: "1",
      VL_CACHE_TRACE: "1",
      VL_SEED_CACHE_DIR: cache,
    }),
  }).output();
  const dec = new TextDecoder();
  const err = dec.decode(stderr);
  const lines = err.split("\n");
  return {
    code,
    out: dec.decode(stdout),
    err,
    compiles: lines.filter((l) => l.startsWith(COMPILE)).length,
    waits: lines.filter((l) => l === WAIT).length,
  };
};

Deno.test({
  name: "seed cache: concurrent cold runs compile the seed once",
  ignore: !ENABLED,
  async fn() {
    const dir = await Deno.makeTempDir({ prefix: "vl-seed-lock-" });
    try {
      const cache = `${dir}/cache`;
      await Deno.mkdir(cache, { mode: 0o700 });
      await Deno.writeTextFile(`${dir}/main.vl`, 'print("locked")\n');

      const runs = await Promise.all(
        Array.from({ length: N }, () => run(dir, cache)),
      );
      const report = runs.map((r, i) =>
        `run ${i}: rc ${r.code} ${
          JSON.stringify(r.out)
        } compiles ${r.compiles} waits ${r.waits}\n${r.err}`
      ).join("\n");
      for (const r of runs) {
        if (r.code !== 0 || r.out !== "locked\n" || r.waits > 1) {
          throw new Error(
            `1: want rc 0, "locked", at most one wait line\n${report}`,
          );
        }
      }
      const compiles = runs.reduce((n, r) => n + r.compiles, 0);
      if (compiles !== 1) {
        throw new Error(
          `1: want the seed compiled once, got ${compiles}\n${report}`,
        );
      }

      const entries = [...Deno.readDirSync(cache)].map((e) => e.name)
        .filter((n) => n.endsWith(".cwasm"));
      if (entries.length !== 1) {
        throw new Error(`2: want one cache entry, got ${entries}`);
      }
      const warm = await run(dir, cache);
      if (
        warm.code !== 0 || warm.out !== "locked\n" || warm.compiles !== 0 ||
        warm.waits !== 0
      ) {
        throw new Error(
          `2: want a warm run to compile nothing; got rc ${warm.code} ${
            JSON.stringify(warm.out)
          }\n${warm.err}`,
        );
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  },
});
