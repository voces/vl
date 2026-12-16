// The Node-side seed loader for the wasm-backed checker. This is the only piece
// of the LSP-on-wasm path that touches the filesystem or spawns a process: it
// resolves the compiler seed, instantiates it, and hands the live driver exports
// to the environment-agnostic core (`createWasmChecker` in wasmChecker.ts). The
// browser playground has its own loader (fetched bytes) and never imports this
// module — keeping `node:fs` out of the browser bundle.
//
// THE LADDER, AND WHY IT IS A LADDER. This used to resolve exactly one path,
// `<workspace>/build/vl-compiler.wasm`, and that path is a GITIGNORED ARTIFACT OF
// THE COMPILER REPO. So the extension worked inside the vl checkout and silently
// did nothing in every other project — no diagnostics, no go-to-definition, no
// hover, no inlay hints, and no way to tell that apart from a clean file. The
// only symptom was one line in the server log.
//
// The CLI had already solved this. `scripts/vl-host/src/main.rs` resolves
// `--compiler → $VL_COMPILER_WASM → ./build/vl-compiler.wasm → embedded`, the last
// rung being a seed baked into a release binary so a distributed `vl` runs
// anywhere. This mirrors that ladder and adds the rung an editor needs: a copy shipped inside
// the extension.
//
// Order is deliberate — most specific first, most portable last:
//
//   1. `vl.compilerWasm`          explicit; a stated path is honoured or fails
//   2. `$VL_COMPILER_WASM`           same variable the CLI reads
//   3. <workspace>/build/…           the compiler repo's own dev loop
//   4. the extension's bundled copy  built from the SAME tree as this server
//
// An installed CLI is no rung: a released `vl` embeds the native compiler form, which V8
// cannot run, and `vl seed` refuses to emit it (docs/architecture/README.md §6). The bundled
// copy is the one paired with this server, the pairing its features assume.

import { Buffer } from "node:buffer";
import { readFileSync, statSync } from "node:fs";
import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { withStd } from "./moduleGraph.ts";
import { projectRootFor, vlRootFor } from "./vlRoot.ts";
import { createWasmChecker, type Exports, type WasmChecker } from "./wasmChecker.ts";

export * from "./wasmChecker.ts";

/**
 * One rung. `path` reads a file (and re-reads it when its mtime moves, so a dev
 * `refresh-compiler.sh` mid-session is picked up without an editor reload).
 * `explicit` marks a rung the
 * user asked for by name: those fail loudly rather than falling through, the
 * same rule `resolve_compiler` applies to `--compiler`/`$VL_COMPILER_WASM`.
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
    // An EXPLICIT request that is absent is an error worth saying out loud —
    // silently using a different seed than the one asked for is how a stale
    // artifact gets mistaken for a compiler bug.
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

// The last seed compiled in this isolate, keyed by its BYTES. Compiling the seed is
// the expensive half of a load (V8 compiles each function lazily, per Module); an
// Instance is cheap. So a second load of identical bytes gets a FRESH Instance —
// compiler state is never shared — over the Module already compiled.
let compiled: { bytes: Uint8Array; module: WebAssembly.Module } | undefined;
export const seedModule = (bytes: Uint8Array): WebAssembly.Module => {
  if (compiled !== undefined && Buffer.compare(compiled.bytes, bytes) === 0) return compiled.module;
  const module = new WebAssembly.Module(bytes as BufferSource);
  compiled = { bytes, module };
  return module;
};

/**
 * Load (or reuse) the checker, trying `sources` in order. Returns undefined —
 * after a log line naming every rung that was tried — when no rung yields a seed
 * the host can instantiate (e.g. no WasmGC). `onOrigin` reports which rung won,
 * so the caller can surface the degraded state instead of returning empty
 * results forever.
 *
 * A rung is re-read when its mtime changes.
 * `checkSkip` arms the module-check skip on every instance (`createWasmChecker`);
 * `testUnsupported` is a test harness's opt-in only (`createWasmChecker`).
 */
export const loadWasmChecker = (
  /**
   * One path, or a ladder tried in order. The single-path form is the whole API a
   * test or a one-off tool wants, and keeping it means the ladder is additive
   * rather than a break — every existing caller passes a string.
   */
  sources: string | SeedSource[],
  log: (msg: string) => void,
  getStdDir?: () => string | undefined,
  onOrigin?: (origin: SeedOrigin | undefined) => void,
  checkSkip = false,
  testUnsupported = false,
): WasmChecker | undefined => {
  const ladder: SeedSource[] = typeof sources === "string"
    ? [{ kind: "path", label: "seed", path: sources, explicit: true }]
    : sources;

  let exports: Exports | undefined;
  let loadedFrom: SeedSource | undefined;
  let loadedMtime = -1;

  const instantiate = (): Exports | undefined => {
    // Fast path: the winning rung's file has not changed.
    if (exports !== undefined && loadedFrom !== undefined) {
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
        exports = new WebAssembly.Instance(module, {}).exports as unknown as Exports;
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
    // NAME EVERY RUNG. The old loader logged one path and left the reader to guess
    // whether the others had even been considered.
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
    checkSkip,
    testUnsupported,
  );
};
