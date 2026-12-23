// Rename symbol (D9.7): planning and edit assembly behind `prepareRename` and `rename`, free of
// `vscode-languageserver` and `node:fs` so tests drive it. A local binding renames in its file;
// an exported one (from its declaration, a use, or an import's source side) renames everywhere,
// leaving aliases and their uses alone; an alias renames only itself and its file's uses.
//
// `referencesAt` reports positions per committed module, so it serves only entry-declared
// bindings; the rest use the module-0 `referencesInEntry`. Import specifiers have no symbol
// occurrence, so an import scan rewrites them. Refused, since a wrong rename is worse than none:
// a std-declared binding (`isStdKey`); a file importing one export twice (plainly and aliased),
// whose uses share one binding id; a new name that is not an identifier or is a hard or soft
// keyword (soft keywords re-parse as syntax, as in `type N = new T`); an unresolved import.

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { isStdKey as isStdKeyDefault, wordAt } from "./editorText.ts";
import { importStatements, type ImportSpec, localName, tokenRange, touches } from "./tokens.ts";
import type { WasmChecker, WasmExportTarget } from "./wasmChecker.ts";
import {
  type LspRange,
  VL_HARD_KEYWORDS,
  VL_SOFT_KEYWORDS,
} from "./typeFeatures.ts";
import { type OpenDocument, siteTarget, workspaceTexts } from "./moduleGraph.ts";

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

/** An import specifier with its statement's resolved module, `""` when unresolvable. */
type KeyedSpec = ImportSpec & { key: string };

const importSpecs = (source: string, entryKey: string, checker: WasmChecker): KeyedSpec[] =>
  importStatements(checker.tokens(source)).flatMap(({ path, specs }) => {
    const key = checker.resolveSpecifier(path, entryKey);
    return (specs ?? []).map((s) => ({ ...s, key }));
  });

// ---- rename planning ---------------------------------------------------------

/**
 * What renaming at a position does (see the module header): `local` rewrites a non-exported
 * entry binding, `export` the exported name everywhere, `alias-local` only an import alias;
 * `refused` carries the reason shown to the user.
 */
export type RenamePlan =
  | { kind: "local"; word: string; range: LspRange; occurrences: LspRange[] }
  | { kind: "export"; word: string; range: LspRange; target: WasmExportTarget }
  | {
    kind: "alias-local";
    word: string;
    range: LspRange;
    target: WasmExportTarget;
    occurrences: LspRange[];
  }
  | { kind: "refused"; reason: string };

const stdRefusal = (key: string): string =>
  `cannot rename a symbol declared in a std module (${key}) — std is ` +
  `version-locked to the compiler; alias the import instead ` +
  `(\`import { x as y }\`)`;

/** How the entry imports `target`, for the mixed-form safety check. */
const matchingSpecs = (
  specs: KeyedSpec[],
  target: WasmExportTarget,
): KeyedSpec[] =>
  specs.filter(
    (s) => s.key === target.key && s.name.text === target.exportedName,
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
  const at = wordAt(source, { line, character });
  if (at === undefined || VL_HARD_KEYWORDS.includes(at.word)) return undefined;
  const { word, range } = at;
  const sources = await checker.importedNameSources(source, entryKey, read);
  const specs = importSpecs(source, entryKey, checker);

  // Cursor inside an import statement's specifier list?
  for (const spec of specs) {
    const onLocal = spec.alias !== undefined && touches(spec.alias, { line, character });
    if (!onLocal && !touches(spec.name, { line, character })) continue;
    if (spec.key === "") {
      return {
        kind: "refused",
        reason:
          "cannot rename: the import does not resolve, so its references cannot be tracked",
      };
    }
    const target = sources[localName(spec)];
    if (target === undefined) {
      return {
        kind: "refused",
        reason:
          "cannot rename: the imported name does not resolve to an export, so its references cannot be tracked",
      };
    }
    if (onLocal) {
      // The alias token of `x as y`: rename only the local alias.
      if (matchingSpecs(specs, target).length > 1) {
        return { kind: "refused", reason: MIXED_IMPORT_REFUSAL };
      }
      const occs = await checker.referencesInEntry(source, entryKey, read, target);
      return { kind: "alias-local", word, range, target, occurrences: occs.map((o) => o.range) };
    }
    // The source side (`x` of `x` or `x as y`): the exported name everywhere.
    if (isStdKey(target.key)) {
      return { kind: "refused", reason: stdRefusal(target.key) };
    }
    return { kind: "export", word, range, target };
  }

  // A use of an imported binding: the checker's site-resolved declaration decides, else
  // `sources` by local name, checked against module-0 occurrences so a shadowing local is not taken.
  const site = await checker.definitionSiteAt(source, entryKey, read, line, character);
  const importedTarget = site !== undefined
    ? (site.key === entryKey ? undefined : siteTarget(site))
    : at.member
    ? undefined
    : sources[word];
  if (importedTarget !== undefined) {
    const occs = await checker.referencesInEntry(source, entryKey, read, importedTarget);
    if (occs.some((o) => touches(o.range, { line, character }))) {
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
      importSpecs(entrySource, entryKey, checker),
      plan.target,
    )
      .flatMap((s) => s.alias?.text === plan.word ? [tokenRange(s.alias)] : []);
    addEdits(changes, seen, entryUri, aliasTokens, newName);
    addEdits(changes, seen, entryUri, plan.occurrences, newName);
    return { changes };
  }

  // ── kind === "export": the canonical export, everywhere. ────────────────────
  const target = plan.target;

  const docs = await workspaceTexts(entryKey, { uri: entryUri, text: entrySource }, openDocs, diskFiles, read);
  for (const [docKey, doc] of docs) {
    const specs = matchingSpecs(
      importSpecs(doc.text, docKey, checker),
      target,
    );
    const plain = specs.filter((s) => s.alias === undefined);
    const aliased = specs.filter((s) => s.alias !== undefined);
    if (plain.length > 0 && aliased.length > 0) {
      return {
        error: `${MIXED_IMPORT_REFUSAL} (${doc.uri})`,
      };
    }
    // Every specifier's source side spells the exported name; aliases stay.
    addEdits(changes, seen, doc.uri, specs.map((s) => tokenRange(s.name)), newName);

    // An aliased importer's occurrences are its alias's uses, which keep their name.
    if (docKey !== target.key && aliased.length > 0) continue;
    const occs = await checker.referencesInEntry(doc.text, docKey, read, target);
    addEdits(changes, seen, doc.uri, occs.map((o) => o.range), newName);
  }

  return { changes };
};
