// One seed, many instances, for the suites that compare a fresh instance against a reused one.
//
// Every caller gets a FRESH `WebAssembly.Instance` over the same compiled `Module`, because
// the point of the suite is to compare a fresh instance against a reused one. Compiling the
// module once and instantiating per call is what makes that cheap.
import { readFileSync } from "node:fs";
import { COMPILER } from "./vl.ts";

// `./vl.ts` fails the import under SELFHOST_NATIVE_ALIGN=1 when the seed is missing.
const SEED = COMPILER;

const module: WebAssembly.Module | undefined = (() => {
  try {
    return new WebAssembly.Module(readFileSync(SEED));
  } catch {
    return undefined; // no seed: a fresh clone, or the `ci` job. Callers self-ignore.
  }
})();

/** False when there is no seed to read, so a suite can `ignore` instead of throwing. */
export const assertSeed = (): boolean => module !== undefined;

/** A fresh instance of the seed. Throws only if called without checking `assertSeed`. */
export const seedExports = (): Record<string, (...a: number[]) => number> => {
  if (!module) throw new Error("no seed at build/vl-compiler.wasm");
  return new WebAssembly.Instance(module, {}).exports as unknown as Record<
    string,
    (...a: number[]) => number
  >;
};
