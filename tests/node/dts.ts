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
//      calls an export. A stub that gets one type wrong fails `tsc --noEmit`, so the check bites.
//
// @test-timing native

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { readAbi } from "../../runtime/loader.js";
import { exportEntries, importEntries } from "../support/wasmSections.ts";
import { COMPILER, exec, ROOT, SKIP, VL, withDir } from "./support/vl.ts";

const FIX = join(ROOT, "tests/fixtures/dts");
const TSC = join(ROOT, "node_modules/.bin/tsc");

/** Builds the fixture into `dir`; answers the module path and the declaration's text. */
const build = (dir: string, extra: string[] = []) => {
  const wasm = join(dir, "entry.wasm");
  const dts = join(dir, "entry.d.ts");
  const r = exec(VL, ["build", join(FIX, "entry.vl"), "-o", wasm, "--dts", dts, ...extra, "--compiler", COMPILER]);
  if (r.code !== 0) throw new Error(`vl build --dts: want exit 0, got ${r.code}\n${r.err}`);
  return { wasm, dts, text: readFileSync(dts, "utf8") };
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
      const m = line.match(/^ +(?:readonly )?(\w+)\??[(:]/);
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

const boundaryMatches = (wasm: string, text: string) => {
  const bytes = new Uint8Array(readFileSync(wasm));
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
  const abi = readAbi(bytes);
  if (!abi) throw new Error("want a vl-abi section");
  sameList(
    "VlApi members vs the vl-abi export and global rows",
    [...abi.exports, ...abi.globals].map((r) => r.name).sort(),
    members(text, "VlApi"),
  );
  sameList(
    "VlExterns members vs the vl-abi extern rows",
    [...abi.externs, ...abi.externGlobals].map((r) => r.name).sort(),
    members(text, "VlExterns"),
  );
  sameList(
    "vl-abi extern rows vs the `extern` imports",
    [...abi.externs, ...abi.externGlobals].map((r) => r.name).sort(),
    importEntries(bytes).filter((i) => i.module === "extern").map((i) => i.name).sort(),
  );
  // The JS type of each kind.
  const JS = ["void", "number", "bigint", "number", "number", "boolean", "string", "Uint8Array", "", "", "number", "number", "number", "number", "number", "bigint"];
  const typeOf = (k: number, only: unknown[] | null) =>
    (only ? only.map((x) => JSON.stringify(x)).join(" | ") : JS[k & 31]) + (k & 64 ? " | null" : "");
  const taken = text.split("export interface VlExterns {\n")[1];
  for (const r of abi.externs) {
    const types = new RegExp(`^  ${r.name}\\??\\((.*)\\): (.+);$`, "m").exec(taken);
    const params = types?.[1] ? types[1].split(", ").map((p) => p.split(": ")[1]) : [];
    sameList(`VlExterns types of ${r.name}`, [...r.params, r.result].map((k, i) => typeOf(k, r.only[i])), [...params, types?.[2] ?? ""]);
  }
  const exported = new Set(exportEntries(bytes).map((e) => e.name));
  const missing = [...abi.exports, ...abi.globals].filter((r) => !exported.has(r.name));
  if (missing.length) throw new Error(`vl-abi rows with no export: ${missing.map((r) => r.name)}`);
};

test("vl build --dts: the golden, and the binary's own import and export entries", { skip: SKIP }, () =>
  withDir("vl-node-dts-", (dir) => {
    const b = build(dir);
    const golden = readFileSync(join(FIX, "entry.d.ts"), "utf8");
    if (b.text !== golden) {
      const regen = `vl build tests/fixtures/dts/entry.vl -o /dev/null --dts tests/fixtures/dts/entry.d.ts`;
      throw new Error(`declaration drifted from the golden (regen: ${regen})\n--- want\n${golden}\n--- got\n${b.text}`);
    }
    boundaryMatches(b.wasm, b.text);
  }));

test("vl build --dts --import-memory: env.memory is an import and memory is not exported", { skip: SKIP }, () =>
  withDir("vl-node-dts-", (dir) => {
    const b = build(dir, ["--import-memory", "--heap-base=4096"]);
    if (!b.text.includes("  env: {\n    memory: WebAssembly.Memory;\n  };\n")) {
      throw new Error(`want an env.memory member, got:\n${b.text}`);
    }
    boundaryMatches(b.wasm, b.text);
  }));

// The host a browser loader would write, typed by the generated declaration. `ok` instantiates
// the real module with it and calls an export; `bad` returns a number where an i64 is declared.
const stub = (nowMillis: string) =>
  `import { readFileSync } from "node:fs";
import type { VlExports, VlImports } from "./entry.d.ts";
const imports: VlImports = {
  imports: {
    __print_i32__: (_v: number) => {},
    __print_bool__: (_v: number) => {},
    __print_char__: (_v: number) => {},
    __print_str_flush__: () => {},
    __trap_flush__: () => {},
    __print_f64__: (_v: number) => {},
    // Spread, so that a program that does not import them still type-checks: \`std:io\`'s rows, and two prints.
    ...{
      __print_i64__: (_v: bigint) => {},
      __print_f32__: (_v: number) => {},
      __io_write__: (_fd: number, _addr: number, _len: number) => 0,
      __io_read__: (_fd: number, _addr: number, _cap: number) => 0,
      __io_terminal__: (_fd: number) => 0,
      __thread_jobs__: () => 0,
    },
  },
  extern: {
    nowMillis: () => ${nowMillis},
    setVisible: (_on: number, _layer: number) => {},
    jitter: (amount: bigint) => Number(amount) / 2,
    drawRect: (_x: number, _y: number, _w: number, _h: number) => {},
    isReady: () => 1,
    caption: (text: unknown, _icon: unknown) => text,
    choose: (_last: unknown, _level: number) => null,
    frameBudget: new WebAssembly.Global({ value: "i32" }, 60),
    ticks: new WebAssembly.Global({ value: "i64", mutable: true }, 0n),
  },
};
const bytes = new Uint8Array(readFileSync(new URL("./entry.wasm", import.meta.url)));
const { instance } = await WebAssembly.instantiate(bytes, { ...imports });
const ex = instance.exports as unknown as VlExports;
const ready: number = ex.step(0.75, 2n, 1);
const sum: number = ex.total(1, 0.5);
ex.scratch(16);
console.log(ready, sum, ex.memory.buffer.byteLength > 0);
`;

/** `tsc --noEmit` over `file`: strict, an ES module with top-level await, Node's types. The
 * library declarations are not checked (`--skipLibCheck`): the stub is what is graded. */
const typeCheck = (dir: string, file: string, ...flags: string[]) =>
  exec(TSC, [
    "--noEmit",
    "--strict",
    "--skipLibCheck",
    "--target", "es2022",
    "--module", "esnext",
    "--moduleResolution", "bundler",
    "--allowImportingTsExtensions",
    "--lib", "es2022,dom",
    "--typeRoots", join(ROOT, "node_modules/@types"),
    "--types", "node",
    ...flags,
    join(dir, file),
  ]);

test("vl build --dts: a host stub type-checks against it, instantiates and runs", { skip: SKIP }, () =>
  withDir("vl-node-dts-", (dir) => {
    build(dir);
    writeFileSync(join(dir, "bad.ts"), stub("1"));
    const bad = typeCheck(dir, "bad.ts");
    if (bad.code === 0 || !(bad.out + bad.err).includes("bigint")) {
      throw new Error(`control: want tsc to refuse a number for an i64, got exit ${bad.code}\n${bad.out}${bad.err}`);
    }
    writeFileSync(join(dir, "ok.ts"), stub("1700000000000n"));
    const chk = typeCheck(dir, "ok.ts");
    if (chk.code !== 0) throw new Error(`tsc: want exit 0, got ${chk.code}\n${chk.out}${chk.err}`);
    const ran = exec(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", join(dir, "ok.ts")]);
    // 1.5 + jitter(1700000000000n) / 2 is the stub's arithmetic; `step` answers 1 (0.75 > 0.5 and ready).
    if (ran.code !== 0 || ran.out.trim() !== "1 850000000001.5 true") {
      throw new Error(`stub run: want exit 0 and "1 850000000001.5 true", got ${ran.code} ${JSON.stringify(ran.out)}\n${ran.err}`);
    }
  }));

// What an embedder of the loader writes: `VlExterns` in, `VlApi` out.
const embedder = (caption: string) =>
  `import { readFileSync } from "node:fs";
import type { VlApi, VlExterns } from "./entry.d.ts";
import { load } from ${JSON.stringify(join(ROOT, "runtime/loader.js"))};
const externs: VlExterns = {
  setVisible: (_on: boolean, _layer: number) => {},
  jitter: (amount: bigint) => Number(amount) / 2,
  drawRect: () => {},
  isReady: () => true,
  caption: (text: string, icon: Uint8Array) => ${caption},
  choose: (last, level) => last === "on" ? BigInt(level) : null,
  frameBudget: new WebAssembly.Global({ value: "i32" }, 60),
  ticks: new WebAssembly.Global({ value: "i64", mutable: true }, 0n),
};
const vl = await load(new Uint8Array(readFileSync(new URL("./entry.wasm", import.meta.url))), { print: () => {}, externs });
console.log((vl.exports as VlApi).label(1));
`;

test("vl build --dts: the loader's `externs` and `exports` type-check and run", { skip: SKIP }, () =>
  withDir("vl-node-dts-", (dir) => {
    build(dir);
    writeFileSync(join(dir, "bad.ts"), embedder("icon.length"));
    const bad = typeCheck(dir, "bad.ts", "--allowJs");
    if (bad.code === 0 || !(bad.out + bad.err).includes("'string'")) {
      throw new Error(`control: want tsc to refuse a number for a string, got exit ${bad.code}\n${bad.out}${bad.err}`);
    }
    writeFileSync(join(dir, "ok.ts"), embedder("text + icon.join()"));
    const chk = typeCheck(dir, "ok.ts", "--allowJs");
    if (chk.code !== 0) throw new Error(`tsc: want exit 0, got ${chk.code}\n${chk.out}${chk.err}`);
    const ran = exec(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", join(dir, "ok.ts")]);
    if (ran.code !== 0 || ran.out.trim() !== "frame1,2") {
      throw new Error(`run: want exit 0 and "frame1,2", got ${ran.code} ${JSON.stringify(ran.out)}\n${ran.err}`);
    }
  }));
