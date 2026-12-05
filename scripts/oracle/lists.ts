// The oracle's filed lists. Each is a directory of `*.txt` files, one per row or family, so two
// changes filing different rows never edit one file; a list is the union of its files' lines.
// `README.md` beside them documents the list and is not read.
// Kind: lib

import { readFileSync, readdirSync } from "node:fs";
export const KNOWN_DIR = new URL("./known/", import.meta.url);
export const CASES_KNOWN_DIR = new URL("./cases-known/", import.meta.url);

// Every line of every `*.txt` file in `dir`, files in name order, blank lines dropped; none when
// the directory is missing.
export function listLines(dir: URL): string[] {
  let names: string[];
  try {
    names = [...readdirSync(dir, { withFileTypes: true })].filter((e) => e.isFile() && e.name.endsWith(".txt")).map((e) => e.name).sort();
  } catch {
    return [];
  }
  return names.flatMap((n) => readFileSync(new URL(n, dir), "utf8").split("\n").filter((l) => l.trim() !== ""));
}

// The file a row or family's lines live in.
export function listFile(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") + ".txt";
}
