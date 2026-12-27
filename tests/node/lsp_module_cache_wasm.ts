// THE PER-MODULE STAGING CACHE — the seed's own scan/token cache, and the LSP's use
// of it (`compiler/driver.vl`'s `modCache*` + `modCommitCached`,
// `lsp/src/wasmChecker.ts`'s `prepare`).
//
// Two properties, and neither implies the other:
//
//   * It is LIVE. A whole-graph check re-commits every module on every keystroke; all
//     but the edited one are byte-identical to what the seed already holds, so exactly
//     one module's source may cross the boundary. `stagingCounts()` says which route
//     each commit took.
//   * It is BOUNDED. The cache holds at most one slot per module key. Keyed on (key,
//     source) and append-only, an editor banked a fresh source and token stream on every
//     keystroke and none of them could ever be hit again — 100 keystrokes on a 26k-line
//     entry would take the process to gigabytes.
//
// Correctness — a dependency edit must reach the importer, and reverting it must come
// back — is graded in `tests/node/instance_state_leak.ts`, beside the other
// one-instance-many-programs invariants.
//
// These load the real seed (`build/vl-compiler.wasm`); absent, they self-ignore.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { createWasmChecker, loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";
import { stageGraph } from "./support/stdGraph.ts";
import { instanceOf } from "./support/seed.ts";
import { STD_SOURCES } from "../../std/embedded.ts";
import { NEW_CORE } from "./support/lsp.ts";

const SEED = COMPILER;
const seedExists = !SEED_SKIP;
const ignore = !seedExists;
const log = (_m: string) => {};

type Exports = Record<string, (...args: number[]) => number>;

// A four-module graph: the entry plus three siblings, so "all but the edited one" is a
// claim with more than one witness behind it.
const ENTRY_KEY = "/proj/main.vl";
const ENTRY = 'import { a } from "./a"\nimport { b } from "./b"\n' +
  'import { c } from "./c"\nprint(a() + b() + c())\n';
const SIBLINGS: Record<string, string> = {
  "/proj/a.vl": "export function a(): i32 {\n  return 1\n}\n",
  "/proj/b.vl": "export function b(): i32 {\n  return 2\n}\n",
  "/proj/c.vl": "export function c(): i32 {\n  return 3\n}\n",
};
const read = (key: string): string | undefined => SIBLINGS[key];
// The new core has all of std beside the program.
const STD = NEW_CORE ? Object.keys(STD_SOURCES).length : 0;

const want = (what: string, got: unknown, expected: unknown) => {
  if (got !== expected) {
    throw new Error(`${what}: want ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
  }
};

test("module-cache: re-staging after an edit pushes the entry and nothing else", { skip: ignore }, async () => {
  const c = loadWasmChecker(SEED, log)!;
  want("a fresh checker has staged nothing", c.stagingCounts().pushed, 0);

  // The first check knows nothing, so every module's source crosses.
  await c.check(ENTRY, ENTRY_KEY, read);
  const first = c.stagingCounts();
  want("the first staging pushes all four", first.pushed, 4 + STD);
  want("…and serves none from the cache", first.cached, 0);

  // A keystroke: the entry's text moves, the siblings do not, and the reader
  // generation bumps exactly as `documents.onDidChangeContent` bumps it.
  c.bumpReaderGeneration();
  await c.check(ENTRY + "// edit\n", ENTRY_KEY, read);
  const second = c.stagingCounts();
  want("the second staging pushes only the edited entry", second.pushed - first.pushed, 1);
  want("the three unchanged siblings come from the cache", second.cached - first.cached, 3 + STD);
});

test("module-cache: a sibling edit pushes that sibling too", { skip: ignore }, async () => {
  const c = loadWasmChecker(SEED, log)!;
  let a = SIBLINGS["/proj/a.vl"];
  const swappable = (key: string) => key.endsWith("/a.vl") ? a : SIBLINGS[key];
  await c.check(ENTRY, ENTRY_KEY, swappable);
  const first = c.stagingCounts();

  a = "export function a(): i32 {\n  return 9\n}\n";
  c.bumpReaderGeneration();
  await c.check(ENTRY + "// edit\n", ENTRY_KEY, swappable);
  const second = c.stagingCounts();
  want("the entry and the changed sibling both push", second.pushed - first.pushed, 2);
  want("the two untouched siblings do not", second.cached - first.cached, 2 + STD);
});

test("module-cache: the seed holds one slot per key however many edits arrive", { skip: ignore }, () => {
  const exp = instanceOf(new WebAssembly.Module(new Uint8Array(readFileSync(SEED))));
  if (typeof exp.modCacheStat !== "function") {
    throw new Error("this seed predates `modCacheStat` — rebuild it (refresh-compiler.sh)");
  }
  // `prepare`'s loop with every module pushed in full: this grades the SEED's storage,
  // not the host memo that usually keeps the siblings off the wire.
  const stage = (entry: string) => {
    stageGraph(exp, ENTRY_KEY, entry, read);
  };

  stage(ENTRY);
  const rows = exp.modCacheStat(1);
  want("four modules, four slots", exp.modCacheStat(0), 4);

  // Every edit replaces the entry's slot.
  for (let i = 0; i < 40; i++) stage(ENTRY + `// keystroke ${i}\n`);
  const after = { slots: exp.modCacheStat(0), rows: exp.modCacheStat(1) };
  want("one slot per module after 40 edits of the entry", after.slots, 4);
  if (after.rows > rows * 2) {
    throw new Error(
      `UNBOUNDED TOKEN STORE — 40 edits of one entry grew the banked token rows from ` +
        `${rows} to ${after.rows}. A slot replaced for a new source must give its rows ` +
        `back, or the language server grows for as long as the file is open.`,
    );
  }
});

test("module-cache: an instance that throws is given up for a new one", { skip: ignore }, async () => {
  const module = new WebAssembly.Module(readFileSync(SEED));
  const made: Exports[] = [];
  const fresh = (): Exports => {
    const exports = { ...instanceOf(module) };
    made.push(exports);
    return exports;
  };
  const c = createWasmChecker((broken) => broken === made.at(-1) ? fresh() : made.at(-1)!);
  await c.check(ENTRY, ENTRY_KEY, read);
  made[0].checkSrcSym = () => {
    throw new RangeError("Maximum call stack size exceeded");
  };
  const bad = ENTRY + "print(a())\n";
  const threw = () => c.check(bad, ENTRY_KEY, read).then(() => false, () => true);
  want("the failure reaches the caller", await threw(), true);
  const checks = c.graphCheckCount();
  want("the same text fails again", await threw(), true);
  want("without another check", c.graphCheckCount(), checks);
  want("the next check is on a new instance", (await c.check(ENTRY + "nope\n", ENTRY_KEY, read)).length, 1);
  want("one replacement", made.length, 2);
});
