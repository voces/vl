// Rename symbol (D9.7): planning and edit assembly behind `prepareRename` and `rename`, free of
// `vscode-languageserver` and `node:fs` so tests drive it. A local binding renames in its file;
// an exported one (from its declaration, a use, or an import's source side) renames everywhere,
// leaving aliases and their uses alone; an alias renames only itself and its file's uses.
//
// `exportUsers` finds an exported name's places. Refused, since a wrong rename is worse than none:
// a std-declared binding (`isStdKey`); a file importing one export twice (plainly and
// aliased); a file to edit that does not parse; a new name that is not an identifier or is a
// keyword (soft keywords re-parse as syntax, as in `type N = new T`); an unresolved import; `self`;
// and any rename whose result gains an error or binds a name differently (`renameHazard`).

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { isStdKey as isStdKeyDefault, wordAt } from "./editorText.ts";
import { localName, tokenRange, touches } from "./tokens.ts";
import type { WasmChecker, WasmExportTarget } from "./wasmChecker.ts";
import {
  type LspRange,
  VL_HARD_KEYWORDS,
  VL_SOFT_KEYWORDS,
} from "./typeFeatures.ts";
import { exportUsers, loadersOf, moduleSpecs, readAlone } from "./exportUsers.ts";
import type { KeyedSpec, OpenDocument, SearchHost } from "./exportUsers.ts";
import { canonicalExportOf } from "./moduleGraph.ts";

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

/** How a file imports `target` from its own module. */
const matchingSpecs = (specs: KeyedSpec[], target: WasmExportTarget): KeyedSpec[] =>
  specs.filter((s) => !s.reexport && s.key === target.key && s.name.text === target.exportedName);

const SELF_REFUSAL = "cannot rename `self`: the name makes the function a method, a getter or an operator";

const BROKEN_REFUSAL =
  "cannot rename: this file does not parse, so the uses in its broken part cannot be found; correct the error first";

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
  if (!checker.parses(source)) return { kind: "refused", reason: BROKEN_REFUSAL };
  const specs = moduleSpecs(source, entryKey, checker);
  const spec = specs.find((s) => [s.name, s.alias].some((t) => t !== undefined && touches(t, { line, character })));
  if (spec?.key === "") {
    return {
      kind: "refused",
      reason: "cannot rename: the import does not resolve, so its references cannot be tracked",
    };
  }
  const target = await canonicalExportOf(word, source, entryKey, read, checker, { line, character });
  if (target === undefined && spec !== undefined) {
    return {
      kind: "refused",
      reason: "cannot rename: the imported name does not resolve to an export, so its references cannot be tracked",
    };
  }
  if (target === undefined) {
    // A binding of this file alone.
    const refs = await checker.referencesAt(source, entryKey, read, line, character, true);
    if (refs.length > 0) return { kind: "local", word, range, occurrences: refs };
    const type = await ownTypeAt(word, source, entryKey, read, checker, { line, character });
    return type && { kind: "export", word, range, target: type };
  }
  const onAlias = spec?.alias !== undefined && touches(spec.alias, { line, character });
  // An alias, at its specifier or at a use, is renamed in this file only.
  const aliased = onAlias || (spec === undefined && word !== target.exportedName);
  if ((aliased || spec === undefined) && matchingSpecs(specs, target).length > 1) {
    return { kind: "refused", reason: MIXED_IMPORT_REFUSAL };
  }
  if (aliased) {
    const occs = await checker.referencesInEntry(source, entryKey, read, target);
    return { kind: "alias-local", word, range, target, occurrences: occs.map((o) => o.range) };
  }
  if (isStdKey(target.key)) return { kind: "refused", reason: stdRefusal(target.key) };
  return { kind: "export", word, range, target };
};

/** The type `word` this file alone declares, when the name at `at` is one of its uses. */
const ownTypeAt = async (
  word: string,
  source: string,
  entryKey: string,
  read: ModuleReader,
  checker: WasmChecker,
  at: LspRange["start"],
): Promise<WasmExportTarget | undefined> => {
  const toks = checker.tokens(source);
  const names = toks.filter((t, i) => t.text === word && toks[i - 1]?.text === "type").map(tokenRange);
  if (names.length !== 1) return undefined;
  const [{ start }] = names;
  const target = { key: entryKey, exportedName: word, declLine: start.line + 1, declCol: start.character };
  const { users } = await exportUsers(target, new Map([[entryKey, { uri: "", text: source }]]), read, checker);
  return users.some((u) => u.uses.some((use) => touches(use.range, at))) ? target : undefined;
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
 * only. `export` edits the files of `docs` that name it (`exportUsers`): an aliased importer contributes only its specifier's source side. Returns
 * `{ error }` when one of them makes the rename unsafe.
 */
export const renameEdits = async (
  plan: Exclude<RenamePlan, { kind: "refused" }>,
  newName: string,
  entrySource: string,
  entryKey: string,
  entryUri: string,
  docs: ReadonlyMap<string, OpenDocument>,
  read: ModuleReader,
  checker: WasmChecker,
  host: SearchHost = {},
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
    const aliasTokens = moduleSpecs(entrySource, entryKey, checker)
      .flatMap((s) => s.alias?.text === plan.word ? [tokenRange(s.alias)] : []);
    addEdits(changes, seen, entryUri, aliasTokens, newName);
    addEdits(changes, seen, entryUri, plan.occurrences, newName);
    return { changes };
  }

  // ── kind === "export": the canonical export, everywhere. ────────────────────
  const target = plan.target;

  const { users } = await exportUsers(target, docs, read, checker, host);
  const word = target.exportedName;
  for (const { key, uri, text, specs, uses } of users) {
    // Every specifier's source side spells the exported name; aliases stay.
    const own = specs.filter((s) => s.own);
    addEdits(changes, seen, uri, own.map((s) => tokenRange(s.name)), newName);
    const imports = own.filter((s) => !s.reexport);
    if (imports.some((s) => s.alias === undefined) && imports.some((s) => s.alias !== undefined)) {
      return { error: `${MIXED_IMPORT_REFUSAL} (${uri})` };
    }
    // A use through an alias keeps its name, also when a module on the way gave the alias.
    if (specs.every((s) => s.own && s.alias === undefined || s.reexport || localName(s) !== word)) {
      addEdits(changes, seen, uri, uses.filter((u) => u.name === word).map((u) => u.range), newName);
    }
    if (changes[uri] !== undefined && !checker.parses(text)) {
      return { error: `cannot rename: ${key} does not parse, so its uses of \`${word}\` cannot be tracked` };
    }
  }

  return { changes };
};

/** `changes` with each shorthand `{ a }` written `{ a: new }`, which keeps the field's name. */
export const keepFieldNames = async (
  changes: RenameEditsByUri,
  oldName: string,
  texts: ReadonlyMap<string, OpenDocument>,
  checker: WasmChecker,
  { pause = () => Promise.resolve() }: SearchHost = {},
): Promise<RenameEditsByUri> => {
  const out: RenameEditsByUri = {};
  for (const [key, { uri, text }] of texts) {
    if (changes[uri] === undefined) continue;
    await pause();
    const shorthands = new Set((await checker.shorthandsAt(text, key, readAlone(text, key, checker))).map(rangeKey));
    out[uri] = changes[uri].map(({ range, newText }) => ({
      range,
      newText: shorthands.has(rangeKey(range)) ? `${oldName}: ${newText}` : newText,
    }));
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

/** A module beside `keys` that loads each of them, or `undefined` when no import path reaches one. */
const loadAll = (keys: string[], checker: WasmChecker): { key: string; text: string } | undefined => {
  let dir = keys[0]?.replace(/[^/]*$/, "") ?? "";
  while (!keys.every((k) => k.startsWith(dir))) dir = dir.replace(/[^/]*\/$/, "");
  const key = `${dir}rename all.vl`;
  const paths = keys.map((k) => `./${k.slice(dir.length).replace(/\.vl$/, "")}`);
  if (paths.some((p, i) => checker.resolveSpecifier(p, key) !== keys[i])) return undefined;
  return { key, text: paths.map((p) => `import { } from "${p}"\n`).join("") };
};

/**
 * Where a renamed type is written, by module key, or `undefined` for anything else: the checker
 * records no binding for a type's use, so the search answers again under the new name.
 */
const typePlaces = async (
  target: WasmExportTarget,
  newName: string,
  after: ReadonlyMap<string, { text: string }>,
  texts: ReadonlyMap<string, OpenDocument>,
  read: ModuleReader,
  checker: WasmChecker,
  host: SearchHost,
): Promise<Map<string, LspRange[]> | undefined> => {
  const docs = new Map([...texts].map(([key, doc]) => [key, { ...doc, text: after.get(key)?.text ?? doc.text }]));
  const { kind, users } = await exportUsers({ ...target, exportedName: newName }, docs, read, checker, host);
  if (kind !== "type") return undefined;
  return new Map(users.map(({ key, specs, uses }) => [key, [
    ...specs.filter((s) => s.own).map((s) => tokenRange(s.name)),
    ...uses.filter((u) => u.name === newName).map((u) => u.range),
  ]]));
};

/**
 * Why the edits would change the program, or `undefined`: a file gains an error, or a name in it
 * binds something else afterwards, as when the new name is already taken in an inner scope.
 */
export const renameHazard = async (
  changes: RenameEditsByUri,
  plan: Exclude<RenamePlan, { kind: "refused" }>,
  newName: string,
  texts: ReadonlyMap<string, OpenDocument>,
  read: ModuleReader,
  checker: WasmChecker,
  host: SearchHost = {},
): Promise<string | undefined> => {
  const after = new Map<string, ReturnType<typeof applied>>();
  for (const [key, doc] of texts) {
    const edits = changes[doc.uri];
    if (edits !== undefined) after.set(key, applied(doc.text, edits, newName));
  }
  // A method, a getter or a named argument is written with no import that names it, so every file
  // that loads a changed one and spells the name is checked too.
  const { pause = () => Promise.resolve() } = host;
  const loads = await loadersOf(after.keys(), texts, checker, host);
  for (const key of loads) if (!after.has(key) && !texts.get(key)!.text.includes(plan.word)) loads.delete(key);
  const errors = async (text: string, key: string, from: ModuleReader) =>
    (await checker.check(text, key, from)).filter((d) => d.severity === "error").length;
  const renamed: ModuleReader = (key) => after.get(key)?.text ?? read(key);
  // One module that loads them all answers for every file at once, when it finds no error.
  const all = loadAll([...loads], checker);
  const clean = async (from: ModuleReader) => all !== undefined && await errors(all.text, all.key, from) === 0;
  checker.bumpReaderGeneration();
  try {
    await pause();
    if (!await clean(renamed)) {
      const wasClean = await clean(read);
      for (const key of loads) {
        await pause();
        const before = wasClean ? 0 : await errors(texts.get(key)!.text, key, read);
        if (await errors(after.get(key)?.text ?? texts.get(key)!.text, key, renamed) > before) {
          return `cannot rename: \`${newName}\` would not compile in ${key}`;
        }
      }
    }
    const typeStarts = plan.kind === "export" && await typePlaces(plan.target, newName, after, texts, renamed, checker, host);
    for (const [key, { text, starts }] of after) {
      await pause();
      if (typeStarts) {
        const found = typeStarts.get(key) ?? [];
        if (found.length === starts.length && starts.every((p) => found.some((r) => touches(r, p)))) continue;
        return `cannot rename: \`${newName}\` already names something else in ${key}`;
      }
      const specs = moduleSpecs(text, key, checker)
        .flatMap((s) => s.alias === undefined ? [s.name] : [s.name, s.alias]);
      const uses = starts.filter((p) => !specs.some((s) => touches(s, p)));
      if (uses.length === 0) continue;
      const boundIn = (from: ModuleReader) =>
        checker.referencesAt(text, key, from, uses[0].line, uses[0].character, true);
      const covers = (bound: LspRange[]) => uses.every((p) => bound.some((r) => touches(r, p)));
      const only = (bound: LspRange[]) => bound.every((r) => uses.some((p) => touches(r, p)));
      const alone = await boundIn(readAlone(text, key, checker));
      if (only(alone) && covers(alone)) continue;
      // A member is bound by its receiver's type, and a getter's read is no recorded reference.
      const sites = new Set<string | undefined>();
      for (const { line, character } of uses) {
        sites.add(JSON.stringify(await checker.definitionSiteAt(text, key, renamed, line, character)));
      }
      if (sites.size > 1 || sites.has(undefined) || !only(await boundIn(renamed))) {
        return `cannot rename: \`${newName}\` already names something else in ${key}`;
      }
    }
    return undefined;
  } finally {
    checker.bumpReaderGeneration();
  }
};
