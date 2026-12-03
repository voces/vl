// SEPARATELY BUILT UNITS LINK THROUGH `extern` (D1999). Each unit is its own `vl build`; a
// later unit's `extern function f(...)` is satisfied by an earlier unit's `export function f`.
// The engine compares the two functypes by iso-recursive identity, so an export whose type
// sat inside the module's heap-type rec group never equalled the standalone type an import
// declares — every link from a unit with two or more functions was refused.
//
// This file is the merged half: binaryen `wasm-merge` folds the units into ONE module, the
// release `-O3` flag set runs over the result, and both run on the native host. Needs
// `node_modules/.bin`, which `ci-native` does not install, so it self-ignores there; the
// `ci-release-shape` job names this file and runs it with npm deps. The same units linked as
// separate instances in a JS embedder are `tests/node/extern.ts`, against the same logs
// (`tests/support/externUnits.ts`).
//
// @test-timing native

import { COMPILER, exists, ROOT, VL, binaryen } from "./support/tree.ts";
import { CHAIN, CHAIN_LOGS, type Unit, VALUES, VALUES_LOGS, WITNESS } from "./support/externUnits.ts";
import { nativeRun } from "./support/nativeRun.ts";

const STD = `${ROOT}/std`;
const WASM_MERGE = binaryen("wasm-merge");
const WASM_OPT = binaryen("wasm-opt");
// The host's own `BINARYEN_FEATURES` (scripts/vl-host/src/main.rs); `--all-features` would let
// `-O3` write exact heap types, which V8 does not parse by default.
const FEATURES = [
  "--enable-reference-types",
  "--enable-gc",
  "--enable-bulk-memory",
  "--enable-tail-call",
  "--enable-simd",
];

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
const MERGE = ENABLED && exists(WASM_MERGE) && exists(WASM_OPT);
if (GATED && !ENABLED) {
  console.warn("[vl-extern-link] skipped — missing vl binary or seed wasm.");
}

const run = async (cmd: string, args: string[]): Promise<void> => {
  const { code, stderr } = await new Deno.Command(cmd, {
    args,
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
  }).output();
  if (code !== 0) {
    const err = new TextDecoder().decode(stderr);
    throw new Error(`\`${cmd} ${args.join(" ")}\` exited ${code}\n${err}`);
  }
};

/** Build every unit into `dir`, returning the `.wasm` paths in unit order. */
const buildUnits = async (dir: string, units: Unit[]): Promise<string[]> => {
  const out: string[] = [];
  for (const u of units) {
    await Deno.writeTextFile(`${dir}/${u.name}.vl`, u.src);
    const w = `${dir}/${u.name}.wasm`;
    await run(VL, ["build", `${dir}/${u.name}.vl`, "-o", w, "--compiler", COMPILER]);
    out.push(w);
  }
  return out;
};

/** Fold the units into one module with `wasm-merge` (the merge so far is `extern` for the next). */
const mergeAll = async (dir: string, wasms: string[]): Promise<string> => {
  let acc = wasms[0];
  for (let i = 1; i < wasms.length; i++) {
    const next = `${dir}/merged${i}.wasm`;
    await run(WASM_MERGE, [acc, "extern", wasms[i], `u${i}`, ...FEATURES, "-o", next]);
    acc = next;
  }
  return acc;
};

/** Run one self-contained module on the native host; the logs, in order. */
const runOne = async (w: string): Promise<string> => {
  const r = await nativeRun(await Deno.readFile(w));
  if (r.kind !== "ran") throw new Error(`${w}: want it to run, got ${JSON.stringify(r)}`);
  return r.logs.join(",");
};

const withDir = async (f: (dir: string) => Promise<void>): Promise<void> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_extern_link_" });
  try {
    await f(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

const expectLogs = (what: string, got: string, want: string): void => {
  if (got !== want) throw new Error(`${what}: want logs ${want}, got ${got}`);
};

Deno.test({
  name: "extern link: wasm-merge folds the witness, the chain and the values, and -O3 keeps them running",
  ignore: !MERGE,
  fn: () =>
    withDir(async (dir) => {
      for (const [what, units, want] of [
        ["witness", WITNESS, "42,10"],
        ["chain", CHAIN, CHAIN_LOGS],
        ["values", VALUES, VALUES_LOGS],
      ] as const) {
        const sub = `${dir}/${what}`;
        await Deno.mkdir(sub);
        const merged = await mergeAll(sub, await buildUnits(sub, [...units]));
        expectLogs(`${what} merged`, await runOne(merged), want);
        const opt = `${sub}/merged.O3.wasm`;
        await run(WASM_OPT, [merged, ...FEATURES, "-O3", "-o", opt]);
        expectLogs(`${what} merged -O3`, await runOne(opt), want);
      }
    }),
});
