// Which files name an export, and where: the one search behind find-references, rename and the
// export-count lens. Import statements alone say which files can name it. Each of those is then
// checked by itself (`aloneReader`), and against its whole graph only for a use that needs a type.

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import type { VLRange } from "../../compiler/diagnostics.ts";
import { isStdKey } from "./editorText.ts";
import { importStatements, localName, reexportStatements, tokenRange } from "./tokens.ts";
import type { ImportSpec, ImportStatement, Token } from "./tokens.ts";
import type { WasmChecker, WasmExportTarget, WasmOccurrence } from "./wasmChecker.ts";

/** One open document the references search ranges over. */
export type OpenDocument = { uri: string; text: string };

/** What a search over many files needs from its host. */
export type SearchHost = {
  /** The file a module key names: a `std:` key may be the workspace's own `std/` file. */
  fileOf?: (key: string) => string;
  /** Runs before each file, so other requests are answered; its rejection ends the search. */
  pause?: () => Promise<void>;
};

const placeOf = ({ line, character }: { line: number; character: number }): string => `${line}:${character}`;

/** An import or re-export specifier with its statement's resolved module, `""` when unresolvable. */
export type KeyedSpec = ImportSpec & { key: string; reexport: boolean };

type ModuleStatement = { key: string; specs: KeyedSpec[] };

/** The modules the file of `toks` imports or re-exports from, with what each statement names. */
const moduleStatements = (toks: readonly Token[], entryKey: string, checker: WasmChecker): ModuleStatement[] => {
  const keyed = (reexport: boolean) => ({ path, specs }: ImportStatement) => {
    const key = checker.resolveSpecifier(path, entryKey);
    return { key, specs: (specs ?? []).map((s): KeyedSpec => ({ ...s, key, reexport })) };
  };
  return [...importStatements(toks).map(keyed(false)), ...reexportStatements(toks).map(keyed(true))];
};

/** Every specifier of `source`, imports first. */
export const moduleSpecs = (source: string, entryKey: string, checker: WasmChecker): KeyedSpec[] =>
  moduleStatements(checker.tokens(source), entryKey, checker).flatMap((s) => s.specs);

/** What the declaration whose name starts at `decl` is, and whether it is exported. */
export const declarationAt = (toks: readonly Token[], decl: VLRange["start"]) => {
  const at = toks.findIndex((t) => placeOf(t.start) === placeOf(decl));
  const before = toks.slice(Math.max(0, at - 3), Math.max(0, at)).map((t) => t.text);
  const word = before.at(-1);
  const after = toks.slice(at + 1);
  // The first parameter, past any type parameters.
  const self = after[after.findIndex((t) => t.text === "(") + 1]?.text === "self";
  const kind = word === "type" ? "type" : word === "get" || (word === "function" && self) ? "member" : "value";
  return { kind, exported: before.includes("export") } as const;
};

/** Whether `text` may import the module `key`: a specifier of it ends in the key's last segment. */
export const mayImport = (text: string, key: string): boolean => {
  const stem = key.replace(/^.*[/:]/, "").replace(/\.vl$/, "");
  return text.includes(`/${stem}"`) || text.includes(`:${stem}"`);
};

/** `keys` and every file of `docs` that loads one of them, however far away. */
export const loadersOf = (
  keys: Iterable<string>,
  docs: ReadonlyMap<string, OpenDocument>,
  checker: WasmChecker,
  fileOf = (key: string) => key,
): Set<string> => {
  const loads = new Set(keys);
  const imports = new Map<string, string[]>();
  for (const target of loads) {
    for (const [key, { text }] of docs) {
      if (loads.has(key) || !mayImport(text, target)) continue;
      const from = imports.get(key) ?? moduleStatements(checker.tokens(text), key, checker).map((s) => fileOf(s.key));
      imports.set(key, from);
      if (from.includes(target)) loads.add(key);
    }
  }
  return loads;
};

/**
 * A reader under which a file is checked by itself: each module its `statements` load declares the
 * names they ask for and nothing else, but for `std:`. What a name is bound to depends on no more,
 * except after a `.`, and the check costs the one file instead of its whole graph.
 */
const aloneReader = (statements: readonly ModuleStatement[]) => {
  const names = new Map<string, string[]>();
  for (const { key, specs } of statements) {
    names.set(key, [...new Set([...names.get(key) ?? [], ...specs.map((s) => s.name.text)])]);
  }
  const read: ModuleReader = (key) => names.get(key)?.map((n) => `export let ${n} = 0\n`).join("");
  const declOf = ({ key, name }: KeyedSpec): WasmExportTarget => ({
    key,
    exportedName: name.text,
    declLine: names.get(key)!.indexOf(name.text) + 1,
    declCol: "export let ".length,
  });
  return { read, declOf };
};

/** The {@link aloneReader} of `source`, for the checker's own queries. */
export const readAlone = (source: string, key: string, checker: WasmChecker): ModuleReader =>
  aloneReader(moduleStatements(checker.tokens(source), key, checker)).read;

// What comes right before a name being used. A name before `=>` may still be a lambda's parameter.
const BEFORE_USE = new Set(["=", ">", "+", "-", "*", "/", "%", "&", "|", "!", "?", "return", "if", "while"]);
const BEFORE_TYPE = new Set([":", "<", "|", "&", "is", "as", "extends"]);

/** The bracket token `t` is, or a blank: a string may spell one. */
const bracket = (t: Token): string => t.kind === "punct" ? t.text : " ";

/** Whether the `(` at `toks[i]` opens the parameters of a bound's method, `{ show(): string }`. */
const isMethodMember = (toks: readonly Token[], i: number): boolean => {
  for (let depth = 0; toks[i] !== undefined; i++) {
    depth += Number(bracket(toks[i]) === "(") - Number(bracket(toks[i]) === ")");
    if (depth === 0) return bracket(toks[i]) === ")" && toks[i + 1]?.text === ":";
  }
  return false;
};

/** Whether `toks[i]` is directly inside the parentheses of a call. */
const isArgument = (toks: readonly Token[], i: number): boolean => {
  for (let depth = 0; toks[--i] !== undefined;) {
    if (")]}".includes(bracket(toks[i]))) depth++;
    else if ("([{".includes(bracket(toks[i])) && depth-- === 0) break;
  }
  return toks[i]?.text === "(" && toks[i - 1]?.kind === "name" && !["function", "get"].includes(toks[i - 2]?.text) &&
    !isMethodMember(toks, i);
};

/** Whether `toks[i]` declares a type of its own: a `type`, an `infer`, or a type parameter. */
const declaresType = (toks: readonly Token[], i: number): boolean => {
  const before = toks[i - 1]?.text;
  if (before !== "<" && before !== ",") return before === "type" || before === "infer";
  let open = i - 1;
  while (open > 0 && !["<", "(", "{", "="].includes(toks[open].text)) open--;
  return toks[open].text === "<" && ["function", "type"].includes(toks[open - 2]?.text);
};

const within = ({ start, end }: VLRange, { line, character }: VLRange["start"]): boolean =>
  (line - start.line || character - start.character) >= 0 && (line - end.line || character - end.character) < 0;

/** A file that can name an export: the specifiers that name it, and its uses as they are spelled. */
export type ExportUser = OpenDocument & {
  key: string;
  /** `own` marks a specifier that spells the export's own name, passed on unaliased all the way. */
  specs: (KeyedSpec & { own: boolean })[];
  uses: (WasmOccurrence & { name: string })[];
};

/**
 * The files of `docs` that can name `target` and where they do: its own file, each file that
 * imports or re-exports it from any module passing it on, and, for a method or getter, each that
 * loads it and spells the name, which needs no import. Only those files are checked.
 */
export const exportUsers = async (
  target: WasmExportTarget,
  docs: ReadonlyMap<string, OpenDocument>,
  read: ModuleReader,
  checker: WasmChecker,
  { fileOf = (key) => key, pause = () => Promise.resolve() }: SearchHost = {},
): Promise<{ kind: "type" | "member" | "value"; users: ExportUser[] }> => {
  const home = fileOf(target.key);
  const word = target.exportedName;
  const decl = { line: target.declLine - 1, character: target.declCol };
  const { kind } = declarationAt(checker.tokens(docs.get(home)?.text ?? await read(target.key) ?? ""), decl);

  // The names each module publishes the export under, and whether each is the export's own.
  const published = new Map([[home, new Map([[word, true]])]]);
  const found = new Map<string, ExportUser["specs"]>([[home, []]]);
  const scanned = new Map<string, { toks: readonly Token[]; statements: ModuleStatement[] }>();
  const scan = (key: string, text: string) => {
    const toks = scanned.has(key) ? [] : checker.tokens(text).filter((t) => t.kind !== "comment");
    if (!scanned.has(key)) scanned.set(key, { toks, statements: moduleStatements(toks, key, checker) });
    return scanned.get(key)!;
  };
  for (let grew = true; grew;) {
    grew = false;
    const from = [...published].map(([module, names]) => [module, [...names.keys()]] as const);
    for (const [key, { text }] of docs) {
      if (!from.some(([module, names]) => names.some((n) => text.includes(n)) && mayImport(text, module))) continue;
      if (!scanned.has(key)) await pause();
      const specs = scan(key, text).statements.flatMap((s) => s.specs).flatMap((s) => {
        const own = published.get(fileOf(s.key))?.get(s.name.text);
        return own === undefined ? [] : [{ ...s, own }];
      });
      if (specs.length > 0) found.set(key, specs);
      const names = published.get(key) ?? new Map<string, boolean>();
      for (const s of specs.filter((s) => s.reexport)) {
        const name = localName(s);
        const own = s.own && s.alias === undefined;
        if (names.has(name) && (names.get(name) || !own)) continue;
        published.set(key, names.set(name, own));
        grew = true;
      }
    }
  }
  const unnamed = [...docs].filter(([key, { text }]) => kind === "member" && !found.has(key) && text.includes(word));
  const loads = unnamed.length === 0 ? found : loadersOf([home], docs, checker, fileOf);
  for (const [key] of unnamed) if (loads.has(key)) found.set(key, []);

  const usesIn = async (key: string, text: string, specs: KeyedSpec[]): Promise<WasmOccurrence[]> => {
    const imports = specs.filter((s) => !s.reexport);
    const locals = new Set(imports.map(localName));
    if (key === home || kind === "member") locals.add(word);
    const { toks, statements } = scan(key, text);
    const specAt = new Set(
      statements.flatMap((m) => m.specs).flatMap((s) => [s.name, s.alias ?? s.name]).map((t) => placeOf(t.start)),
    );
    const at = key === home ? placeOf(decl) : undefined;
    const written = toks
      .map((t, i) => ({ t, i, before: toks[i - 1]?.text, after: toks[i + 1]?.text }))
      .filter(({ t }) => t.kind === "name" && locals.has(t.text) && !specAt.has(placeOf(t.start)));
    const occurrence = (t: Token): WasmOccurrence => ({ range: tokenRange(t), isDecl: placeOf(t.start) === at });
    // A name no place in this file could declare is hidden by nothing, so every place is a use.
    const plain = ({ t, i, before, after }: typeof written[number]) => {
      if (placeOf(t.start) === at) return true;
      if (before === "." || declaresType(toks, i)) return false;
      if (kind === "type" && (BEFORE_TYPE.has(before) || after === "{")) return true;
      if (["(", "[", "."].includes(after) && !["function", "get"].includes(before)) return !isMethodMember(toks, i + 1);
      return after !== "=" && (BEFORE_USE.has(before) || isArgument(toks, i));
    };
    if (kind !== "member" && written.every(plain)) return written.map(({ t }) => occurrence(t));
    const alone = aloneReader(statements);
    const uses: WasmOccurrence[] = [];
    if (key === home) uses.push(...await checker.referencesInEntry(text, key, alone.read, { ...target, key }));
    for (const s of imports) {
      if (!isStdKey(s.key)) uses.push(...await checker.referencesInEntry(text, key, alone.read, alone.declOf(s)));
    }
    const bound = new Set((await checker.tokensAt(text, key, alone.read)).map((t) => `${t.line}:${t.char}`));
    // What that check leaves unbound: a type, a member, and a field's or an argument's label.
    const open = written.filter(({ t, before, after }) =>
      !bound.has(placeOf(t.start)) && after !== ":" && (kind === "member" || before !== ".")
    ).map(({ t }) => t);
    if (kind === "type") {
      // One declared inside the file hides the export in the construct around it.
      const own = written.filter(({ t, i }) => placeOf(t.start) !== at && declaresType(toks, i));
      const extents = own.length === 0 ? [] : checker.declExtentsAt(text).map((e) => e.range);
      const hidden = own.map(({ t, i }) =>
        extents.filter((r) => within(r, t.start) && placeOf(r.start) !== placeOf(toks[i - 1].start)).at(-1)
      );
      return open.filter((t) => !hidden.some((r) => r !== undefined && within(r, t.start))).map(occurrence);
    }
    for (const t of imports.some((s) => isStdKey(s.key)) ? written.map((w) => w.t) : open) {
      const site = await checker.definitionSiteAt(text, key, read, t.start.line, t.start.character);
      if (site && fileOf(site.key) === home && placeOf(site.range.start) === placeOf(decl)) uses.push(occurrence(t));
    }
    return uses;
  };

  const users: ExportUser[] = [];
  for (const [key, specs] of found) {
    const doc = docs.get(key);
    if (doc === undefined) continue;
    await pause();
    const spelled = new Map(scan(key, doc.text).toks.map((t) => [placeOf(t.start), t.text]));
    const uses = await usesIn(key, doc.text, specs);
    const named = uses.map((o) => ({ ...o, name: spelled.get(placeOf(o.range.start)) ?? "" }));
    users.push({ ...doc, key, specs, uses: named });
  }
  return { kind, users };
};
