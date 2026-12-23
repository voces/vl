// Find-references, rename, the export-count lens and go-to-definition name the same files for one
// export, from every place that names it. All answer from `exportUsers` (lsp/src/exportUsers.ts)
// over the real seed (`build/vl-compiler.wasm`); without one these self-ignore.

import { test } from "node:test";
import { COMPILER, SEED_SKIP } from "./support/vl.ts";
import {
  codeLensLocationsAt,
  definitionAt,
  type FeatureContext,
  type FeatureWorkspace,
  referencesAt,
  renameAt,
} from "../../lsp/src/features.ts";
import { pathToUri, uriToPath, workspaceTexts } from "../../lsp/src/moduleGraph.ts";
import { loadWasmChecker } from "../../lsp/src/wasmCheckerNode.ts";

const ignore = !!SEED_SKIP;
const checker = ignore ? undefined : loadWasmChecker(COMPILER, () => {});
const eq = (what: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`${what}:\nwant ${JSON.stringify(want)}\ngot  ${JSON.stringify(got)}`);
  }
};

type Pos = { line: number; character: number };
type Files = Record<string, string>;

/** `marked` files without their `«…»` marks, and the start of each mark. */
const unmark = (marked: Files): { files: Files; marks: { key: string; pos: Pos }[] } => {
  const files: Files = {};
  const marks: { key: string; pos: Pos }[] = [];
  for (const [name, text] of Object.entries(marked)) {
    const key = `/w/${name}.vl`;
    files[key] = text.replace(/[«»]/g, "");
    for (const [line, row] of text.split("\n").entries()) {
      row.split("«").slice(0, -1).reduce((from, part) => {
        const character = from + part.replace(/»/g, "").length;
        marks.push({ key, pos: { line, character } });
        return character;
      }, 0);
    }
  }
  return { files, marks };
};

const host = (files: Files, key: string, more: Partial<FeatureWorkspace> = {}): [FeatureContext, FeatureWorkspace] => {
  checker!.bumpReaderGeneration();
  return [
    { checker: checker!, entryKey: key, reader: (k) => files[k], log: () => {} },
    { uri: pathToUri(key), docs: () => workspaceTexts([], Object.keys(files), (k) => files[k]), ...more },
  ];
};

const spot = (key: string, { line, character }: Pos) => `${key}@${line}:${character}`;
const spots = (found: { uri: string; range: { start: Pos } }[] | null) =>
  found?.map((r) => spot(uriToPath(r.uri), r.range.start)).sort() ?? null;

const refs = (files: Files, key: string, pos: Pos, more: Partial<FeatureWorkspace> = {}) => {
  const [ctx, workspace] = host(files, key, more);
  return referencesAt(files[key], pos, true, ctx, workspace);
};

// Each mark is one reference to the export; the first is its declaration.
const PROGRAMS: Record<string, Files> = {
  "a function": {
    m: "export function «area»(w: i32) { return w }\nprint(«area»(1))\n",
    plain: 'import { «area» } from "./m"\nfunction g(area: i32) { return area }\nprint(g(«area»(2)))\nconst r = { area: 1, b: «area»(3) }\nprint(r.area)\n',
    alias: 'import { «area» as size } from "./m"\nconst area = 4\nprint(«size»(area))\n',
    again: 'export { «area», «area» as space } from "./m"\n',
    through: 'import { «area», «space» } from "./again"\nprint(«area»(3) + «space»(4))\nconst h = «area»\nprint(h(1))\n',
    other: "function area() { return 1 }\nprint(area())\n",
  },
  "a constant hidden by locals": {
    m: "export const «LIMIT» = 3\n",
    use: 'import { «LIMIT» } from "./m"\nfunction f() {\n  const LIMIT = 1\n  return LIMIT\n}\nprint(f() + «LIMIT»)\nprint("\\{«LIMIT»}")\n',
  },
  "a type": {
    m: "export type «Box» = { w: i32 }\nexport function make(): «Box» { return { w: 1 } }\n",
    use: 'import { «Box», make } from "./m"\nconst b: «Box» = make()\nfunction id<Box>(x: Box): Box { return x }\n' +
      "function f(): i32 {\n  type Box = i32\n  const n: Box = 1\n  return n\n}\nprint(id(b.w) + f())\nconst r = { Box: 1 }\nprint(r.Box)\n",
  },
  "a name a bound gives a method": {
    m: 'export function «show»(n: i32): string { return "" }\n',
    use: 'import { «show» } from "./m"\nfunction d<T: { show(): string }>(x: T): string { return x.show() }\nprint(«show»(1))\n',
  },
  "a method, called with no import": {
    m: "export type Box = new { w: i32 }\nexport function «grow»(self: Box): i32 { return self.w }\n",
    n: 'import { Box } from "./m"\nexport function make(): Box { return { w: 1 } }\n',
    far: 'import { make } from "./n"\nprint(make().«grow»())\nconst r = { grow: 1 }\nprint(r.grow)\n',
    not: "const r = { grow: 1 }\nprint(r.grow)\n",
  },
  "a getter": {
    m: "export type Box = new { w: i32 }\nexport get «size»(self: Box): i32 { return self.w }\n",
    n: 'import { Box } from "./m"\nexport function make(): Box { return { w: 1 } }\n',
    far: 'import { make } from "./n"\nprint(make().«size»)\n',
  },
};

for (const [what, program] of Object.entries(PROGRAMS)) {
  test(`one set of files, from every place that names ${what}`, { skip: ignore }, async () => {
    const { files, marks } = unmark(program);
    const all = marks.map((m) => spot(m.key, m.pos)).sort();
    const decl = marks[0];
    for (const { key, pos } of marks) {
      const from = `from ${spot(key, pos)}`;
      const got = spots(await refs(files, key, pos));
      eq(`references ${from}`, got, all);
      const target = await definitionAt(files[key], pos, host(files, key)[0]);
      const at = target && spot(target.key ?? key, target.range.start);
      if (key !== decl.key) eq(`definition ${from}`, at, spot(decl.key, decl.pos));
    }
    const [ctx, workspace] = host(files, decl.key);
    const lens = await codeLensLocationsAt({ uri: workspace.uri, ...decl.pos }, files[decl.key], ctx, workspace);
    eq("lens", spots(lens), all.filter((s) => s !== spot(decl.key, decl.pos)));
    const answer = await renameAt(files[decl.key], decl.pos, "fresh", ctx, workspace, () => false);
    if (what === "a type") return eq("a type is not renamed", answer !== null && "error" in answer, true);
    if (answer === null || "error" in answer) throw new Error(`rename: ${answer?.error}`);
    // Every place spelled with the export's own name, and no other.
    const word = files[decl.key].split("\n")[decl.pos.line].slice(decl.pos.character).match(/^\w+/)![0];
    const own = marks.filter((m) => files[m.key].split("\n")[m.pos.line].slice(m.pos.character).match(/^\w+/)![0] === word);
    const edits = Object.entries(answer.changes).flatMap(([uri, e]) => e.map(({ range }) => ({ uri, range })));
    eq("rename", spots(edits), own.map((m) => spot(m.key, m.pos)).sort());
  });
}

const { files: MATH, marks: MATH_MARKS } = unmark({
  m: "export function «area»(): i32 { return 1 }\n",
  use: 'import { «area» } from "./m"\nprint(«area»())\n',
});
const DECL = MATH_MARKS[0];

test("references: an open buffer wins over its file, and a file that no longer parses keeps its uses", { skip: ignore }, async () => {
  const open = [{ uri: pathToUri("/w/use.vl"), text: 'import { area } from "./m"\n\n\nprint(area())\nfunction (\n' }];
  const got = spots(await refs(MATH, DECL.key, DECL.pos, { docs: () => workspaceTexts(open, Object.keys(MATH), (k) => MATH[k]) }));
  eq("spots", got, ["/w/m.vl@0:16", "/w/use.vl@0:9", "/w/use.vl@3:6"]);
});

test("rename: a file it must edit that does not parse is refused by name", { skip: ignore }, async () => {
  const files: Files = { ...MATH, "/w/use.vl": `${MATH["/w/use.vl"]}function (\n` };
  const [ctx, workspace] = host(files, DECL.key);
  const answer = await renameAt(files[DECL.key], DECL.pos, "fresh", ctx, workspace, () => false);
  eq("refusal", answer, {
    error: "cannot rename: /w/use.vl does not parse, so its uses of `area` cannot be tracked",
  });
});

test("references: a search stops between files, and reads only those that can name the export", { skip: ignore }, async () => {
  const files: Files = { ...MATH };
  for (let i = 0; i < 40; i++) files[`/w/far${i}.vl`] = `function area() { return ${i} }\nprint(area())\n`;
  let steps = 0;
  await refs(files, DECL.key, DECL.pos, { pause: () => Promise.resolve(void steps++) });
  eq("no step for the 40 files that never load it", steps < 6, true);
  const cancelled = () => ++steps > 1 ? Promise.reject(new Error("cancelled")) : Promise.resolve();
  steps = 0;
  eq("a cancelled search answers nothing", await refs(files, DECL.key, DECL.pos, { pause: cancelled }), null);
  eq("and takes no further step", steps, 2);
});

test("references: a file is read again only when its text has changed", { skip: ignore }, async () => {
  // A local of the export's name makes each file's uses a question for the checker.
  const files: Files = { ...MATH };
  for (let i = 0; i < 5; i++) {
    files[`/w/p${i}.vl`] = 'import { area } from "./m"\nfunction g(area: i32) { return area }\nprint(g(area()))\n';
  }
  let docs: Awaited<ReturnType<typeof workspaceTexts>> | undefined;
  const ask = async () => {
    docs = await workspaceTexts([], Object.keys(files), (k) => files[k], docs);
    const before = checker!.graphCheckCount();
    const found = await refs(files, DECL.key, DECL.pos, { docs: () => Promise.resolve(docs!) });
    return { checks: checker!.graphCheckCount() - before, places: found?.length };
  };
  eq("at first", await ask(), { checks: 5, places: 13 });
  eq("again", await ask(), { checks: 0, places: 13 });
  files["/w/p2.vl"] += "print(area())\n";
  eq("after one edit", await ask(), { checks: 1, places: 14 });
  files["/w/p3.vl"] = "print(3)\n";
  eq("after an import is dropped", await ask(), { checks: 0, places: 12 });
});

test("references: a workspace's own std file is the module its `std:` importers name", { skip: ignore }, async () => {
  const files: Files = { "/w/std/args.vl": "export function pick(): i32 { return 1 }\n", "/w/use.vl": 'import { pick } from "std:args"\nprint(pick())\n' };
  const reader = (k: string) => files[k] ?? (k === "std:args" ? files["/w/std/args.vl"] : undefined);
  const own = loadWasmChecker(COMPILER, () => {}, () => "/w/std")!;
  const ctx = { checker: own, entryKey: "/w/std/args.vl", reader, log: () => {} };
  const fileOf = (k: string) => k.replace(/^std:(.*)$/, "/w/std/$1.vl");
  const workspace = { uri: pathToUri(ctx.entryKey), docs: () => workspaceTexts([], Object.keys(files), reader), fileOf };
  const got = await referencesAt(files["/w/std/args.vl"], { line: 0, character: 16 }, true, ctx, workspace);
  eq("spots", spots(got), ["/w/std/args.vl@0:16", "/w/use.vl@0:9", "/w/use.vl@1:6"]);
});

test("references: a std export moves in the workspace's std while its importers stay as they are", { skip: ignore }, async () => {
  // The local makes the uses a question for the checker, whose embedded copy keeps the old lines.
  const files: Files = {
    "/w/std/array.vl": "export function filled(n: i32): i32 { return n }\n",
    "/w/use.vl": 'import { filled } from "std:array"\nfunction g(filled: i32) { return filled }\nprint(g(filled(2)))\n',
  };
  const fileOf = (k: string) => k.replace(/^std:(.*)$/, "/w/std/$1.vl");
  const own = loadWasmChecker(COMPILER, () => {}, () => "/w/std")!;
  const ctx = { checker: own, entryKey: "/w/std/array.vl", reader: (k: string) => files[fileOf(k)], log: () => {} };
  let docs: Awaited<ReturnType<typeof workspaceTexts>> | undefined;
  for (const line of [0, 1, 2]) {
    docs = await workspaceTexts([], Object.keys(files), ctx.reader, docs);
    own.bumpReaderGeneration();
    const workspace = { uri: pathToUri(ctx.entryKey), docs: () => Promise.resolve(docs!), fileOf };
    const found = await referencesAt(files[ctx.entryKey], { line, character: 16 }, true, ctx, workspace);
    eq(`moved down ${line}`, spots(found), [`/w/std/array.vl@${line}:16`, "/w/use.vl@0:9", "/w/use.vl@2:8"]);
    files[ctx.entryKey] = `\n${files[ctx.entryKey]}`;
  }
});
