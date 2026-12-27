// The `node --test` files' shared harness: where the tree's `vl` binary and seed are, whether
// the suite skips, and building a program with the tree's own std. A file under this directory
// is not a test (`npm run test:node` globs `tests/node/*.ts`).
//
// A missing binary or seed skips with a build note, except under SELFHOST_NATIVE_ALIGN=1, where
// it fails: a gated run does not skip.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const VL = process.env.VL_HARNESS_BIN ||
  join(ROOT, "scripts/vl-host/target/release", process.platform === "win32" ? "vl.exe" : "vl");
/** The compiler under test. With `VL_CORE=new` it has to be the tooling compiler (`compiler/entry_tooling.vl`). */
export const COMPILER = process.env.VL_HARNESS_COMPILER || join(ROOT, "build/vl-compiler.wasm");
export const STD = join(ROOT, "std");

const noSeed = existsSync(COMPILER) ? "" : "missing seed wasm";
if (noSeed && process.env.SELFHOST_NATIVE_ALIGN === "1") {
  throw new Error(`SELFHOST_NATIVE_ALIGN=1 but ${noSeed}; a gated run does not skip`);
}

/** `false` when the seed is built, else the reason a suite that loads only the seed skips. */
export const SEED_SKIP: string | false = noSeed
  ? `${noSeed}. Build: scripts/refresh-compiler.sh`
  : false;

const missing = !existsSync(VL)
  ? "missing vl binary"
  : !existsSync(COMPILER)
  ? "missing seed wasm"
  : "";
if (missing && process.env.SELFHOST_NATIVE_ALIGN === "1") {
  throw new Error(`SELFHOST_NATIVE_ALIGN=1 but ${missing}; a gated run does not skip`);
}

/** `false` when the suite can run, else the reason it skips (the `skip` option of `test`). */
export const SKIP: string | false = missing
  ? `${missing}. Build: (cd scripts/vl-host && cargo build --release); scripts/refresh-compiler.sh`
  : false;

/** A binaryen CLI tool from `node_modules/.bin`, or `undefined` when `npm ci` has not run. */
export const binaryen = (tool: string): string | undefined => {
  const p = join(ROOT, "node_modules/.bin", tool);
  return existsSync(p) ? p : undefined;
};

export type Ran = { code: number; out: string; err: string };

/** Run `cmd args` with the tree's std; the exit code and both streams. */
export const exec = (
  cmd: string,
  args: string[],
  o: { env?: Record<string, string>; input?: string | Uint8Array } = {},
): Ran => {
  const r = spawnSync(cmd, args, {
    env: { ...process.env, RUST_BACKTRACE: "0", NO_COLOR: "1", VL_STD: STD, VL_COMPILER_WASM: COMPILER, ...o.env },
    input: o.input,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  return { code: r.status ?? -1, out: r.stdout ?? "", err: r.stderr ?? "" };
};

/** Run `cmd args`, throwing its stderr on a non-zero exit; its stdout. */
export const mustExec = (cmd: string, args: string[]): string => {
  const r = exec(cmd, args);
  if (r.code !== 0) throw new Error(`\`${cmd} ${args.join(" ")}\` exited ${r.code}\n${r.err}`);
  return r.out;
};

/** `vl build <src> -o <out> [flags]` on the tree's seed; `out`. */
export const buildFile = (src: string, out: string, flags: string[] = []): string => {
  mustExec(VL, ["build", src, "-o", out, "--compiler", COMPILER, ...flags]);
  return out;
};

/** Call `f` with a fresh temporary directory, removed afterwards. */
export const withDir = async <T>(prefix: string, f: (dir: string) => T | Promise<T>): Promise<T> => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return await f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** Compile VL source to wasm bytes through the native tool, with the tree's own std. */
export const build = (src: string, flags: string[] = []): Uint8Array => {
  const tmp = mkdtempSync(join(tmpdir(), "vl-node-build-"));
  try {
    const f = join(tmp, "t.vl");
    writeFileSync(f, src);
    return new Uint8Array(readFileSync(buildFile(f, join(tmp, "t.wasm"), flags)));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
};

/** Throw with want/got when the two values' JSON (bigints spelled `<n>n`) differ. */
export const assertEq = (got: unknown, want: unknown, what: string): void => {
  const show = (v: unknown) => JSON.stringify(v, (_k, x) => typeof x === "bigint" ? `${x}n` : x);
  const g = show(got), w = show(want);
  if (g !== w) throw new Error(`${what}\n  want ${w}\n  got  ${g}`);
};

/** The function names in a module's `name` section, in index order. */
export const functionNames = (bytes: Uint8Array): string[] => {
  const module = new WebAssembly.Module(bytes as BufferSource);
  const [section] = WebAssembly.Module.customSections(module, "name");
  if (!section) return [];
  const b = new Uint8Array(section);
  let p = 0;
  const leb = (): number => {
    for (let v = 0, scale = 1;; scale *= 128) {
      const x = b[p++];
      v += (x & 127) * scale;
      if (x < 128) return v;
    }
  };
  while (b[p++] !== 1) {
    if (p > b.length) return [];
    const size = leb();
    p += size;
  }
  leb();
  return Array.from({ length: leb() }, () => {
    leb();
    const n = leb();
    return new TextDecoder().decode(b.subarray(p, p += n));
  });
};
