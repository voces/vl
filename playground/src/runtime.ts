// Run a wasm module the seed emitted, capturing its `print` output: the execution half of the
// playground's Run path, which the page calls only inside its run worker (`sandbox.ts`). It is the
// JS loader (`runtime/loader.js`) every JS embedding shares, so the playground depends on nothing
// from a TS compiler. The loader provides no std host floor, so a program using it is refused by
// name, which is the design's enforcement. A trap rejects after every line it printed has reached
// the sink, carrying the loader's `codeOffsetDelta`.

import { load } from "../../runtime/loader.js";

/** Where printed lines go: an array, or anything else with an array's `push`. */
export type LineSink = { push(line: string): unknown };

/** Load `wasm` and run its program until no timer is left, sending each printed line, and a trap's reason, to `sink`. */
export const instantiateWithSink = async (wasm: Uint8Array, sink: LineSink): Promise<void> => {
  const vl = await load(wasm, { print: (line) => sink.push(line), trap: (reason) => sink.push(reason) });
  await vl.ended;
};

/** Load and run `wasm`, and return the captured `print` lines; a trap rejects. */
export const runWasmBytes = async (wasm: Uint8Array): Promise<string[]> => {
  const logs: string[] = [];
  await instantiateWithSink(wasm, logs);
  return logs;
};
