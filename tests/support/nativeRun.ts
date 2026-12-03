// Run an emitted module on the native host — `vl run <file>.wasm`, wasmtime — and classify the
// outcome. This is the corpus oracle's executor: the seed's bytes run where a user's program runs,
// not on the test runner's own engine.
//
// A trap's reason is the harness vocabulary the corpus's `@trap` texts are written in, mapped from
// wasmtime's trap message by `TRAP_REASONS`. The map is closed: a trap message it does not name
// throws, so a new trap kind is classified on purpose rather than passed through as raw text.

import { VL } from "./tree.ts";

export type NativeOutcome =
  /** The module ran to completion; `logs` is its stdout, one entry per line. */
  | { kind: "ran"; logs: string[] }
  /** The module loaded and trapped. `message` is `runtime error[ in <fn>] — <reason>`. */
  | { kind: "trap"; message: string; reason: string; functionName?: string; logs: string[] }
  /** The engine refused the module, or the host failed before it ran; `message` is its text. */
  | { kind: "refused"; message: string };

/**
 * wasmtime's trap message → the reason the oracle reports. The out-of-bounds rows share one
 * reason because the emitter's own bounds check lowers to `unreachable`, so a guest index past the
 * end reaches the engine as either. `atomic wait` keeps the spec's wording for the refusal.
 */
const TRAP_REASONS: ReadonlyArray<readonly [string, string]> = [
  ["wasm `unreachable` instruction executed", "array index out of bounds"],
  ["out of bounds array access", "array index out of bounds"],
  ["out of bounds table access", "array index out of bounds"],
  ["out of bounds memory access", "memory access out of bounds"],
  ["integer divide by zero", "division by zero"],
  // wasmtime raises this for an out-of-range float-to-int truncation and for `MIN / -1` alike.
  [
    "integer overflow",
    "integer overflow: float unrepresentable in integer range, or a signed division result",
  ],
  ["invalid conversion to integer", "float unrepresentable in integer range"],
  ["null reference", "null dereference"],
  ["null i31 reference", "null dereference"],
  ["uninitialized element", "null dereference"],
  ["indirect call type mismatch", "indirect call signature mismatch"],
  ["cast failure", "illegal cast"],
  ["call stack exhausted", "call stack exhausted"],
  ["unaligned atomic", "unaligned atomic access"],
  [
    "atomic wait on non-shared memory",
    "atomic wait cannot be called in this context: the memory is not shared",
  ],
  ["allocation size too large", "allocation size too large"],
  ["GC heap out of memory", "GC heap out of memory"],
];

const reasonOf = (trap: string): string => {
  for (const [msg, reason] of TRAP_REASONS) if (trap === msg) return reason;
  throw new Error(
    `nativeRun: wasmtime trap \`${trap}\` has no TRAP_REASONS row — add one naming the reason`,
  );
};

const lines = (text: string): string[] =>
  text === "" ? [] : text.replace(/\n$/, "").split("\n");

/** Run `wasm` on the native host, or with `engine` on that JavaScript engine through
 * `vl run --engine=<engine>` (a test pinning a JS engine's limits). The module file lives only for
 * the spawn; a trap is classified only on wasmtime, whose messages `TRAP_REASONS` names. */
export const nativeRun = async (wasm: Uint8Array, engine?: "node"): Promise<NativeOutcome> => {
  const file = await Deno.makeTempFile({ prefix: "vl-oracle-", suffix: ".wasm" });
  try {
    await Deno.writeFile(file, wasm);
    return await nativeRunFile(file, engine);
  } finally {
    await Deno.remove(file);
  }
};

/** Run the module at `file`, as `nativeRun` runs its bytes. */
export const nativeRunFile = async (file: string, engine?: "node"): Promise<NativeOutcome> => {
  let out: Deno.CommandOutput;
  try {
    out = await new Deno.Command(VL, {
      args: engine ? ["run", `--engine=${engine}`, file] : ["run", file],
      env: { RUST_BACKTRACE: "0", NO_COLOR: "1" },
      stdout: "piped",
      stderr: "piped",
    }).output();
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
    throw new Error(
      `nativeRun: no native \`vl\` at ${VL} — build it: (cd scripts/vl-host && cargo build --release)`,
    );
  }
  const stdout = new TextDecoder().decode(out.stdout);
  if (out.success) return { kind: "ran", logs: lines(stdout) };
  const stderr = new TextDecoder().decode(out.stderr);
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
