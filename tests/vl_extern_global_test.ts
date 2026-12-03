// `extern let` / `extern const` AND THE ENTRY MODULE'S `export let` — imported and exported wasm
// globals (plumb PL-003(b)). The facts a `tests/cases/` fixture cannot assert:
//
//   1. THE IMPORT AND EXPORT SECTIONS. An extern global is a `global` import in the `extern`
//      namespace, one per NAME across modules; an entry module's scalar `export let`/`export
//      const` is a `global` export, and a non-scalar one is not exported at all.
//   2. SEPARATELY BUILT UNITS SHARE ONE GLOBAL through `wasm-merge` plus `-O3`, and through a
//      merge whose `extern` is a generated facade re-exporting each name from its unit; the
//      merged module runs on the native host.
//   3. `vl run` SUPPLIES A GLOBAL ONLY FROM `--extern NAME=VALUE`, and refuses at load
//      without one, naming the global and the flag (D2636).
//
// GATING is the usual one (`SELFHOST_NATIVE_ALIGN=1` + binary + seed). The `wasm-merge` and
// `wasm-dis` half needs `node_modules/.bin`, which `ci-native` does not install, so it
// self-ignores there; the `ci-release-shape` job names this file and runs it with npm deps.
//
// A JS embedder's half — a host `WebAssembly.Global` as the cell, live exported globals, and
// units linked as separate instances, where mutability is part of the link — is
// `tests/node/extern.ts`, under `node --test`.
//
// @test-timing native

import { binaryen, COMPILER, exists, ROOT, VL } from "./support/tree.ts";
import { nativeRun } from "./support/nativeRun.ts";
import { exportEntries, importEntries } from "./support/wasmSections.ts";

const STD = `${ROOT}/std`;
const CASES = `${ROOT}/tests/cases/extern`;
const FEATURES = [
  "--enable-reference-types",
  "--enable-gc",
  "--enable-bulk-memory",
  "--enable-tail-call",
  "--enable-simd",
];

const KINDS = ["function", "table", "memory", "global", "tag"];
const GLOBAL = 3;

const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
const TOOLS = ENABLED &&
  ["wasm-merge", "wasm-opt", "wasm-as", "wasm-dis"].every((t) => exists(binaryen(t)));
if (GATED && !ENABLED) {
  console.warn("[vl-extern-global] skipped — missing vl binary or seed wasm.");
}

type Ran = { code: number; out: string; err: string };

const exec = async (cmd: string, args: string[]): Promise<Ran> => {
  const { code, stdout, stderr } = await new Deno.Command(cmd, {
    args,
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
  }).output();
  const dec = new TextDecoder();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

const mustExec = async (cmd: string, args: string[]): Promise<string> => {
  const r = await exec(cmd, args);
  if (r.code !== 0) {
    throw new Error(`\`${cmd} ${args.join(" ")}\` exited ${r.code}\n${r.err}`);
  }
  return r.out;
};

const withDir = async (f: (dir: string) => Promise<void>): Promise<void> => {
  const dir = await Deno.makeTempDir({ prefix: "vl_extern_global_" });
  try {
    await f(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
};

/** Build `src` (a path) to `<dir>/<name>.wasm`, answering the output path. */
const build = async (dir: string, src: string, name: string): Promise<string> => {
  const out = `${dir}/${name}.wasm`;
  await mustExec(VL, ["build", src, "-o", out, "--compiler", COMPILER]);
  return out;
};

const expectEq = (what: string, got: unknown, want: unknown): void => {
  const g = JSON.stringify(got, (_k, v) => typeof v === "bigint" ? `${v}n` : v);
  const w = JSON.stringify(want, (_k, v) => typeof v === "bigint" ? `${v}n` : v);
  if (g !== w) throw new Error(`${what}: want ${w}, got ${g}`);
};

const EXPORT_UNIT = `${CASES}/global-export.vl`;
const IMPORT_UNIT = `${CASES}/global-import-from-unit.vl`;
// `global-export.vl`'s start prints 0,1; the importer then prints 1, 2 and 2 + width + 1.
const LINKED_LOGS = "0,1,1,2,11";

Deno.test({
  name: "extern global: imports fold to one `global` entry per name across modules",
  ignore: !ENABLED,
  fn: () =>
    withDir(async (dir) => {
      const w = await build(dir, `${CASES}/global-two-modules/entry.vl`, "entry");
      const globals = importEntries(await Deno.readFile(w)).filter((i) => i.kind === GLOBAL);
      expectEq(
        "global imports",
        globals.map((i) => `${i.module}.${i.name}`),
        ["extern.rax", "extern.rbx"],
      );
    }),
});

Deno.test({
  name: "extern global: an entry module's scalar `export let`/`export const` is a global export",
  ignore: !ENABLED,
  fn: () =>
    withDir(async (dir) => {
      const w = await build(dir, EXPORT_UNIT, "a");
      expectEq(
        "exports",
        exportEntries(await Deno.readFile(w)).map((e) => `${e.name}:${KINDS[e.kind]}`).sort(),
        ["incr:function", "rax:global", "width:global", "zf:global"],
      );
    }),
});

Deno.test({
  name: "extern global: wasm-merge links the units, -O3 keeps them, and the import is used directly",
  ignore: !TOOLS,
  fn: () =>
    withDir(async (dir) => {
      const a = await build(dir, EXPORT_UNIT, "a");
      const b = await build(dir, IMPORT_UNIT, "b");
      // Every access is a `global.get`/`global.set` on the import itself, with no wrapper.
      const dis = await mustExec(binaryen("wasm-dis"), [b]);
      for (const want of ["(global.get $gimport$0)", "(global.set $gimport$0"]) {
        if (!dis.includes(want)) throw new Error(`want \`${want}\` in wasm-dis of b:\n${dis}`);
      }
      const merged = `${dir}/merged.wasm`;
      await mustExec(binaryen("wasm-merge"), [a, "extern", b, "b", ...FEATURES, "-o", merged]);
      const run = async (w: string): Promise<string> => {
        const bytes = await Deno.readFile(w);
        const left = importEntries(bytes).filter((i) => i.module === "extern");
        expectEq(`${w} unresolved extern imports`, left.length, 0);
        const r = await nativeRun(bytes);
        if (r.kind !== "ran") throw new Error(`${w}: want it to run, got ${JSON.stringify(r)}`);
        return r.logs.join(",");
      };
      expectEq("merged", await run(merged), LINKED_LOGS);
      const opt = `${dir}/merged.O3.wasm`;
      await mustExec(binaryen("wasm-opt"), [merged, ...FEATURES, "-O3", "-o", opt]);
      expectEq("merged -O3", await run(opt), LINKED_LOGS);

      // The facade recipe (`cli-design.md`): a generated module NAMED `extern` imports each
      // name from its defining unit and re-exports it, so no unit has to be named `extern`.
      // An imported mutable global re-exported through it still resolves to the one cell.
      await Deno.writeTextFile(
        `${dir}/facade.wat`,
        `(module
  (import "a" "rax" (global $rax (mut i64)))
  (import "a" "width" (global $width i32))
  (import "a" "incr" (func $incr))
  (export "rax" (global $rax))
  (export "width" (global $width))
  (export "incr" (func $incr)))
`,
      );
      const facade = `${dir}/facade.wasm`;
      await mustExec(binaryen("wasm-as"), [`${dir}/facade.wat`, ...FEATURES, "-o", facade]);
      const viaFacade = `${dir}/facade-merged.wasm`;
      await mustExec(binaryen("wasm-merge"), [
        facade,
        "extern",
        a,
        "a",
        b,
        "b",
        "--rename-export-conflicts",
        ...FEATURES,
        "-o",
        viaFacade,
      ]);
      expectEq("merged through the facade", await run(viaFacade), LINKED_LOGS);
    }),
});

const G4 = [
  "extern let ctxb: i32",
  "extern let rax: i64",
  "extern const scale: f64",
  "extern let ratio: f32",
  "extern let zf: boolean",
  "print(ctxb)",
  "print(rax)",
  "print(scale)",
  "print(ratio)",
  "print(zf)",
  "ctxb = ctxb + 1",
  "print(ctxb)",
  "",
].join("\n");

/** `vl run` of `src` with `args` after the file. */
const runSrc = async (dir: string, src: string, args: string[]): Promise<Ran> => {
  await Deno.writeTextFile(`${dir}/g.vl`, src);
  return await exec(VL, ["run", `${dir}/g.vl`, "--compiler", COMPILER, ...args]);
};

const expectRefused = (r: Ran, code: number, want: string): void => {
  if (r.code !== code || !r.err.includes(want)) {
    throw new Error(`want exit ${code} saying \`${want}\`, got ${r.code}: ${r.err}${r.out}`);
  }
};

Deno.test({
  name: "extern global: `vl run` without a value refuses, naming the global and the flag",
  ignore: !ENABLED,
  fn: () =>
    withDir(async (dir) => {
      const r = await runSrc(dir, "extern let rax: i64\nprint(rax)\n", []);
      expectRefused(
        r,
        1,
        "extern `rax` is not supplied — pass --extern rax=<value>",
      );
    }),
});

Deno.test({
  name: "extern global: `vl run --extern` supplies each scalar global's value (D2636)",
  ignore: !ENABLED,
  fn: () =>
    withDir(async (dir) => {
      const r = await runSrc(dir, G4, [
        "--extern",
        "ctxb=0xFFFFFFFF",
        "--extern",
        "rax=-0x10",
        "--extern",
        "scale=2.5",
        "--extern=ratio=0.25",
        "--extern",
        "zf=1",
      ]);
      expectEq("rc", r.code, 0);
      expectEq("output", r.out.trim().split("\n"), ["-1", "-16", "2.5", "0.25", "true", "0"]);
      // A global nothing reads still needs its value: the refusal is per declaration.
      const unread = await runSrc(dir, "extern let CTXB: i32\nprint(5)\n", [
        "--extern",
        "CTXB=0",
      ]);
      expectEq("unread global", [unread.code, unread.out.trim()], [0, "5"]);
    }),
});

Deno.test({
  name: "extern global: a bad `--extern` is refused, naming the global",
  ignore: !ENABLED,
  fn: () =>
    withDir(async (dir) => {
      const two = "extern let ctxb: i32\nextern let scale: f64\nprint(ctxb)\nprint(scale)\n";
      const both = ["--extern", "ctxb=0", "--extern", "scale=1"];
      const cases: [string[], number, string][] = [
        [
          [...both, "--extern", "nope=1"],
          1,
          "`--extern nope=…` names no extern global this program declares " +
          "(it declares: ctxb, scale)",
        ],
        [
          ["--extern", "ctxb=1.5", "--extern", "scale=1"],
          1,
          "`ctxb` is an i32 global, which takes an integer, and `1.5` is not one",
        ],
        [
          ["--extern", "ctxb=0x100000000", "--extern", "scale=1"],
          1,
          "`0x100000000` is out of range for `ctxb`'s type",
        ],
        [
          ["--extern", "ctxb=0", "--extern", "scale=abc"],
          1,
          "`scale` is an f64 global, which takes a number, and `abc` is not one",
        ],
        [["--extern", "ctxb"], 2, "the value is spelled NAME=VALUE"],
        [
          ["--extern", "ctxb=1", "--extern", "ctxb=2"],
          2,
          "`--extern` gives `ctxb` twice",
        ],
        [["--extern"], 2, "`--extern` requires a value"],
        [
          ["--extern", "ctxb=0", "--extern", "scale=1e999"],
          1,
          "`1e999` is out of range for `scale`'s type",
        ],
      ];
      for (const [args, code, want] of cases) {
        expectRefused(await runSrc(dir, two, args), code, want);
      }
      // An f32 overflows sooner than an f64; `inf` and `nan` are accepted as spelled.
      const f32 = "extern let r: f32\nprint(r)\n";
      expectRefused(
        await runSrc(dir, f32, ["--extern", "r=1e39"]),
        1,
        "`1e39` is out of range for `r`'s type",
      );
      const inf = await runSrc(dir, f32, ["--extern", "r=-inf"]);
      expectEq("f32 -inf", [inf.code, inf.out.trim()], [0, "-Infinity"]);
    }),
});

Deno.test({
  name: "extern global: a boolean takes true, false, 1 or 0 and nothing else (D2636)",
  ignore: !ENABLED,
  fn: () =>
    withDir(async (dir) => {
      // `z == true`, `!z` and `if z` must agree, which only a 0 or a 1 makes them do.
      const src = [
        "extern let z: boolean",
        "print(z == true)",
        "print(!z)",
        "if z { print(1) } else { print(0) }",
        "",
      ].join("\n");
      const good: [string, string][] = [
        ["true", "true,false,1"],
        ["1", "true,false,1"],
        ["false", "false,true,0"],
        ["0", "false,true,0"],
      ];
      for (const [v, want] of good) {
        const r = await runSrc(dir, src, ["--extern", `z=${v}`]);
        expectEq(`z=${v}`, [r.code, r.out.trim().split("\n").join(",")], [0, want]);
      }
      for (const v of ["5", "2", "-1", "yes"]) {
        expectRefused(
          await runSrc(dir, src, ["--extern", `z=${v}`]),
          1,
          `\`z\` is a boolean global, which takes true, false, 1 or 0, and \`${v}\` is not one`,
        );
      }
      // An i32 global is not a boolean: it takes any integer, and `true` is not one.
      const i = "extern let n: i32\nprint(n)\n";
      const five = await runSrc(dir, i, ["--extern", "n=5"]);
      expectEq("i32 n=5", [five.code, five.out.trim()], [0, "5"]);
      expectRefused(await runSrc(dir, i, ["--extern", "n=true"]), 1, "`n` is an i32 global");
    }),
});

Deno.test({
  name: "extern global: `vl test` and `vl run --batch` take `--extern` (D2636)",
  ignore: !ENABLED,
  fn: () =>
    withDir(async (dir) => {
      const lib = 'import { expect, it, toEqual } from "std:test"\n';
      await Deno.writeTextFile(
        `${dir}/a.test.vl`,
        lib + 'extern let base: i32\nit("reads base", () => { expect(base + 1).toEqual(8) })\n',
      );
      await Deno.writeTextFile(
        `${dir}/b.test.vl`,
        lib + 'it("plain", () => { expect(1).toEqual(1) })\n',
      );
      const vlTest = (extra: string[]) =>
        exec(VL, ["test", dir, "--compiler", COMPILER, ...extra]);
      const ok = await vlTest(["--extern", "base=7"]);
      if (ok.code !== 0) {
        throw new Error(`vl test --extern: want 0, got ${ok.code}\n${ok.out}${ok.err}`);
      }
      const none = await vlTest([]);
      if (none.code === 0 || !(none.out + none.err).includes("extern `base` is not supplied")) {
        throw new Error(`vl test, no --extern: want the refusal, got ${none.code}\n${none.out}`);
      }
      expectRefused(
        await vlTest(["--extern", "base=7", "--extern", "nope=1"]),
        1,
        "`--extern` names no extern global any module here declares: nope",
      );

      await Deno.writeTextFile(`${dir}/p.vl`, "extern let base: i32\nprint(base * 2)\n");
      const out = `${dir}/out`;
      const b = await exec(VL, [
        "run",
        "--batch",
        "--out-dir",
        out,
        `${dir}/p.vl`,
        "--compiler",
        COMPILER,
        "--extern",
        "base=21",
      ]);
      expectEq("batch rc", b.code, 0);
      expectEq("batch out", (await Deno.readTextFile(`${out}/p.vl.out`)).trim(), "42");
    }),
});
