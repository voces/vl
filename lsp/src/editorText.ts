// Helpers shared by the VS Code server (`server.ts`) and the playground (`lspAdapter.ts`):
// pure text arithmetic over 0-based LSP coordinates, plus `stdExportSurfaces` over the checker.

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { STD_SOURCES } from "../../std/embedded.ts";
import type { LspRange, StdExportCandidate } from "./typeFeatures.ts";
import type { WasmChecker } from "./wasmChecker.ts";

// Whether `key` names a std module (the `std:` scheme).
export const isStdKey = (key: string): boolean => key.startsWith("std:");

// A reader resolving `std:` keys from the embedded map, passing other keys through.
export const wrapStdReader = (read: ModuleReader): ModuleReader => (key) =>
  isStdKey(key) ? STD_SOURCES[key] : read(key);

// The identifier immediately left of `character` on `line` (the `<name>.` receiver), or null.
export const wordEndingBefore = (
  line: string,
  character: number,
): string | null => {
  const isWordChar = (c: string) => /[A-Za-z0-9_]/.test(c);
  const end = character;
  let start = end;
  while (start > 0 && isWordChar(line[start - 1])) start--;
  if (start === end) return null;
  const word = line.slice(start, end);
  return /^[A-Za-z_]/.test(word) ? word : null;
};

// `text` without the character at 0-based (`line`, `col`): strips a trailing `.` so the
// receiver parses as a bare expression. A no-op out of range.
export const removeCharAt = (text: string, line: number, col: number): string => {
  const lines = text.split("\n");
  if (line < 0 || line >= lines.length) return text;
  const l = lines[line];
  if (col < 0 || col >= l.length) return text;
  lines[line] = l.slice(0, col) + l.slice(col + 1);
  return lines.join("\n");
};

// Per std module, the export surface `stdAutoImportCompletions` ranks over. `readSrc` lets the
// server read its workspace `std/` first (`undefined` takes the embedded source). `cache` holds
// each surface with the sources of the module's whole graph, so a std edit refreshes every
// surface that reads it.
export type StdSurfaceCache = Map<
  string,
  { srcs: [key: string, src: string][]; exports: StdExportCandidate[] }
>;

const SCOPE_KINDS = ["variable", "parameter", "function"] as const;

export const stdExportSurfaces = async (
  checker: WasmChecker,
  reader: ModuleReader,
  readSrc: (key: string) => Promise<string | undefined> | string | undefined,
  cache: StdSurfaceCache,
): Promise<Map<string, StdExportCandidate[]>> => {
  const out = new Map<string, StdExportCandidate[]>();
  const now = new Map<string, string>();
  for (const key of Object.keys(STD_SOURCES)) now.set(key, (await readSrc(key)) ?? STD_SOURCES[key]);
  for (const [key, src] of now) {
    const cached = cache.get(key);
    if (cached !== undefined && cached.srcs.every(([k, s]) => now.get(k) === s)) {
      out.set(key, cached.exports);
      continue;
    }
    const surface = checker.moduleSurface(src, key);
    const lastLine = src.split("\n").length - 1;
    const scope = await checker.scopeAt(src, key, reader, lastLine, 0).catch(
      () => [],
    );
    const byName = new Map(scope.map((b) => [b.name, b]));
    const exports: StdExportCandidate[] = surface.exports.map((e) => {
      // A re-export carries its origin instead of a type; `stdAutoImportCompletions` ranks on it.
      const b = e.origin === "" ? byName.get(e.name) : undefined;
      return {
        name: e.name,
        kind: b !== undefined ? SCOPE_KINDS[b.kind] ?? "function" : "function",
        detail: b !== undefined && b.type !== "" ? b.type : undefined,
        ...(e.origin === "" ? {} : { origin: e.origin }),
      };
    });
    const graph = new Set([key, ...checker.lastGraph()]);
    cache.set(key, { srcs: [...now].filter(([k]) => graph.has(k)), exports });
    out.set(key, exports);
  }
  return out;
};

/** The text of 0-based `line`, split on the terminators a `TextDocument` splits on. */
export const lineAt = (text: string, line: number): string => text.split(/\r\n|\r|\n/)[line] ?? "";

/** A word under the cursor: its range, and whether it follows a `.`, so names no lexical binding. */
export type WordAt = { word: string; range: LspRange; member: boolean };

/**
 * The identifier `[A-Za-z_][A-Za-z0-9_]*` straddling the 0-based `pos`, or undefined when the
 * cursor is on no word or on a numeric literal.
 */
export const wordAt = (text: string, pos: { line: number; character: number }): WordAt | undefined => {
  const line = lineAt(text, pos.line);
  const from = pos.character - /\w*$/.exec(line.slice(0, pos.character))![0].length;
  const word = /^\w*/.exec(line.slice(from))![0];
  if (!/^[A-Za-z_]/.test(word)) return undefined;
  return {
    word,
    range: {
      start: { line: pos.line, character: from },
      end: { line: pos.line, character: from + word.length },
    },
    member: /\.\s*$/.test(line.slice(0, from)),
  };
};
