// The Node seed loader: resolves the compiler seed, instantiates it, and hands the exports to
// `createWasmChecker`. The playground has its own loader, keeping `node:fs` out of the browser.
//
// The seed ladder, most specific first, follows the CLI's `--compiler → $VL_COMPILER_WASM →
// ./build/vl-compiler.wasm → embedded` (`scripts/vl-host/src/main.rs`):
//
//   1. `vl.compilerWasm`             explicit; honoured or fails
//   2. `$VL_COMPILER_WASM`           the variable the CLI reads
//   3. <workspace>/build/…           the compiler repo's dev loop
//   4. the extension's bundled copy  built from the same tree as this server
//
// An installed CLI is no rung: a released `vl` embeds the native compiler form, which V8
// cannot run (docs/architecture/README.md §6).

import { Buffer } from "node:buffer";
import { readFileSync, statSync } from "node:fs";
import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { STD_SOURCES } from "../../std/embedded.ts";
import { withStd } from "./moduleGraph.ts";
import { projectRootFor, vlRootFor } from "./vlRoot.ts";
import { createWasmChecker, type Exports, type WasmChecker } from "./wasmChecker.ts";

export * from "./wasmChecker.ts";

/**
 * One rung. A `path` rung is re-read when its mtime moves, so `refresh-compiler.sh` needs no
 * editor reload. An `explicit` rung fails loudly rather than falling through, as
 * `resolve_compiler` does for `--compiler`.
 */
export type SeedSource =
  { kind: "path"; label: string; path: string; explicit?: boolean };

/** Where the loaded seed came from, for the log line and the degraded-state UI. */
export type SeedOrigin = { label: string; detail: string; bytes: number };

const readSource = (
  src: SeedSource,
  log: (msg: string) => void,
): { bytes: Uint8Array; detail: string; mtime: number } | undefined => {
  let mtime: number;
  try {
    mtime = statSync(src.path).mtimeMs;
  } catch {
    // A missing explicit seed is reported, so a different seed is never used silently.
    if (src.explicit) log(`[wasm-checker] ${src.label}: not found at ${src.path}`);
    return undefined;
  }
  try {
    return { bytes: new Uint8Array(readFileSync(src.path)), detail: src.path, mtime };
  } catch (err) {
    log(`[wasm-checker] ${src.label}: unreadable at ${src.path}: ${err}`);
    return undefined;
  }
};

// The last compiled seed, keyed by its bytes. Compiling is the expensive half; identical bytes
// get a fresh Instance over the compiled Module, so compiler state is never shared.
let compiled: { bytes: Uint8Array; module: WebAssembly.Module } | undefined;
export const seedModule = (bytes: Uint8Array): WebAssembly.Module => {
  if (compiled !== undefined && Buffer.compare(compiled.bytes, bytes) === 0) return compiled.module;
  const module = new WebAssembly.Module(bytes as BufferSource);
  compiled = { bytes, module };
  return module;
};

/**
 * Load the checker from the first rung of `sources` yielding a usable seed, or log every rung
 * tried and return undefined. `onOrigin` reports the winning rung. Rungs are re-read when
 * their mtime changes. `testUnsupported` passes to `createWasmChecker`.
 */
export const loadWasmChecker = (
  /** One path, or a ladder tried in order. */
  sources: string | SeedSource[],
  log: (msg: string) => void,
  getStdDir?: () => string | undefined,
  onOrigin?: (origin: SeedOrigin | undefined) => void,
  testUnsupported = false,
): WasmChecker | undefined => {
  const ladder: SeedSource[] = typeof sources === "string"
    ? [{ kind: "path", label: "seed", path: sources, explicit: true }]
    : sources;

  let exports: Exports | undefined;
  let loadedFrom: SeedSource | undefined;
  let loadedMtime = -1;

  // `VL_CORE=new` or `old` names the core that answers, as in every `vl` command, and the seed chooses without
  // it. Only the tooling compiler (`compiler/entry_tooling.vl`) holds the new one, so another seed is refused.
  const named = process.env.VL_CORE || undefined;
  let coreIsNew = false;
  const instanceOf = (module: WebAssembly.Module): Exports => {
    const made = new WebAssembly.Instance(module, {}).exports as unknown as Exports;
    if (named !== undefined && named !== "new" && named !== "old") {
      throw new Error(`unknown $VL_CORE \`${named}\` (new | old)`);
    }
    if (named === "new" && made.setCoreNew === undefined) {
      throw new Error("VL_CORE=new needs a seed built from compiler/entry_tooling.vl");
    }
    if (named !== undefined) made.setCoreNew?.(named === "new" ? 1 : 0);
    coreIsNew = made.coreIsNew === undefined ? named === "new" : made.coreIsNew() === 1;
    return made;
  };
  let core: WebAssembly.Module | undefined;
  let besideOf: Exports | undefined;
  const beside = (): Exports | undefined => {
    if (besideOf === undefined && core !== undefined) besideOf = instanceOf(core);
    return besideOf;
  };

  const instantiate = (broken?: Exports): Exports | undefined => {
    // Fast path: the winning rung's file has not changed.
    if (exports !== undefined && exports !== broken && loadedFrom !== undefined) {
      try {
        if (statSync(loadedFrom.path).mtimeMs === loadedMtime) return exports;
      } catch {
        // fall through and re-resolve: the file went away
      }
    }

    const tried: string[] = [];
    for (const src of ladder) {
      const got = readSource(src, log);
      if (got === undefined) {
        tried.push(`${src.label}(${src.path})`);
        continue;
      }
      try {
        const module = seedModule(got.bytes);
        exports = instanceOf(module);
        core = module;
        besideOf = undefined;
        loadedFrom = src;
        loadedMtime = got.mtime;
        log(
          `[wasm-checker] loaded from ${src.label}: ${got.detail} (${got.bytes.byteLength} bytes)`,
        );
        onOrigin?.({ label: src.label, detail: got.detail, bytes: got.bytes.byteLength });
        return exports;
      } catch (err) {
        log(`[wasm-checker] ${src.label}: cannot instantiate ${got.detail}: ${err}`);
        tried.push(src.label);
      }
    }
    // Name every rung tried.
    log(
      `[wasm-checker] no compiler seed — tried: ${tried.join(", ")}. ` +
        `Set \`vl.compilerWasm\` to a seed (the published \`vl-compiler.wasm\`).`,
    );
    exports = undefined;
    loadedFrom = undefined;
    onOrigin?.(undefined);
    return undefined;
  };

  if (instantiate() === undefined) return undefined;

  return createWasmChecker(
    instantiate,
    (read: ModuleReader) => withStd(read, getStdDir),
    vlRootFor,
    projectRootFor,
    testUnsupported,
    coreIsNew ? beside : undefined,
    () => Object.keys(STD_SOURCES),
  );
};
