// `vl build --source-map` and `vl addr2line` against a JS engine's trap: the byte offset the engine
// prints maps to the line that trapped, through -O and -O3. (A `--names` frame reads `pick@2`, the
// line `pick` is declared on.) Each case traps a module under V8 and asks addr2line about the
// `wasm-function[i]:0xOFF` in the trace. The cases that need no trap are
// `tests/vl/addr2line.test.vl`. Needs binaryen's `wasm-opt` (`npm ci`).
import { copyFileSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { load } from "../../runtime/loader.js";
import { assertEq, binaryen, COMPILER, exec, ROOT, SKIP, VL, withDir } from "./support/vl.ts";

const WASM_OPT = binaryen("wasm-opt");
const skip = SKIP || (WASM_OPT ? false : "no wasm-opt: run `npm ci`");

/** A real path as the host prints it: the map names its sources relative to itself, which
 * addr2line resolves, and uses forward slashes on Windows too. */
const real = (p: string): string =>
  process.platform === "win32" ? realpathSync(p).replaceAll("\\", "/") : realpathSync(p);
const DIR = real(join(ROOT, "tests/fixtures/source-map"));

const vl = (args: string[], env = {}, input: string | Uint8Array = ""): string => {
  const { code, out, err } = exec(VL, args, { env: { VL_WASM_OPT: WASM_OPT ?? "", ...env }, input });
  if (code !== 0) throw new Error(`vl ${args.join(" ")}: exit ${code}\n${out}${err}`);
  return out;
};

/** Builds `src` into `dir` and traps `fn(arg)`: the module's path and the engine's stack trace. The
 * module is named after its entry, which is how addr2line finds the entry of one with no map. */
const trap = async (dir: string, src: string, flags: string[], fn: string, arg: number, env = {}) => {
  const wasm = `${dir}/${basename(src, ".vl")}.wasm`;
  vl(["build", src, "--compiler", COMPILER, "-o", wasm, ...flags], env);
  // The module runs unrewritten (`deferStart: false`), so a frame's offset is the built module's.
  const { instance } = await load(new Uint8Array(readFileSync(wasm)), { print: () => {}, deferStart: false });
  let got: unknown;
  try {
    got = (instance.exports[fn] as (n: number) => number)(arg);
  } catch (e) {
    if (e instanceof WebAssembly.RuntimeError) return { wasm, trace: e.stack ?? "" };
    throw e;
  }
  throw new Error(`${fn}(${arg}) returned ${got}, want a trap`);
};

/** The frame that trapped, and what addr2line says of it. */
const topFrame = (trace: string): string =>
  trace.match(/wasm-function\[\d+\]:0x[0-9a-f]+/)?.[0] ?? `no wasm frame in ${trace}`;
const lineOf = (t: { wasm: string; trace: string }): string =>
  vl(["addr2line", t.wasm, topFrame(t.trace)]).trim();

const it = (name: string, body: (dir: string) => Promise<void>) =>
  test(`vl addr2line: ${name}`, { skip }, () => withDir("vl-node-addr2line-", (d) => body(real(d))));

const MAP = "--source-map";

// The caller only reads the record `pick` returns, so under -O the call goes to the multi-value
// step's twin, code that step moved. It dumps its output only when it changed the module.
for (const flags of [["-O"], ["-O3"], ["-O3", "--names"]]) {
  it(`a trap in a multi-value twin keeps its line [${flags.join(" ")}]`, async (dir) => {
    const dump = `${dir}/step.wasm`;
    const t = await trap(dir, `${DIR}/record.vl`, [...flags, MAP], "pick", 7, { VL_OPT_MV_DUMP: dump });
    assertEq(existsSync(dump), true, "CONTROL: the multi-value step made a twin");
    assertEq(lineOf(t).split(":").slice(0, -1).join(":"), `${DIR}/record.vl:4`, "the trap's line");
  });
}

for (const flags of [[], ["-O"], ["-O3"], ["--names"], ["-O3", "--names"]]) {
  it(`a trap's line and column, and the function's name when kept [${flags.join(" ") || "plain"}]`, async (dir) => {
    const named = flags.includes("--names");
    const t = await trap(dir, `${DIR}/pick.vl`, [...flags, MAP], "pick", 7);
    const module = new WebAssembly.Module(readFileSync(t.wasm));
    const has = (s: string) => WebAssembly.Module.customSections(module, s).length;
    assertEq([has("sourceMappingURL"), has("name")], [1, named ? 1 : 0], "sourceMappingURL and name sections");
    assertEq(lineOf(t), `${DIR}/pick.vl:5:14` + (named ? "  in `pick`" : ""), "the trap");
  });
}

it("a 300-line function names the line deep inside it at -O3", async (dir) => {
  const lines = ["const xs = [1, 2, 3]", "export function big(i: i32): i32 {", "  let s = i"];
  for (let n = 4; n <= 302; n++) {
    lines.push(n === 251 ? "  s = s + xs[i]" : `  s = (s * ${n % 7 + 2} + ${n}) % 1000003`);
  }
  writeFileSync(`${dir}/big.vl`, [...lines, "  return s", "}", ""].join("\n"));
  const t = await trap(dir, `${dir}/big.vl`, ["-O3", "--names", MAP], "big", 7);
  assertEq(t.trace.includes("big@2"), true, "the engine's frame names the declaration's line");
  assertEq(lineOf(t), `${dir}/big.vl:251:11  in \`big\``, "the trap");
});

// A name in a module of several files carries its file's id, a hash of its key; `$m<id>` here.
const ids = (s: string): string => s.replace(/\$m\d+/g, () => "$m<id>");

it("a callee inlined at -O3 keeps the callee's line, in the caller's frame", async (dir) => {
  const t = await trap(dir, `${DIR}/inline/main.vl`, ["-O3", "--names", MAP], "outer", 9);
  assertEq(t.trace.includes("grab"), false, "CONTROL: `grab` is inlined");
  assertEq(ids(lineOf(t)), `${DIR}/inline/helper.vl:6:10  in \`outer$m<id>\``, "the trap");
});

it("`-` annotates a pasted stack trace frame by frame", async (dir) => {
  const t = await trap(dir, `${DIR}/inline/main.vl`, ["--names", MAP], "outer", 9);
  const marks = vl(["addr2line", t.wasm, "-"], {}, t.trace).split("\n").filter((l) => l.startsWith("    => "));
  assertEq(marks.map(ids), [
    `    => ${DIR}/inline/helper.vl:6:10  in \`grab$m<id>\``,
    `    => ${DIR}/inline/main.vl:5:3  in \`outer$m<id>\``,
  ], "the annotations");
});

it("an unnamed function in a module with imports gets no index label", async (dir) => {
  // Engines disagree on whether `wasm-function[i]` counts imported functions.
  const t = await trap(dir, `${DIR}/imports.vl`, [MAP], "boom", 7);
  const imports = WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(t.wasm)));
  assertEq(imports.some((i) => i.kind === "function"), true, "CONTROL: the fixture imports a function");
  assertEq(lineOf(t), `${DIR}/imports.vl:4:10`, "the trap");
});

it("with no map the `vl-src` section names the entry file, and stdin need not be UTF-8", async (dir) => {
  copyFileSync(`${DIR}/pick.vl`, `${dir}/pick.vl`);
  const t = await trap(dir, `${dir}/pick.vl`, ["--names"], "pick", 7);
  const want = `${dir}/pick.vl:5:14`;
  assertEq(lineOf(t).slice(0, want.length), want, "the trap");
  const pasted = Buffer.concat([Buffer.from([0x6a, 0xff, 0xfe, 0x0a]), Buffer.from(`    at (${topFrame(t.trace)})\n`)]);
  assertEq(vl(["addr2line", t.wasm, "-"], {}, pasted).includes(`=> ${want}`), true, "the pasted frame");
});
