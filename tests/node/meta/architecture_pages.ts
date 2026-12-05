// THE ARCHITECTURE SPEC NAMES CODE THAT EXISTS, AND STAYS A THREE-LEVEL TREE.
//
// docs/architecture/ is the compiler's implementation spec, one page per mechanism
// (docs/architecture/README.md §7). A page names its entry points as `path:name`; a rename
// that leaves the page behind turns the spec into fiction, so this test fails on any named
// declaration that no longer exists. It also holds the directory's shape: every page links
// to its parent, nothing is deeper than <id>/<topic>/<page>.md, and a page carries no
// inventory row id (bugs point at mechanisms; the spec never lists bugs).
// No assertion library, per CLAUDE.md.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { ROOT } from "../support/tree.ts";

const DIR = "docs/architecture";
// `compiler/x.vl:name`, `std/x.vl:name`, `scripts/a/b.rs:name`, in backticks.
const ENTRY = /`((?:compiler|std|scripts)\/[A-Za-z0-9_./-]+\.(?:vl|ts|rs|sh|mjs)):([A-Za-z_$][A-Za-z0-9_$]*)`/g;
const ROW_ID = /(?<![A-Za-z0-9_])D\d{3,5}(?![A-Za-z0-9_])/;

function pages(): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of readdirSync(`${ROOT}/${rel}`, { withFileTypes: true })) {
      const p = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && p.endsWith(".md")) out.push(p);
    }
  };
  walk(DIR);
  return out.sort();
}

function read(p: string): string {
  return readFileSync(`${ROOT}/${p}`, "utf8");
}

function isFile(p: string): boolean {
  try {
    return statSync(`${ROOT}/${p}`).isFile();
  } catch {
    return false;
  }
}

// A declaration of `name` at the top of a line: VL `function|const|let|type`, optionally
// exported; TypeScript/JS `function|const|let|class`; Rust `fn`; a shell `name()`.
function declares(src: string, name: string): boolean {
  const n = name.replace(/\$/g, "\\$");
  return new RegExp(
    `^\\s*(?:export\\s+)?(?:pub(?:\\([a-z]+\\))?\\s+)?(?:async\\s+)?(?:function|const|let|type|class|fn)\\s+${n}\\b|^${n}\\s*\\(\\)`,
    "m",
  ).test(src);
}

test("every entry point an architecture page names is a declaration that exists", () => {
  const faults: string[] = [];
  for (const p of pages()) {
    for (const m of read(p).matchAll(ENTRY)) {
      const [, path, name] = m;
      if (!isFile(path)) faults.push(`${p}: ${path} (named for ${name}) does not exist`);
      else if (!declares(read(path), name)) faults.push(`${p}: ${path} declares no \`${name}\``);
    }
  }
  if (faults.length) {
    throw new Error(`${faults.length} stale entry point(s):\n  ${faults.join("\n  ")}\n  want: each \`path:name\` declared in path\n  got: as above`);
  }
});

test("the architecture tree is at most <id>/<topic>/<page>.md deep, every page links up, every link resolves, and no page cites a row", () => {
  const faults: string[] = [];
  for (const p of pages()) {
    const depth = p.slice(DIR.length + 1).split("/").length; // README.md = 1
    if (depth > 3) faults.push(`${p}: deeper than ${DIR}/<id>/<topic>/<page>.md`);
    const text = read(p);
    if (p !== `${DIR}/README.md`) {
      const up = p.endsWith("/README.md") ? "../README.md" : "README.md";
      if (!text.includes(`](${up})`)) faults.push(`${p}: no link to its parent (${up})`);
    }
    for (const m of text.matchAll(/\]\(([^)#\s]+\.md)(?:#[^)]*)?\)/g)) {
      const target = m[1];
      if (/^[a-z]+:/.test(target)) continue;
      const from = p.slice(0, p.lastIndexOf("/"));
      const parts = `${from}/${target}`.split("/");
      const norm: string[] = [];
      for (const seg of parts) {
        if (seg === "..") norm.pop();
        else if (seg !== "." && seg !== "") norm.push(seg);
      }
      if (!isFile(norm.join("/"))) faults.push(`${p}: link to ${target} resolves to nothing`);
    }
    const row = ROW_ID.exec(text);
    if (row) faults.push(`${p}: cites inventory row ${row[0]}; a page names mechanisms, never rows`);
  }
  if (faults.length) {
    throw new Error(`${faults.length} shape fault(s):\n  ${faults.join("\n  ")}\n  want: a three-level tree of linked pages with no row ids\n  got: as above`);
  }
});
