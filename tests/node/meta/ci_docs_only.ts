// A DOCS-ONLY CHANGE STILL RUNS EVERY CHECK THAT READS A DOC.
//
// .github/actions/docs-only calls a change "docs-only" when every path is *.md or docs/**,
// and CI then skips the seed-backed jobs. The `ci` job runs .github/docs-checks.txt instead,
// so that list must name every test that reads a doc: a .ts one runs without the seed, a
// `*.test.vl` one on the published host and seed. A test "may read a doc" when a non-comment
// line names `docs/`, a `.md` file, or `git ls-files`; each such test is either listed or
// named below with the reason it is not a reader. No assertion library, per CLAUDE.md.

import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
const ROOT = new URL("../../..", import.meta.url).pathname;
const LIST = ".github/docs-checks.txt";

// Mentions a doc only in a failure message, or reads only .md fixtures it writes itself.
const NOT_READERS: Record<string, string> = {
  "tests/vl-opt/release_standalone.test.vl": "message",
  "tests/vl-opt/release_loops.test.vl": "message",
  "tests/vl-opt/release_melt.test.vl": "message",
  "tests/vl-opt/view_bounds_shape.test.vl": "message",
  "tests/vl-opt/gc_heap_shape.test.vl": "message",
  "tests/node/instance_state_leak.ts": "message",
  "tests/vl-scripts/memo_generation.test.vl": "message",
  "tests/vl-opt/opt_after_link.test.vl": "message",
  "tests/vl_scaling_shape_test.ts": "message",
  "tests/vl-opt/seed_gc_headroom.test.vl": "message",
  "tests/vl-scripts/inventory_ls.test.vl": "fixture",
  "tests/vl-scripts/seed_provenance.test.vl": "fixture",
  "tests/vl-scripts/survey_regrade_port.test.vl": "fixture",
  "tests/node/meta/ci_docs_only.ts":
    "this guard: reads only the list and ci.yml",
  "tests/node/meta/ci_proof.ts":
    "names the witness row's inventory paths as ci.yml text; reads no doc",
  "tests/vl-instruments/check_filed_witnesses.test.vl": "fixture",
  "tests/vl-opt/view_descriptor_melt.test.vl": "message",
  "tests/vl-scripts/arch_ratchets.test.vl": "fixture",
  "tests/vl-scripts/changelog_fold.test.vl": "fixture",
  "tests/vl-scripts/ci_needs.test.vl": "fixture",
  "tests/vl-scripts/comment_budget.test.vl": "fixture",
  "tests/vl-scripts/runtime_sites.test.vl":
    "lists tracked .ts/.js files, reads no doc",
  "tests/vl-scripts/seed_surface.test.vl": "fixture",
  "tests/vl-scripts/ts_allowlist.test.vl":
    "lists tracked .ts files, reads no doc",
  // Needs the seed, so the doc it reads is carved out of docs-only instead.
  "tests/vl-scripts/spec_examples.test.vl":
    "carved: docs/spec/ is not docs-only (.github/actions/docs-only)",
  "tests/vl/fmt_props.test.vl":
    "carved: docs/spec/ is not docs-only (.github/actions/docs-only)",
};

const MAY_READ = /docs(\/|\\\/)|\.md\b|ls-files/;
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
const SEEDED =
  /import\s*\{[^}]*\b(VL|COMPILER)\b[^}]*\}\s*from\s*"\.\/support\/(tree|vl)\.ts"|vl-compiler\.wasm/;

const read = (p: string) => readFileSync(`${ROOT}${p}`, "utf8");
const code = (p: string) =>
  read(p).split("\n").filter((l) => !COMMENT.test(l)).join("\n");

function sources(): string[] {
  const out: string[] = [];
  for (const e of readdirSync(`${ROOT}tests`, { withFileTypes: true })) {
    if (e.isFile() && e.name.endsWith("_test.ts")) out.push(`tests/${e.name}`);
  }
  for (
    const d of [
      "tests/support",
      "tests/node",
      "tests/node/support",
      "tests/node/meta",
    ]
  ) {
    for (const e of readdirSync(`${ROOT}${d}`, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith(".ts")) out.push(`${d}/${e.name}`);
    }
  }
  const walk = (d: string) => {
    for (const e of readdirSync(`${ROOT}${d}`, { withFileTypes: true })) {
      if (e.isDirectory() && d + "/" + e.name !== "tests/fixtures") {
        walk(`${d}/${e.name}`);
      } else if (e.isFile() && e.name.endsWith(".test.vl")) {
        out.push(`${d}/${e.name}`);
      }
    }
  };
  walk("tests");
  return out.sort();
}

const listed = read(LIST).split("\n").map((l) => l.trim()).filter((l) =>
  l !== "" && !l.startsWith("#")
);

test("every test that may read a doc is in the docs-only list or named as no reader", () => {
  const missing = sources().filter((p) =>
    MAY_READ.test(code(p)) && !listed.includes(p) && !(p in NOT_READERS)
  );
  if (missing.length > 0) {
    throw new Error(
      `want each in ${LIST} (a doc reader) or in NOT_READERS here, got neither for:\n  ` +
        missing.join("\n  ") +
        `\n  A reader that needs the seed cannot run on a docs-only change: carve the doc it reads` +
        ` out of the pattern in .github/actions/docs-only/action.yml instead.`,
    );
  }
});

test("every NOT_READERS entry still exists and still mentions a doc", () => {
  const stale = Object.keys(NOT_READERS).filter((p) => {
    try {
      return !MAY_READ.test(code(p));
    } catch {
      return true;
    }
  });
  if (stale.length > 0) {
    throw new Error(
      `want no stale NOT_READERS entries, got:\n  ${stale.join("\n  ")}`,
    );
  }
});

test("every docs-only check exists, needs no seed, and is not also a NOT_READERS entry", () => {
  const bad: string[] = [];
  for (const p of listed) {
    let src: string;
    try {
      src = read(p);
    } catch {
      bad.push(`${p}: no such file`);
      continue;
    }
    if (!p.endsWith(".test.vl") && SEEDED.test(src)) {
      bad.push(
        `${p}: uses the vl binary or the seed, which a docs-only run does not build`,
      );
    }
    if (p in NOT_READERS) bad.push(`${p}: listed and also named as no reader`);
  }
  if (listed.length === 0) bad.push(`${LIST}: lists no test`);
  if (bad.length > 0) {
    throw new Error(
      `want every ${LIST} entry runnable seedless, got:\n  ${bad.join("\n  ")}`,
    );
  }
});

test("the ci job runs the list when the change is docs-only", () => {
  const ci = read(".github/workflows/ci.yml");
  const step =
    /if: steps\.docs_check\.outputs\.docs_only == 'true'\n\s+run: \|\n\s+deno test [^\n]*\.github\/docs-checks\.txt[^\n]*\n\s+node [^\n]*--test [^\n]*\.github\/docs-checks\.txt/;
  if (!step.test(ci)) {
    throw new Error(
      `want a ci.yml step gated on docs_only == 'true' that runs ${LIST}, got none`,
    );
  }
});
