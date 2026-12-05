// EVERY SPEC RULE HAS A ROW IN THE COVERAGE TABLE, AND EACH ROW NAMES A MECHANISM THAT EXISTS.
//
// docs/architecture/spec-coverage.md maps each rule anchor of docs/spec/ to the mechanism that
// implements it. A new rule with no row, or a row whose rule was renumbered away, fails here, so
// the map cannot silently fall behind the spec. A row's status must agree with where its
// mechanism lives: owned and partial name a level-1 page, planned a proposal, unowned a page or
// an id the coverage page lists under "To propose" (which leaves that list once it has a page),
// and review the std review. A row's link goes to its id's own page.
// The by-mechanism index must list exactly the rules the rows give each mechanism.
// No assertion library, per CLAUDE.md.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { ROOT } from "../support/tree.ts";

// Every chapter of docs/spec/, so a new chapter is covered without editing this test.
const NOT_CHAPTERS = new Set(["README.md", "OPEN-QUESTIONS.md", "REFERENCE-LANGUAGES.md"]);
const CHAPTERS = readdirSync(`${ROOT}/docs/spec`)
  .filter((f) => f.endsWith(".md") && !NOT_CHAPTERS.has(f))
  .map((f) => f.slice(0, -3));
const PAGE = "docs/architecture/spec-coverage.md";
const STATUSES = new Set(["owned", "partial", "planned", "unowned", "review"]);

function read(p: string): string {
  return readFileSync(`${ROOT}/${p}`, "utf8");
}

// `chapter#anchor` for every rule anchor (`<a id="t4-6"></a>**T4.6**`); section anchors carry no dash.
function specRules(): Set<string> {
  const out = new Set<string>();
  for (const ch of CHAPTERS) {
    for (const m of read(`docs/spec/${ch}.md`).matchAll(/<a id="([a-z]+[0-9]+-[^"]+)"><\/a>\*\*/g)) {
      out.add(`${ch}#${m[1]}`);
    }
  }
  return out;
}

// The level-1 pages the architecture README's mechanism table links outside proposals/, by id.
function builtMechanisms(): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of read("docs/architecture/README.md").matchAll(/^\| \[`([a-z-]+)`\]\(([^)]+)\) \|/gm)) {
    if (!m[2].startsWith("proposals/")) out.set(m[1], m[2]);
  }
  return out;
}

test("every spec rule anchor has exactly one coverage row, and every row's mechanism agrees with its status", () => {
  const page = read(PAGE);
  const rules = specRules();
  const built = builtMechanisms();
  const toPropose = new Set([...page.matchAll(/^\| `([a-z-]+)` \| /gm)].map((m) => m[1]));
  const seen = new Map<string, number>();
  const byRow = new Map<string, Set<string>>();
  const faults: string[] = [];
  const ROW = /^\| \[[^\]]+\]\(\.\.\/spec\/([a-z]+)\.md#([a-z0-9-]+)\) \| (.+?) \| ([a-z]+) \|$/gm;
  for (const m of page.matchAll(ROW)) {
    const [, ch, anchor, cell, status] = m;
    const key = `${ch}#${anchor}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (!rules.has(key)) faults.push(`${key}: a row for a rule the spec no longer has`);
    if (!STATUSES.has(status)) faults.push(`${key}: unknown status "${status}"`);
    const id = /`([a-z-]+)`/.exec(cell)?.[1];
    const proposal = id !== undefined && existsSync(`${ROOT}/docs/architecture/proposals/${id}.md`);
    const ok =
      status === "review"
        ? cell.includes("std-api-review.md")
        : status === "planned"
          ? proposal
          : status === "unowned"
            ? id !== undefined && (built.has(id) || proposal || toPropose.has(id))
            : id !== undefined && built.has(id);
    if (!ok) faults.push(`${key}: status ${status} with mechanism ${cell}`);
    const target = /\]\(([^)]+)\)/.exec(cell)?.[1];
    const want = id === undefined ? undefined : proposal ? `proposals/${id}.md` : built.get(id);
    if (target !== undefined && !target.startsWith("#") && status !== "review" && target !== want) {
      faults.push(`${key}: \`${id}\` links to ${target}, not its page ${want}`);
    }
    const mech = status === "review" ? "std-review" : (id ?? "?");
    if (!byRow.has(mech)) byRow.set(mech, new Set());
    byRow.get(mech)!.add(key);
  }
  for (const id of toPropose) {
    if (built.has(id) || existsSync(`${ROOT}/docs/architecture/proposals/${id}.md`)) {
      faults.push(`${id}: has a page, so it leaves To propose and its rows link the page`);
    }
  }
  for (const r of rules) {
    const n = seen.get(r) ?? 0;
    if (n !== 1) faults.push(`${r}: ${n} coverage rows`);
  }
  // The by-mechanism index lists, for each mechanism, exactly the rules its rows give it.
  const index = page.slice(page.indexOf('id="by-mechanism"'), page.indexOf('id="rules"'));
  const byIndex = new Map<string, Set<string>>();
  for (const line of index.split("\n").filter((l) => l.startsWith("| ") && l.includes("../spec/"))) {
    const cells = line.split(" | ");
    const mech = cells[0].includes("std-api-review.md") ? "std-review" : (/`([a-z-]+)`/.exec(cells[0])?.[1] ?? "?");
    const keys = [...cells[1].matchAll(/\.\.\/spec\/([a-z]+)\.md#([a-z0-9-]+)/g)].map((m) => `${m[1]}#${m[2]}`);
    byIndex.set(mech, new Set(keys));
  }
  for (const mech of new Set([...byRow.keys(), ...byIndex.keys()])) {
    const a = [...(byRow.get(mech) ?? [])].sort().join(" ");
    const b = [...(byIndex.get(mech) ?? [])].sort().join(" ");
    if (a !== b) faults.push(`by-mechanism index for ${mech} disagrees with the rule rows:\n    rows:  ${a}\n    index: ${b}`);
  }
  if (faults.length) {
    throw new Error(
      `${faults.length} coverage fault(s):\n  ${faults.join("\n  ")}\n  want: one row per spec rule, mechanism consistent with status\n  got: as above`,
    );
  }
});
