// The shim's `__fs_rmtree__` (`scripts/vl-host/src/engine_shim.mjs`) refuses a filesystem root, the
// home directory and a strict ancestor of the cwd on its own, whatever std checked. Only the
// `rmtreeRoot` check runs, taken from the shim's text with a scratch home and cwd: nothing here
// removes a directory that is not empty, so a regressed check reds without deleting anything. The
// text is evaluated, so it is JS-host glue and stays outside `tests/vl/engine.test.vl`.
//
// Run: node --test tests/node/
import { test } from "node:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("engine shim: rmtreeRoot refuses a root, home and a cwd ancestor", () => {
  const shim = fs.readFileSync(`${ROOT}/scripts/vl-host/src/engine_shim.mjs`, "utf8");
  const at = shim.indexOf("function rmtreeRoot(");
  if (at < 0) throw new Error("engine_shim.mjs: no `function rmtreeRoot(`");
  const src = shim.slice(at, at + shim.slice(at).indexOf("\n}\n") + 2);
  const WASI = { EINVAL: 28, ENOTDIR: 54 };
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "vl-rmtree-root-"));
  const fakeOs = { homedir: () => `${d}/home` };
  const proc = { cwd: () => `${d}/sub/deep` };
  const make = new Function("fs", "path", "WASI", "os", "process", `${src}\nreturn rmtreeRoot;`);
  const rmtreeRoot = make(fs, path, WASI, fakeOs, proc) as (p: string) => string | number;
  try {
    for (const sub of ["home", "sub", "sub/deep", "sub/de"]) fs.mkdirSync(`${d}/${sub}`);
    fs.writeFileSync(`${d}/f`, "f");
    fs.symlinkSync("/", `${d}/toroot`);
    fs.symlinkSync(`${d}/home`, `${d}/tohome`);
    const up = Array(process.cwd().split("/").length + 1).fill("..").join("/");
    const rows: [string, string | number][] = [
      ["/", WASI.EINVAL],
      ["//", WASI.EINVAL],
      ["/.", WASI.EINVAL],
      ["/./", WASI.EINVAL],
      ["/..", WASI.EINVAL],
      ["/../..", WASI.EINVAL],
      [`${d}/../../../../../../../../..`, WASI.EINVAL],
      [up, WASI.EINVAL],
      [`${d}/toroot/.`, WASI.EINVAL],
      [`${d}/toroot/./`, WASI.EINVAL],
      [`${d}/home`, WASI.EINVAL],
      [`${d}/home/`, WASI.EINVAL],
      [`${d}/sub/../home`, WASI.EINVAL],
      [`${d}/tohome/.`, WASI.EINVAL],
      [`${d}/sub`, WASI.EINVAL],
      [`${d}/sub/deep/..`, WASI.EINVAL],
      [d, WASI.EINVAL],
      [`${d}/toroot`, WASI.ENOTDIR],
      [`${d}/toroot/`, WASI.ENOTDIR],
      [`${d}/tohome`, WASI.ENOTDIR],
      [`${d}/f`, WASI.ENOTDIR],
      [`${d}/sub/deep`, `${d}/sub/deep`],
      [`${d}/sub/deep//`, `${d}/sub/deep`],
      [`${d}/sub/de`, `${d}/sub/de`],
    ];
    const bad = rows.map(([p, want]) => [p, want, rmtreeRoot(p)]).filter(([, want, got]) => want !== got);
    if (bad.length > 0) throw new Error(`rmtreeRoot rows (path, want, got): ${JSON.stringify(bad)}`);
  } finally {
    // One entry at a time: never a recursive remove beside a link to `/`.
    for (const e of ["toroot", "tohome", "f", "home", "sub/deep", "sub/de", "sub"]) {
      try { fs.rmSync(`${d}/${e}`); } catch { /* absent */ }
    }
    try { fs.rmdirSync(d); } catch { /* absent */ }
  }
});
