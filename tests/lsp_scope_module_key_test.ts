// D18252: the editor's scope-at-position query keys a binding's scope by its own module.
// Two readers once took a module-local position as global: the scope span's start was found
// by searching every module's tokens for a byte offset, and the query tested every module's
// spans against the entry's line and column. Either let a std binding of the same name
// displace the entry's, which the module filter then dropped, so completion lost it.

import { filePath } from "./support/filePath.ts";
import { loadWasmChecker } from "../lsp/src/wasmCheckerNode.ts";
import { seedPresent } from "./support/tree.ts";
import { STD_SOURCES } from "../std/embedded.ts";

const SEED = filePath(new URL("../build/vl-compiler.wasm", import.meta.url));
const ignore = !seedPresent(SEED);
const log = () => {};
const noSiblings = () => undefined;

const typesOf = async (
  src: string,
  line: number,
  col: number,
  name: string,
) => {
  const checker = loadWasmChecker(SEED, log)!;
  const scope = await checker.scopeAt(
    src,
    "/proj/main.vl",
    noSiblings,
    line,
    col,
  );
  return scope.filter((b) => b.name === name).map((b) => b.type);
};

// Growing std moves every later module's offsets; the entry's `e` must hold at each size. The
// unfixed seed lost it at N=25..40 of these eight-line functions; the sweep brackets that.
Deno.test({
  name: "scopeAt: the entry's binding survives any std length (padding sweep)",
  ignore,
}, async () => {
  const orig = STD_SOURCES["std:str"];
  const anchor = "// The six ASCII whitespace characters.";
  if (!orig.includes(anchor)) {
    throw new Error(`want the anchor in std:str, got none`);
  }
  const src =
    'import { expect } from "std:test"\nconst e = expect(1)\nprint(1)\n';
  const lost: number[] = [];
  try {
    for (const n of [0, 10, 20, 25, 30, 35, 40, 50, 60]) {
      let pad = "";
      for (let k = 0; k < n; k++) {
        pad +=
          `function padFn${k}(a: i32): i32 {\n  let s = a\n  let t = s + 1\n` +
          `  t = t * 2\n  s = s + t\n  s = s - 1\n  return s\n}\n`;
      }
      STD_SOURCES["std:str"] = orig.replace(anchor, pad + anchor);
      const got = await typesOf(src, 2, 0, "e");
      if (got.length !== 1 || got[0] !== "Expectation<i32>") lost.push(n);
    }
  } finally {
    STD_SOURCES["std:str"] = orig;
  }
  if (lost.length > 0) {
    throw new Error(
      `want e: Expectation<i32> at every padding, got it lost at N=${lost}`,
    );
  }
});

// std:fmt declares a local `e` within its first 600 lines; an entry line in that range is not
// inside it.
Deno.test({
  name:
    "scopeAt: a dep's local does not shadow the entry's binding at the same line",
  ignore,
}, async () => {
  let src = 'import { toString } from "std:fmt"\nconst e = toString(1)\n';
  for (let k = 0; k < 600; k++) src += "print(1)\n";
  for (const line of [2, 100, 420, 450, 600]) {
    const got = await typesOf(src, line, 0, "e");
    if (got.length !== 1 || got[0] !== "string") {
      throw new Error(
        `line ${line}: want e: string, got ${JSON.stringify(got)}`,
      );
    }
  }
});

// The entry's own scopes start at their own first token, so an inner `e` is not in scope above
// its function.
Deno.test({
  name:
    "scopeAt: an entry function's scope starts at the function, beside a std import",
  ignore,
}, async () => {
  let src = 'import { toString } from "std:fmt"\nconst e = 1\n';
  for (let k = 0; k < 30; k++) src += "print(1)\n";
  src +=
    'function f(): string {\n  const e = "s"\n  print(e)\n  return e\n}\n' +
    "print(f())\nprint(toString(e))\n";
  const want: [number, string][] = [[1, "i32"], [32, "i32"], [34, '"s"'], [
    38,
    "i32",
  ]];
  for (const [line, ty] of want) {
    const got = await typesOf(src, line, 2, "e");
    if (got.length !== 1 || got[0] !== ty) {
      throw new Error(
        `line ${line}: want e: ${ty}, got ${JSON.stringify(got)}`,
      );
    }
  }
});
