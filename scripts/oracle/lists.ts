// The oracle's filed lists: `known.txt` (filed cells, refusals and gen_typed families) and
// `cases-known.txt` (tests/cases divergences), each one block of lines per mechanism. A `#` line
// documents the list and is not read.
// Kind: lib

import { readFileSync, writeFileSync } from "node:fs";
export const KNOWN = new URL("./known.txt", import.meta.url);
export const CASES_KNOWN = new URL("./cases-known.txt", import.meta.url);

// Every line of `file` but its blank and `#` lines; none when the file is missing.
export function listLines(file: URL): string[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return text.split("\n").filter((l) => l.trim() !== "" && !l.startsWith("#"));
}

// Rewrite `file` as its leading `#` header, then `lines`.
export function writeList(file: URL, lines: string[]): void {
  const head = readFileSync(file, "utf8").split("\n");
  const n = head.findIndex((l) => !l.startsWith("#"));
  writeFileSync(file, [...head.slice(0, n < 0 ? head.length : n), ...lines].join("\n") + "\n");
}
