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
// keyword (soft keywords re-parse as syntax, as in `type N = new T`); an unresolved import; `self`;
// and any rename whose result gains an error or binds a name differently (`renameHazard`).

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { isStdKey as isStdKeyDefault, wordAt } from "./editorText.ts";
import {
  importStatements,
  type ImportSpec,
  type ImportStatement,
  localName,
  reexportStatements,
  type Token,
  tokenRange,
  touches,
} from "./tokens.ts";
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

const importSpecs = (
  source: string,
  entryKey: string,
  checker: WasmChecker,
  statements: (toks: readonly Token[]) => ImportStatement[] = importStatements,
): KeyedSpec[] =>
  statements(checker.tokens(source)).flatMap(({ path, specs }) => {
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

/** How a file imports `target` from one of the modules `from`, its own unless given. */
const matchingSpecs = (
  specs: KeyedSpec[],
  target: WasmExportTarget,
  from: ReadonlySet<string> = new Set([target.key]),
): KeyedSpec[] => specs.filter((s) => from.has(s.key) && s.name.text === target.exportedName);

const SELF_REFUSAL = "cannot rename `self`: the name makes the function a method, a getter or an operator";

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
  if (word === "self") return { kind: "refused", reason: SELF_REFUSAL };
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
    const aliasTokens = importSpecs(entrySource, entryKey, checker)
      .flatMap((s) => s.alias?.text === plan.word ? [tokenRange(s.alias)] : []);
    addEdits(changes, seen, entryUri, aliasTokens, newName);
    addEdits(changes, seen, entryUri, plan.occurrences, newName);
    return { changes };
  }

  // ── kind === "export": the canonical export, everywhere. ────────────────────
  const target = plan.target;

  const docs = await workspaceTexts(entryKey, { uri: entryUri, text: entrySource }, openDocs, diskFiles, read);
  // The modules that publish the export under its own name: its declaring one, and each that
  // passes it on without an alias.
  const from = new Set([target.key]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [docKey, doc] of docs) {
      const passed = matchingSpecs(importSpecs(doc.text, docKey, checker, reexportStatements), target, from);
      addEdits(changes, seen, doc.uri, passed.map((s) => tokenRange(s.name)), newName);
      if (from.has(docKey) || passed.every((s) => s.alias !== undefined)) continue;
      from.add(docKey);
      grew = true;
    }
  }
  for (const [docKey, doc] of docs) {
    const specs = matchingSpecs(importSpecs(doc.text, docKey, checker), target, from);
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
    // A type's uses are not recorded, so its declaration is not either.
    if (docKey === target.key && !occs.some((o) => o.isDecl)) {
      return { error: `cannot rename: the uses of \`${target.exportedName}\` cannot be tracked` };
    }
    addEdits(changes, seen, doc.uri, occs.map((o) => o.range), newName);
  }

  return { changes };
};

/** Whether the name `toks[i]` is a field too: a shorthand in a record literal or a pattern, `{ a }`. */
const isShorthand = (toks: readonly Token[], i: number): boolean => {
  const before = toks[i - 1]?.text;
  const after = toks[i + 1]?.text;
  if (before !== "{" && before !== "," || after !== "}" && after !== ",") return false;
  let open = i - 1;
  for (let depth = 0; open >= 0; open--) {
    const { kind, text } = toks[open];
    if (kind !== "punct") continue;
    if (")]}".includes(text)) depth++;
    if ("([{".includes(text) && depth-- === 0) break;
  }
  if (toks[open]?.text !== "{") return false;
  const lead = toks[open - 1];
  if (lead?.text === "import" || lead?.text === "export") return false;
  if (before === "," || after === ",") return true;
  // `{ a }` alone is a block after a condition, an arrow or `else`.
  const arrow = lead?.text === ">" && toks[open - 2]?.text === "=";
  const value = lead?.kind === "operator" || ["(", "[", ",", ":"].includes(lead?.text ?? "");
  return value && !arrow || ["let", "const", "for", "return"].includes(lead?.text ?? "");
};

/** `changes` with each shorthand `{ a }` written `{ a: new }`, which keeps the field's name. */
export const keepFieldNames = (
  changes: RenameEditsByUri,
  texts: ReadonlyMap<string, OpenDocument>,
  checker: WasmChecker,
): RenameEditsByUri => {
  const out: RenameEditsByUri = {};
  for (const { uri, text } of texts.values()) {
    if (changes[uri] === undefined) continue;
    const toks = checker.tokens(text).filter((t) => t.kind !== "comment");
    out[uri] = changes[uri].map(({ range, newText }) => {
      const i = toks.findIndex((t) => t.kind === "name" && touches(t, range.start));
      return { range, newText: i >= 0 && isShorthand(toks, i) ? `${toks[i].text}: ${newText}` : newText };
    });
  }
  return out;
};

/** `text` with `edits` applied, and where each edit writes `newName`. */
const applied = (text: string, edits: { range: LspRange; newText: string }[], newName: string) => {
  const lines = text.split("\n");
  const starts: LspRange["start"][] = [];
  const order = [...edits].sort((a, b) =>
    a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character
  );
  let line = -1;
  let shift = 0;
  for (const { range, newText } of order) {
    if (range.start.line !== line) shift = 0;
    line = range.start.line;
    const from = range.start.character + shift;
    lines[line] = lines[line].slice(0, from) + newText + lines[line].slice(range.end.character + shift);
    starts.push({ line, character: from + newText.length - newName.length });
    shift += newText.length - (range.end.character - range.start.character);
  }
  return { text: lines.join("\n"), starts };
};

/**
 * Why the edits would change the program, or `undefined`: a file gains an error, or a name in it
 * binds something else afterwards, as when the new name is already taken in an inner scope.
 */
export const renameHazard = async (
  changes: RenameEditsByUri,
  oldName: string,
  newName: string,
  texts: ReadonlyMap<string, OpenDocument>,
  read: ModuleReader,
  checker: WasmChecker,
): Promise<string | undefined> => {
  const after = new Map<string, ReturnType<typeof applied>>();
  for (const [key, doc] of texts) {
    const edits = changes[doc.uri];
    if (edits !== undefined) after.set(key, applied(doc.text, edits, newName));
  }
  // A method, a getter or a named argument is written with no import that names it, so every file
  // that loads a changed one and spells the name is checked too.
  const loads = new Set(after.keys());
  for (let grew = true; grew;) {
    grew = false;
    for (const [key, doc] of texts) {
      if (loads.has(key)) continue;
      const imports = [importStatements, reexportStatements].flatMap((k) => importSpecs(doc.text, key, checker, k));
      if (!imports.some((s) => loads.has(s.key))) continue;
      loads.add(key);
      grew = true;
    }
  }
  for (const key of loads) if (!after.has(key) && !texts.get(key)!.text.includes(oldName)) loads.delete(key);
  const errors = async (text: string, key: string, from: ModuleReader) =>
    (await checker.check(text, key, from)).filter((d) => d.severity === "error").length;
  const renamed: ModuleReader = (key) => after.get(key)?.text ?? read(key);
  const before = new Map<string, number>();
  for (const key of loads) before.set(key, await errors(texts.get(key)!.text, key, read));
  checker.bumpReaderGeneration();
  try {
    for (const key of loads) {
      if (await errors(after.get(key)?.text ?? texts.get(key)!.text, key, renamed) > before.get(key)!) {
        return `cannot rename: \`${newName}\` would not compile in ${key}`;
      }
    }
    for (const [key, { text, starts }] of after) {
      const specs = [...importSpecs(text, key, checker), ...importSpecs(text, key, checker, reexportStatements)]
        .flatMap((s) => s.alias === undefined ? [s.name] : [s.name, s.alias]);
      const uses = starts.filter((p) => !specs.some((s) => touches(s, p)));
      if (uses.length === 0) continue;
      const bound = await checker.referencesAt(text, key, renamed, uses[0].line, uses[0].character, true);
      const same = bound.length === uses.length && uses.every((p) => bound.some((r) => touches(r, p)));
      if (!same) return `cannot rename: \`${newName}\` already names something else in ${key}`;
    }
    return undefined;
  } finally {
    checker.bumpReaderGeneration();
  }
};
