// The seed's tokens as the editor features read them, and the import statements among them.
// `WasmChecker.tokens` produces the list, so a comment, a string and a `\{…}` hole mean here
// what they mean to `vl check`.

import type { LspRange } from "./typeFeatures.ts";

/** A 0-based LSP position. */
export type LexPos = { line: number; character: number };

/** A token's class, in the seed's order (`lexClassOf`, compiler/driver.vl). */
export const TOKEN_KINDS = [
  "keyword",
  "operator",
  "number",
  "literal", // `true`, `false`, `null`
  "comment",
  "template", // a part of a string with `\{…}` holes, its delimiters included
  "name",
  "string",
  "punct",
] as const;

export type TokenKind = typeof TOKEN_KINDS[number];

/** One token in source order; char literals and newlines are left out. */
export type Token = {
  kind: TokenKind;
  /** The source text, or a `string`'s value with its escapes resolved. */
  text: string;
  start: LexPos;
  end: LexPos;
  /** The source span `[from, to)`. */
  from: number;
  to: number;
};

/** One import specifier; `alias` is present for `name as alias`, and `end` is past its comma. */
export type ImportSpec = { name: Token; alias?: Token; from: number; to: number; end: number };

/** One finished `import` statement; `specs` is undefined for a bare `import "x"`. */
export type ImportStatement = {
  path: string;
  specs?: ImportSpec[];
  start: LexPos;
  end: LexPos;
  from: number;
  to: number;
};

/** The name a specifier binds in the importing file. */
export const localName = (s: ImportSpec): string => (s.alias ?? s.name).text;

export const tokenRange = (t: Token): LspRange => ({ start: t.start, end: t.end });

/** Every finished import statement, in order. One still being typed is left out. */
export const importStatements = (toks: readonly Token[]): ImportStatement[] => fromStatements(toks, "import");

/** Every finished `export { … } from "…"` statement, in order. */
export const reexportStatements = (toks: readonly Token[]): ImportStatement[] => fromStatements(toks, "export");

const fromStatements = (toks: readonly Token[], keyword: "import" | "export"): ImportStatement[] => {
  const out: ImportStatement[] = [];
  for (let k = 0; k < toks.length; k++) {
    const head = toks[k];
    if (head.kind !== "keyword" || head.text !== keyword) continue;
    // Such a statement ends at its first string.
    const code: Token[] = [];
    let last = k + 1;
    for (; last < toks.length; last++) {
      if (toks[last].kind !== "comment") code.push(toks[last]);
      if (toks[last].kind === "string") break;
    }
    let j = 0;
    let specs: ImportSpec[] | undefined;
    if (code[j]?.text === "{" && code[j].kind === "punct") {
      specs = [];
      for (j++; code[j]?.kind === "name"; j++) {
        const name = code[j];
        const alias = code[j + 1]?.text === "as" && code[j + 2]?.kind === "name" ? code[j + 2] : undefined;
        if (alias !== undefined) j += 2;
        const to = (alias ?? name).to;
        const comma = code[j + 1]?.text === "," ? code[++j] : undefined;
        specs.push({ name, alias, from: name.from, to, end: comma?.to ?? to });
        if (comma === undefined) {
          j++;
          break;
        }
      }
      if (code[j]?.text !== "}" || code[j + 1]?.text !== "from") continue;
      j += 2;
    }
    const path = code[j];
    if (path?.kind !== "string" || (keyword === "export" && specs === undefined)) continue;
    out.push({ path: path.text, specs, start: head.start, end: path.end, from: head.from, to: path.to });
    k = last;
  }
  return out;
};

/** The index of the specifier with a name or alias touching `pos`, or -1. */
export const specAt = (specs: readonly ImportSpec[], pos: LexPos): number =>
  specs.findIndex((s) => touches(s.name, pos) || (s.alias !== undefined && touches(s.alias, pos)));

/** Whether `pos` is inside a one-line `t` or at either end of it. */
export const touches = (t: LspRange, pos: LexPos): boolean =>
  t.start.line === pos.line && t.start.character <= pos.character && pos.character <= t.end.character;
