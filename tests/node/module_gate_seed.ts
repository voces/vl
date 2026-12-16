// The module-arming gate as the JS hosts read it: the seed's `srcNeedsModules` export over the
// staged entry (compiler/cli_util.vl's `cliNeedsModules`). The LSP, the playground and the
// censuses call it instead of a TS copy, so it answers every row of the shared table
// `tests/fixtures/module-gate-cases.tsv` here. The table's `native` column, and the Rust host's
// mirror, are graded by tests/vl/module_gate.test.vl. Seed-backed: skipped without a seed.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMPILER, ROOT } from "./support/tree.ts";
import { SEED_SKIP } from "./support/vl.ts";

type Exports = Record<string, (...args: number[]) => number>;

const unescape = (s: string): string =>
  s.replace(/\\([\\nt])/g, (_, c: string) => (c === "n" ? "\n" : c === "t" ? "\t" : "\\"));
const rows = readFileSync(`${ROOT}/tests/fixtures/module-gate-cases.tsv`, "utf8")
  .split("\n")
  .filter((l) => l !== "" && !l.startsWith("#"))
  .map((l) => {
    const [name, arms, , source] = l.split("\t");
    return { name, arms: arms === "true", source: unescape(source) };
  });

let exp: Exports | undefined;
const seed = (): Exports => {
  if (exp === undefined) {
    const m = new WebAssembly.Module(readFileSync(COMPILER));
    exp = new WebAssembly.Instance(m, {}).exports as unknown as Exports;
  }
  return exp;
};

// The gate's answer for `source`, staged as every JS host stages it: `srcReset`, then `srcPush`.
const gate = (source: string): boolean => {
  const e = seed();
  if (typeof e.srcNeedsModules !== "function") {
    throw new Error("the seed exports no `srcNeedsModules`");
  }
  e.srcReset();
  for (const ch of source) e.srcPush(ch.codePointAt(0)!);
  return e.srcNeedsModules() !== 0;
};

test("module-gate-seed: srcNeedsModules answers every row of the shared table", { skip: SEED_SKIP }, () => {
  const bad: string[] = [];
  for (const r of rows) {
    const got = gate(r.source);
    if (got !== r.arms) bad.push(`"${r.name}": want ${r.arms}, got ${got}`);
  }
  if (bad.length > 0) throw new Error(`srcNeedsModules disagrees:\n  ${bad.join("\n  ")}`);
});

// Each arming reason on its own, and the spellings that must never arm: a hole arms in a plain
// string as in a template; a bare `{` or a `${` in a string is data; a home-module method call
// arms, a non-home one or an uncalled reference does not.
test("module-gate-seed: each arming reason arms alone, and data never arms", { skip: SEED_SKIP }, () => {
  const cases: [string, boolean][] = [
    ['export { a } from "./x"\n', true],
    ['print("v=\\{x}")\n', true],
    ['print("{plain}")\n', false],
    ['print("${x}")\n', false],
    ["xs.includes(2)\n", true],
    ['"a"\n  .split(",")\n', true],
    ["p.area()\n", false],
    ["xs.includes\n", false],
  ];
  for (const [src, want] of cases) {
    const got = gate(src);
    if (got !== want) throw new Error(`srcNeedsModules(${JSON.stringify(src)}): want ${want}, got ${got}`);
  }
});

// The staged source is the one the gate reads: a check of an importing entry then a plain one
// (and the reverse) on one instance answers each for its own text.
test("module-gate-seed: the gate reads the entry staged now, not the previous one", { skip: SEED_SKIP }, () => {
  const imp = 'import { a } from "./x"\nprint(a)\n';
  const plain = "print(1)\n";
  const seq: [string, boolean][] = [[imp, true], [plain, false], [plain, false], [imp, true]];
  for (const [src, want] of seq) {
    if (gate(src) !== want) throw new Error(`stale gate: ${JSON.stringify(src)} answered ${!want}`);
  }
});
