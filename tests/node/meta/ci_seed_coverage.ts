// CI coverage guard for SEED-BACKED tests.
//
// A test that loads the compiled seed (`build/vl-compiler.wasm`) self-ignores
// when the seed is absent — the convention that lets the whole suite run on a
// fresh clone. The `ci` job runs `deno task test` but never builds a seed, so
// every such test SKIPS there; only the `ci-native` job builds a seed. Therefore
// a seed-backed test runs in CI iff `ci-native` runs it — either by the
// auto-discovered globs (`selfhost_native_*_test.ts` / `vl_*_test.ts`) or by
// being named explicitly in a `ci-native` step.
//
// Nothing structural ties the two together, so a seed-backed test whose name
// matches no glob and appears in no step executes NOWHERE in CI and silently
// rots (it passes `deno task test` by self-ignoring). This guard closes that
// hole: it fails — in the `ci` job, no seed needed (a pure file scan) — the
// moment such a test exists. Wire a new seed-backed test into `ci-native`
// (preferably via the `vl_*`/`selfhost_native_*` naming) and this goes green.

import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { ROOT } from "../support/tree.ts";

const TESTS_DIR = `${ROOT}/tests`;
const CI_YML = `${ROOT}/.github/workflows/ci.yml`;

// This guard mentions the seed path + scan markers as needles, so exclude it
// from its own scan.
const SELF = "ci_seed_coverage_test.ts";

// The module that DEFINES the seed path for the whole suite. It is not itself
// seed-backed — naming a path is not reading it — and it is excluded below for
// the same reason this file excludes itself. The assertion in the test keeps the
// exclusion honest: if the definition ever moves, this stops pointing at it.
const TREE = "tree.ts";

// A file NAMES the seed by the literal path or by `COMPILER`, the constant
// tests/support/tree.ts derives it as. Before that constant existed every spawner
// spelled the path itself; a rule reading only the literal now sees almost none
// of them, which is a detector going quiet rather than a tree getting cleaner.
const namesSeed = (src: string): boolean =>
  src.includes("vl-compiler.wasm") || /\bCOMPILER\b/.test(src);

// A file is seed-backed if it NAMES the seed AND gates on its presence (the
// `statSync`/`exists(`/`seedPresent(` self-ignore). Both must hold so a passing
// mention (e.g. a comment) doesn't count.
const isSeedBacked = (src: string): boolean =>
  namesSeed(src) &&
  (src.includes("statSync") || src.includes("exists(") ||
    src.includes("seedPresent("));

// A test whose driver lives in `tests/support/` INHERITS its seed-backing. The
// corpus-oracle shards are three lines each (`registerCorpusOracle(k, n)`) and
// mention neither the seed nor a stat, so on the source test alone every one of
// them would read as pure — and a shard that runs nowhere in CI is exactly the
// hole this guard exists to close.
//
// It has to be the IMPORT SPECIFIER and not a mention: `tests/node/meta/module_gate_agreement.ts`
// names `tests/support/casesWasmOracle.ts` as a string it READS, and a `.includes`
// rule called that pure test seed-backed and failed the guard.
const seedBackedSupport = (): RegExp[] => {
  const out: RegExp[] = [];
  for (const entry of readdirSync(`${TESTS_DIR}/support`, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    if (entry.name === TREE) continue;
    const src = readFileSync(`${TESTS_DIR}/support/${entry.name}`, "utf8");
    if (!isSeedBacked(src)) continue;
    const spec = entry.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out.push(new RegExp(`from\\s+"[^"]*support/${spec}"`));
  }
  return out;
};

// The two auto-discovery globs `ci-native` runs (see ci.yml's native-suites step).
const coveredByGlob = (name: string): boolean =>
  /^selfhost_native_.*_test\.ts$/.test(name) || /^vl_.*_test\.ts$/.test(name);

test("ci-seed-coverage: every seed-backed test runs in ci-native (glob or explicit)", () => {
  const ci = readFileSync(CI_YML, "utf8");

  const support = seedBackedSupport();
  const seedBacked: string[] = [];
  for (const entry of readdirSync(TESTS_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith("_test.ts")) continue;
    if (entry.name === SELF) continue;
    const src = readFileSync(`${TESTS_DIR}/${entry.name}`, "utf8");
    const viaSupport = support.some((re) => re.test(src));
    if (isSeedBacked(src) || viaSupport) seedBacked.push(entry.name);
  }

  if (seedBacked.length === 0) {
    throw new Error(
      "found no seed-backed tests — the detection heuristic likely broke; " +
        "verify it still matches the seed self-ignore convention",
    );
  }
  if (support.length === 0) {
    throw new Error(
      "found no seed-backed module under tests/support/ — the inheritance rule " +
        "above matches nothing, so a shard whose driver lives there would read " +
        "as pure. Verify the detection still matches the self-ignore convention.",
    );
  }
  if (!readFileSync(`${TESTS_DIR}/support/${TREE}`, "utf8").includes("vl-compiler.wasm")) {
    throw new Error(
      `tests/support/${TREE} no longer defines the seed path, so excluding it ` +
        `from the support scan excludes nothing. Point TREE at whichever module ` +
        `defines it now, or drop the exclusion.`,
    );
  }

  const uncovered = seedBacked.filter(
    (name) => !coveredByGlob(name) && !ci.includes(name),
  );

  if (uncovered.length > 0) {
    throw new Error(
      `these seed-backed tests run NOWHERE in CI (they self-ignore in the \`ci\` ` +
        `job for want of a seed, and ci-native runs neither glob nor an explicit ` +
        `mention of them):\n  ${uncovered.join("\n  ")}\n\n` +
        `Wire each into the ci-native job (.github/workflows/ci.yml) — give it a ` +
        `\`vl_*\`/\`selfhost_native_*\` name to be auto-discovered, or add it to a ` +
        `seed-backed step explicitly.`,
    );
  }
});
