// The LSP's view of the workspace as a module graph. The wasm checker resolves and checks
// imports itself; this file supplies what it reads and maps its answers to editor locations:
// the module reader (open buffers over disk, `std:` via `withStd`), `file://` and `vl-std:`
// URIs, the workspace `.vl` crawl, cross-file find-references and the unused-export hints.
// `node:fs` loads lazily so tests can inject a reader.

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { STD_SOURCES } from "../../std/embedded.ts";
import { isStdKey } from "./editorText.ts";
import type { VLDiagnostic, VLRange } from "../../compiler/diagnostics.ts";
import type { WasmChecker, WasmDefinitionSite, WasmExportTarget, WasmModuleSurface } from "./wasmChecker.ts";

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
type FsModule = {
  readFileSync(path: string, encoding: string): string;
  readdirSync(path: string): string[];
  statSync(path: string): { isDirectory(): boolean };
};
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

const defaultListDir = (dir: string): string[] => {
  try {
    const fs = loadFs();
    return fs ? fs.readdirSync(dir) : [];
  } catch {
    return [];
  }
};

const defaultIsDir = (path: string): boolean => {
  try {
    const fs = loadFs();
    return fs ? fs.statSync(path).isDirectory() : false;
  } catch {
    return false;
  }
};

// `crossFileUriOf`'s default `exists`.
const defaultExists = (path: string): boolean => {
  try {
    const fs = loadFs();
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

/** The export a site-resolved declaration names. */
export const siteTarget = (site: WasmDefinitionSite): WasmExportTarget => ({
  key: site.key,
  exportedName: site.name,
  declLine: site.line,
  declCol: site.range.start.character,
});

/**
 * The canonical export of `name` in `entryKey`, or `undefined` for a non-exported local or an
 * unresolvable import. The checker's declaration for the site `at` decides, which tells apart
 * same-named `self`-functions. An import specifier has no site, so its name decides.
 */
const canonicalExportOf = async (
  name: string,
  entrySource: string,
  entryKey: string,
  read: ModuleReader,
  wasmChecker: WasmChecker,
  at?: { line: number; character: number },
): Promise<WasmExportTarget | undefined> => {
  const found = at === undefined
    ? undefined
    : await wasmChecker.definitionSiteAt(entrySource, entryKey, read, at.line, at.character);
  const site = found && siteTarget(found);
  if (site !== undefined && site.key !== entryKey) return site;
  if (site === undefined) {
    const imported = (await wasmChecker.importedNameSources(entrySource, entryKey, read))[name];
    if (imported !== undefined) return imported;
  }
  const exp = wasmChecker.moduleSurface(entrySource, entryKey).exports.find((e) =>
    site === undefined
      ? e.name === name
      : e.name === site.exportedName && e.declLine === site.declLine && e.declCol === site.declCol
  );
  return exp && { key: entryKey, exportedName: exp.name, declLine: exp.declLine, declCol: exp.declCol };
};

/**
 * The texts a cross-file search ranges over, by module key: `entry`, `openDocs`, then the
 * `diskFiles` not open. A file in both is searched once, with its open text.
 */
export const workspaceTexts = async (
  entryKey: string,
  entry: OpenDocument,
  openDocs: OpenDocument[],
  diskFiles: string[],
  read: ModuleReader,
): Promise<Map<string, OpenDocument>> => {
  const docs = new Map([[entryKey, entry]]);
  for (const d of openDocs) {
    const key = uriToPath(d.uri);
    if (!docs.has(key)) docs.set(key, d);
  }
  for (const path of diskFiles) {
    if (docs.has(path)) continue;
    const text = await read(path);
    if (text !== undefined) docs.set(path, { uri: pathToUri(path), text });
  }
  return docs;
};

/**
 * Every reference to the canonical export of the symbol at the cursor, across the current
 * file, `openDocs` and `diskFiles`. `undefined` when the symbol has no cross-module identity, so
 * the caller stays single-file. `at` is the cursor (see `canonicalExportOf`).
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
  const target = await canonicalExportOf(name, entrySource, entryKey, read, wasmChecker, at);
  if (target === undefined) return undefined;
  const entry = { uri: pathToUri(entryKey), text: entrySource };
  const refs: CrossFileReference[] = [];
  for (const [docKey, doc] of await workspaceTexts(entryKey, entry, openDocs, diskFiles, read)) {
    // Each candidate checks as its own entry: a graph spans only what the entry imports, so a
    // reference in another importer shows only in that importer's check.
    for (const occ of await wasmChecker.referencesInEntry(doc.text, docKey, read, target)) {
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
 * uses are the binding's references minus its declaration. Only the modules in `graded` get a
 * row, each at the cost of a check; the others are scanned for their imports. `between` runs before
 * each file, and its rejection ends the pass.
 */
export const buildUnusedExportUseMap = async (
  allFiles: string[],
  read: ModuleReader,
  wasmChecker: WasmChecker,
  graded: ReadonlySet<string> = new Set(allFiles),
  between: () => Promise<void> = () => Promise.resolve(),
): Promise<UnusedExportUseMap> => {
  // Every readable source with its import/export surface.
  const files = new Map<string, { source: string; surface: WasmModuleSurface }>();
  const useMap: UnusedExportUseMap = new Map();
  for (const key of allFiles) {
    await between();
    const source = await read(key);
    if (source === undefined) continue;
    const surface = wasmChecker.moduleSurface(source, key);
    files.set(key, { source, surface });
    if (surface.exports.length === 0 || !graded.has(key)) continue;
    useMap.set(key, new Map(surface.exports.map((e) => [e.name, { cross: 0, local: 0 }])));
  }
  for (const [key, { source, surface }] of files) {
    for (const imp of surface.imports) {
      const counts = useMap.get(imp.key)?.get(imp.name);
      if (counts !== undefined) counts.cross++;
    }
    if (!useMap.has(key)) continue;
    await between();
    for (const exp of surface.exports) {
      // A re-export declares nothing here; the declaring module's row carries its uses.
      if (exp.origin !== "") continue;
      const refs = await wasmChecker.referencesAt(source, key, read, exp.declLine - 1, exp.declCol, true);
      useMap.get(key)!.get(exp.name)!.local += Math.max(0, refs.length - 1);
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
  const fileExports = useMap.get(entryKey);
  if (fileExports === undefined) return [];
  const hints: VLDiagnostic[] = [];
  const seen = new Set<string>(); // the first declaration of a name wins
  for (const exp of wasmChecker.moduleSurface(entrySource, entryKey).exports) {
    const counts = fileExports.get(exp.name);
    // A re-export is never hinted: there is no declaration to delete, and dropping `export`
    // would leave `{ a } from "dep"`, which is not a statement.
    if (seen.has(exp.name) || exp.origin !== "" || counts === undefined || counts.cross > 0) continue;
    seen.add(exp.name);
    const dead = counts.local === 0;
    const line = Math.max(0, (dead ? exp.declLine : exp.kwLine) - 1);
    const from = dead ? exp.declCol : exp.kwCol;
    hints.push({
      message: dead
        ? `Exported \`${exp.name}\` is never used in the project`
        : `\`export\` is redundant — \`${exp.name}\` is only used within this module, never imported`,
      severity: "hint",
      range: {
        start: { line, character: from },
        end: { line, character: from + (dead ? exp.name : "export").length },
      },
      code: dead ? "unused-export" : "redundant-export",
      source: "vl",
      tags: ["unnecessary"],
    });
  }
  return hints;
};
