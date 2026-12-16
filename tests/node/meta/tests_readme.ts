// tests/README.md IS AN INDEX OF tests/, and an index nobody checks drifts. Every test root
// under tests/ (a directory holding `*.test.vl` files, and `node/`) must be named by a family
// row's backticked pattern in the README's first table column, and every such pattern must match
// a file. No assertion library, per CLAUDE.md: a failure is a `throw new Error` with want/got.

import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
const TESTS = new URL("../../", import.meta.url);
const readme = readFileSync(new URL("README.md", TESTS), "utf8");

// Directories under tests/ that hold data, not test roots.
const NOT_ROOTS = new Set(["cases", "fixtures", "support"]);

const patterns = new Set<string>();
for (const line of readme.split("\n")) {
  if (!line.startsWith("| `")) continue;
  const firstCell = line.split("|")[1] ?? "";
  for (const m of firstCell.matchAll(/`([^`]*\/[^`]*\.(?:test\.vl|ts))`/g)) patterns.add(m[1]);
}

// `**` is any run of path segments, `*` any run of characters within one.
const toRegExp = (glob: string): RegExp =>
  new RegExp(
    "^" +
      glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*\//g, "\u0000").replace(/\*/g, "[^/]*")
        .replace(/\u0000/g, "(?:.*/)?") + "$",
  );

// Every file under tests/<root>/, as a path relative to tests/.
const files: string[] = [];
const roots: string[] = [];
const walk = (rel: string) => {
  for (const e of readdirSync(new URL(rel, TESTS), { withFileTypes: true })) {
    if (e.isDirectory()) walk(`${rel}${e.name}/`);
    else if (e.isFile()) files.push(`${rel}${e.name}`);
  }
};
for (const e of readdirSync(TESTS, { withFileTypes: true })) {
  if (!e.isDirectory() || NOT_ROOTS.has(e.name)) continue;
  const before = files.length;
  walk(`${e.name}/`);
  const own = files.slice(before);
  if (e.name === "node" || own.some((f) => f.endsWith(".test.vl"))) roots.push(e.name);
}

test("every test root under tests/ has a family row in tests/README.md", () => {
  if (patterns.size === 0) throw new Error("tests/README.md has no family rows");
  const res = [...patterns].map(toRegExp);
  const orphans = roots.filter((r) => !files.some((f) => f.startsWith(`${r}/`) && res.some((re) => re.test(f))))
    .sort();
  if (orphans.length > 0) {
    throw new Error(
      `want every test root named by a family row in tests/README.md, got no row for:\n  ${orphans.join("\n  ")}`,
    );
  }
});

test("every family pattern in tests/README.md matches a file", () => {
  const dead = [...patterns].filter((p) => {
    const r = toRegExp(p);
    return !files.some((f) => r.test(f));
  });
  if (dead.length > 0) {
    throw new Error(`want each README pattern to match a file, got none for: ${dead.join(", ")}`);
  }
});
