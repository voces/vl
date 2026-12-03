// The oracle's filed lists are directories of one file per row or family (scripts/oracle/lists.ts),
// so two changes filing different rows never conflict. A single-file list beside one would be read
// by nothing, and a line in another key's file would put that conflict back.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { test } from "node:test";
import { CASES_KNOWN_DIR, KNOWN_DIR, listFile } from "../../scripts/oracle/lists.ts";

const txt = (dir: URL): string[] =>
  [...readdirSync(dir, { withFileTypes: true })].filter((e) => e.isFile() && e.name.endsWith(".txt")).map((e) => e.name).sort();
const lines = (dir: URL, f: string): string[] =>
  readFileSync(new URL(f, dir), "utf8").split("\n").filter((l) => l.trim() !== "" && !l.startsWith("#"));

test("oracle lists: no single-file list remains beside its directory", () => {
  for (const f of ["known.txt", "cases-known.txt"]) {
    let found = true;
    try {
      statSync(new URL(`../../scripts/oracle/${f}`, import.meta.url));
    } catch {
      found = false;
    }
    if (found) throw new Error(`scripts/oracle/${f} exists: its lines go in scripts/oracle/${f.replace(".txt", "/")}, one file per row`);
  }
});

test("oracle lists: each known/ file is one row's, D<id>.txt", () => {
  for (const f of txt(KNOWN_DIR)) {
    const row = f.match(/^(D\d+)\.txt$/)?.[1];
    if (!row) throw new Error(`known/${f}: want D<id>.txt`);
    for (const l of lines(KNOWN_DIR, f)) {
      const own = l.match(/^(?:fnval\s+)?(D\d+)\b/)?.[1];
      if (own && own !== row) throw new Error(`known/${f}: the line \`${l.slice(0, 60)}\` is ${own}'s`);
    }
  }
});

test("oracle lists: each cases-known/ line is in its family's file", () => {
  for (const f of txt(CASES_KNOWN_DIR)) {
    for (const l of lines(CASES_KNOWN_DIR, f)) {
      const family = (l.split("\t")[2] ?? "").split(" ")[0];
      if (listFile(family) !== f) throw new Error(`cases-known/${f}: the line for family \`${family}\` belongs in ${listFile(family)}`);
    }
  }
});
