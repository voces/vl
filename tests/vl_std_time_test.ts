// `std:time`'s two clocks on every host `vl` ships: wasmtime (`vl run`), a JavaScript engine
// (`vl run --engine=node`), and the shared JS imports the playground and `runWasm` use
// (`compiler/vlHostImports.ts`). Each host must provide both imports, answer a wall clock
// near the test's own, and a monotonic clock that does not go backwards and does advance.
//
// GATING: env-gated (`SELFHOST_NATIVE_ALIGN=1`) AND requires the built binary + seed
// wasm, so it self-ignores on a fresh clone and runs in `ci-native` (the `vl_` prefix).
//
// @test-timing native

import { makeTempDir } from "./support/filePath.ts";
import { COMPILER, ROOT, VL, exists } from "./support/tree.ts";
import { runWasm } from "./support/runWasm.ts";

const STD = `${ROOT}/std`;

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-std-time] skipped — missing vl binary or seed wasm.");
}

const vl = async (args: string[]): Promise<string> => {
  const { code, stdout, stderr } = await new Deno.Command(VL, {
    args,
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
  }).output();
  const dec = new TextDecoder();
  if (code !== 0) {
    throw new Error(`\`vl ${args.join(" ")}\` exited ${code}\n${dec.decode(stdout)}\n${dec.decode(stderr)}`);
  }
  return dec.decode(stdout);
};

const withProgram = async <T>(src: string, f: (entry: string, dir: string) => Promise<T>): Promise<T> => {
  const dir = await makeTempDir({ prefix: "vl_time_" });
  try {
    const entry = `${dir}/probe.vl`;
    await Deno.writeTextFile(entry, src);
    return await f(entry, dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

// The wall clock once, then 2,000 monotonic readings with work between them: how many went
// backwards, and the total advance.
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

// A program that declares the extern itself shares the import std:time declares.
const BOTH_SRC = `import { nowMillis } from "std:time"
extern function nowMillis(): i64
print(nowMillis() > 0)
`;

const check = (host: string, out: string[], before: number, after: number) => {
  const [wall, back, advanced] = [Number(out[0]), Number(out[1]), BigInt(out[2])];
  if (!(wall >= before - 1000 && wall <= after + 1000)) {
    throw new Error(`${host}: nowMillis want within [${before}, ${after}], got ${out[0]}`);
  }
  if (back !== 0) throw new Error(`${host}: monotonicNanos went backwards ${back} times`);
  if (advanced <= 0n) throw new Error(`${host}: monotonicNanos did not advance (${out[2]})`);
};

const hasNode = (() => {
  try {
    return new Deno.Command("node", { args: ["--version"], stdout: "null", stderr: "null" }).outputSync().success;
  } catch {
    return false;
  }
})();

Deno.test({
  name: "std:time: both clocks on wasmtime (`vl run`)",
  ignore: !ENABLED,
  fn: async () => {
    const before = Date.now();
    const out = await withProgram(CLOCKS_SRC, async (e) => (await vl(["run", e, "--compiler", COMPILER])).split("\n"));
    check("wasmtime", out, before, Date.now());
  },
});

Deno.test({
  name: "std:time: both clocks on a JavaScript engine (`vl run --engine=node`)",
  ignore: !ENABLED || !hasNode,
  fn: async () => {
    const before = Date.now();
    const out = await withProgram(
      CLOCKS_SRC,
      async (e) => (await vl(["run", e, "--engine=node", "--compiler", COMPILER])).split("\n"),
    );
    check("node", out, before, Date.now());
  },
});

Deno.test({
  name: "std:time: both clocks through the shared JS imports (playground, runWasm)",
  ignore: !ENABLED,
  fn: async () => {
    const before = Date.now();
    const out = await withProgram(CLOCKS_SRC, async (e, dir) => {
      await vl(["build", e, "-o", `${dir}/p.wasm`, "--compiler", COMPILER]);
      return (await runWasm(await Deno.readFile(`${dir}/p.wasm`))).logs;
    });
    check("vlHostImports", out, before, Date.now());
  },
});

Deno.test({
  name: "std:time: a program's own `extern function nowMillis` is the same import",
  ignore: !ENABLED,
  fn: async () => {
    const out = await withProgram(BOTH_SRC, (e) => vl(["run", e, "--compiler", COMPILER]));
    if (out !== "true\n") throw new Error(`want "true", got ${JSON.stringify(out)}`);
  },
});

Deno.test({
  // `vl check` names the module to import from when a clock is used without its import.
  name: "std:time: a clock used without its import gets the std:time hint",
  ignore: !ENABLED,
  fn: async () => {
    await withProgram("print(monotonicNanos())\n", async (e) => {
      const { stdout, stderr } = await new Deno.Command(VL, {
        args: ["check", e, "--compiler", COMPILER],
        stdout: "piped",
        stderr: "piped",
        env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
      }).output();
      const all = new TextDecoder().decode(stdout) + new TextDecoder().decode(stderr);
      if (!all.includes('import { monotonicNanos } from "std:time"')) {
        throw new Error(`want the std:time import hint, got:\n${all}`);
      }
    });
  },
});

Deno.test({
  // `now` is `nowMillis` as an `Instant`: the same reading, in nanoseconds, millisecond-aligned.
  name: "std:time: now() is the wall clock as an Instant",
  ignore: !ENABLED,
  fn: async () => {
    const before = Date.now();
    const src = `import { now, Instant } from "std:time"
import { epochMillis } from "std:date"
import { toString } from "std:fmt"
const t: Instant = now()
print(toString(epochMillis(t)))
print(toString((t as i64) % 1000000))
`;
    const out = await withProgram(src, async (e) => (await vl(["run", e, "--compiler", COMPILER])).split("\n"));
    const after = Date.now();
    const ms = Number(out[0]);
    if (!(ms >= before - 1000 && ms <= after + 1000)) {
      throw new Error(`now(): want epochMillis within [${before}, ${after}], got ${out[0]}`);
    }
    if (out[1] !== "0") throw new Error(`now(): want a millisecond-aligned instant, got remainder ${out[1]}`);
  },
});
