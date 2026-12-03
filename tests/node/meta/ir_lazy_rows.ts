// A kept unit's lowering runs in the lazy frame its build left (`fbLazyRowsTake`, taken at the
// prebuild, and `fbLazyRowsPut`, compiler/emit_bytes.vl), so every table `fbResetLazyFrame`
// empties has to travel: one left behind is re-derived at the lowering, and a planner that opens
// slots then opens them twice. No assertion library, per CLAUDE.md.

import { readFileSync } from "node:fs";
import { test } from "node:test";
const ROOT = new URL("../../../", import.meta.url);
const src = readFileSync(new URL("compiler/emit_bytes.vl", ROOT), "utf8");

// The body of `export function <name>(` up to its closing `}` at column 0.
const body = (name: string): string => {
  const a = src.indexOf(`export function ${name}(`);
  const b = src.indexOf("\n}\n", a);
  if (a < 0 || b < 0) {
    throw new Error(
      `want \`export function ${name}(\` in compiler/emit_bytes.vl`,
    );
  }
  return src.slice(a, b);
};

// The globals a body assigns, as `name = ...` at the start of a line.
const assigned = (text: string): string[] =>
  [...text.matchAll(/^\s+([a-zA-Z_][A-Za-z0-9_]*) = /gm)]
    .map((m) => m[1])
    .filter((n) => !["listIdxScratchBase"].includes(n));

test("lazy rows: every table the lazy-frame reset empties travels with a kept unit", () => {
  const reset = assigned(body("fbResetLazyFrame"));
  const put = new Set(assigned(body("fbLazyRowsPut")));
  if (reset.length < 40) {
    throw new Error(
      `want the reset's ~45 tables, got ${reset.length}: ${reset.join(", ")}`,
    );
  }
  const missing = reset.filter((n) => !put.has(n));
  if (missing.length) {
    throw new Error(
      `want fbLazyRowsPut to restore every table fbResetLazyFrame empties\nmissing: ${
        missing.join(", ")
      }`,
    );
  }
});

test("lazy rows: the scan sees a table left behind (fault control)", () => {
  const reset = assigned(
    "export function r() {\n  liKinds = []\n  fitGrowFn = -1\n",
  );
  const put = new Set(
    assigned("export function p() {\n  liKinds = r.lrKinds\n"),
  );
  const missing = reset.filter((n) => !put.has(n));
  if (missing.join() !== "fitGrowFn") {
    throw new Error(
      `want fitGrowFn reported missing, got ${missing.join(", ") || "none"}`,
    );
  }
});
