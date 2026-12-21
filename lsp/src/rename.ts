// Rename symbol (D9.7): planning and edit assembly behind `prepareRename` and `rename`, free
// of `vscode-languageserver` and `node:fs` so tests drive it.
//
// `referencesAt` reports occurrences in every committed module at module-local positions, so it
// serves only bindings declared in the entry; everything else goes through the module-0
// `referencesInEntry`. Import specifiers have no symbol occurrence, so an import-statement scan
// finds and rewrites them, resolving specifiers with the compiler's resolver.
//
//   Cursor on…                              Renames…
//   a local, non-exported binding           its same-file occurrences
//   an exported declaration, a use, or      the exported name everywhere: the declaration,
//     the source side of an import            plain importers' uses, and every specifier's
//                                             source side (aliases and their uses stay)
//   an alias `y` of `import { x as y }`     the alias token and this file's uses of `y`
//
// Refused, since a wrong rename is worse than none: a binding declared in std (`isStdKey`);
// a file importing one export twice (plainly and aliased, or under two aliases), whose uses
// share one binding id; a new name that is not an identifier or is a hard or soft keyword
// (soft keywords re-parse as syntax in `for` headers, imports, `type N = new T`); and a
// specifier whose statement does not resolve.

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { isStdKey as isStdKeyDefault } from "./editorText.ts";
import type { WasmChecker } from "./wasmChecker.ts";
import {
  type LspRange,
  offsetToPos,
  VL_HARD_KEYWORDS,
  VL_SOFT_KEYWORDS,
} from "./typeFeatures.ts";
import { type OpenDocument, pathToUri, uriToPath } from "./moduleGraph.ts";

// ---- new-name validation -----------------------------------------------------

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Why `newName` cannot be a binding name, or `undefined`: it must match
 * `[A-Za-z_][A-Za-z0-9_]*` and be neither a hard nor a soft keyword.
 */
export const invalidNewNameReason = (newName: string): string | undefined => {
  if (!IDENT_RE.test(newName)) {
    return `'${newName}' is not a valid VL identifier ([A-Za-z_][A-Za-z0-9_]*)`;
  }
  if (VL_HARD_KEYWORDS.includes(newName)) {
    return `'${newName}' is a reserved keyword`;
  }
  if (VL_SOFT_KEYWORDS.includes(newName)) {
    return `'${newName}' is a contextual keyword (soft keyword) — a name with ` +
      `this spelling re-parses as syntax where the parser tests for it ` +
      `(for-headers, import specifiers, \`type N = new T\`, \`flat type\`)`;
  }
  return undefined;
};

// ---- cursor word extraction --------------------------------------------------

/**
 * The identifier straddling `character` on 0-based `line`, with its range (the
 * `prepareRename` placeholder). `undefined` off a word or on a number.
 */
export const wordRangeAt = (
  source: string,
  line: number,
  character: number,
): { word: string; range: LspRange } | undefined => {
  const text = source.split("\n")[line] ?? "";
  const isWordChar = (c: string) => /[A-Za-z0-9_]/.test(c);
  let start = character;
  let end = character;
  while (start > 0 && isWordChar(text[start - 1])) start--;
  while (end < text.length && isWordChar(text[end])) end++;
  if (start === end) return undefined;
  const word = text.slice(start, end);
  if (!/^[A-Za-z_]/.test(word)) return undefined; // numeric literal
  return {
    word,
    range: {
      start: { line, character: start },
      end: { line, character: end },
    },
  };
};

// ---- import specifier scan ---------------------------------------------------

import type { SpecResolver } from "./typeFeatures.ts";

/**
 * One import specifier: `sourceName`/`sourceRange` are the exported name (`x` in `x as y`),
 * `localName` the name bound here (with `localRange` only for an alias), and `key` the
 * statement's resolved module (`""` when unresolvable).
 */
export type ImportSpecifierToken = {
  sourceName: string;
  sourceRange: LspRange;
  localName: string;
  localRange: LspRange | undefined;
  key: string;
};

/**
 * Every import specifier in `source`, from statements starting a line (a commented or
 * string-embedded lookalike is skipped). Multi-line statements stay whole. A specifier not
 * shaped `name` or `name as local` is skipped.
 */
export const scanImportSpecifiers = (
  source: string,
  entryKey: string,
  resolve: SpecResolver,
): ImportSpecifierToken[] => {
  const out: ImportSpecifierToken[] = [];
  const stmtRe = /import\s*\{([^}]*)\}\s*from\s*"([^"]*)"/g;
  for (let m = stmtRe.exec(source); m !== null; m = stmtRe.exec(source)) {
    // Line-leading gate: only whitespace between the line start and `import`.
    const lineStart = source.lastIndexOf("\n", m.index - 1) + 1;
    if (source.slice(lineStart, m.index).trim() !== "") continue;
    const key = resolve(m[2], entryKey);
    const list = m[1];
    const listStart = m.index + m[0].indexOf("{") + 1;
    const segRe =
      /^(\s*)([A-Za-z_][A-Za-z0-9_]*)(?:(\s+as\s+)([A-Za-z_][A-Za-z0-9_]*))?\s*$/;
    let segStart = 0;
    const segments: { start: number; text: string }[] = [];
    for (let i = 0; i <= list.length; i++) {
      if (i === list.length || list[i] === ",") {
        segments.push({ start: segStart, text: list.slice(segStart, i) });
        segStart = i + 1;
      }
    }
    for (const seg of segments) {
      const sm = segRe.exec(seg.text);
      if (sm === null) continue; // empty or malformed segment
      const srcOff = listStart + seg.start + sm[1].length;
      const sourceName = sm[2];
      const srcStart = offsetToPos(source, srcOff);
      const sourceRange: LspRange = {
        start: srcStart,
        end: { line: srcStart.line, character: srcStart.character + sourceName.length },
      };
      let localName = sourceName;
      let localRange: LspRange | undefined;
      if (sm[4] !== undefined) {
        localName = sm[4];
        const localOff = srcOff + sourceName.length + sm[3].length;
        const localStart = offsetToPos(source, localOff);
        localRange = {
          start: localStart,
          end: {
            line: localStart.line,
            character: localStart.character + localName.length,
          },
        };
      }
      out.push({ sourceName, sourceRange, localName, localRange, key });
    }
  }
  return out;
};

// ---- rename planning ---------------------------------------------------------

/** The canonical export a cross-module rename targets, in `WasmChecker.referencesInEntry`'s `target` shape. */
export type RenameTarget = {
  key: string;
  exportedName: string;
  declLine: number;
  declCol: number;
};

/**
 * What renaming at a position does (see the module header): `local` rewrites a non-exported
 * entry binding, `export` the exported name everywhere, `alias-local` only an import alias;
 * `refused` carries the reason shown to the user.
 */
export type RenamePlan =
  | { kind: "local"; word: string; range: LspRange; occurrences: LspRange[] }
  | { kind: "export"; word: string; range: LspRange; target: RenameTarget }
  | {
    kind: "alias-local";
    word: string;
    range: LspRange;
    target: RenameTarget;
    occurrences: LspRange[];
  }
  | { kind: "refused"; reason: string };

const posInRange = (r: LspRange, line: number, character: number): boolean =>
  r.start.line === line && r.start.character <= character &&
  character <= r.end.character;

const stdRefusal = (key: string): string =>
  `cannot rename a symbol declared in a std module (${key}) — std is ` +
  `version-locked to the compiler; alias the import instead ` +
  `(\`import { x as y }\`)`;

/** How the entry imports `target`, for the mixed-form safety check. */
const matchingSpecs = (
  specs: ImportSpecifierToken[],
  target: RenameTarget,
): ImportSpecifierToken[] =>
  specs.filter(
    (s) => s.key === target.key && s.sourceName === target.exportedName,
  );

const MIXED_IMPORT_REFUSAL =
  "cannot rename: this export is imported more than once in one file (e.g. " +
  "plainly and under an alias), so its occurrences cannot be attributed to " +
  "one specifier";

/**
 * Classify the rename at the 0-based (`line`, `character`). `undefined` when nothing
 * renameable is there. `isStdKey` defaults to the `std:` scheme; the server adds the
 * workspace's `std/` dir.
 */
export const planRenameAt = async (
  source: string,
  entryKey: string,
  read: ModuleReader,
  checker: WasmChecker,
  line: number,
  character: number,
  isStdKey: (key: string) => boolean = isStdKeyDefault,
): Promise<RenamePlan | undefined> => {
  const at = wordRangeAt(source, line, character);
  if (at === undefined) return undefined;
  const { word, range } = at;
  if (VL_HARD_KEYWORDS.includes(word)) return undefined; // keyword/literal

  const sources = await checker.importedNameSources(source, entryKey, read);
  const specs = scanImportSpecifiers(source, entryKey, checker.resolveSpecifier);

  const targetOf = (localName: string): RenameTarget | undefined => {
    const src = sources[localName];
    if (src === undefined) return undefined;
    return {
      key: src.key,
      exportedName: src.exportedName,
      declLine: src.line,
      declCol: src.col,
    };
  };

  // ── Cursor inside an import statement's specifier list? ─────────────────────
  for (const spec of specs) {
    const onLocal = spec.localRange !== undefined &&
      posInRange(spec.localRange, line, character);
    const onSource = posInRange(spec.sourceRange, line, character);
    if (!onLocal && !onSource) continue;
    if (spec.key === "") {
      return {
        kind: "refused",
        reason:
          "cannot rename: the import does not resolve, so its references cannot be tracked",
      };
    }
    const target = targetOf(spec.localName);
    if (target === undefined) {
      // Resolvable statement but the name isn't served by the exporter
      // (not exported / graph error) — nothing safe to rewrite.
      return {
        kind: "refused",
        reason:
          "cannot rename: the imported name does not resolve to an export, so its references cannot be tracked",
      };
    }
    if (onLocal) {
      // The alias token of `x as y`: rename ONLY the local alias.
      if (matchingSpecs(specs, target).length > 1) {
        return { kind: "refused", reason: MIXED_IMPORT_REFUSAL };
      }
      const occurrences = (await checker.referencesInEntry(
        source,
        entryKey,
        read,
        target,
      )).map((o) => o.range);
      return {
        kind: "alias-local",
        word: spec.localName,
        range: spec.localRange!,
        target,
        occurrences,
      };
    }
    // The source side (`x` of `x` or `x as y`): the exported name everywhere.
    if (isStdKey(target.key)) {
      return { kind: "refused", reason: stdRefusal(target.key) };
    }
    return { kind: "export", word: spec.sourceName, range: spec.sourceRange, target };
  }

  // A use of an imported binding. The checker's site-resolved declaration decides, so a
  // method call renames the candidate its receiver picked; otherwise `sources` (keyed by local
  // name) does, confirmed against the module-0 occurrences so a shadowing local is not taken.
  const site = await checker.definitionSiteAt(source, entryKey, read, line, character);
  const before = (source.split("\n")[line] ?? "").slice(0, range.start.character);
  const importedTarget: RenameTarget | undefined = site !== undefined
    ? (site.key === entryKey ? undefined : {
      key: site.key,
      exportedName: site.name,
      declLine: site.line,
      declCol: site.range.start.character,
    })
    : /\.\s*$/.test(before)
    ? undefined
    : targetOf(word);
  if (importedTarget !== undefined) {
    const occs = await checker.referencesInEntry(source, entryKey, read, importedTarget);
    if (occs.some((o) => posInRange(o.range, line, character))) {
      if (matchingSpecs(specs, importedTarget).length > 1) {
        return { kind: "refused", reason: MIXED_IMPORT_REFUSAL };
      }
      if (word !== importedTarget.exportedName) {
        // A use of the local alias: rename only the alias.
        return {
          kind: "alias-local",
          word,
          range,
          target: importedTarget,
          occurrences: occs.map((o) => o.range),
        };
      }
      // A use of a plainly-imported name: rename the export everywhere.
      if (isStdKey(importedTarget.key)) {
        return { kind: "refused", reason: stdRefusal(importedTarget.key) };
      }
      return { kind: "export", word, range, target: importedTarget };
    }
    // Fall through: the cursor is on a same-named binding that shadows the
    // import — a local rename below.
  }

  // A binding declared in the entry: its occurrences are all module 0, so `referencesAt`'s
  // ranges apply directly.
  const refs = await checker.referencesAt(source, entryKey, read, line, character, true);
  if (refs.length === 0) return undefined; // not a tracked binding (type/builtin/…)

  // Exported? The decl occurrence sits at the surface's export decl position.
  const surface = checker.moduleSurface(source, entryKey);
  const exp = surface.exports.find((e) => e.name === word);
  if (
    exp !== undefined &&
    refs.some((r) =>
      r.start.line === exp.declLine - 1 && r.start.character === exp.declCol
    )
  ) {
    if (isStdKey(entryKey)) {
      return { kind: "refused", reason: stdRefusal(entryKey) };
    }
    return {
      kind: "export",
      word,
      range,
      target: {
        key: entryKey,
        exportedName: exp.name,
        declLine: exp.declLine,
        declCol: exp.declCol,
      },
    };
  }

  return { kind: "local", word, range, occurrences: refs };
};

// ---- edit assembly -----------------------------------------------------------

/** Edits per document URI — the neutral form of an LSP `WorkspaceEdit.changes`. */
export type RenameEditsByUri = Record<
  string,
  { range: LspRange; newText: string }[]
>;

const rangeKey = (r: LspRange): string =>
  `${r.start.line}:${r.start.character}-${r.end.line}:${r.end.character}`;

/** Append `ranges` as `newText` edits under `uri`, deduplicated by (uri, range). */
const addEdits = (
  changes: RenameEditsByUri,
  seen: Set<string>,
  uri: string,
  ranges: LspRange[],
  newText: string,
): void => {
  for (const range of ranges) {
    const k = `${uri}|${rangeKey(range)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    (changes[uri] ??= []).push({ range, newText });
  }
};

/**
 * The edits for a non-refused {@link RenamePlan}. `local` and `alias-local` edit the entry
 * only. `export` checks the entry, open documents and `diskFiles` one candidate at a time: an
 * aliased importer contributes only its specifier's source side. Returns `{ error }` when a
 * candidate makes the rename unsafe.
 */
export const renameEdits = async (
  plan: Exclude<RenamePlan, { kind: "refused" }>,
  newName: string,
  entrySource: string,
  entryKey: string,
  entryUri: string,
  openDocs: OpenDocument[],
  diskFiles: string[],
  read: ModuleReader,
  checker: WasmChecker,
): Promise<{ changes: RenameEditsByUri } | { error: string }> => {
  const changes: RenameEditsByUri = {};
  const seen = new Set<string>();

  if (plan.kind === "local") {
    addEdits(changes, seen, entryUri, plan.occurrences, newName);
    return { changes };
  }

  if (plan.kind === "alias-local") {
    // The alias token in the import statement (no symbol occurrence — the
    // import is parser-skipped) + this file's uses of the alias.
    const aliasTokens = matchingSpecs(
      scanImportSpecifiers(entrySource, entryKey, checker.resolveSpecifier),
      plan.target,
    )
      .filter((s) => s.localName === plan.word && s.localRange !== undefined)
      .map((s) => s.localRange!);
    addEdits(changes, seen, entryUri, aliasTokens, newName);
    addEdits(changes, seen, entryUri, plan.occurrences, newName);
    return { changes };
  }

  // ── kind === "export": the canonical export, everywhere. ────────────────────
  const target = plan.target;

  // Candidates: the entry, open documents and crawled files, by module key, open text winning.
  const docsByKey = new Map<string, { uri: string; text: string }>();
  docsByKey.set(entryKey, { uri: entryUri, text: entrySource });
  for (const d of openDocs) {
    const key = uriToPath(d.uri);
    if (!docsByKey.has(key)) docsByKey.set(key, { uri: d.uri, text: d.text });
  }
  for (const diskPath of diskFiles) {
    if (docsByKey.has(diskPath)) continue;
    const text = await read(diskPath);
    if (text === undefined) continue;
    docsByKey.set(diskPath, { uri: pathToUri(diskPath), text });
  }

  for (const [docKey, doc] of docsByKey) {
    const specs = matchingSpecs(
      scanImportSpecifiers(doc.text, docKey, checker.resolveSpecifier),
      target,
    );
    const plain = specs.filter((s) => s.localRange === undefined);
    const aliased = specs.filter((s) => s.localRange !== undefined);
    if (plain.length > 0 && aliased.length > 0) {
      return {
        error: `${MIXED_IMPORT_REFUSAL} (${doc.uri})`,
      };
    }
    // Every specifier's source side spells the exported name; aliases stay.
    addEdits(changes, seen, doc.uri, specs.map((s) => s.sourceRange), newName);

    // An aliased importer's occurrences are its alias's uses, which keep their name.
    if (docKey !== target.key && aliased.length > 0) continue;
    const occs = await checker.referencesInEntry(doc.text, docKey, read, target);
    addEdits(changes, seen, doc.uri, occs.map((o) => o.range), newName);
  }

  return { changes };
};
