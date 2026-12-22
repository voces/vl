// The LSP's re-check of an open importer after a dependency's edit (`recheck`): it reuses what
// earlier re-checks found in the modules the edit did not reach, and reports what a fresh
// checker's `check` of the same program does, row for row.

import { test } from "node:test";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const log = (_m: string) => {};
const MAIN_KEY = "/proj/main.vl";
const LIB_KEY = "/proj/lib.vl";
const UTIL_KEY = "/proj/util.vl";
const MAIN = `import { area, quiet } from "./lib"
const a: i32 = area(2, 3)
quiet()
print(a)
`;
const LIB = `import { twice } from "./util"
export function area(w: i32, h: i32): i32 { return twice(w * h) }
export function quiet(): void { print(3) }
`;
const UTIL = `export function twice(n: i32): i32 { return n + n }
`;

const edits: { name: string; to: string; served: number }[] = [
  { name: "a body edit", to: LIB.replace("print(3)", "print(4)"), served: 1 },
  { name: "a private function added", to: LIB + "function spare(): i32 { return 1 }\n", served: 1 },
  { name: "a body edit that raises an error", to: LIB.replace("print(3)", "print(q)"), served: 0 },
  { name: "a result type edit", to: LIB.replace("h: i32): i32", "h: i32): f64"), served: 0 },
];

for (const e of edits) {
  test(`the LSP re-checks an importer after ${e.name}`, { skip: SEED_SKIP }, async () => {
    let lib = LIB;
    const read = (key: string) =>
      key === LIB_KEY ? lib : key === UTIL_KEY ? UTIL : undefined;
    const checker = loadWasmChecker(COMPILER, log)!;
    await checker.recheck(MAIN, MAIN_KEY, read);
    lib = e.to;
    checker.bumpReaderGeneration();
    const got = await checker.recheck(MAIN, MAIN_KEY, read);
    const want = await loadWasmChecker(COMPILER, log)!.check(MAIN, MAIN_KEY, read);
    if (got.served !== e.served) throw new Error(`want ${e.served} reused, got ${got.served}`);
    if (JSON.stringify(got.diagnostics) !== JSON.stringify(want)) {
      throw new Error(`want ${JSON.stringify(want)}, got ${JSON.stringify(got.diagnostics)}`);
    }
    if (got.graph.join(" ") !== `${MAIN_KEY} ${LIB_KEY} ${UTIL_KEY}`) {
      throw new Error(`want every module in the graph, got ${got.graph.join(" ")}`);
    }
    // The instance holds the real sources again: a symbol-aware check answers as a fresh one.
    const after = await checker.check(MAIN, MAIN_KEY, read);
    if (JSON.stringify(after) !== JSON.stringify(want)) {
      throw new Error(`want a check after the re-check to agree, got ${JSON.stringify(after)}`);
    }
    const s = checker.stagingCounts();
    if (s.pushed !== 4) throw new Error(`want 4 sources pushed (three, then the edit), got ${s.pushed}`);
  });
}
