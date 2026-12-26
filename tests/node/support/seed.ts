// Instances of the compiler for the suites that load it themselves. Each answers with the core that
// `$VL_CORE` names, as every `vl` command does. A suite about one core names it.
import process from "node:process";
import type { ModuleReader } from "../../../compiler/coreTypes.ts";
import { checkerOver, type Exports, nameCore, type WasmChecker } from "../../../lsp/src/wasmChecker.ts";
import { STD_SOURCES } from "../../../std/embedded.ts";

/** A fresh instance of `module`. */
export const instanceOf = (module: WebAssembly.Module, core = process.env.VL_CORE): Exports => {
  const made = new WebAssembly.Instance(module, {}).exports as unknown as Exports;
  nameCore(made, core);
  return made;
};

/** A checker over fresh instances of `module`. */
export const checkerOf = (
  module: WebAssembly.Module,
  wrapReader?: (read: ModuleReader) => ModuleReader,
): WasmChecker =>
  checkerOver(
    () => new WebAssembly.Instance(module, {}).exports as unknown as Exports,
    process.env.VL_CORE,
    wrapReader,
    () => Object.keys(STD_SOURCES),
  );
