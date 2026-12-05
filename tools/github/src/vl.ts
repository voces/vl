// The VL-specific half of the github.com tools: the grammar the VS Code extension ships, and the
// map from its scopes to the `pl-*` classes github.com already colours for light and dark themes.
// Everything that would change for another language is in this file.

import grammar from "../../../lsp/syntaxes/vital.tmLanguage.json" with { type: "json" };
import { compileGrammar, type LineState, type Token, tokenizeLine } from "./tmLite.ts";

const ROOT = compileGrammar(grammar);
const BASE = grammar.scopeName;

// Innermost scope first; the first prefix that matches decides. "" paints the token plain, which
// keeps an interpolated expression inside a string from taking the string's colour. Spans are flat,
// so only classes github.com colours on their own are used (`pl-cce` and `pl-pse` need a parent).
const CLASS_BY_SCOPE: Array<[string, string]> = [
  ["comment", "pl-c"],
  ["punctuation.definition.template-expression", "pl-k"],
  ["meta.template.expression", ""],
  ["constant.character.escape", "pl-c1"],
  ["string", "pl-s"],
  ["keyword.operator", "pl-c1"],
  ["keyword", "pl-k"],
  ["storage", "pl-k"],
  ["constant", "pl-c1"],
  ["support.type", "pl-c1"],
  ["entity.name.function", "pl-en"],
  ["entity.name.type", "pl-en"],
  ["entity.name.label", "pl-v"],
];

const classOf = (scopes: string[]): string => {
  for (let i = scopes.length - 1; i >= 0; i--) {
    for (const [prefix, cls] of CLASS_BY_SCOPE) {
      if (scopes[i] === prefix || scopes[i].startsWith(prefix + ".")) return cls;
    }
  }
  return "";
};

export type Span = { text: string; cls: string };

/** Tokenizes VL source into one array of coloured spans per line (split on \n, \r dropped). */
export const highlightVl = (source: string): Span[][] => {
  let state: LineState = [];
  return source.split("\n").map((raw) => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const r = tokenizeLine(ROOT, line, state, BASE);
    state = r.state;
    return merge(r.tokens);
  });
};

const merge = (tokens: Token[]): Span[] => {
  const out: Span[] = [];
  for (const t of tokens) {
    const cls = classOf(t.scopes);
    const last = out[out.length - 1];
    if (last && last.cls === cls) last.text += t.text;
    else out.push({ text: t.text, cls });
  }
  return out;
};

/** The file extension and fence info-string this language is shown under. */
export const VL_FENCE = "vl";
export const VL_EXT = ".vl";

/** The deployed playground (.github/workflows/pages.yml); a `#v1:` hash carries the source. */
export const PLAYGROUND_URL = "https://voces.github.io/vl/";

/** The repository whose rolling release carries the compiler seed, and whose std/ a fence reads. */
export const VL_REPO = { owner: "voces", repo: "vl" };

/** The rolling seed release (.github/workflows/publish-seed.yml): bytes, checksum, source commit. */
export const SEED_URL = "https://github.com/voces/vl/releases/download/seed-latest/";

/** The repository path of the module a `std:` key names. */
export const stdPath = (key: string): string => "std/" + key.slice("std:".length) + ".vl";
