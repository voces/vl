// The WAT pane's text: binaryen disassembling the seed's emitted bytes. binaryen loads by
// dynamic import, so the build splits it into a chunk fetched when the WAT pane first shows.

import { featuresOf } from "../../compiler/optHost.ts";

/** binaryen.js, loaded on first use (the WAT pane and an `-O` Run share the chunk). */
export const loadBinaryen = async (): Promise<any> => {
  const Binaryen = (await import("binaryen")).default;
  // Tolerate both binaryen forms (sync object / async init), mirroring toWasm.
  const _Binaryen = Binaryen as any;
  return typeof _Binaryen === "function" ? await _Binaryen() : _Binaryen;
};

/** Disassemble `wasm` to WAT text. Throws if binaryen can't read the module. */
export const watFromBytes = async (wasm: Uint8Array): Promise<string> => {
  const binaryen = await loadBinaryen();
  // Without its features, binaryen refuses a module whose types differ only by a GC feature.
  const m = binaryen.readBinaryWithFeatures(wasm, featuresOf(binaryen));
  try {
    return m.emitText();
  } finally {
    m.dispose();
  }
};
