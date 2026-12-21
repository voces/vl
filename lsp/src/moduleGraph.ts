// The LSP's view of the workspace as a module graph. The wasm checker resolves and checks
// imports itself; this file supplies what it reads and maps its answers to editor locations:
// the module reader (open buffers over disk, `std:` via `withStd`), `file://` and `vl-std:`
// URIs, the workspace `.vl` crawl, cross-file find-references and the unused-export hints.
// `node:fs` loads lazily so tests can inject a reader.

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { STD_SOURCES } from "../../std/embedded.ts";
import { isStdKey } from "./editorText.ts";
import type { VLDiagnostic, VLRange } from "../../compiler/diagnostics.ts";
import type { WasmChecker, WasmModuleSurface } from "./wasmChecker.ts";

// The part of the LSP `TextDocuments` manager the reader needs; structural so tests can pass
// a stand-in without `vscode-languageserver`.
export type OpenDocuments = {
  get(uri: string): { getText(): string } | undefined;
};

// ---- file:// URI ↔ filesystem path -----------------------------------------

/**
 * A `file://` URI as a filesystem path, percent-decoded. Other URIs are returned unchanged
 * as opaque keys.
 */
export const uriToPath = (uri: string): string => {
  if (!uri.startsWith("file://")) return uri;
  let path = uri.slice("file://".length);
  // `file:///abs` → authority empty, path `/abs`. A non-empty authority (rare on
  // local files) is dropped — we only handle local files.
  const slash = path.indexOf("/");
  if (slash > 0) path = path.slice(slash);
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

/** Convert a filesystem path to a `file://` URI (percent-encoding each segment). */
export const pathToUri = (path: string): string => {
  const encoded = path.split("/").map((seg) => encodeURIComponent(seg)).join(
    "/",
  );
  return `file://${encoded}`;
};

// ---- std: module reads -------------------------------------------------------

/**
 * Wrap a {@link ModuleReader} so `std:` keys resolve as the CLI resolves them: first the
 * workspace's own `std/` (`getStdDir`, read through the inner reader so open buffers win),
 * then the generated embedded map (`std/embedded.ts`). Other keys pass through. `getStdDir`
 * is a thunk because the workspace root is known only after `onInitialize`.
 */
export const withStd = (
  read: ModuleReader,
  getStdDir?: () => string | undefined,
): ModuleReader =>
async (key: string): Promise<string | undefined> => {
  if (!isStdKey(key)) return read(key);
  const name = key.slice("std:".length);
  const stdDir = getStdDir?.();
  if (stdDir !== undefined) {
    const fromWorkspace = await read(`${stdDir}/${name}.vl`);
    if (fromWorkspace !== undefined) return fromWorkspace;
  }
  return STD_SOURCES[key];
};

// A `std:` key names no file, so a location in a std module uses the `vl-std:` scheme. The
// extension serves it read-only from the same embedded map the checker reads
// (`extension.ts`), so ranges match the source.

/** URI scheme for embedded std sources (`extension.ts` registers the provider). */
export const VL_STD_SCHEME = "vl-std";

/** `std:NAME` module key → `vl-std:/NAME.vl` (the content provider's URI form). */
export const stdKeyToUri = (key: string): string =>
  `${VL_STD_SCHEME}:/${key.slice("std:".length)}.vl`;

/** `vl-std:` URI path (`/NAME.vl`) → the `std:NAME` embedded-map key. */
export const stdUriPathToKey = (path: string): string =>
  `std:${path.replace(/^\//, "").replace(/\.vl$/, "")}`;

/**
 * The URI a location in module `key` opens, mirroring {@link withStd}'s precedence so the
 * opened text is the text the checker resolved against: a path key is `file://`; a `std:`
 * key is the workspace's `std/NAME.vl` when it exists, else a `vl-std:` URI.
 */
export const crossFileUriOf = (
  key: string,
  getStdDir?: () => string | undefined,
  exists: (path: string) => boolean = defaultExists,
): string => {
  if (!isStdKey(key)) return pathToUri(key);
  const stdDir = getStdDir?.();
  if (stdDir !== undefined) {
    const workspacePath = `${stdDir}/${key.slice("std:".length)}.vl`;
    if (exists(workspacePath)) return pathToUri(workspacePath);
  }
  return stdKeyToUri(key);
};

// ---- workspace ModuleReader -------------------------------------------------

/**
 * A {@link ModuleReader} over filesystem-path keys that prefers open document buffers
 * (looked up by `file://` URI) and falls back to disk. `std:` keys go through
 * {@link withStd}. `readDisk` is injectable for tests.
 */
export const makeWorkspaceReader = (
  documents: OpenDocuments,
  readDisk: (path: string) => string | undefined = defaultReadDisk,
  getStdDir?: () => string | undefined,
): ModuleReader =>
  withStd((key: string): string | undefined => {
    // 1. Open buffer (unsaved edits win over disk).
    const open = documents.get(pathToUri(key));
    if (open) return open.getText();
    // 2. Disk fallback.
    return readDisk(key);
  }, getStdDir);

// `node:fs` loads through `require` at runtime, because this module is also bundled for the
// browser, where there is no `node:fs`. The result is cached.
type FsModule = { readFileSync(path: string, encoding: string): string };
// The server bundle's banner (`lsp/scripts/build.ts`) defines `require`. Elsewhere it is
// absent and the injected reader is used.
declare const require: ((id: string) => unknown) | undefined;
let fsModule: FsModule | undefined;
const loadFs = (): FsModule | undefined => {
  if (fsModule) return fsModule;
  if (typeof require !== "function") return undefined;
  try {
    // Assembled at runtime so the browser bundle does not see a static `node:fs` reference.
    const spec = "node:" + "fs";
    fsModule = require(spec) as FsModule;
    return fsModule;
  } catch {
    return undefined;
  }
};

const defaultReadDisk = (path: string): string | undefined => {
  try {
    const fs = loadFs();
    return fs ? fs.readFileSync(path, "utf8") : undefined;
  } catch {
    return undefined; // missing/unreadable → the resolver reports it as unresolvable
  }
};

// Where an imported name is declared in its exporting module (from
// `importedNameSources`, shaped by `server.ts`'s `toCrossFileSource`).

/** A resolved cross-file source location: the exporting module + decl range. */
export type CrossFileSource = {
  /** The exporting module's filesystem key (what `modResolveSpecifier` produced). */
  key: string;
  /** The exporting module's `file://` URI (for an LSP `Location` / xref link). */
  uri: string;
  /** The export declaration's range, in 0-based LSP coordinates. */
  range: VLRange;
};

// The workspace `.vl` crawl behind `crossFileReferences` and the unused-export pass. It reads
// at most MAX_DISK_FILES files and never descends SKIP_DIRS. Without a workspace root,
// `detectProjectRoot` walks up from the defining module to the nearest directory holding a
// WORKSPACE_SENTINELS entry, at most ROOT_WALK_LIMIT levels, else the module's own directory.

/** Maximum `.vl` files read in a single on-disk crawl (cost bound). */
export const MAX_DISK_FILES = 500;

/** Dirs never descended during the workspace crawl: `vl check`'s skips (`cliSkipDir`,
 * compiler/cli_util.vl) plus `.claude`, whose agent worktrees are copies of the project. */
const SKIP_DIRS = new Set([".git", "node_modules", ".claude"]);

/**
 * Files marking the workspace the crawl starts from. A module's own root is `projectRootFor`
 * (vlRoot.ts), found by the language's markers.
 */
export const WORKSPACE_SENTINELS = ["deno.json", "package.json", ".git"];

/** Maximum number of directory levels to walk up when detecting the project root. */
const ROOT_WALK_LIMIT = 6;

/**
 * The nearest ancestor of `fromPath` holding a {@link WORKSPACE_SENTINELS} entry, within
 * {@link ROOT_WALK_LIMIT} levels, else `fromPath`'s directory. No trailing slash.
 */
export const detectProjectRoot = (
  fromPath: string,
  listDir: (dir: string) => string[] = defaultListDir,
): string => {
  // Start from the directory containing `fromPath`.
  let dir = fromPath.includes("/") ? fromPath.slice(0, fromPath.lastIndexOf("/")) : fromPath;
  for (let i = 0; i < ROOT_WALK_LIMIT; i++) {
    const entries = listDir(dir);
    if (WORKSPACE_SENTINELS.some((s) => entries.includes(s))) return dir;
    // Walk up one level.
    const parent = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : dir;
    if (parent === dir) break; // filesystem root — stop
    dir = parent;
  }
  // No sentinel found: use the immediate parent of `fromPath`.
  return fromPath.includes("/") ? fromPath.slice(0, fromPath.lastIndexOf("/")) : fromPath;
};

/** Every `.vl` file under `root` outside {@link SKIP_DIRS}, at most {@link MAX_DISK_FILES}. */
export const enumerateWorkspaceFiles = (
  root: string,
  listDir: (dir: string) => string[] = defaultListDir,
  isDir: (path: string) => boolean = defaultIsDir,
): string[] => {
  const results: string[] = [];
  const stack: string[] = [root];
  while (stack.length > 0 && results.length < MAX_DISK_FILES) {
    const dir = stack.pop()!;
    let entries: string[];
    try {
      entries = listDir(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (results.length >= MAX_DISK_FILES) break;
      const fullPath = `${dir}/${entry}`;
      if (isDir(fullPath)) {
        if (!SKIP_DIRS.has(entry)) stack.push(fullPath);
      } else if (entry.endsWith(".vl")) {
        results.push(fullPath);
      }
    }
  }
  return results;
};

// Node:fs helpers for directory listing and stat, loaded lazily via the same
// `createRequire`-based `require` that `defaultReadDisk` uses (see above).
type FsModuleExt = FsModule & {
  readdirSync(path: string): string[];
  statSync(path: string): { isDirectory(): boolean };
};
let fsModuleExt: FsModuleExt | undefined;
const loadFsExt = (): FsModuleExt | undefined => {
  if (fsModuleExt) return fsModuleExt;
  if (typeof require !== "function") return undefined;
  try {
    const spec = "node:" + "fs";
    fsModuleExt = require(spec) as FsModuleExt;
    return fsModuleExt;
  } catch {
    return undefined;
  }
};

const defaultListDir = (dir: string): string[] => {
  try {
    const fs = loadFsExt();
    return fs ? fs.readdirSync(dir) : [];
  } catch {
    return [];
  }
};

const defaultIsDir = (path: string): boolean => {
  try {
    const fs = loadFsExt();
    return fs ? fs.statSync(path).isDirectory() : false;
  } catch {
    return false;
  }
};

// Does `path` exist on disk? (`crossFileUriOf`'s default `exists` — declared
// after `loadFsExt`, referenced lazily via the default-parameter expression.)
const defaultExists = (path: string): boolean => {
  try {
    const fs = loadFsExt();
    if (!fs) return false;
    fs.statSync(path);
    return true;
  } catch {
    return false;
  }
};

// Cross-file find-references searches the current file, other open documents and the crawled
// files that are not open (open text wins). A symbol's identity across files is its canonical
// export, `(exportingKey, exportedName)`: the cursor resolves to it, then each file's
// occurrences of whatever local name denotes it are collected. Purely local symbols skip the
// crawl.

/** A located reference: the document URI + the occurrence's 0-based range. */
export type CrossFileReference = { uri: string; range: VLRange };

/** One open document the references search ranges over. */
export type OpenDocument = { uri: string; text: string };

/**
 * The canonical export a symbol denotes: declaring module, exported name, and the name's
 * 1-based line and col (the `target` of `WasmChecker.referencesInEntry`).
 */
type CanonicalExport = {
  key: string;
  exportedName: string;
  declLine: number; // 1-based native line of the decl name
  declCol: number; // 0-based column of the decl name
};

/**
 * The canonical export of `name` in `entryKey`, or `undefined` for a non-exported local or an
 * unresolvable import. With `at`, the checker's site-resolved declaration decides, which
 * tells apart same-named `self`-functions. Otherwise an imported name maps through
 * `importedNameSources`, and an exported local through the entry's `moduleSurface`.
 */
const canonicalExportOf = async (
  name: string,
  entrySource: string,
  entryKey: string,
  read: ModuleReader,
  wasmChecker: WasmChecker,
  at?: { line: number; character: number },
): Promise<CanonicalExport | undefined> => {
  const site = at === undefined
    ? undefined
    : await wasmChecker.definitionSiteAt(entrySource, entryKey, read, at.line, at.character);
  if (site !== undefined && site.key !== entryKey) {
    return {
      key: site.key,
      exportedName: site.name,
      declLine: site.line,
      declCol: site.range.start.character,
    };
  }
  const exports = () => wasmChecker.moduleSurface(entrySource, entryKey).exports;
  if (site !== undefined) {
    const exp = exports().find((e) =>
      e.name === site.name && e.declLine === site.line &&
      e.declCol === site.range.start.character
    );
    if (exp === undefined) return undefined;
    return { key: entryKey, exportedName: exp.name, declLine: exp.declLine, declCol: exp.declCol };
  }

  // Imported here? `importedNameSources` keys by the LOCAL alias and carries the
  // sibling key, the EXPORTED name, and the export's decl-name position.
  const sources = await wasmChecker.importedNameSources(entrySource, entryKey, read);
  const src = Object.hasOwn(sources, name) ? sources[name] : undefined;
  if (src !== undefined) {
    return {
      key: src.key,
      exportedName: src.exportedName,
      declLine: src.line,
      declCol: src.col,
    };
  }

  // Locally declared AND exported here? The entry's own surface lists its
  // exports with their decl-name positions.
  const exp = exports().find((e) => e.name === name);
  if (exp !== undefined) {
    return {
      key: entryKey,
      exportedName: exp.name,
      declLine: exp.declLine,
      declCol: exp.declCol,
    };
  }
  return undefined;
};

/**
 * Every reference to the canonical export of the symbol at the cursor, across the current
 * file, `openDocs` and `diskFiles`; a file in both is searched once, with its open text.
 * `undefined` when the symbol has no cross-module identity, so the caller stays single-file.
 * `at` resolves the symbol by the checker's answer at that site (see `canonicalExportOf`).
 */
export const crossFileReferences = async (
  name: string,
  entrySource: string,
  entryKey: string,
  openDocs: OpenDocument[],
  read: ModuleReader,
  wasmChecker: WasmChecker,
  includeDeclaration = true,
  diskFiles: string[] = [],
  at?: { line: number; character: number },
): Promise<CrossFileReference[] | undefined> => {
  const target = await canonicalExportOf(
    name,
    entrySource,
    entryKey,
    read,
    wasmChecker,
    at,
  );
  if (target === undefined) return undefined;

  // The current file plus the open documents, de-duplicated by module key.
  const docsByKey = new Map<string, OpenDocument>();
  docsByKey.set(entryKey, { uri: pathToUri(entryKey), text: entrySource });
  for (const d of openDocs) {
    const key = uriToPath(d.uri);
    if (!docsByKey.has(key)) docsByKey.set(key, d);
  }

  // Crawled files not already open. `read` returns open-buffer text when a file is open.
  for (const diskPath of diskFiles) {
    if (docsByKey.has(diskPath)) continue; // already covered by an open buffer
    const text = await read(diskPath);
    if (text === undefined) continue; // unreadable — skip
    docsByKey.set(diskPath, { uri: pathToUri(diskPath), text });
  }

  const refs: CrossFileReference[] = [];
  for (const [docKey, doc] of docsByKey) {
    // Each candidate checks as its own entry: a graph spans only what the entry imports, so a
    // reference in another importer shows only in that importer's check.
    const occs = await wasmChecker.referencesInEntry(doc.text, docKey, read, target);
    for (const occ of occs) {
      // Only the declaring module has a declaration occurrence.
      if (occ.isDecl && !includeDeclaration) continue;
      refs.push({ uri: doc.uri, range: occ.range });
    }
  }
  return refs;
};

// Unused-export hints: a debounced pass on save builds one use-map over the crawl, counting
// for each export `(moduleKey, name)` the importing modules and the same-file uses. An export
// with neither is dead; one used only in its own module has a redundant `export`. Struct
// fields are not graded, since structural typing lets any matching receiver use one.

/**
 * An export's reference counts: `cross` is the number of importing modules, `local` the
 * non-declaration uses in its own module.
 */
export type ExportRefCounts = { cross: number; local: number };

/** Per `(exportingModuleKey, exportedName)`, the reference counts from one project-wide pass. */
export type UnusedExportUseMap = Map<string, Map<string, ExportRefCounts>>;

/**
 * Build the use-map in one pass over `allFiles`. An `import { name }` counts as a cross
 * reference whether or not the importer uses it (`unused-import` covers that). Same-file
 * uses are the binding's references minus its declaration.
 */
export const buildUnusedExportUseMap = async (
  allFiles: string[],
  read: ModuleReader,
  wasmChecker: WasmChecker,
): Promise<UnusedExportUseMap> => {
  const useMap: UnusedExportUseMap = new Map();

  // Ensure a (moduleKey, exportName) entry exists (both counts at 0).
  const ensureEntry = (moduleKey: string, exportName: string): void => {
    let inner = useMap.get(moduleKey);
    if (inner === undefined) {
      inner = new Map();
      useMap.set(moduleKey, inner);
    }
    if (!inner.has(exportName)) inner.set(exportName, { cross: 0, local: 0 });
  };

  // Increment the cross-module import count for a (moduleKey, exportName) pair.
  const addCrossRef = (moduleKey: string, exportName: string): void => {
    const inner = useMap.get(moduleKey);
    if (inner === undefined) return; // exporter not yet seeded
    const counts = inner.get(exportName);
    if (counts === undefined) return;
    inner.set(exportName, { cross: counts.cross + 1, local: counts.local });
  };

  // Increment the same-file local use count for a (moduleKey, exportName) pair.
  const addLocalRef = (moduleKey: string, exportName: string): void => {
    const inner = useMap.get(moduleKey);
    if (inner === undefined) return; // exporter not yet seeded
    const counts = inner.get(exportName);
    if (counts === undefined) return;
    inner.set(exportName, { cross: counts.cross, local: counts.local + 1 });
  };

  // Read every source and its import/export surface up front; unreadable files are skipped.
  const sources = new Map<string, string>();
  const surfaces = new Map<string, WasmModuleSurface>();
  for (const filePath of allFiles) {
    const src = await read(filePath);
    if (src === undefined) continue;
    sources.set(filePath, src);
    surfaces.set(filePath, wasmChecker.moduleSurface(src, filePath));
  }

  // ── PASS 1: seed the use-map with every export declaration (counts {0,0}). ─
  for (const [filePath, surface] of surfaces) {
    for (const exp of surface.exports) ensureEntry(filePath, exp.name);
  }

  // Cross-module references: one per resolved import of the export.
  for (const surface of surfaces.values()) {
    for (const imp of surface.imports) addCrossRef(imp.key, imp.name);
  }

  // Same-file references: find-references on the declaration, minus the declaration itself.
  for (const [filePath, surface] of surfaces) {
    const source = sources.get(filePath)!;
    for (const exp of surface.exports) {
      // A re-export declares nothing here; the declaring module's row carries its uses.
      if (exp.origin !== "") continue;
      const refs = await wasmChecker.referencesAt(
        source,
        filePath,
        read,
        exp.declLine - 1, // native 1-based line → 0-based LSP line
        exp.declCol,
        true,
      );
      const localUses = Math.max(0, refs.length - 1);
      for (let n = 0; n < localUses; n++) addLocalRef(filePath, exp.name);
    }
  }

  return useMap;
};

/**
 * Hints for the exports of `entrySource` that `useMap` grades dead or redundant, to merge with
 * its other diagnostics. Dead (`cross == 0 && local == 0`) is `unused-export` on the name;
 * redundant (`cross == 0 && local > 0`) is `redundant-export` on the `export` keyword. Both are
 * `hint` severity tagged `unnecessary`.
 */
export const unusedExportHints = (
  entrySource: string,
  entryKey: string,
  useMap: UnusedExportUseMap,
  wasmChecker: WasmChecker,
): VLDiagnostic[] => {
  const hints: VLDiagnostic[] = [];
  const fileExports = useMap.get(entryKey);
  if (fileExports === undefined || fileExports.size === 0) return hints;

  // Exported name → its name range and its `export` keyword range, in LSP coordinates.
  const declRanges = new Map<string, VLRange>();
  const exportKwRanges = new Map<string, VLRange>();
  // A re-export is never hinted: there is no declaration to delete, and dropping `export`
  // would leave `{ a } from "dep"`, which is not a statement.
  const reExported = new Set<string>();
  const surface = wasmChecker.moduleSurface(entrySource, entryKey);
  for (const exp of surface.exports) {
    if (exp.origin !== "") {
      reExported.add(exp.name);
      continue;
    }
    if (declRanges.has(exp.name)) continue; // first decl wins
    const nameLine = exp.declLine > 0 ? exp.declLine - 1 : 0;
    declRanges.set(exp.name, {
      start: { line: nameLine, character: exp.declCol },
      end: { line: nameLine, character: exp.declCol + exp.name.length },
    });
    const kwLine = exp.kwLine > 0 ? exp.kwLine - 1 : 0;
    exportKwRanges.set(exp.name, {
      start: { line: kwLine, character: exp.kwCol },
      end: { line: kwLine, character: exp.kwCol + "export".length },
    });
  }

  for (const [exportName, counts] of fileExports) {
    const { cross, local } = counts;

    if (reExported.has(exportName)) continue; // not this module's declaration
    if (cross > 0) continue; // real export — used by another module, no hint

    if (local === 0) {
      // ── Fully dead: not imported, not locally used → grey the NAME. ─────────
      const range = declRanges.get(exportName);
      if (range === undefined) continue; // shouldn't happen; defensive
      hints.push({
        message: `Exported \`${exportName}\` is never used in the project`,
        severity: "hint",
        range,
        code: "unused-export",
        source: "vl",
        tags: ["unnecessary"],
      });
    } else {
      // ── Redundant export: locally used but never imported → grey the KEYWORD.
      const kwRange = exportKwRanges.get(exportName);
      if (kwRange === undefined) continue; // no keyword span captured; skip
      hints.push({
        message:
          `\`export\` is redundant — \`${exportName}\` is only used within this module, never imported`,
        severity: "hint",
        range: kwRange,
        code: "redundant-export",
        source: "vl",
        tags: ["unnecessary"],
      });
    }
  }

  return hints;
};
