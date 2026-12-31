// The playground's Run path, DOM-free: compile with the seed's `compileSrc` (the injected
// `WasmChecker.compile`), and when clean run it through the caller's `execute` (a worker with
// a wall-time budget, `sandbox.ts`) capturing its output, and optionally render WAT
// (`watFromBytes`, binaryen loaded lazily).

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
 * What a Run asks for beyond the module. `optimize` builds as `vl build -O --names` does
 * (`-O3` with `release`): the compiler's `-O` chain on a `freshSeed()` instance, with
 * binaryen.js answering its requests (`compiler/optHost.ts`).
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
  /** Captured output lines, including what printed before a trap or stop. Empty if not run. */
  logs: string[];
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
   * A runtime trap's report as `vl run --engine=node` prints it, rendered by the seed
   * (`compiler/trapHost.ts`) against the module's `vl-src` section. Present only when a run
   * trapped and `RunOptions.seed` gave a seed.
   */
  trapReport?: string;
};

// The text of a caught value. binaryen.js throws plain objects that carry a `message`.
const errorText = (err: unknown): string => {
  const message = (err as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" ? message : String(err);
};

/**
 * Compile `source` and, when clean, run it; optionally emit WAT. Never throws: codegen errors
 * are in `diagnostics`, and a trap becomes an error diagnostic.
 */
export const runProgram = async (
  source: string,
  checker: WasmChecker,
  opts: RunOptions,
): Promise<PlaygroundResult> => {
  // Names on for the Run compile only, so traps resolve to source lines while keystroke compiles stay lean.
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
 * {@link runProgram} over a project (`files`: filename → source), compiled from `entry` into
 * one wasm module with `read` serving the file map.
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
        message: `-O failed: ${errorText(err)}`,
        severity: "error",
        source: "vl",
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
      wat = `; failed to emit WAT: ${errorText(err)}`;
    }
  }

  const zero = { line: 0, character: 0 };
  const runError = (message: string): VLDiagnostic => ({
    message,
    severity: "error",
    source: "vl",
    range: { start: zero, end: zero },
  });
  let outcome;
  try {
    outcome = await opts.execute(wasm);
  } catch (err) {
    diagnostics.push(runError(errorText(err)));
    return { diagnostics, logs: [], wat, compiled: true, wasmBytes };
  }
  const ran = {
    diagnostics,
    logs: outcome.logs,
    wat,
    compiled: true,
    wasmBytes,
    truncated: outcome.truncated || undefined,
  };
  if (outcome.stoppedAfterMs !== undefined) return { ...ran, stoppedAfterMs: outcome.stoppedAfterMs };
  if (outcome.trap === undefined) return ran;
  // A trap escapes instantiation; report it as a positionless error beside the run's output.
  diagnostics.push(runError(`Runtime error: ${outcome.trap.message}`));
  // The report `vl run` prints, rendered by the seed: the stack is the worker's engine's (the
  // browser's, or Node's in tests).
  const seed = await opts.seed?.();
  const report = seed && trapReport(
    seed,
    wasm,
    "browser",
    outcome.trap.message,
    outcome.trap.stack,
    outcome.trap.codeOffsetDelta,
  );
  return { ...ran, trapReport: report || undefined };
};
