// The tree under test for the `node --test` seed hosts: the checkout's paths, the binaryen tools,
// and the environment a native `vl` spawn takes. The twin of `tests/support/tree.ts`; `ROOT` has
// no trailing slash, so a path is spelled `${ROOT}/x` as there.
//
// `VL_STD` is pinned because `vl` resolves `std:` from the binary's checkout, and a worktree's
// binary is the main checkout's.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import process from "node:process";
import { COMPILER, ROOT as ROOT_SLASH, STD, VL } from "./vl.ts";

export { COMPILER, STD, VL };
export const ROOT = ROOT_SLASH.replace(/[\\/]$/, "");

/** Whether `p` exists: a seed host's gate on the binary and the seed. */
export const exists = (p: string): boolean => existsSync(p);

const win = process.platform === "win32";

/** A binaryen CLI tool: from `$VL_BINARYEN` (the native release binaries) when set, else from
 * `node_modules/.bin`. On Windows `wasm-dis` comes from npm (the native one prints `\r\n`). */
export const binaryen = (tool: string): string => {
  const native = process.env.VL_BINARYEN;
  if (native && !(win && tool === "wasm-dis")) return `${native}/${tool}${win ? ".exe" : ""}`;
  return `${ROOT}/node_modules/.bin/${tool}${win ? ".cmd" : ""}`;
};

export const WASM_DIS = binaryen("wasm-dis");

const env = (k: string) => process.env[k] || undefined;
const cacheRoot = (): string => {
  const xdg = env("XDG_CACHE_HOME"), home = env("HOME"), local = env("LOCALAPPDATA");
  if (env("VL_CACHE_DIR")) return env("VL_CACHE_DIR")!;
  if (xdg) return `${xdg}/vl`;
  if (home) return `${home}/.cache/vl`;
  return `${local ?? process.cwd()}/vl`;
};
/** The seed cache every native spawn shares, pinned so a private `$VL_CACHE_DIR` does not
 * recompile the seed. */
export const SEED_CACHE = env("VL_SEED_CACHE_DIR") ?? `${cacheRoot()}/seed`;

/** The environment a native `vl` spawn takes, merged over the inherited one by the caller:
 * a one-line panic, `std:` and the seed pinned to this tree, the ISA pin and the seed cache.
 * `extra` is spread last. */
export const nativeEnv = (extra: Record<string, string> = {}): Record<string, string> => ({
  RUST_BACKTRACE: "0",
  // Tests grade cold compiles (incremental-compilation-design.md §4.2, gate 4).
  VL_NO_COMPILE_CACHE: "1",
  VL_STD: STD,
  VL_COMPILER_WASM: COMPILER,
  ...(env("VL_ISA") ? { VL_ISA: env("VL_ISA")! } : {}),
  VL_SEED_CACHE_DIR: SEED_CACHE,
  ...extra,
});

export type Output = { success: boolean; code: number; stdout: Uint8Array; stderr: Uint8Array };

/** Run `cmd` to completion, its environment `env` merged over this process's; the exit code and
 * both streams as bytes. */
export const command = (
  cmd: string,
  o: { args: string[]; cwd?: string; env?: Record<string, string> },
): Output => {
  const r = spawnSync(cmd, o.args, {
    cwd: o.cwd,
    env: { ...process.env, ...o.env },
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  const code = r.status ?? -1;
  return { success: code === 0, code, stdout: r.stdout, stderr: r.stderr };
};

/** `{ VL_ISA }` when the run pins the seed engine's ISA, else `{}`. */
export const isaEnv = (): Record<string, string> =>
  env("VL_ISA") ? { VL_ISA: env("VL_ISA")! } : {};

/** What a spawn of `vl` needs to share the seed's compiled forms: the ISA pin and the seed cache. */
export const seedEnv = (): Record<string, string> => ({ ...isaEnv(), VL_SEED_CACHE_DIR: SEED_CACHE });

/** The fastest `wasm-dis`: the native one when `$VL_BINARYEN` names it, else npm's. */
export const hostWasmDis = (): string => {
  const native = env("VL_BINARYEN");
  if (!native) return binaryen("wasm-dis");
  return `${native}/wasm-dis${win ? ".exe" : ""}`;
};

/** `command`, run concurrently with other work: the process's exit code and both streams. With
 * `clearEnv`, `env` is the whole environment instead of merged over this process's. */
export const commandAsync = (
  cmd: string,
  o: { args: string[]; cwd?: string | URL; env?: Record<string, string>; clearEnv?: boolean },
): Promise<Output> =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, o.args, { cwd: o.cwd, env: o.clearEnv ? o.env : { ...process.env, ...o.env } });
    const out: Buffer[] = [], err: Buffer[] = [];
    p.stdout.on("data", (b: Buffer) => out.push(b));
    p.stderr.on("data", (b: Buffer) => err.push(b));
    p.on("error", reject);
    p.on("close", (code) => {
      const c = code ?? -1;
      resolve({ success: c === 0, code: c, stdout: Buffer.concat(out), stderr: Buffer.concat(err) });
    });
  });
