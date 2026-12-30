// Instances of the compiler for the suites that load it themselves.
import type { ModuleReader } from "../../../compiler/coreTypes.ts";
import { checkerOver, type Exports, type WasmChecker } from "../../../lsp/src/wasmChecker.ts";
import { STD_SOURCES } from "../../../std/embedded.ts";

/** A fresh instance of `module`. */
export const instanceOf = (module: WebAssembly.Module): Exports =>
  new WebAssembly.Instance(module, {}).exports as unknown as Exports;

/** A checker over fresh instances of `module`. */
export const checkerOf = (
  module: WebAssembly.Module,
  wrapReader?: (read: ModuleReader) => ModuleReader,
): WasmChecker =>
  checkerOver(() => instanceOf(module), wrapReader, () => Object.keys(STD_SOURCES));
