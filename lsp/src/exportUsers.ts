// Which files name an export, and where: the one search behind find-references, rename and the
// export-count lens. Import statements alone say which files can name it. Each of those is then
// checked by itself (`aloneReader`), and against its whole graph only for a use that needs a type.

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import type { VLRange } from "../../compiler/diagnostics.ts";
import { isStdKey } from "./editorText.ts";
import { importStatements, localName, reexportStatements } from "./tokens.ts";
import type { ImportSpec, ImportStatement, Token } from "./tokens.ts";
import type { WasmBinding, WasmChecker, WasmExportTarget, WasmOccurrence } from "./wasmChecker.ts";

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

/**
 * One place a name is written outside the specifiers. `use` is whether no declaration could stand
 * there, for a value and for a type. `decl` is what the file checked by itself binds it to, `null`
 * for nothing, and `undefined` before that check.
 */
type Place = {
  line: number;
  character: number;
  use: { value: boolean; type: boolean };
  declaresType: boolean;
  before?: string;
  label: boolean;
  decl?: WasmBinding["decl"] | null;
};

const PLAIN = { use: { value: true, type: true }, declaresType: false, label: false };

/** What a search has read off one document. A document never changes: an edit makes another. */
type Known = { stems: Set<string>; statements?: ModuleStatement[]; places: Map<string, Place[]> };
const known = new WeakMap<OpenDocument, Known>();
const knownOf = (doc: OpenDocument): Known => {
  const stems = () => new Set(Array.from(doc.text.matchAll(/[/:]([^/:"\n]+)"/g), (m) => m[1]));
  const held = known.get(doc) ?? { stems: stems(), places: new Map() };
  known.set(doc, held);
  return held;
};

/** Whether a document may import the module `key`: a specifier of it ends in the key's last segment. */
export const mayImport = (key: string): (doc: OpenDocument) => boolean => {
  const stem = key.replace(/^.*[/:]/, "").replace(/\.vl$/, "");
  return (doc) => knownOf(doc).stems.has(stem);
};

// The first reading also notes the places of each name the file imports or exports.
const statementsOf = (doc: OpenDocument, key: string, checker: WasmChecker): ModuleStatement[] => {
  const held = knownOf(doc);
  if (held.statements !== undefined) return held.statements;
  const toks = checker.tokens(doc.text);
  held.statements = moduleStatements(toks, key, checker);
  const names = new Set(held.statements.flatMap((s) => s.specs.map(localName)));
  toks.forEach((t, i) => t.text === "export" && toks.slice(i + 2, i + 4).forEach((n) => names.add(n.text)));
  readPlaces(held, names, toks);
  return held.statements;
};

/** `keys` and every file of `docs` that loads one of them, however far away. */
export const loadersOf = async (
  keys: Iterable<string>,
  docs: ReadonlyMap<string, OpenDocument>,
  checker: WasmChecker,
  { fileOf = (key) => key, pause = () => Promise.resolve() }: SearchHost = {},
): Promise<Set<string>> => {
  const loads = new Set(keys);
  for (const target of loads) {
    const may = mayImport(target);
    for (const [key, doc] of docs) {
      if (loads.has(key) || !may(doc)) continue;
      if (knownOf(doc).statements === undefined) await pause();
      if (statementsOf(doc, key, checker).some((s) => fileOf(s.key) === target)) loads.add(key);
    }
  }
  return loads;
};

/** The names each of `statements`' modules is asked for, once each. */
const askedOf = (statements: readonly ModuleStatement[]): Map<string, string[]> => {
  const names = new Map<string, string[]>();
  for (const { key, specs } of statements) {
    names.set(key, [...new Set([...names.get(key) ?? [], ...specs.map((s) => s.name.text)])]);
  }
  return names;
};

/**
 * A reader under which `source` is checked by itself: each module it loads declares the names it is
 * asked for, one a line, and nothing else, but for `std:`. What a name is bound to depends on no
 * more, except after a `.`, and the check costs the one file instead of its whole graph.
 */
export const readAlone = (source: string, key: string, checker: WasmChecker): ModuleReader => {
  const names = askedOf(moduleStatements(checker.tokens(source), key, checker));
  return (key) => names.get(key)?.map((n) => `export let ${n} = 0\n`).join("");
};

// What comes right before a name being used. A name before `=>` may still be a lambda's parameter.
const BEFORE_USE = new Set(["=", ">", "+", "-", "*", "/", "~/", "%", "&", "|", "!", "?", "return", "if", "while"]);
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

/** Whether the bracket at `toks[i]` opens the arguments of a call. */
const opensCall = (toks: readonly Token[], i: number): boolean =>
  toks[i]?.text === "(" && toks[i - 1]?.kind === "name" && !["function", "get"].includes(toks[i - 2]?.text) &&
  !isMethodMember(toks, i);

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

/** Notes in `held` where each of `names` is written. */
const readPlaces = ({ statements, places }: Known, names: ReadonlySet<string>, all: readonly Token[]): void => {
  const specs = statements!.flatMap((s) => s.specs).flatMap((s) => [s.name, s.alias ?? s.name]);
  const skip = new Set(specs.map((t) => placeOf(t.start)));
  const toks = all.filter((t) => t.kind !== "comment");
  for (const n of names) places.set(n, []);
  const open: number[] = [];
  toks.forEach((t, i) => {
    if ("([{".includes(bracket(t))) open.push(i);
    else if (")]}".includes(bracket(t))) open.pop();
    if (t.kind !== "name" || !names.has(t.text) || skip.has(placeOf(t.start))) return;
    const before = toks[i - 1]?.text;
    const after = toks[i + 1]?.text;
    const own = declaresType(toks, i);
    const free = before !== "." && !own;
    const value = free && (["(", "[", "."].includes(after) && !["function", "get"].includes(before)
      ? !isMethodMember(toks, i + 1)
      : after !== "=" && (BEFORE_USE.has(before) || opensCall(toks, open.at(-1) ?? -1)));
    const use = { value, type: value || (free && (BEFORE_TYPE.has(before) || after === "{")) };
    places.get(t.text)!.push({ ...t.start, use, declaresType: own, before, label: after === ":" });
  });
};

const placesOf = (doc: OpenDocument, key: string, name: string, checker: WasmChecker): Place[] => {
  statementsOf(doc, key, checker);
  const held = knownOf(doc);
  if (!held.places.has(name)) readPlaces(held, new Set([name]), checker.tokens(doc.text));
  return held.places.get(name)!;
};

/** Checks `doc` by itself for what its places are bound to, once. */
const bindPlaces = async (doc: OpenDocument, key: string, checker: WasmChecker): Promise<void> => {
  const all = [...knownOf(doc).places.values()].flat();
  if (all.every((p) => p.decl !== undefined)) return;
  const bound = await checker.bindingsAt(doc.text, key, readAlone(doc.text, key, checker));
  const declAt = new Map(bound.map(({ range, decl }) => [placeOf(range.start), decl]));
  for (const p of all) p.decl = declAt.get(placeOf(p)) ?? null;
};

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
  await pause();
  const home = fileOf(target.key);
  const word = target.exportedName;
  const decl = { line: target.declLine - 1, character: target.declCol };
  const { kind } = declarationAt(checker.tokens(docs.get(home)?.text ?? await read(target.key) ?? ""), decl);

  // The names each module publishes the export under, and whether each is the export's own.
  const published = new Map([[home, new Map([[word, true]])]]);
  const found = new Map<string, ExportUser["specs"]>([[home, []]]);
  for (let grew = true; grew;) {
    grew = false;
    const from = [...published].map(([module, names]) => ({ may: mayImport(module), names: [...names.keys()] }));
    for (const [key, doc] of docs) {
      if (!from.some(({ may, names }) => may(doc) && names.some((n) => doc.text.includes(n)))) continue;
      if (knownOf(doc).statements === undefined) await pause();
      const specs = statementsOf(doc, key, checker).flatMap((s) => s.specs).flatMap((s) => {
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
  const loads = unnamed.length === 0 ? found : await loadersOf([home], docs, checker, { fileOf, pause });
  for (const [key] of unnamed) if (loads.has(key)) found.set(key, []);

  const usesIn = async (doc: OpenDocument, key: string, specs: KeyedSpec[]): Promise<ExportUser["uses"]> => {
    const { text } = doc;
    const imports = specs.filter((s) => !s.reexport);
    const locals = new Set(imports.map(localName));
    if (key === home || kind === "member") locals.add(word);
    const written = [...locals].flatMap((name) => placesOf(doc, key, name, checker).map((p) => ({ name, p })));
    const isDecl = (p: Place) => key === home && placeOf(p) === placeOf(decl);
    const use = ({ name, p }: typeof written[number]) => {
      const { line, character } = p;
      const end = { line, character: character + name.length };
      return { name, range: { start: { line, character }, end }, isDecl: isDecl(p) };
    };
    // A name no place in this file could declare is hidden by nothing, so every place is a use.
    if (kind !== "member" && written.every(({ p }) => isDecl(p) || p.use[kind])) return written.map(use);
    await bindPlaces(doc, key, checker);
    const asked = askedOf(statementsOf(doc, key, checker));
    // `std:` is read there from the embedded copy, whose lines may differ from the workspace's: an
    // import is then known by its name, and a member is asked of the whole graph.
    const isStd = (p: Place) => p.decl != null && isStdKey(p.decl.key);
    const uses = written.filter(({ name, p }) => {
      if (isStd(p)) return kind !== "member" && imports.some((s) => isStdKey(s.key) && localName(s) === name);
      return p.decl && (p.decl.key === home && placeOf(p.decl) === placeOf(decl) ||
        imports.some((s) => s.key === p.decl!.key && asked.get(s.key)![p.decl!.line] === s.name.text));
    });
    // What that check leaves unbound: a type, a member, and a field's or an argument's label.
    const open = written.filter(({ p }) =>
      !p.label && (kind === "member" ? p.decl === null || isStd(p) : p.decl === null && p.before !== ".")
    );
    if (kind === "type") {
      // One declared inside the file hides the export in the construct around it.
      const own = written.filter(({ p }) => !isDecl(p) && p.declaresType);
      const toks = own.length === 0 ? [] : checker.tokens(text).filter((t) => t.kind !== "comment");
      const extents = own.length === 0 ? [] : checker.declExtentsAt(text).map((e) => e.range);
      const hidden = own.map(({ p }) => {
        const before = toks[toks.findIndex((t) => placeOf(t.start) === placeOf(p)) - 1];
        return extents.filter((r) => within(r, p) && placeOf(r.start) !== placeOf(before.start)).at(-1);
      });
      return open.filter(({ p }) => !hidden.some((r) => r !== undefined && within(r, p))).map(use);
    }
    for (const w of open) {
      const site = await checker.definitionSiteAt(text, key, read, w.p.line, w.p.character);
      if (site && fileOf(site.key) === home && placeOf(site.range.start) === placeOf(decl)) uses.push(w);
    }
    // An operator's declaration is spelled as a string, which is no place of a name.
    if (key === home && uses.length === 0) uses.push({ name: word, p: { ...PLAIN, ...decl } });
    return uses.map(use);
  };

  const users: ExportUser[] = [];
  for (const [key, specs] of found) {
    const doc = docs.get(key);
    if (doc === undefined) continue;
    await pause();
    users.push({ ...doc, key, specs, uses: await usesIn(doc, key, specs) });
  }
  return { kind, users };
};
