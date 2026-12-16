// CI coverage guard for SEED-BACKED tests.
//
// A test that loads the compiled seed (`build/vl-compiler.wasm`) self-ignores
// when the seed is absent, so it runs in CI only where a seed-backed ci.yml step
// names it: ci-native runs `vl test` alone, so no Deno file is picked up by a glob.
// Nothing structural ties the two together, so a seed-backed test that appears in
// no step executes NOWHERE in CI and silently rots. This guard closes that hole: a
// pure file scan, it fails the moment such a test exists. Name a new seed-backed
// Deno test in a seed-backed ci.yml step and this goes green.

import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { ROOT } from "../support/tree.ts";

const TESTS_DIR = `${ROOT}/tests`;
const CI_YML = `${ROOT}/.github/workflows/ci.yml`;

// This guard mentions the seed path + scan markers as needles, so exclude it
// from its own scan.
const SELF = "ci_seed_coverage_test.ts";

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

test("ci-seed-coverage: every seed-backed test is named in a seed-backed ci.yml step", () => {
  const ci = readFileSync(CI_YML, "utf8");

  const seedBacked: string[] = [];
  for (const entry of readdirSync(TESTS_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith("_test.ts")) continue;
    if (entry.name === SELF) continue;
    const src = readFileSync(`${TESTS_DIR}/${entry.name}`, "utf8");
    if (isSeedBacked(src)) seedBacked.push(entry.name);
  }

  if (seedBacked.length === 0) {
    throw new Error(
      "found no seed-backed tests — the detection heuristic likely broke; " +
        "verify it still matches the seed self-ignore convention",
    );
  }
  const uncovered = seedBacked.filter(
    (name) => !ci.includes(name),
  );

  if (uncovered.length > 0) {
    throw new Error(
      `these seed-backed tests run NOWHERE in CI (they self-ignore in the \`ci\` ` +
        `job for want of a seed, and no ci.yml step names them):\n  ` +
        `${uncovered.join("\n  ")}\n\nName each in a seed-backed step of ` +
        `.github/workflows/ci.yml, or port it to \`vl test\`.`,
    );
  }
});
