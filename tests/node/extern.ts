// `extern` AGAINST A JS EMBEDDER — the half of the extern contract only a JS host can state:
// a JS function or `WebAssembly.Global` provided as the import, and one instance's exports
// handed to the next as its `extern` imports. The import/export sections, the merged-module
// links and the native host's refusals are `tests/vl/extern.test.vl`,
// `tests/vl/extern_global.test.vl` and `tests/vl/extern_link.test.vl`.
//
//   1. A `: void` extern is a result-less import: every call position reaches the
//      host's function in order, and links to another unit's `: void` export.
//   2. A `: never` extern is result-less too, and a call that returns traps.
//   3. A host `WebAssembly.Global` is the cell, not a snapshot, in both directions; an entry
//      module's scalar `export let` is a live global and its `export const` is immutable.
//   4. Separately built units link: a two-function unit, a four-unit chain over every
//      extern scalar, and an extern taken as a value. Mutability is part of the link.
//
// Run: node --test tests/node/
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ioImports, printImports } from "../../runtime/loader.js";
import { CHAIN, CHAIN_LOGS, type Unit, VALUES, VALUES_LOGS, WITNESS, WITNESS_LOGS } from "./support/externUnits.ts";
import { assertEq, buildFile, ROOT, SKIP, withDir } from "./support/vl.ts";

const CASES = join(ROOT, "tests/cases/extern");

const moduleOf = (wasm: string): WebAssembly.Module =>
  new WebAssembly.Module(readFileSync(wasm) as BufferSource);

/** The host's `print` and `std:io` imports, both into `logs`; `finish` takes the instance once it exists. */
const host = (logs: string[]) => {
  const io = ioImports((_fd, b) => {
    for (const l of new TextDecoder().decode(b).replace(/\n$/, "").split("\n")) logs.push(l);
  });
  return { imports: { ...printImports((l) => logs.push(l)), ...io.imports }, finish: io.finish };
};

/** Build the fixture `entry` to a module. */
const buildModule = (entry: string): Promise<WebAssembly.Module> =>
  withDir("vl-node-extern-", (dir) => moduleOf(buildFile(entry, join(dir, "out.wasm"))));

/** Build every unit into `dir`, answering the `.wasm` paths in unit order. */
const buildUnits = (dir: string, units: Unit[]): string[] =>
  units.map((u) => {
    writeFileSync(join(dir, `${u.name}.vl`), u.src);
    return buildFile(join(dir, `${u.name}.vl`), join(dir, `${u.name}.wasm`));
  });

/** Instantiate each unit against the exports of the ones before it; the logs, in order. */
const link = (wasms: string[]): string => {
  const logs: string[] = [];
  const h = host(logs);
  const ext: WebAssembly.ModuleImports = {};
  for (const w of wasms) {
    const inst = new WebAssembly.Instance(moduleOf(w), { imports: h.imports, extern: ext });
    h.finish(inst);
    Object.assign(ext, inst.exports);
  }
  return logs.join(",");
};

/** The text of the error `f` throws, or "" when it returns. */
const thrown = (f: () => unknown): string => {
  try {
    f();
    return "";
  } catch (e) {
    return String(e);
  }
};

// ── function externs ────────────────────────────────────────────────────────────────────────

test("extern: a `: void` extern is called in every statement position, in order", { skip: SKIP }, async () => {
  const mod = await buildModule(join(CASES, "void-result.vl"));
  const calls: number[] = [];
  // The top level runs as the start function, so instantiating IS running it.
  const h = host([]);
  h.finish(new WebAssembly.Instance(mod, { imports: h.imports, extern: { sink: (a: number) => void calls.push(a) } }));
  assertEq(calls, [1, 2, 3, 4, 5, 6, 7, 8, 90, 11, -1], "sink calls");
});

test("extern: a `: void` extern links to another unit's `: void` export", { skip: SKIP }, () =>
  withDir("vl-node-extern-", (dir) => {
    // Unit A holds TWO functions, so each functype in the link is its own
    // rectype, the same type the import declares, which is what lets the engine match them.
    const units = buildUnits(dir, [
      {
        name: "a",
        src: "export function f(a: i32): void {\n  print(a * 2)\n}\n" +
          "export function other(a: i32): i32 { return a + 1 }\n",
      },
      { name: "b", src: "extern function f(a: i32): void\nf(21)\nf(5)\n" },
    ]);
    // A result list that disagreed with the export's would be a LinkError here.
    assertEq(link(units), "42,10", "logs");
  }));

test("extern: a `: never` extern is a result-less import, and a call that returns traps", { skip: SKIP }, () =>
  withDir("vl-node-extern-", (dir) => {
    const [a] = buildUnits(dir, [
      { name: "a", src: "export function exit(code: i32): void {\n  print(code * 10)\n}\n" },
    ]);
    const logs: string[] = [];
    const h = host(logs);
    const imports = h.imports;
    const exit = new WebAssembly.Instance(moduleOf(a), { imports }).exports.exit;
    const mod = moduleOf(buildFile(join(CASES, "never-result.vl"), join(dir, "never.wasm")));
    // A result list on the import would make linking the `: void` export a LinkError.
    let trapped = "";
    try {
      new WebAssembly.Instance(mod, { imports, extern: { exit } });
    } catch (e) {
      trapped = e instanceof WebAssembly.RuntimeError ? "trap" : `other: ${e}`;
    }
    assertEq([logs.join(","), trapped], ["2,yes!,20", "trap"], "logs, then a trap");
  }));

test("extern: a module-scope loop variable spelled like an extern is the variable, not the import", { skip: SKIP }, async () => {
  const mod = await buildModule(join(CASES, "loop-var-shadows-extern.vl"));
  const logs: string[] = [];
  const h = host(logs);
  h.finish(new WebAssembly.Instance(mod, { imports: h.imports, extern: { g: () => 999 } }));
  assertEq(logs.join(","), "11,21,12,22,999", "logs");
});

// ── global externs ──────────────────────────────────────────────────────────────────────────

const EXPORT_UNIT = join(CASES, "global-export.vl");
const IMPORT_UNIT = join(CASES, "global-import-from-unit.vl");

test("extern global: an entry module's `export let` is a live global and `export const` is immutable", { skip: SKIP }, () =>
  withDir("vl-node-extern-", (dir) => {
    const logs: string[] = [];
    const h = host(logs);
    const inst = new WebAssembly.Instance(moduleOf(buildFile(EXPORT_UNIT, join(dir, "a.wasm"))), { imports: h.imports });
    h.finish(inst);
    const rax = inst.exports.rax as WebAssembly.Global;
    const width = inst.exports.width as WebAssembly.Global;
    assertEq(rax.value, 1n, "rax after start");
    (inst.exports.incr as () => void)();
    assertEq(rax.value, 2n, "rax after incr");
    assertEq(width.value, 8, "width");
    assertEq(thrown(() => (width.value = 9)) !== "", true, "`export const` is immutable");
  }));

test("extern global: a host WebAssembly.Global is the cell — reads see host writes", { skip: SKIP }, () =>
  withDir("vl-node-extern-", (dir) => {
    const w = buildFile(join(CASES, "global-register-file.vl"), join(dir, "rf.wasm"));
    const rax = new WebAssembly.Global({ value: "i64", mutable: true }, 40n);
    const zf = new WebAssembly.Global({ value: "i32", mutable: true }, 0);
    const width = new WebAssembly.Global({ value: "i32", mutable: false }, 8);
    const scale = new WebAssembly.Global({ value: "f64", mutable: true }, 0.5);
    const ratio = new WebAssembly.Global({ value: "f32", mutable: true }, 0.25);
    const logs: string[] = [];
    const h = host(logs);
    const inst = new WebAssembly.Instance(moduleOf(w), {
      imports: h.imports,
      extern: {
        rax,
        zf,
        width,
        scale,
        ratio,
        // A host write between two of the program's reads.
        tick: () => {
          rax.value = rax.value + 100n;
        },
      },
    });
    h.finish(inst);
    assertEq(logs.join(","), "40,41,141,150,true,16,2,0.75", "logs");
    assertEq(rax.value, 150n, "rax read back");
    assertEq(zf.value, 1, "zf read back");
    assertEq(scale.value, 2, "scale read back");
    rax.value = 7n;
    assertEq((inst.exports.peek as () => bigint)(), 7n, "peek after a host write");
    assertEq((inst.exports.seen as WebAssembly.Global).value, 4, "an exported global of its own");
  }));

test("extern global: two separately built units share one global, and mutability is part of the link", { skip: SKIP }, () =>
  withDir("vl-node-extern-", (dir) => {
    const a = buildFile(EXPORT_UNIT, join(dir, "a.wasm"));
    const b = buildFile(IMPORT_UNIT, join(dir, "b.wasm"));
    // `global-export.vl`'s start prints 0,1; the importer then prints 1, 2 and 2 + width + 1.
    assertEq(link([a, b]), "0,1,1,2,11", "linked logs");
    // `extern let width` cannot take an `export const`.
    const [c] = buildUnits(dir, [{ name: "c", src: "extern let width: i32\nprint(width)\n" }]);
    const err = thrown(() => link([a, c]));
    if (!/LinkError/.test(err) || !/width/.test(err)) {
      throw new Error(`want a LinkError naming width, got ${err || "a clean link"}`);
    }
    // The converse: an `export const` set by the start function is a MUTABLE export, so an
    // `extern const` of it does not link and an `extern let` does.
    const [s, sc, sl] = buildUnits(dir, [
      { name: "s", src: "function hash(x: i32): i32 { return x * 31 }\nexport const seed = hash(1)\n" },
      { name: "sc", src: "extern const seed: i32\nprint(seed)\n" },
      { name: "sl", src: "extern let seed: i32\nprint(seed)\n" },
    ]);
    const serr = thrown(() => link([s, sc]));
    if (!/LinkError/.test(serr)) {
      throw new Error(`want a LinkError for extern const of a start-set export, got ${serr || "a clean link"}`);
    }
    assertEq(link([s, sl]), "31", "extern let of it");
  }));

// ── separately built units ──────────────────────────────────────────────────────────

test("extern link: a two-function unit's export satisfies another unit's import", { skip: SKIP }, () =>
  withDir("vl-node-extern-", (dir) => assertEq(link(buildUnits(dir, WITNESS)), WITNESS_LOGS, "logs")));

test("extern link: a four-unit chain over every extern scalar and a closure unit", { skip: SKIP }, () =>
  withDir("vl-node-extern-", (dir) => {
    assertEq(link(buildUnits(dir, CHAIN)), CHAIN_LOGS, "logs");
  }));

test("extern link: an extern taken as a value is callable in every position", { skip: SKIP }, () =>
  withDir("vl-node-extern-", (dir) => {
    assertEq(link(buildUnits(dir, VALUES)), VALUES_LOGS, "logs");
  }));
