// Run a wasm module the seed emitted, capturing its `print`/`log` output — the
// execution half of the playground's Run path, which the page calls only inside its
// run worker (`sandbox.ts`). This is the pure `WebAssembly.instantiate` over VL's
// host-import ABI, so the playground depends on NOTHING from the TS compiler (it
// compiles on the self-hosted seed; see `wasmCheckerBrowser.ts`). No binaryen, no
// front end — just the import object the emitted module expects.
//
// The import object is the SHARED `vlHostImports` the Deno test host also provides.
// The program runs as the module's START function, so a trap throws out of
// `instantiate`, after every line it printed has reached the sink.

import { type LineSink, vlHostImports } from "../../compiler/vlHostImports.ts";

export type { LineSink };

/**
 * Instantiate `wasm`, sending each printed line to `sink` as it prints and a trap's reason to
 * `errSink` (else `sink`); a trap rejects.
 */
export const instantiateWithSink = async (
  wasm: Uint8Array,
  sink: LineSink,
  errSink: LineSink = sink,
): Promise<void> => {
  // Compile first so the module's OWN declared imports drive the host object: a
  // program with no `print` imports nothing under `imports`, so it instantiates
  // against an EMPTY sink object rather than eight stubs it never calls — the
  // zero-glue browser host (veldt surprise #4). A program using linear memory
  // DEFINES and exports its own, and none imports a host memory or the legacy log
  // decoders; the playground provides no fs floor, so a program using it
  // LinkErrors, which is the design's enforcement.
  // `as BufferSource` bridges the `ArrayBufferLike`/`ArrayBuffer` variance gap of a
  // `Uint8Array` — invisible to this API, which accepts the bytes.
  const module = await WebAssembly.compile(wasm as BufferSource);
  const declared = WebAssembly.Module.imports(module)
    .filter((i) => i.module === "imports")
    .map((i) => i.name);
  const { extern, imports } = vlHostImports(sink, declared, errSink);
  await WebAssembly.instantiate(module, { extern, imports });
};

/** Instantiate `wasm` and return the captured `print`/`log` lines; a trap rejects. */
export const runWasmBytes = async (wasm: Uint8Array): Promise<string[]> => {
  const logs: string[] = [];
  await instantiateWithSink(wasm, logs);
  return logs;
};
