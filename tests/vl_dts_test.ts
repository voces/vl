// `vl build --dts` — the TypeScript declaration of a module's host boundary.
//
//   1. THE GOLDEN. `tests/fixtures/dts/entry.vl` crosses every scalar both ways, imports an
//      `export extern` from another module, declares one link name in two modules (the first
//      declarer's parameter name wins), and carries extern globals, an exported global and the
//      memory. Regenerate with the command `regen` prints.
//   2. THE DECLARATION NAMES THE BINARY'S BOUNDARY: its members are exactly the import and
//      export entries read off the built module's bytes, under `--import-memory`
//      as well.
//   3. IT TYPE-CHECKS AGAINST A HOST STUB, and the stub then instantiates the real module and
//      calls an export. A stub that gets one type wrong fails `deno check`, so the check bites.
//
// @test-timing native

import { COMPILER, ROOT, VL, exists } from "./support/tree.ts";
import { exportEntries, importEntries } from "./support/wasmSections.ts";

const STD = `${ROOT}/std`;
const FIX = `${ROOT}/tests/fixtures/dts`;
const GATED = Deno.env.get("SELFHOST_NATIVE_ALIGN") === "1";
const ENABLED = GATED && exists(VL) && exists(COMPILER);
if (GATED && !ENABLED) {
  console.warn("[vl-dts] skipped — missing vl binary or seed wasm.");
}

const dec = new TextDecoder();
const run = async (cmd: string, args: string[], cwd?: string) => {
  const { code, stdout, stderr } = await new Deno.Command(cmd, {
    args,
    cwd,
    stdout: "piped",
    stderr: "piped",
    env: { RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD },
  }).output();
  return { code, out: dec.decode(stdout), err: dec.decode(stderr) };
};

/** Builds the fixture into a fresh directory; answers the module path and the declaration's text. */
const build = async (extra: string[] = []) => {
  const dir = await Deno.makeTempDir({ prefix: "vl_dts_" });
  const wasm = `${dir}/entry.wasm`;
  const dts = `${dir}/entry.d.ts`;
  const r = await run(VL, [
    "build",
    `${FIX}/entry.vl`,
    "-o",
    wasm,
    "--dts",
    dts,
    ...extra,
    "--compiler",
    COMPILER,
  ]);
  if (r.code !== 0) throw new Error(`vl build --dts: want exit 0, got ${r.code}\n${r.err}`);
  return { dir, wasm, dts, text: await Deno.readTextFile(dts) };
};

/** The `module.name` keys a declaration's members spell, one level under each interface. */
const members = (text: string, iface: string): string[] => {
  const body = text.split(`export interface ${iface} {\n`)[1].split("\n}\n")[0];
  const out: string[] = [];
  let ns = "";
  for (const line of body.split("\n")) {
    const open = line.match(/^ {2}(\w+): \{$/);
    if (open) ns = open[1];
    else if (line === "  };") ns = "";
    else {
      const m = line.match(/^ +(\w+)[(:]/);
      if (m) out.push(ns ? `${ns}.${m[1]}` : m[1]);
    }
  }
  return out.sort();
};

const sameList = (what: string, want: string[], got: string[]) => {
  if (JSON.stringify(want) !== JSON.stringify(got)) {
    throw new Error(`${what}:\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(got)}`);
  }
};

const boundaryMatches = async (wasm: string, text: string) => {
  const bytes = await Deno.readFile(wasm);
  sameList(
    "VlImports members vs the import section",
    importEntries(bytes).map((i) => `${i.module}.${i.name}`).sort(),
    members(text, "VlImports"),
  );
  sameList(
    "VlExports members vs the export section",
    exportEntries(bytes).map((e) => e.name).sort(),
    members(text, "VlExports"),
  );
};

Deno.test({
  name: "vl build --dts: the golden, and the binary's own import and export entries",
  ignore: !ENABLED,
  fn: async () => {
    const b = await build();
    const golden = await Deno.readTextFile(`${FIX}/entry.d.ts`);
    if (b.text !== golden) {
      const regen = `vl build tests/fixtures/dts/entry.vl -o /dev/null --dts tests/fixtures/dts/entry.d.ts`;
      throw new Error(`declaration drifted from the golden (regen: ${regen})\n--- want\n${golden}\n--- got\n${b.text}`);
    }
    await boundaryMatches(b.wasm, b.text);
    await Deno.remove(b.dir, { recursive: true });
  },
});

Deno.test({
  name: "vl build --dts --import-memory: env.memory is an import and memory is not exported",
  ignore: !ENABLED,
  fn: async () => {
    const b = await build(["--import-memory", "--heap-base=4096"]);
    if (!b.text.includes("  env: {\n    memory: WebAssembly.Memory;\n  };\n")) {
      throw new Error(`want an env.memory member, got:\n${b.text}`);
    }
    await boundaryMatches(b.wasm, b.text);
    await Deno.remove(b.dir, { recursive: true });
  },
});

// The host a browser loader would write, typed by the generated declaration. `ok` instantiates
// the real module with it and calls an export; `bad` returns a number where an i64 is declared.
const stub = (nowMillis: string) =>
  `import type { VlExports, VlImports } from "./entry.d.ts";
const imports: VlImports = {
  imports: {
    __print_i32__: (_v: number) => {},
    __print_bool__: (_v: number) => {},
    __print_char__: (_v: number) => {},
    __print_str_flush__: () => {},
    __print_i64__: (_v: bigint) => {},
    __print_f64__: (_v: number) => {},
    __print_f32__: (_v: number) => {},
  },
  extern: {
    nowMillis: () => ${nowMillis},
    setVisible: (_on: number, _layer: number) => {},
    jitter: (amount: bigint) => Number(amount) / 2,
    drawRect: (_x: number, _y: number, _w: number, _h: number) => {},
    isReady: () => 1,
    frameBudget: new WebAssembly.Global({ value: "i32" }, 60),
    ticks: new WebAssembly.Global({ value: "i64", mutable: true }, 0n),
  },
};
const bytes = await Deno.readFile(new URL("./entry.wasm", import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes, { ...imports });
const ex = instance.exports as unknown as VlExports;
const ready: number = ex.step(0.75, 2n, 1);
const sum: number = ex.total(1, 0.5);
ex.scratch(16);
console.log(ready, sum, ex.memory.buffer.byteLength > 0);
`;

Deno.test({
  name: "vl build --dts: a host stub type-checks against it, instantiates and runs",
  ignore: !ENABLED,
  fn: async () => {
    const b = await build();
    const deno = Deno.execPath();
    await Deno.writeTextFile(`${b.dir}/bad.ts`, stub("1"));
    const bad = await run(deno, ["check", "--no-config", "bad.ts"], b.dir);
    if (bad.code === 0 || !bad.err.includes("bigint")) {
      throw new Error(`control: want deno check to refuse a number for an i64, got exit ${bad.code}\n${bad.err}`);
    }
    await Deno.writeTextFile(`${b.dir}/ok.ts`, stub("1700000000000n"));
    const chk = await run(deno, ["check", "--no-config", "ok.ts"], b.dir);
    if (chk.code !== 0) throw new Error(`deno check: want exit 0, got ${chk.code}\n${chk.err}`);
    const ran = await run(deno, ["run", "--no-config", "--allow-read", "ok.ts"], b.dir);
    // 1.5 + jitter(1700000000000n) / 2 is the stub's arithmetic; `step` answers 1 (0.75 > 0.5 and ready).
    if (ran.code !== 0 || ran.out.trim() !== "1 850000000001.5 true") {
      throw new Error(`stub run: want exit 0 and "1 850000000001.5 true", got ${ran.code} ${JSON.stringify(ran.out)}\n${ran.err}`);
    }
    await Deno.remove(b.dir, { recursive: true });
  },
});
