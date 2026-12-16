// The outcome of running an emitted module on the native host (`vl run <file>.wasm`, wasmtime),
// classified from the exit status and streams: the half of `nativeRun` that
// `tests/node/support/nativeRun.ts` uses; the VL corpus oracle reads the same reason table.
//
// A trap's reason is the harness vocabulary the corpus's `@trap` texts are written in, mapped from
// wasmtime's trap message by `TRAP_REASONS`. The map is closed: a trap message it does not name
// throws, so a new trap kind is classified on purpose rather than passed through as raw text.

import { readFileSync } from "node:fs";

export type NativeOutcome =
  /** The module ran to completion; `logs` is its stdout, one entry per line. */
  | { kind: "ran"; logs: string[] }
  /** The module loaded and trapped. `message` is `runtime error[ in <fn>] — <reason>`. */
  | { kind: "trap"; message: string; reason: string; functionName?: string; logs: string[] }
  /** The engine refused the module, or the host failed before it ran; `message` is its text. */
  | { kind: "refused"; message: string };

/** wasmtime's trap message → the reason the oracle reports, from `tests/fixtures/trap-reasons.tsv`,
 * which the VL corpus oracle (`scripts/lib/corpus-oracle.vl`) reads too. */
const TRAP_REASONS: ReadonlyArray<readonly [string, string]> = readFileSync(
  new URL("../fixtures/trap-reasons.tsv", import.meta.url),
  "utf8",
).split("\n").filter((l) => l !== "" && !l.startsWith("#")).map((l) => {
  const t = l.indexOf("\t");
  return [l.slice(0, t), l.slice(t + 1)] as const;
});

const reasonOf = (trap: string): string => {
  for (const [msg, reason] of TRAP_REASONS) if (trap === msg) return reason;
  throw new Error(
    `nativeRun: wasmtime trap \`${trap}\` has no TRAP_REASONS row — add one naming the reason`,
  );
};

const lines = (text: string): string[] =>
  text === "" ? [] : text.replace(/\n$/, "").split("\n");

/** The outcome of `vl run` (`engine`: `vl run --engine=<engine>`) from its exit status and both
 * streams; a trap is classified only on wasmtime, whose messages `TRAP_REASONS` names. */
export const classifyRun = (
  out: { success: boolean; stdout: string; stderr: string },
  engine?: "node",
): NativeOutcome => {
  const stdout = out.stdout;
  if (out.success) return { kind: "ran", logs: lines(stdout) };
  const stderr = out.stderr;
  if (engine) return { kind: "refused", message: stderr.trim() };
  // A memory fault nests the trap under a numbered cause: `1: wasm trap: ...`.
  const trap = stderr.match(/^\s*(?:\d+:\s*)?wasm trap: (.*)$/m);
  if (trap === null) return { kind: "refused", message: stderr.trim() };
  const reason = reasonOf(trap[1].trim());
  // Frame 0 of the backtrace names the trapping function when the module has a name section.
  // A module without one prints `<unknown>!<wasm function N>`, which names nothing.
  const frame = stderr.match(/^\s*0:\s+0x[0-9a-f]+ - [^!]*!([^<@\s][^@\s]*)/m)?.[1];
  const functionName = frame && frame !== "__program__" ? frame : undefined;
  return {
    kind: "trap",
    message: functionName
      ? `runtime error in ${functionName} — ${reason}`
      : `runtime error — ${reason}`,
    reason,
    functionName,
    logs: lines(stdout),
  };
};
