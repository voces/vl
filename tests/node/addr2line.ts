// `vl build --source-map` + `vl addr2line` against a JS engine's trap: a trap's byte offset maps
// to the LINE that trapped, through -O/-O3 (D3561, sunpa SP-010).
//
// A `--names` frame reads `pick@2`, the line `pick` is DECLARED on. The build writes a source map
// v3 beside the module (one generated line, each column a MODULE byte offset), threads it through
// every `wasm-opt` run, and names it in a `sourceMappingURL` section; `vl addr2line` reads it
// back. Each case traps a module under Node's V8, takes the `wasm-function[i]:0xOFF` the engine
// printed, and asks addr2line for the line, so what is pinned is the offset an engine really
// reports, not one this test computed. The cases that need no trap (no map without the flag, an
// offset in no function) are `tests/vl_addr2line_test.ts`.
//
// Cases: sunpa's witness at every rung, a trap in a multi-value twin, a 300-line function
// trapping deep inside, a callee inlined at -O3 (binaryen keeps the CALLEE's line, the ideal), a
// pasted trace on stdin, an unnamed function beside imports, and the `vl-src` fallback. Needs
// binaryen's `wasm-opt` (`node_modules/.bin`) and skips without it.
//
// Run: node --test tests/node/
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { binaryen, COMPILER, ROOT, SKIP as NO_VL, STD, VL } from "./support/vl.ts";

const WASM_OPT = binaryen("wasm-opt");
/** A path spelled as the host prints it: forward slashes on Windows too. */
const slash = (p: string): string => process.platform === "win32" ? p.replaceAll("\\", "/") : p;
const SKIP = NO_VL || (WASM_OPT ? false : "no wasm-opt: run `npm ci`");

// Real paths: the map names its sources relative to itself, which addr2line resolves.
const DIR = slash(realpathSync(join(ROOT, "tests/fixtures/source-map")));

/** Run `vl args` with `stdin` (none when undefined); the exit code and both streams. */
const run = (args: string[], stdin?: string | Uint8Array, env: Record<string, string> = {}) => {
  const r = spawnSync(VL, args, {
    input: stdin,
    stdio: [stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    env: { ...process.env, RUST_BACKTRACE: "0", VL_STD: STD, VL_WASM_OPT: WASM_OPT ?? "", ...env },
    encoding: "utf8",
  });
  if (r.error) throw r.error;
  return { code: r.status ?? -1, out: r.stdout, err: r.stderr };
};

const build = (src: string, out: string, flags: string[]) => {
  const r = run(["build", src, "--compiler", COMPILER, "-o", out, ...flags]);
  if (r.code !== 0) {
    throw new Error(`vl build ${src} ${flags.join(" ")} failed (rc ${r.code}): ${r.err.trim()}`);
  }
};

/** Call `fn(arg)` on the module, which must trap; the engine's stack trace. */
const trapTrace = async (wasm: string, fn: string, arg: number): Promise<string> => {
  // Every import is stubbed: the cases trap before an import's answer could matter.
  const module = new WebAssembly.Module(new Uint8Array(readFileSync(wasm)));
  const imports: Record<string, Record<string, () => number>> = {};
  for (const i of WebAssembly.Module.imports(module)) {
    (imports[i.module] ??= {})[i.name] = () => 0;
  }
  const instance = await WebAssembly.instantiate(module, imports);
  try {
    const got = (instance.exports[fn] as (n: number) => number)(arg);
    throw new Error(`${wasm}: ${fn}(${arg}) returned ${got}, want a trap`);
  } catch (e) {
    if (!(e instanceof WebAssembly.RuntimeError)) throw e;
    return e.stack ?? "";
  }
};

/** The first `wasm-function[i]:0xOFF` in a trace — the frame that trapped. */
const topFrame = (trace: string): string => {
  const m = trace.match(/wasm-function\[\d+\]:0x[0-9a-f]+/);
  if (!m) throw new Error(`no wasm frame in the trace:\n${trace}`);
  return m[0];
};

/** The custom sections' names, in module order. */
const customSections = (wasm: string): string[] =>
  sectionNames(new Uint8Array(readFileSync(wasm)));

function sectionNames(b: Uint8Array): string[] {
  const names: string[] = [];
  let i = 8;
  const uleb = () => {
    let v = 0, s = 0;
    for (;;) {
      const x = b[i++];
      v |= (x & 0x7f) << s;
      s += 7;
      if (x < 0x80) return v >>> 0;
    }
  };
  while (i < b.length) {
    const id = b[i++];
    const n = uleb();
    const end = i + n;
    if (id === 0) {
      const l = uleb();
      names.push(new TextDecoder().decode(b.subarray(i, i + l)));
    }
    i = end;
  }
  return names;
}

const addr2line = (wasm: string, loc: string) => {
  const r = run(["addr2line", wasm, loc]);
  if (r.code !== 0) {
    throw new Error(`vl addr2line ${wasm} ${loc} failed (rc ${r.code}): ${r.out}${r.err}`);
  }
  return r.out.trim();
};

const expectLine = (got: string, want: string, what: string) => {
  if (!got.startsWith(want)) {
    throw new Error(`${what}: want \`${want}…\`, got \`${got}\``);
  }
};

// A trap inside a producer whose record the caller only reads: at -O/-O3 the call goes to
// the multi-value step's twin, and the step moved the code the map names, so the map was
// made again from the moved rows (D3625). The step leaves its output only when it rewrote the
// module, so the dump's presence is what says there was a twin to trap in.
for (const flags of [["-O"], ["-O3"], ["-O3", "--names"]]) {
    test(`vl addr2line: a trap in a multi-value twin keeps its line [${
      flags.join(" ")
    }]`, { skip: SKIP }, async () => {
      const tmp = slash(mkdtempSync(join(tmpdir(), "vl-node-addr2line-")));
      try {
        const wasm = `${tmp}/record.wasm`;
        const dump = `${tmp}/step.wasm`;
        const r = run(
          ["build", `${DIR}/record.vl`, "--compiler", COMPILER, "-o", wasm, ...flags, "--source-map"],
          undefined,
          { VL_OPT_MV_DUMP: dump },
        );
        if (r.code !== 0) throw new Error(`build: ${r.err}`);
        if (!existsSync(dump)) {
          throw new Error(
            "the multi-value step changed nothing: no twin to trap in",
          );
        }
        const frame = topFrame(await trapTrace(wasm, "pick", 7));
        expectLine(
          addr2line(wasm, frame),
          `${DIR}/record.vl:4:`,
          frame,
        );
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
  });
}

for (const flags of [[], ["-O"], ["-O3"], ["--names"], ["-O3", "--names"]]) {
    test(`vl addr2line: sunpa's witness traps on line 5 [${
      flags.join(" ") || "plain"
    }]`, { skip: SKIP }, async () => {
      const tmp = slash(mkdtempSync(join(tmpdir(), "vl-node-addr2line-")));
      try {
        const wasm = `${tmp}/pick.wasm`;
        build(`${DIR}/pick.vl`, wasm, [...flags, "--source-map"]);
        const sections = customSections(wasm);
        if (!sections.includes("sourceMappingURL")) {
          throw new Error(
            `no sourceMappingURL section; sections: ${sections.join(", ")}`,
          );
        }
        if (sections.includes("name") !== flags.includes("--names")) {
          throw new Error(
            `a name section exactly when --names is given; got ${
              sections.join(", ")
            }`,
          );
        }
        const frame = topFrame(await trapTrace(wasm, "pick", 7));
        const got = addr2line(wasm, frame);
        expectLine(got, `${DIR}/pick.vl:5:14`, `${frame}`);
        // An unnamed function gets no label (see the imports case).
        const want = flags.includes("--names") ? "  in `pick`" : "5:14";
        if (!got.endsWith(want)) {
          throw new Error(`want the answer to end \`${want}\`, got \`${got}\``);
        }
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
  });
}

test("vl addr2line: a 300-line function names the line deep inside it at -O3", { skip: SKIP }, async () => {
    const tmp = slash(mkdtempSync(join(tmpdir(), "vl-node-addr2line-")));
    try {
      const trapAt = 251;
      const lines = [
        "const xs = [1, 2, 3]",
        "export function big(i: i32): i32 {",
        "  let s = i",
      ];
      while (lines.length < 302) {
        const n = lines.length + 1;
        lines.push(
          n === trapAt
            ? "  s = s + xs[i]"
            : `  s = (s * ${n % 7 + 2} + ${n}) % 1000003`,
        );
      }
      lines.push("  return s", "}");
      writeFileSync(`${tmp}/big.vl`, lines.join("\n") + "\n");
      const wasm = `${tmp}/big.wasm`;
      build(`${tmp}/big.vl`, wasm, ["-O3", "--names", "--source-map"]);
      const trace = await trapTrace(wasm, "big", 7);
      if (!trace.includes("big@2")) {
        throw new Error(
          `the name section's frame is the declaration's:\n${trace}`,
        );
      }
      expectLine(
        addr2line(wasm, topFrame(trace)),
        `${slash(realpathSync(tmp))}/big.vl:${trapAt}:11`,
        "300-line body",
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
});

test("vl addr2line: a callee inlined at -O3 keeps the callee's line", { skip: SKIP }, async () => {
    const tmp = slash(mkdtempSync(join(tmpdir(), "vl-node-addr2line-")));
    try {
      const wasm = `${tmp}/main.wasm`;
      build(`${DIR}/inline/main.vl`, wasm, [
        "-O3",
        "--names",
        "--source-map",
      ]);
      const trace = await trapTrace(wasm, "outer", 9);
      // Inlined: the engine reports one frame, the caller's.
      if (trace.includes("grab")) {
        throw new Error(`want \`grab\` inlined into \`outer\`:\n${trace}`);
      }
      const got = addr2line(wasm, topFrame(trace));
      expectLine(got, `${DIR}/inline/helper.vl:6:10`, "inlined callee");
      if (!/in `outer\$m\d+`$/.test(got)) {
        throw new Error(`want the caller's frame named, got \`${got}\``);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
});

test("vl addr2line: `-` annotates a pasted stack trace frame by frame", { skip: SKIP }, async () => {
    const tmp = slash(mkdtempSync(join(tmpdir(), "vl-node-addr2line-")));
    try {
      const wasm = `${tmp}/main.wasm`;
      build(`${DIR}/inline/main.vl`, wasm, ["--names", "--source-map"]);
      const trace = await trapTrace(wasm, "outer", 9);
      const r = run(["addr2line", wasm, "-"], trace);
      // A merged name carries its module's stable id, a hash of its key; spelled `$m<id>` here.
      const marks = r.out.split("\n").filter((l) => l.startsWith("    => "))
        .map((l) => l.replace(/\$m\d+/g, () => "$m<id>"));
      const want = [
        "    => " + `${DIR}/inline/helper.vl:6:10` + "  in `grab$m<id>`",
        "    => " + `${DIR}/inline/main.vl:5:3` + "  in `outer$m<id>`",
      ];
      if (r.code !== 0 || JSON.stringify(marks) !== JSON.stringify(want)) {
        throw new Error(
          `rc ${r.code}; want ${JSON.stringify(want)}, got:\n${r.out}${r.err}`,
        );
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
});

test("vl addr2line: an unnamed function in a module with imports gets no index label", { skip: SKIP }, async () => {
    const tmp = slash(mkdtempSync(join(tmpdir(), "vl-node-addr2line-")));
    try {
      const wasm = `${tmp}/imports.wasm`;
      build(`${DIR}/imports.vl`, wasm, ["--source-map"]);
      const nImports = WebAssembly.Module.imports(
        new WebAssembly.Module(new Uint8Array(readFileSync(wasm))),
      ).filter((i) => i.kind === "function").length;
      if (nImports === 0) {
        throw new Error("the fixture must import a function to test this");
      }
      const frame = topFrame(await trapTrace(wasm, "boom", 7));
      // V8 13.6 (Node 24) counts imported functions in `wasm-function[i]` and V8 15 (Deno
      // 2.9) does not, so any index addr2line printed would be wrong under one of them.
      const got = addr2line(wasm, frame);
      if (got !== `${DIR}/imports.vl:4:10`) {
        throw new Error(
          `want \`${DIR}/imports.vl:4:10\` and no label, got \`${got}\``,
        );
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
});

test("vl addr2line: the `vl-src` fallback names the entry file, and stdin need not be UTF-8", { skip: SKIP }, async () => {
    const tmp = slash(realpathSync(mkdtempSync(join(tmpdir(), "vl-node-addr2line-"))));
    try {
      copyFileSync(`${DIR}/pick.vl`, `${tmp}/pick.vl`);
      const wasm = `${tmp}/pick.wasm`;
      build(`${tmp}/pick.vl`, wasm, ["--names"]);
      const frame = topFrame(await trapTrace(wasm, "pick", 7));
      expectLine(
        addr2line(wasm, frame),
        `${tmp}/pick.vl:5:14`,
        "vl-src fallback",
      );
      const r = run(
        ["addr2line", wasm, "-"],
        new Uint8Array([0x6a, 0xff, 0xfe, 0x0a, ...new TextEncoder().encode(`    at (${frame})\n`)]),
      );
      const out = r.out;
      if (r.code !== 0 || !out.includes(`=> ${tmp}/pick.vl:5:14`)) {
        throw new Error(`non-UTF-8 stdin: rc ${r.code}, got:\n${out}`);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
});

