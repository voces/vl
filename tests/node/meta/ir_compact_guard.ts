// A compacted unit shares one empty map per side-table type (`irCompact`, compiler/ir.vl), so a
// write to an `IrFn` map field after its unit is kept would land in every unit holding it. The
// files that run on kept units write none: no index-assign, `set`, `delete` or `clear` on any map
// field. Every map field of `IrFn` is listed here, so a new one has to be classified. The runtime
// half is `irSharedEmptiesHeld`, checked after each lowering. No assertion library, per CLAUDE.md.

import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
const ROOT = new URL("../../../", import.meta.url);

// Every map-typed field of `IrFn`: written by the builder and the passes, before a unit is kept.
const MAP_FIELDS = [
  "irBoxRetagged",
  "irCloFieldRetag",
  "irFactInt",
  "irFactKidTy",
  "irFactTy",
  "irGlobalAt",
  "irGlobalHeld",
  "irGlobalStoreTy",
  "irIdxRowAt",
  "irInlEff",
  "irInlStmt",
  "irInlTemp",
  "irLocalAt",
  "irPushRecv",
  "irReadAgain",
  "irReadBoxed",
  "irReadElem",
  "irReadField",
  "irReadOpt",
  "irReadVar",
  "irRecHeap",
  "irRepValtype",
  "irRowOpens",
  "irRowRep",
  "irSiteArmAt",
  "irSkipBase",
  "irSpanEnds",
  "irSpansAt",
  "irSpreadPair",
  "irStrViews",
  "irVarHeap",
  "irVarHeldIds",
  "irVarPlaceHeld",
  "irVarRow",
];

// The files that run on kept units: the lowering and the analysis rows banked at a claim.
const AFTER_KEEP = /^ir_(lower[a-z_]*|graph_rows|callgraph)\.vl$/;

const read = (p: string) => readFileSync(new URL(p, ROOT), "utf8");

// Each write to a map field in `src`, as `line: text`.
const writesIn = (src: string): string[] => {
  const f = MAP_FIELDS.join("|");
  const re = new RegExp(
    `\\.(${f})\\b(\\[[^\\]]*\\]\\s*=(?!=)|\\.(set|delete|clear)\\()`,
  );
  return src.split("\n").flatMap((l, i) =>
    re.test(l) && !/^\s*\/\//.test(l) ? [`${i + 1}: ${l.trim()}`] : []
  );
};

test("ir compact guard: every map field of IrFn is listed", () => {
  const src = read("compiler/ir.vl");
  const a = src.indexOf("export type IrFn = {");
  const b = src.indexOf("\n}\n", a);
  if (a < 0 || b < 0) {
    throw new Error("want `export type IrFn = {` in compiler/ir.vl");
  }
  const got = [...src.slice(a, b).matchAll(/^ {2}(ir[A-Za-z]+): \{\[/gm)].map((
    m,
  ) => m[1]).sort();
  const want = [...MAP_FIELDS].sort();
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    const extra = got.filter((x) => !want.includes(x));
    const gone = want.filter((x) => !got.includes(x));
    throw new Error(
      `want IrFn's map fields to be the listed ones\nunlisted: ${
        extra.join(", ") || "none"
      }\n` +
        `listed but gone: ${gone.join(", ") || "none"}`,
    );
  }
});

test("ir compact guard: nothing that runs on a kept unit writes a map field", () => {
  const files = [...readdirSync(new URL("compiler/", ROOT), { withFileTypes: true })]
    .map((e) => e.name)
    .filter((n) => AFTER_KEEP.test(n))
    .sort();
  if (!files.includes("ir_lower.vl")) {
    throw new Error(`want ir_lower.vl among ${files.join(", ")}`);
  }
  const bad = files.flatMap((n) =>
    writesIn(read(`compiler/${n}`)).map((w) => `${n}:${w}`)
  );
  if (bad.length) {
    throw new Error(
      `want no write to an IrFn map field after keep, got:\n  ${
        bad.join("\n  ")
      }`,
    );
  }
});

test("ir compact guard: the scan sees each kind of write (fault control)", () => {
  const planted = [
    "  lw.irReadVar[ix] = v",
    "  f.irSpansAt.set(id, at)",
    "  lw.irRowOpens.delete(k)",
    "  lw.irReadAgain.clear()",
  ];
  const quiet = [
    "  if lw.irReadVar[ix] == v { }",
    "  // lw.irReadVar[ix] = v",
    "  const r = lw.irReadOpt[ix]",
  ];
  const got = writesIn(planted.join("\n"));
  if (got.length !== planted.length) {
    throw new Error(
      `want ${planted.length} planted writes seen, got ${got.length}: ${
        got.join(" | ")
      }`,
    );
  }
  const noise = writesIn(quiet.join("\n"));
  if (noise.length) {
    throw new Error(
      `want no read counted as a write, got: ${noise.join(" | ")}`,
    );
  }
});
