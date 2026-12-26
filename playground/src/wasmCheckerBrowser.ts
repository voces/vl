// Browser seed loader for the self-hosted compiler: the playground and the github.com extension
// (tools/github) run their LSP features on the same wasm seed the Node LSP and `vl check` run,
// through the environment-agnostic `createWasmChecker` core (lsp/src/wasmChecker.ts). The caller
// says where the seed comes from and how `std:` keys resolve: the playground fetches its
// content-hashed copy and serves std from the embedded map; the extension fetches the release
// seed and reads std at the viewed commit.
//
// One checker, loaded once. A failed fetch or instantiate (an old browser without
// WasmGC, a missing seed) resolves to undefined, and every feature then degrades to no result.
// An instance the compiler stopped in answers wrongly from then on, so a spare takes its place: a
// browser's main thread may not instantiate a module this large at once.

import {
  createWasmChecker,
  nameCore,
  type Exports,
  type WasmChecker,
} from "../../lsp/src/wasmChecker.ts";
import type { ModuleReader } from "../../compiler/coreTypes.ts";

let checker: WasmChecker | undefined;
let seedModule: WebAssembly.Module | undefined;
let loadOnce: Promise<WasmChecker | undefined> | undefined;

/**
 * Load (once) the browser wasm checker from the response `fetchSeed` yields, or undefined when it
 * fails. `wrapReader` decides how a reader answers `std:` keys, and `stdKeys` lists them. Concurrent
 * callers share one load; later arguments are ignored once a load has started.
 */
export const loadBrowserChecker = (
  fetchSeed: () => Promise<Response>,
  wrapReader?: (read: ModuleReader) => ModuleReader,
  stdKeys?: () => string[],
): Promise<WasmChecker | undefined> => {
  if (loadOnce !== undefined) return loadOnce;
  loadOnce = (async () => {
    try {
      const res = await fetchSeed();
      if (!res.ok) return undefined;
      const bytes = new Uint8Array(await res.arrayBuffer());
      const module = await WebAssembly.compile(bytes);
      seedModule = module;
      const instantiate = async () => (await WebAssembly.instantiate(module, {})).exports as unknown as Exports;
      let [serving, spare] = [await instantiate(), await instantiate() as Exports | undefined];
      const second = nameCore(serving, undefined) ? await instantiate() : undefined;
      checker = createWasmChecker((broken) => {
        if (broken === serving && spare !== undefined) {
          serving = spare;
          spare = undefined;
          instantiate().then((next) => spare = next, () => {});
        }
        return broken === serving ? undefined : serving;
      }, wrapReader, undefined, undefined, false, second && (() => second), stdKeys);
      return checker;
    } catch {
      return undefined;
    }
  })();
  return loadOnce;
};

/**
 * A new instance of the loaded seed, for a step that must own one: an `-O` Run's
 * `optimizeModule` (`compiler/optHost.ts`), as native `vl build` runs its chain on a fresh
 * compiler. Undefined until `loadBrowserChecker` has resolved a seed.
 */
export const freshSeed = async (): Promise<Record<string, unknown> | undefined> => {
  if (seedModule === undefined) return undefined;
  return (await WebAssembly.instantiate(seedModule, {})).exports;
};
