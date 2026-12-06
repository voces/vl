// The playground's Run path (DOM-free): compile -> collect diagnostics -> (when
// clean) instantiate + capture `log` output -> (optionally) emit WAT.
//
// CODEGEN runs on the self-hosted compiler seed (the SAME `build/vl-compiler.wasm`
// the editor features and `vl build` run): the injected `WasmChecker.compile`
// turns source into wasm bytes via the driver's `compileSrc`. Execution is the
// caller's `execute`: the page's runs each module in a worker under a wall-time
// budget (`sandbox.ts`), never on the page's thread. WAT is `watFromBytes`
// (`wat.ts` — binaryen disassembling those bytes, lazily code-split).
//
// This module imports NOTHING from the TS compiler (only the `VLDiagnostic` type
// leaf) — the whole playground now runs on the self-hosted seed.

import type { VLDiagnostic } from "../../compiler/diagnostics.ts";
import type { WasmChecker } from "../../lsp/src/wasmChecker.ts";
import { trapReport } from "../../compiler/trapHost.ts";
import { optimizeModule, type SeedExports } from "../../compiler/optHost.ts";
import type { Execute } from "./sandbox.ts";
import { loadBinaryen, watFromBytes } from "./wat.ts";

export type { VLDiagnostic };

// The playground is single-file by default; multi-file Run threads a reader over
// the project's in-memory file map. The entry module's key is its filename.
const NO_SIBLINGS = () => undefined;

/**
 * What a Run asks for beyond the module itself. `optimize` builds it as `vl build -O --names`
 * (`-O3` with `release`) does: the compiler's own `-O` chain on `freshSeed()`, a seed
 * instance the step owns, with binaryen.js answering its requests (`compiler/optHost.ts`).
 */
export type RunOptions = {
  /** Runs the emitted module: `workerExecutor` over the page's worker or node's. */
  execute: Execute;
  wat?: boolean;
  /** A seed instance to render a trap's report with (`trapReport`); without one, none is shown. */
  seed?: () => SeedExports | undefined | Promise<SeedExports | undefined>;
  optimize?: {
    release?: boolean;
    freshSeed: () => SeedExports | Promise<SeedExports>;
  };
};

export type PlaygroundResult = {
  diagnostics: VLDiagnostic[];
  /**
   * Captured `log`/`print` output, one entry per line: what printed before a trap or a stop
   * too. Empty if not run.
   */
  logs: string[];
  /** The run's error output, one entry per line: a trap's reason, such as an `as!` failure's. */
  errs?: string[];
  /** True when the run printed more lines than `MAX_LINES` (`sandbox.ts`) and the rest were cut. */
  truncated?: boolean;
  /** The budget in ms a run overran, when it was stopped rather than ending. */
  stoppedAfterMs?: number;
  /** WAT text, only when `wat: true` was requested and codegen succeeded. */
  wat?: string;
  /** True when codegen produced a module (no error diagnostics). */
  compiled: boolean;
  /** Size in bytes of the emitted wasm module, when one was produced. */
  wasmBytes?: number;
  /**
   * A runtime trap's report, as `vl run --engine=node` prints it: rendered by the seed
   * (`compiler/trapHost.ts`) from the engine's message and the trap's frames, which it joins
   * against the module's `vl-src` section (the Run path enables it via `setEmitNames`). Only
   * present when a run trapped and `RunOptions.seed` gave a seed.
   */
  trapReport?: string;
};

/**
 * Compile `source`, and — when it compiles cleanly — run it, capturing `log`
 * output. Optionally also emit the WAT text. Never throws: a thrown codegen
 * value is already folded into `diagnostics` by `compile`, and a runtime trap is
 * surfaced as a synthetic error diagnostic so the UI always has something to
 * show.
 */
export const runProgram = async (
  source: string,
  checker: WasmChecker,
  opts: RunOptions,
): Promise<PlaygroundResult> => {
  // Names ON only around the RUN-path compile, so a trap resolves to its source
  // line; restored immediately so an editor-keystroke `check`/`compile` on the
  // same seed stays lean and byte-standard.
  checker.setEmitNames(true);
  checker.setOptimized(opts.optimize !== undefined);
  let compiled;
  try {
    compiled = await checker.compile(source, "main.vl", NO_SIBLINGS);
  } finally {
    checker.setEmitNames(false);
    checker.setOptimized(false);
  }
  return finishRun(compiled.diagnostics, compiled.bytes, opts);
};

/**
 * Multi-file (whole-program) variant of {@link runProgram}. `files` is the
 * project: filename → source. `entry` is the entry module (the first file,
 * `main.vl`), from which the import graph is resolved. `checker.compile` threads
 * the `read` over the file map (the seed's module pipeline resolves the graph to
 * ONE wasm module), matching VL's model: `N files → 1 module`. A single-file
 * project is just this with a one-entry graph — but `runProgram` stays the path
 * for the no-import case so existing callers/tests are untouched.
 */
export const runProject = async (
  files: Record<string, string>,
  entry: string,
  checker: WasmChecker,
  opts: RunOptions,
): Promise<PlaygroundResult> => {
  // Names ON only around the RUN-path compile (see `runProgram`).
  checker.setEmitNames(true);
  checker.setOptimized(opts.optimize !== undefined);
  let compiled;
  try {
    compiled = await checker.compile(files[entry] ?? "", entry, (key) => files[key]);
  } finally {
    checker.setEmitNames(false);
    checker.setOptimized(false);
  }
  return finishRun(compiled.diagnostics, compiled.bytes, opts);
};

// Shared tail: optionally emit WAT, then run the module through `opts.execute`.
const finishRun = async (
  diagnostics: VLDiagnostic[],
  emitted: Uint8Array | undefined,
  opts: RunOptions,
): Promise<PlaygroundResult> => {
  // No module means error diagnostics (or codegen failed) — nothing to run.
  if (!emitted) {
    return { diagnostics, logs: [], compiled: false };
  }
  let wasm = emitted;
  if (opts.optimize) {
    try {
      wasm = optimizeModule(await opts.optimize.freshSeed(), await loadBinaryen(), emitted, {
        release: opts.optimize.release,
        names: true,
      });
    } catch (err) {
      diagnostics.push({
        message: `-O failed: ${err instanceof Error ? err.message : String(err)}`,
        severity: "error",
        source: "vital",
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      });
      return { diagnostics, logs: [], compiled: false };
    }
  }

  const wasmBytes = wasm.length;

  let wat: string | undefined;
  if (opts.wat) {
    try {
      wat = await watFromBytes(wasm);
    } catch (err) {
      // WAT rendering is a non-essential extra; never let it sink the run.
      wat = `; failed to emit WAT: ${
        err instanceof Error ? err.message : String(err)
      }`;
    }
  }

  const zero = { line: 0, character: 0 };
  const runError = (message: string): VLDiagnostic => ({
    message,
    severity: "error",
    source: "vital",
    range: { start: zero, end: zero },
  });
  let outcome;
  try {
    outcome = await opts.execute(wasm);
  } catch (err) {
    diagnostics.push(runError(err instanceof Error ? err.message : String(err)));
    return { diagnostics, logs: [], wat, compiled: true, wasmBytes };
  }
  const ran = {
    diagnostics,
    logs: outcome.logs,
    errs: outcome.errs,
    wat,
    compiled: true,
    wasmBytes,
    truncated: outcome.truncated || undefined,
  };
  if (outcome.stoppedAfterMs !== undefined) return { ...ran, stoppedAfterMs: outcome.stoppedAfterMs };
  if (outcome.trap === undefined) return ran;
  // A runtime trap (e.g. an out-of-bounds access) escapes WebAssembly
  // instantiation. Surface it as an error diagnostic with no source span so
  // the UI renders a clear message beside what the run printed first.
  diagnostics.push(runError(`Runtime error: ${outcome.trap.message}`));
  // The report `vl run` prints, rendered by the seed: the stack is the worker's engine's (the
  // browser's, or Node's in tests).
  const seed = await opts.seed?.();
  const report = seed && trapReport(seed, wasm, "browser", outcome.trap.message, outcome.trap.stack);
  return { ...ran, trapReport: report || undefined };
};
