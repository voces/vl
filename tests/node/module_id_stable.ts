// A module's merged names, and a program's bytes, do not depend on how or where it is built.
//
// The module merge renames a top-level declaration to `name$m<id>`, the id keyed on the module's
// path from its project root. Reusing a per-module result across importers needs the id and the
// bytes to stay put whatever graph, directory or root marker surrounds the module.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { createWasmChecker } from "../../lsp/src/wasmChecker.ts";
import { projectRootFor } from "../../lsp/src/vlRoot.ts";
import { seedExports } from "./support/sharedInstance.ts";
import { command, COMPILER, nativeEnv, VL } from "./support/tree.ts";
import { assertEq, functionNames, SKIP as skip, withDir } from "./support/vl.ts";

const write = (dir: string, files: Record<string, string>): void => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
};

/** `vl build <entry> <flags>` run from `cwd`; the module's bytes. */
const build = (cwd: string, entry: string, flags: string[] = []): Uint8Array => {
  const out = join(cwd, "out.wasm");
  const args = ["build", entry, "-o", out, "--compiler", COMPILER, ...flags];
  const p = command(VL, { args, cwd, env: nativeEnv() });
  if (!p.success) throw new Error(`vl build ${entry} in ${cwd} failed:\n${p.stdout}${p.stderr}`);
  return readFileSync(out);
};

/** The sorted names of the functions a build names from `lib.vl`, in today's core with the file's id (`name$m<id>`). */
const libNames = (bytes: Uint8Array): string[] => {
  const names = functionNames(bytes).flatMap((n) => /^(\w+(?:\$m\d+)?)@[^:]*lib\.vl:/.exec(n)?.[1] ?? []);
  if (!names.some((n) => /^hello(\$m|$)/.test(n))) throw new Error(`no hello: ${names}`);
  return names.sort();
};

/** Every arm answers what the first one does. */
const allAlike = (arms: [string, unknown][]): void => {
  for (const [name, got] of arms.slice(1)) assertEq(got, arms[0][1], `${name}, against ${arms[0][0]}`);
};

const LIB = `export type Pt = { x: i32, y: i32 }
export let count = 3
export function hello(n: i32): i32 { return n + count }
export function mk(): Pt { return { x: hello(1), y: 2 } }
`;
const MAIN = 'import { hello, mk } from "./lib"\nprint(hello(2) + mk().y)';

test("module-id-stable: lib.vl's names do not move when the graph around it does", { skip }, () =>
  withDir("vl-module-id-", (dir) => {
    write(dir, {
      "lib.vl": LIB,
      "other.vl": "export function other(): i32 { return 7 }",
      "via.vl": 'import { hello } from "./lib"\nexport function via(): i32 { return hello(5) }',
      "first.vl": MAIN,
      "second.vl": 'import { other } from "./other"\nimport { hello, mk } from "./lib"\n' +
        "print(hello(other()) + mk().y)",
      "via-another.vl": 'import { other } from "./other"\nimport { via } from "./via"\n' +
        'import { mk } from "./lib"\nprint(via() + other() + mk().y)',
    });
    allAlike(["first.vl", "second.vl", "via-another.vl"].map((f) => [f, libNames(build(dir, f, ["--names"]))]));
  }));

test("module-id-stable: two working directories and the editor name lib.vl alike", { skip }, () =>
  withDir("vl-module-id-root-", async (dir) => {
    write(dir, { "deno.json": "{}\n", "sub/lib.vl": LIB, "sub/main.vl": MAIN });
    const seed = seedExports();
    const checker = createWasmChecker(() => seed, undefined, undefined, projectRootFor);
    checker.setEmitNames(true);
    const { bytes, diagnostics } = await checker.compile(
      MAIN,
      `${dir}/sub/main.vl`,
      (key) => Promise.resolve(readFileSync(key, "utf8")),
    );
    if (!bytes) throw new Error(`the editor's compile failed: ${JSON.stringify(diagnostics)}`);
    allAlike([
      ["the project root", libNames(build(dir, "sub/main.vl", ["--names"]))],
      ["the module's own directory", libNames(build(`${dir}/sub`, "main.vl", ["--names"]))],
      ["the editor", libNames(bytes)],
    ]);
  }));

const noRootAbove = (dir: string): void => {
  for (let d = dir;; d = dirname(d)) {
    for (const m of ["deno.json", "package.json", ".git"]) {
      if (existsSync(join(d, m))) throw new Error(`${d}/${m} marks a project root above ${dir}`);
    }
    if (d === dirname(d)) return;
  }
};
const hex = (b: Uint8Array): string => Buffer.from(b).toString("hex");

// Eight directories, so a compiler whose type order follows the path cannot agree by luck.
test("module-id-stable: a program has the same bytes in any directory without a root marker", { skip }, () =>
  withDir("vl-module-id-noroot-", (dir) => {
    noRootAbove(dir);
    allAlike(Array.from({ length: 8 }, (_, i) => {
      const sub = `${dir}/d${i}`;
      write(sub, {
        "lib.vl": "export type P = { x: i32, y: i32 }\nexport function mk(): P[] { return [{ x: 1, y: 2 }] }\n",
        "main.vl": 'import { mk } from "./lib"\nconst ps = mk()\nprint(ps[0].x + ps[0].y)\n',
      });
      return [sub, hex(i % 2 === 0 ? build(sub, "main.vl") : build(dir, `${sub}/main.vl`))];
    }));
  }));

// Six local modules, a `std:` import and a module reached through `../`.
const app = (): Record<string, string> => {
  const ks = [..."abcdef"];
  const files: Record<string, string> = {
    "lib/pt.vl": "export type Pt = { x: i32, y: f64 }\n" +
      "export function pt(n: i32): Pt { return { x: n, y: n as f64 } }\n",
    "src/main.vl": ks.map((k) => `import { T${k}, mk${k} } from "./${k}"\n`).join("") +
      'import { Pt, pt } from "../lib/pt"\nimport { join } from "std:str"\n' +
      "export function sum(n: i32): i32 {\n  let s = 0\n" +
      ks.map((k) => `  const l${k}: T${k}[] = [mk${k}(n)]\n  s += l${k}[0].${k}x\n`).join("") +
      '  const ps: Pt[] = [pt(n)]\n  return s + ps[0].x + join(["a", "b"], ",").length\n}\n',
  };
  for (const k of ks) {
    files[`src/${k}.vl`] = `export type T${k} = { ${k}x: i32, ${k}y: f64 }\n` +
      `export function mk${k}(n: i32): T${k} { return { ${k}x: n, ${k}y: n as f64 } }\n`;
  }
  return files;
};

test("module-id-stable: a program has the same bytes under any ancestor root marker", { skip }, () =>
  withDir("vl-module-id-marker-", (dir) => {
    noRootAbove(dir);
    const arm = (what: string, at: string, marker = ""): [string, string] => {
      write(`${dir}/${at}`, app());
      if (marker.endsWith(".git")) mkdirSync(`${dir}/${marker}`);
      else if (marker) writeFileSync(`${dir}/${marker}`, "{}");
      return [what, hex(build(`${dir}/${at}/src`, "main.vl"))];
    };
    allAlike([
      arm("no root marker", "r/app"),
      arm("`.git` two levels up", "r/app", "r/.git"),
      arm("`.git` one level up", "r/app", "r/app/.git"),
      arm("`package.json` four levels up", "m/x/y/app", "m/package.json"),
      arm("`package.json` three levels up", "m/x/app"),
    ]);
  }));
