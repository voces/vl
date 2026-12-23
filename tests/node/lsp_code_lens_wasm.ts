// Export reference-count code lenses (`codeLensesAt`, `codeLensLocationsAt` in features.ts): which
// exports get a lens, and that its count is the references a click opens. These load the real seed
// (`build/vl-compiler.wasm`) and self-ignore without one.

import { test } from "node:test";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import { codeLensesAt, codeLensLocationsAt } from "../../lsp/src/features.ts";
import { buildUnusedExportUseMap, pathToUri, workspaceTexts } from "../../lsp/src/moduleGraph.ts";
import { refCountLensTitle } from "../../lsp/src/typeFeatures.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const ignore = !!SEED_SKIP;
const eq = (what: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`${what}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }
};

test("code-lens: the title pluralizes", () => {
  eq("titles", [0, 1, 2].map(refCountLensTitle), ["0 refs", "1 ref", "2 refs"]);
});

// `add` is imported and called by main and called once in util; `unused` is named nowhere.
const util = "export function add(a: i32, b: i32): i32 {\n  a + b\n}\nexport function unused(): i32 {\n  1\n}\n" +
  "function double(n: i32): i32 {\n  add(n, n)\n}\n";
const files: Record<string, string> = {
  "/proj/util.vl": util,
  "/proj/main.vl": 'import { add } from "./util"\nprint(add(1, 2))\n',
};
const keys = Object.keys(files);
const reader = (key: string): string | undefined => files[key];

test("code-lens(wasm): one lens per export the pass has seen, counting its references", { skip: ignore }, async () => {
  const checker = loadWasmChecker(COMPILER, () => {})!;
  const uri = pathToUri("/proj/util.vl");
  const ctx = { checker, entryKey: "/proj/util.vl", reader, log: () => {} };
  const workspace = { uri, docs: () => workspaceTexts([], keys, reader) };
  const useMap = await buildUnusedExportUseMap(await workspace.docs(), reader, checker);
  const lenses = codeLensesAt(util, uri, ctx, useMap);
  eq("places", lenses.map((l) => `${l.range.start.line}:${l.range.start.character}`), ["0:16", "3:16"]);
  const counts = [];
  for (const { data } of lenses) counts.push((await codeLensLocationsAt(data, util, ctx, workspace)).length);
  eq("counts: main's import and call, and util's call", counts, [3, 0]);
  const elsewhere = await buildUnusedExportUseMap(await workspaceTexts([], ["/proj/main.vl"], reader), reader, checker);
  eq("no lens before the pass has seen the file", codeLensesAt(util, uri, ctx, elsewhere), []);
});
