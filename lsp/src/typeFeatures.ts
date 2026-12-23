// Pure helpers that turn the wasm checker's answers (`wasmChecker.ts`) into LSP wire shapes:
// semantic tokens and their legend, inlay hints, completions, document symbols, code lenses
// and the hover-doc renderer. Nothing executable is imported from the compiler, so the Node
// server (`server.ts`) and the browser playground (`playground/src/lspAdapter.ts`) share it,
// and unit tests import it without `vscode-languageserver`.
//
// Positions: the checker reports 1-based line, 0-based column. These helpers emit plain
// 0-based positions; the host wraps them in the real LSP shapes.

import type { BindingKind } from "../../compiler/coreTypes.ts";
import type {
  WasmBuiltin,
  WasmExactConst,
  WasmExactConstAt,
  WasmExtent,
  WasmInlayCandidate,
  WasmMemberCompletion,
  WasmMemberToken,
  WasmOccurrence,
  WasmScopeBinding,
  WasmToken,
  WasmTypeName,
  WasmUfcsCandidate,
} from "./wasmChecker.ts";
import { isStdKey } from "./editorText.ts";
import { type ImportStatement, specAt, type Token, type TokenKind } from "./tokens.ts";

// ---- semantic tokens (D5) ---------------------------------------------------

// The legend. Order is the contract: encoded token and modifier indices point into these
// arrays, and `onInitialize` advertises the same legend, so entries are append-only.
// `boolean` is a custom type for `true`/`false`/`null`; clients fall back to a default colour.
export const SEMANTIC_TOKEN_TYPES = [
  "variable", // a local `let`/`const`
  "parameter", // a function parameter
  "function", // a function declaration / callee
  "type", // a `type` alias / type-position name
  "keyword", // control-flow / declaration keywords
  "string", // string literal
  "number", // numeric literal
  "boolean", // `true` / `false` / `null` literal (custom; not in the LSP spec)
  "operator", // operators & punctuation operators
  "comment", // `//` line comment (incl. `///` doc comments)
  "property", // an object field member name (`o.x`)
  "method", // a function-typed member name (`xs.get`, `s.slice`)
] as const;

export const SEMANTIC_TOKEN_MODIFIERS = [
  "declaration", // the defining occurrence (`isDecl`), vs a use
  "readonly", // a getter read (`get x(self: T)`): a computed property that cannot be assigned
] as const;

export const SEMANTIC_TOKEN_LEGEND = {
  tokenTypes: [...SEMANTIC_TOKEN_TYPES],
  tokenModifiers: [...SEMANTIC_TOKEN_MODIFIERS],
};

/** Token-type indices by name, derived from {@link SEMANTIC_TOKEN_TYPES}. */
const TT = Object.fromEntries(
  SEMANTIC_TOKEN_TYPES.map((name, i) => [name, i]),
) as Record<(typeof SEMANTIC_TOKEN_TYPES)[number], number>;

const DECLARATION_BIT = 1 << 0; // index 0 in SEMANTIC_TOKEN_MODIFIERS
const READONLY_BIT = 1 << 1; // index 1 in SEMANTIC_TOKEN_MODIFIERS

/** One classified single-line token span, in 0-based LSP coordinates. */
export type ClassifiedToken = {
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  tokenType: number; // index into SEMANTIC_TOKEN_TYPES
  tokenModifiers: number; // bitset over SEMANTIC_TOKEN_MODIFIERS
};

/**
 * Delta-encode tokens, sorted by (line, char), into LSP's flat `data` groups of five:
 * `[deltaLine, deltaChar, length, tokenType, tokenModifiers]`. `deltaChar` is relative to
 * the previous token only on the same line, otherwise absolute.
 */
export const encodeSemanticTokens = (tokens: ClassifiedToken[]): number[] => {
  const data: number[] = [];
  let prevLine = 0;
  let prevChar = 0;
  for (const t of tokens) {
    const deltaLine = t.line - prevLine;
    const deltaChar = deltaLine === 0 ? t.char - prevChar : t.char;
    data.push(deltaLine, deltaChar, t.length, t.tokenType, t.tokenModifiers);
    prevLine = t.line;
    prevChar = t.char;
  }
  return data;
};

// The legend entry of a lexical class. Names are coloured by the identifier and member layers,
// and a plain string has no entry, so the TextMate grammar keeps its escape scopes there.
const TOKEN_KIND_TYPE: Partial<Record<TokenKind, number>> = {
  keyword: TT.keyword,
  operator: TT.operator,
  number: TT.number,
  literal: TT.boolean,
  comment: TT.comment,
  template: TT.string,
};

/** The two operator tokens spelling `=>` colour as one keyword, a binder like TypeScript's. */
const isArrow = (a: Token, b: Token | undefined): boolean =>
  a.text === "=" && b?.text === ">" && a.to === b.from;

/**
 * The whole document's encoded tokens. Where layers overlap, a resolved identifier wins over
 * a member name, and both over the lexical class.
 */
export const semanticTokensDataFromWasm = (
  idents: readonly WasmToken[],
  lexical: readonly Token[],
  members: readonly WasmMemberToken[],
): number[] => {
  const named = new Map<number, ClassifiedToken>();
  const keyOf = (line: number, char: number): number => line * 2 ** 24 + char;
  const add = (line: number, char: number, length: number, tokenType: number, tokenModifiers: number): void => {
    if (length > 0) named.set(keyOf(line, char), { line, char, length, tokenType, tokenModifiers });
  };
  for (const m of members) {
    add(m.line, m.char, m.length, m.isMethod ? TT.method : TT.property, m.isGetter ? READONLY_BIT : 0);
  }
  // `bindKind` indexes the legend's first three entries.
  for (const id of idents) add(id.line, id.char, id.length, id.bindKind, id.isDecl ? DECLARATION_BIT : 0);
  const out: ClassifiedToken[] = [...named.values()];
  for (let i = 0; i < lexical.length; i++) {
    const t = lexical[i];
    const arrow = isArrow(t, lexical[i + 1]);
    const tokenType = arrow ? TT.keyword : TOKEN_KIND_TYPE[t.kind];
    const { line, character: char } = t.start;
    if (tokenType !== undefined && !named.has(keyOf(line, char))) {
      out.push({ line, char, length: arrow ? 2 : t.to - t.from, tokenType, tokenModifiers: 0 });
    }
    if (arrow) i++;
  }
  return encodeSemanticTokens(out.sort((a, b) => a.line - b.line || a.char - b.char));
};

// ---- inlay hints (D6) -------------------------------------------------------

/** One inferred-type inlay hint in 0-based coordinates; `label` is the full text (`": i32"`). */
export type TypeInlayHint = {
  line: number; // 0-based
  char: number; // 0-based, one past the identifier's last char
  label: string;
};

/** A 0-based half-open LSP range to filter hints by (the request's `range`). */
export type LspRange = {
  start: { line: number; character: number };
  end: { line: number; character: number };
};

const posInRange = (line: number, char: number, range: LspRange): boolean => {
  const { start, end } = range;
  const afterStart = line > start.line ||
    (line === start.line && char >= start.character);
  const beforeEnd = line < end.line ||
    (line === end.line && char <= end.character);
  return afterStart && beforeEnd;
};

/** The index of the first token of `code` starting at or after the 0-based (`line`, `char`). */
const tokenIndexAt = (code: readonly Token[], line: number, char: number): number => {
  let lo = 0;
  let hi = code.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const s = code[mid].start;
    if (s.line < line || (s.line === line && s.character < char)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/** The index of the `)` closing the first `(` at or after `i`, or -1. */
const closingParen = (code: readonly Token[], i: number): number => {
  for (let depth = 0; i < code.length; i++) {
    if (code[i].kind !== "punct") continue;
    if (code[i].text === "(") depth++;
    else if (code[i].text === ")" && --depth <= 0) return depth === 0 ? i : -1;
  }
  return -1;
};

// Editor types come from `tyToStr` (compiler/typecheck.vl). Inlay hints and hover fences claim
// to be VL, so `<error>` and `<?>`, which mark an absent type, are suppressed; `…` and `_` still
// show the type's shape. No writable type contains `<`, so a substring test is exact.
const ABSENT_TYPE_MARKERS = ["<error>", "<?>"];

/**
 * Whether a rendered type can show in an annotation-shaped surface: non-empty and free of
 * the {@link ABSENT_TYPE_MARKERS}.
 */
export const isDisplayableType = (rendered: string): boolean =>
  rendered.length > 0 && !ABSENT_TYPE_MARKERS.some((m) => rendered.includes(m));

/**
 * Type inlay hints from the checker's candidates: a value's after its name, a function's
 * return type after its `)`. One already annotated (a `:` comes next) or outside `range` is
 * left out.
 */
export const inlayHintsFromWasm = (
  candidates: readonly WasmInlayCandidate[],
  range: LspRange | undefined,
  tokens: readonly Token[],
): TypeInlayHint[] => {
  const code = tokens.filter((t) => t.kind !== "comment");
  const hints: TypeInlayHint[] = [];
  for (const c of candidates) {
    // A hint suggests the annotation to write, so a type with no spelling gets none.
    if (!isDisplayableType(c.type)) continue;
    let next = tokenIndexAt(code, c.line - 1, c.col);
    let at = { line: c.line - 1, character: c.col };
    if (c.kind === 1) {
      const close = closingParen(code, next);
      if (close < 0) continue;
      at = code[close].end;
      next = close + 1;
    }
    if (code[next]?.text === ":" && code[next].kind !== "string") continue;
    if (range && !posInRange(at.line, at.character, range)) continue;
    hints.push({ line: at.line, char: at.character, label: `: ${c.type}` });
  }
  return hints;
};

/** LSP-neutral highlight kind; `server.ts` maps to `DocumentHighlightKind`. */
export type HighlightKind = "read" | "write";

/** One document highlight: an occurrence span + read/write classification. */
export type DocumentHighlightSpan = { range: LspRange; kind: HighlightKind };

/** Occurrences as highlights: the declaration is a `write`, the rest `read`. */
export const documentHighlights = (occurrences: readonly WasmOccurrence[]): DocumentHighlightSpan[] =>
  occurrences.map((o) => ({ range: o.range, kind: o.isDecl ? "write" : "read" }));

/** LSP-neutral outline kind; `server.ts` maps to `SymbolKind`. */
export type OutlineSymbolKind = "function" | "variable" | "constant" | "type";

// Nested document symbols from `declExtentsAt`. `range` is the whole declaration, which lets
// sticky scroll pin a function header, and nested declarations are children, so breadcrumbs
// read `outer > inner`. Control-flow blocks and lambdas bound straight to a `const`/`let` are
// not symbols; other lambdas are. Blocks still fold (`folding.ts`).

/** One outline entry with its children — `server.ts` maps to `DocumentSymbol`. */
export type OutlineNode = {
  name: string;
  kind: OutlineSymbolKind;
  exported: boolean;
  /** The name (a lambda: its `(`) — a `DocumentSymbol`'s `selectionRange`. */
  selection: LspRange;
  /** The whole declaration — a `DocumentSymbol`'s `range`. */
  range: LspRange;
  children: OutlineNode[];
};

/** The display name of a lambda that earns its own outline entry. */
const LAMBDA_NAME = "(lambda)";

// The outline kind an extent kind maps to, or undefined when the extent is not a
// symbol at all (every block, and the lambda case `nestedDocumentSymbols` filters).
const OUTLINE_OF_EXTENT: Partial<
  Record<WasmExtent["kind"], OutlineSymbolKind>
> = {
  function: "function",
  lambda: "function",
  type: "type",
  const: "constant",
  let: "variable",
};

/**
 * The nested outline for `extents`, which arrive in pre-order. A non-symbol extent adds no
 * node and its children attach to the nearest symbol ancestor. An empty `exportedNames`
 * leaves every exported flag false.
 */
export const nestedDocumentSymbols = (
  extents: readonly WasmExtent[],
  exportedNames: ReadonlySet<string>,
): OutlineNode[] => {
  const roots: OutlineNode[] = [];
  // Native row index → the node it produced, or the nearest ancestor node.
  const owner: (OutlineNode | undefined)[] = [];
  for (const e of extents) {
    const parent = e.parent >= 0 && e.parent < owner.length
      ? owner[e.parent]
      : undefined;
    const kind = OUTLINE_OF_EXTENT[e.kind];
    // A lambda whose binding is right there is the binding's value, not a second
    // entry beside it: `const f = (x) => …` outlines as `f`, once.
    const bound = e.kind === "lambda" &&
      (parent?.kind === "constant" || parent?.kind === "variable");
    if (kind === undefined || bound) {
      owner.push(parent);
      continue;
    }
    const name = e.name.length > 0 ? e.name : LAMBDA_NAME;
    const width = e.name.length > 0 ? e.name.length : 1;
    const node: OutlineNode = {
      name,
      kind,
      exported: exportedNames.has(e.name),
      selection: {
        start: e.header,
        end: { line: e.header.line, character: e.header.character + width },
      },
      range: e.range,
      children: [],
    };
    owner.push(node);
    if (parent === undefined) roots.push(node);
    else parent.children.push(node);
  }
  return roots;
};

// Code lens: one "N refs" lens per export, read from the workspace use-map the save pass keeps
// (`lastUseMap` in server.ts). Reference locations are computed lazily in `codeLens/resolve`.

/** One export decl to consider for a lens (native 1-based line, 0-based col). */
export type ExportDeclForLens = {
  name: string;
  declLine: number;
  declCol: number;
};

/** One shaped lens: the export's name span (0-based, LSP) + its total count. */
export type ExportRefLens = {
  name: string;
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  count: number; // cross + local
};

/**
 * One lens per export named in `counts` (this file's slice of the use-map), showing
 * `cross + local`. Undefined `counts` yields no lenses, and an export missing from the map is
 * skipped rather than shown as zero. The first declaration wins on a duplicate name.
 */
export const exportRefLenses = (
  exports: ExportDeclForLens[],
  counts: ReadonlyMap<string, ExportRefCountsForLens> | undefined,
): ExportRefLens[] => {
  if (counts === undefined) return [];
  const out: ExportRefLens[] = [];
  const seen = new Set<string>();
  for (const e of exports) {
    if (seen.has(e.name)) continue;
    seen.add(e.name);
    const c = counts.get(e.name);
    if (c === undefined) continue;
    out.push({
      name: e.name,
      line: e.declLine > 0 ? e.declLine - 1 : 0,
      char: e.declCol,
      length: e.name.length,
      count: c.cross + c.local,
    });
  }
  return out;
};

/** The use-map's per-export counts (structurally `ExportRefCounts`). */
export type ExportRefCountsForLens = { cross: number; local: number };

/** The lens title: `0 refs` / `1 ref` / `N refs`. */
export const refCountLensTitle = (count: number): string =>
  `${count} ref${count === 1 ? "" : "s"}`;

// Status-bar seed indicator: a missing or refused seed empties every feature, so the server
// forwards the seed origin as `vl/seedOrigin` and the extension shows it. This is the pure
// rendering.

/** The `vl/seedOrigin` payload: the winning rung, or null when NO seed loaded. */
export type SeedOriginInfo = { label: string; detail: string; bytes: number };

/** What the status bar shows. `degraded` → warning background + icon. */
export type SeedStatusView = { text: string; tooltip: string; degraded: boolean };

/** A byte count → a human size for the tooltip (`1.6 MiB` / `312 KiB`). */
const humanBytes = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
    : `${Math.max(1, Math.round(bytes / 1024))} KiB`;

/** Render a seed origin for the status bar; no seed gets the warning icon and background. */
export const seedStatusView = (origin: SeedOriginInfo | null): SeedStatusView =>
  origin === null
    ? {
      text: "$(warning) vl: no seed",
      tooltip: "No VL compiler seed loaded — diagnostics, hover, completion " +
        "and navigation are disabled. Put `vl` on PATH or set " +
        "`vl.compilerWasm`; the VL output channel lists every location " +
        "tried.",
      degraded: true,
    }
    : {
      text: `vl: ${origin.label}`,
      tooltip: `VL compiler seed — ${origin.label}\n${origin.detail} (${
        humanBytes(origin.bytes)
      })`,
      degraded: false,
    };

// ---- completion (D3) --------------------------------------------------------

/**
 * The completion category in LSP-neutral terms; `server.ts` maps it to `CompletionItemKind`.
 */
export type CompletionKind = BindingKind | "keyword" | "snippet" | "property";

/** One completion candidate, runtime-agnostic; `server.ts` wraps it for LSP. */
export type Completion = {
  /** The text inserted / the label shown. */
  name: string;
  kind: CompletionKind;
  /** A short type rendering for the detail column, when a type is known. */
  detail?: string;
  /** Label-row text when it is not `: <detail>`; an exact constant shows its value (` = 192`). */
  labelDetail?: string;
  /** The declaration's `///` doc-comment, rendered above the type block (see {@link docMarkdown}). */
  doc?: string;
  /** Snippet insert text in LSP tab-stop syntax; absent when `name` is the insert text. */
  insertText?: string;
  /** `labelDetails.description`, right-aligned; auto-import items carry the module key. */
  description?: string;
  /** LSP `additionalTextEdits`; auto-import items carry the import rewrite and rank after in-scope names. */
  extraEdits?: CompletionEdit[];
};

/** One extra edit a completion applies on accept (`additionalTextEdits`). */
export type CompletionEdit = { range: LspRange; newText: string };

/**
 * The inline type on a completion's label row (`labelDetails.detail`). The top-level
 * `detail` would repeat the type in the panel header above the `documentation` block.
 */
export const typeLabelDetail = (typeStr: string): string => `: ${typeStr}`;

/** A type in a fenced code block tagged `languageId`, so the client highlights it. */
export const typeMarkdown = (typeStr: string, languageId: string): string =>
  "```" + languageId + "\n" + typeStr + "\n```";

/**
 * The hover and completion `documentation` body: the `///` doc prose, a blank line, then the
 * fenced type. No doc gives the bare type block; an empty `typeStr` gives the prose alone.
 */
export const docMarkdown = (typeStr: string, languageId: string, doc?: string): string =>
  [doc?.trim(), typeStr === "" ? "" : typeMarkdown(typeStr, languageId)].filter(Boolean).join("\n\n");

/**
 * A hover body with a function's one-line effects summary under it ("writes: none · reads:
 * none · …"). No summary leaves the body unchanged.
 */
export const withEffects = (markdown: string, effects?: string): string => {
  const line = effects?.trim();
  if (!line) return markdown;
  return markdown ? `${markdown}\n\n${line}` : line;
};

// Exact constants: an unannotated literal `const` has no single type; it is typed at each
// use. Hover shows the value (`const SIZE = 192`, or `SIZE: i64 = 192` at a use).

/** A float's exact decimal longer than this is shown at f64 precision instead. */
const EXACT_FLOAT_SHOWN_MAX = 24;

/** A decimal literal's exact value: sign, significant digits and the power of ten under them. */
type DecimalParts = { neg: boolean; digits: string; exp: number };

const decimalParts = (text: string): DecimalParts | undefined => {
  const m = /^(-?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text.replaceAll("_", ""));
  if (!m) return undefined;
  const frac = m[3] ?? "";
  const all = (m[2] + frac).replace(/^0+/, "");
  if (all === "") return { neg: false, digits: "0", exp: 0 };
  const digits = all.replace(/0+$/, "");
  return { neg: m[1] === "-", digits, exp: Number(m[4] ?? 0) - frac.length + all.length - digits.length };
};

/** The exact decimal expansion of the finite double `x`, in `decimalParts`' form. */
const doubleParts = (x: number): DecimalParts => {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, Math.abs(x));
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & ((1n << 52n) - 1n);
  const m = biased === 0 ? frac : frac | (1n << 52n);
  const e = (biased === 0 ? 1 : biased) - 1075;
  const all = (e >= 0 ? m << BigInt(e) : m * 5n ** BigInt(-e)).toString();
  const digits = all.replace(/0+$/, "") || "0";
  return { neg: x < 0, digits, exp: (e >= 0 ? 0 : e) + all.length - digits.length };
};

/** `p` in scientific form, `1e-400` or `1.25e30`. */
const sciText = (p: DecimalParts): string =>
  (p.neg ? "-" : "") + p.digits[0] + (p.digits.length > 1 ? "." + p.digits.slice(1) : "") +
  "e" + (p.exp + p.digits.length - 1);

/** A JS number as a VL float literal. */
const floatText = (x: number): string => {
  const t = String(x).replace("e+", "e");
  return /[.e]/.test(t) ? t : t + ".0";
};

/**
 * The value an exact constant shows at a use typed `at` ("" for none), short when a short
 * spelling is exact. At `f32`/`f64` it is the value at that width. `rounded` marks inexact text.
 */
export const exactConstValue = (
  c: WasmExactConst,
  at = "",
): { text: string; rounded: boolean } => {
  if (c.kind !== "float") return { text: c.shown, rounded: false };
  const p = decimalParts(c.shown);
  if (at === "i32" || at === "i64") {
    // A whole float constant delivered to an integer is that integer.
    if (p !== undefined && p.exp >= 0) {
      const v = BigInt(p.digits) * 10n ** BigInt(p.exp);
      return { text: (p.neg ? "-" : "") + v.toString(), rounded: false };
    }
  }
  // A float constant folds in IEEE (E9.1). It is rounded when its shortest round-trip text is
  // not exactly the double, or when read at `f32`.
  const x = Number(c.shown);
  if (Number.isFinite(x)) {
    const v = at === "f32" ? Math.fround(x) : x;
    const d = doubleParts(x);
    const exact = p !== undefined && (x === 0 ? /^0*$/.test(p.digits) : p.digits === d.digits && p.exp === d.exp);
    return { text: floatText(v), rounded: v !== x || (p !== undefined && !exact && (x === 0 || p.digits.length > 17)) };
  }
  // Past the double range: the literal as written, or its first 17 digits.
  if (c.shown.length <= EXACT_FLOAT_SHOWN_MAX) return { text: c.shown, rounded: false };
  if (p !== undefined && p.digits.length <= 17) return { text: sciText(p), rounded: false };
  if (p === undefined) return { text: c.shown, rounded: false };
  return { text: sciText({ ...p, digits: p.digits.slice(0, 17), exp: p.exp + p.digits.length - 17 }), rounded: true };
};

/** The signed value of the bit pattern `mag` read at a `bits`-wide integer, or undefined. */
const patternAt = (mag: string, bits: number): bigint | undefined => {
  let v: bigint;
  try {
    v = BigInt(mag);
  } catch {
    return undefined;
  }
  const span = 1n << BigInt(bits);
  if (v < 0n) return v >= -(span >> 1n) ? v : undefined;
  if (v >= span) return undefined;
  return v >= span >> 1n ? v - span : v;
};

/** The prose under an exact constant's hover: a pattern's reading per integer width, or its kind. */
export const exactConstNote = (c: WasmExactConst, at?: string): string => {
  if (c.kind === "pattern") {
    const widths = at === "i32" || at === "i64" ? [at] : ["i32", "i64"];
    const reads = widths
      .map((w) => ({ w, v: patternAt(c.mag, w === "i32" ? 32 : 64) }))
      .filter((r) => r.v !== undefined);
    if (reads.length === 2 && reads[0].v === reads[1].v) {
      return `bit pattern; ${reads[0].v} at i32 and i64`;
    }
    if (reads.length === 0) return "bit pattern";
    return "bit pattern; " + reads.map((r) => `${r.v} at ${r.w}`).join(", ");
  }
  const what = c.kind === "float" ? "float constant" : "integer constant";
  let rounded = "";
  if (exactConstValue(c, at).rounded) {
    rounded = at === "f32" || at === "f64" ? ` (its ${at} value here)` : " (shown at f64 precision)";
  }
  return `${what}${rounded}; typed at each use`;
};

/** An exact constant's hover: the code line and the note beneath it. */
export const exactConstHover = (
  name: string,
  c: WasmExactConstAt,
): { code: string; note: string } => {
  const value = exactConstValue(c, c.role === "use" ? c.type : "").text;
  if (c.role === "decl") {
    return { code: `const ${name} = ${value}`, note: exactConstNote(c) };
  }
  const typed = c.type === "" ? name : `${name}: ${c.type}`;
  return { code: `${typed} = ${value}`, note: exactConstNote(c, c.type) };
};

/** Map a 0/1/2 scope kind to its {@link CompletionKind} (variable/parameter/function). */
const scopeBindingKind = (kind: number): CompletionKind =>
  kind === 1 ? "parameter" : kind === 2 ? "function" : "variable";

/**
 * Completions for `scopeAt` bindings, de-duped by name (last wins). `server.ts` merges them
 * over the builtin completions, so a user binding shadows a builtin of the same name.
 */
export const scopeCompletionsFromBindings = (
  bindings: readonly WasmScopeBinding[],
): Completion[] => {
  const byName = new Map<string, Completion>();
  for (const b of bindings) {
    if (b.exact !== undefined) {
      // An exact constant has no single type: the row shows its value, the panel its
      // declaration — the same text its hover leads with.
      const value = exactConstValue(b.exact).text;
      byName.set(b.name, {
        name: b.name,
        kind: scopeBindingKind(b.kind),
        detail: `const ${b.name} = ${value}`,
        labelDetail: ` = ${value}`,
        doc: b.doc,
      });
      continue;
    }
    byName.set(b.name, {
      name: b.name,
      kind: scopeBindingKind(b.kind),
      // Rendered as `: T` and as a `vl` fence, so it takes the inlay label's filter.
      detail: isDisplayableType(b.type) ? b.type : undefined,
      // The `///` block, rendered above the type by `docMarkdown`; prose is not type-filtered.
      doc: b.doc,
    });
  }
  return [...byName.values()];
};

/**
 * Completions for the `type` names in scope, de-duped by name (first wins). Names in `taken`
 * (already offered as values) are skipped, so one label never carries two items.
 */
export const typeCompletionsFromWasm = (
  types: readonly WasmTypeName[],
  taken: (name: string) => boolean,
): Completion[] => {
  const byName = new Map<string, Completion>();
  for (const t of types) {
    if (taken(t.name) || byName.has(t.name)) continue;
    byName.set(t.name, {
      name: t.name,
      kind: "type",
      // An IMPORTED type has no rendered body here (see `WasmTypeName`), and an empty
      // detail is dropped rather than shown as an empty code block.
      detail: isDisplayableType(t.detail) ? t.detail : undefined,
      doc: t.doc,
    });
  }
  return [...byName.values()];
};

/** Completions from `builtinCompletions`: function-kind builtins as `function`, type-kind as `type`. */
export const builtinCompletionsFromWasm = (
  builtins: readonly WasmBuiltin[],
): Completion[] =>
  builtins.map((b) => ({
    name: b.name,
    kind: b.kind === 1 ? "function" : "type",
    detail: isDisplayableType(b.detail) ? b.detail : undefined,
  }));

/**
 * Completions from `memberCompletionsAt`: function-typed members as `function`, others as
 * `variable`, de-duped by name (first wins).
 */
export const memberCompletionsFromWasm = (
  members: readonly WasmMemberCompletion[],
): Completion[] => {
  const byName = new Map<string, Completion>();
  for (const m of members) {
    if (byName.has(m.name)) continue;
    byName.set(m.name, {
      name: m.name,
      kind: m.isMethod ? "function" : m.isGetter ? "property" : "variable",
      detail: isDisplayableType(m.detail) ? m.detail : undefined,
      // The field's `///` block, rendered above the type by `docMarkdown`; prose is not type-filtered.
      doc: m.doc,
    });
  }
  return [...byName.values()];
};

// Hard keywords are reserved by the lexer; soft keywords lex as identifiers and are syntax at
// one parser position each. `keywordKind` in `compiler/lexer.vl` is the authority, and
// `tests/node/meta/keyword_vocabulary.ts` checks both lists against it. Rename refuses both
// as a new name (`invalidNewNameReason`), since a soft keyword re-parses as syntax in
// positions a renamed name can reach (`for x in xs`, `type N = new T`).
export const VL_HARD_KEYWORDS: readonly string[] = [
  "function",
  "if",
  "else",
  "while",
  "for",
  "const",
  "let",
  "return",
  "is",
  "await",
  "break",
  "continue",
  "match",
  "import",
  "export",
  "extern",
  "type",
  "true",
  "false",
  "null",
];

export const VL_SOFT_KEYWORDS: readonly string[] = [
  "as",
  "field",
  "finish",
  "flat",
  "from",
  "in",
  "infer",
  "new",
  "readonly",
  "record",
  "refuse",
  "step",
  "to",
  "until",
];

/**
 * Keyword completions: every hard and soft keyword as a plain `keyword` item. The client
 * filters by prefix. Empty after a `.`.
 */
export const keywordCompletions = (afterDot: boolean): Completion[] => {
  if (afterDot) return [];
  return [...VL_HARD_KEYWORDS, ...VL_SOFT_KEYWORDS].map((kw) => ({
    name: kw,
    kind: "keyword" as const,
  }));
};

/**
 * Skeleton snippets for common declaration and control-flow forms, in LSP tab-stop syntax.
 * The label is the trigger keyword and `kind` is `snippet`. Empty after a `.`.
 */
export const snippetCompletions = (afterDot: boolean): Completion[] => {
  if (afterDot) return [];
  return [
    {
      name: "function",
      kind: "snippet" as const,
      insertText: "function ${1:name}(${2:params}): ${3:T} {\n\t${0}\n}",
    },
    {
      name: "if",
      kind: "snippet" as const,
      insertText: "if ${1:cond} {\n\t${0}\n}",
    },
    {
      name: "else if",
      kind: "snippet" as const,
      insertText: "else if ${1:cond} {\n\t${0}\n}",
    },
    {
      name: "else",
      kind: "snippet" as const,
      insertText: "else {\n\t${0}\n}",
    },
    {
      name: "while",
      kind: "snippet" as const,
      insertText: "while ${1:cond} {\n\t${0}\n}",
    },
    {
      name: "for",
      kind: "snippet" as const,
      insertText: "for ${1:item} in ${2:collection} {\n\t${0}\n}",
    },
    {
      name: "type",
      kind: "snippet" as const,
      insertText: "type ${1:Name} = ${0}",
    },
    {
      name: "let",
      kind: "snippet" as const,
      insertText: "let ${1:name} = ${0}",
    },
    {
      name: "const",
      kind: "snippet" as const,
      insertText: "const ${1:name} = ${0}",
    },
    {
      name: "return",
      kind: "snippet" as const,
      insertText: "return ${0}",
    },
  ];
};

// ---- import edits -----------------------------------------------------------

/** Convert a char offset in `source` to a 0-based LSP position. */
export const offsetToPos = (
  source: string,
  offset: number,
): { line: number; character: number } => {
  const before = source.slice(0, offset);
  const lineStart = before.lastIndexOf("\n") + 1;
  return { line: before.split("\n").length - 1, character: offset - lineStart };
};

/** A document as the import edits and quick fixes read it, with the seed's formatter. */
export type SourceText = {
  source: string;
  tokens: readonly Token[];
  imports: readonly ImportStatement[];
  /** `undefined` when the text does not parse. */
  format: (stmt: string) => string | undefined;
};

/** Replace `stmt` by `text` as `vl fmt` spells it; no edit when that changes nothing. */
const statementEdit = (file: SourceText, stmt: ImportStatement, text: string): CompletionEdit[] => {
  const newText = (file.format(text + "\n") ?? text).trimEnd();
  return newText === file.source.slice(stmt.from, stmt.to)
    ? []
    : [{ range: { start: stmt.start, end: stmt.end }, newText }];
};

/**
 * The edit that imports `name` from `moduleKey`: an existing import of that module gains the
 * specifier; otherwise a new statement goes after the last import, or at the top, with the
 * blank line fmt keeps below the import block. `undefined` when the name is already bound.
 */
export const importInsertionEdit = (
  file: SourceText,
  moduleKey: string,
  name: string,
): CompletionEdit | undefined => {
  const { source, imports } = file;
  const existing = imports.filter((s) => s.path === moduleKey && s.specs !== undefined);
  // Bound under its own name or an alias.
  if (existing.some((s) => s.specs!.some((p) => p.name.text === name))) return undefined;
  const merge = existing.find((s) => s.specs!.length > 0);
  if (merge !== undefined) {
    const at = merge.specs!.at(-1)!.to;
    return statementEdit(
      file,
      merge,
      `${source.slice(merge.from, at)}, ${name}${source.slice(at, merge.to)}`,
    )[0];
  }
  const stmt = `import { ${name} } from "${moduleKey}"`;
  const last = imports.at(-1);
  // A last import that the file ends on without a newline: append below it.
  if (last !== undefined && source.indexOf("\n", last.to) < 0) {
    return { range: { start: last.end, end: last.end }, newText: "\n" + stmt };
  }
  const at = { line: last === undefined ? 0 : last.end.line + 1, character: 0 };
  const below = (source.split("\n")[at.line] ?? "").trim();
  const blank = below !== "" && !/^(import\b|export\s*\{)/.test(below);
  return { range: { start: at, end: at }, newText: stmt + (blank ? "\n\n" : "\n") };
};

// UFCS completion: `x.f(a)` is `f(x, a)` resolved against names in scope (spec E11.4), so
// the compiler refuses a call whose `self`-function is not imported (`ufcs-not-imported`) and
// the editor supplies the import. `ufcsCandidatesAt` answers which functions dispatch; these
// helpers reach unimported modules and turn candidates into items that write their import.

/** The property the probe appends after the author's `.` — see `ufcsProbeSource`. */
export const UFCS_PROBE_PROP = "__vlUfcsProbe";

/**
 * A module the UFCS probe may reach into: its key and any one export. Importing one name
 * merges the whole module, so all of its `self`-functions become visible.
 */
export type UfcsProbeModule = { key: string; anyExport: string };

/**
 * The source the UFCS scan runs on and how far the cursor line moved: a probe property at
 * `insertPropAt` keeps a trailing `receiver.` a member access, and an aliased import per
 * module that `imports` lacks offers its `self`-functions.
 */
export const ufcsProbeSource = (
  source: string,
  imports: readonly ImportStatement[],
  modules: UfcsProbeModule[],
  insertPropAt: { line: number; character: number },
): { source: string; lineOffset: number } => {
  const lines = source.split("\n");
  const l = lines[insertPropAt.line] ?? "";
  lines[insertPropAt.line] = l.slice(0, insertPropAt.character) + UFCS_PROBE_PROP + l.slice(insertPropAt.character);
  const probes = modules
    .filter((m) => m.anyExport.length > 0 && !imports.some((s) => s.path === m.key))
    .map((m, i) => `import { ${m.anyExport} as ${UFCS_PROBE_PROP}${i} } from "${m.key}"`);
  return { source: [...probes, ...lines].join("\n"), lineOffset: probes.length };
};

/**
 * How to spell `moduleKey` as an import specifier inside `entryKey`, or `""` when it cannot
 * be. A module key is not a specifier (`./shapes` resolves to `/proj/shapes.vl`). An existing
 * statement that `resolve`s to the key keeps its spelling; otherwise the specifier is derived
 * relative to the entry's directory.
 */
export const importSpecifierForKey = (
  imports: readonly ImportStatement[],
  entryKey: string,
  moduleKey: string,
  resolve: (spec: string, fromKey: string) => string,
): string => {
  if (moduleKey === "" || moduleKey === entryKey) return "";
  if (isStdKey(moduleKey)) return moduleKey;
  const spelled = imports.find((s) => resolve(s.path, entryKey) === moduleKey);
  if (spelled !== undefined) return spelled.path;
  if (!moduleKey.endsWith(".vl")) return "";
  const stem = moduleKey.slice(0, -".vl".length);
  const dir = entryKey.slice(0, Math.max(0, entryKey.lastIndexOf("/")));
  if (dir !== "" && stem.startsWith(`${dir}/`)) return `./${stem.slice(dir.length + 1)}`;
  // Outside the entry's directory: walk up to the common prefix, then down. A
  // key with no shared root at all is left unspelt rather than guessed.
  const from = dir.split("/").filter((s) => s !== "");
  const to = stem.split("/").filter((s) => s !== "");
  let i = 0;
  while (i < from.length && i < to.length && from[i] === to[i]) i++;
  return i === 0 ? "" : `${"../".repeat(Math.max(1, from.length - i))}${to.slice(i).join("/")}`;
};

/**
 * Completion items for UFCS `candidates`, each with its module as `description` and, when
 * not already usable, the import edit. Names in `taken` (offered as fields, which win at a
 * call) are skipped. A candidate declared in this file or already imported needs no edit.
 */
export const ufcsCompletions = (
  file: SourceText,
  entryKey: string,
  candidates: readonly WasmUfcsCandidate[],
  taken: (name: string) => boolean,
  resolve: (spec: string, fromKey: string) => string,
): Completion[] => {
  const out = new Map<string, Completion>();
  for (const c of candidates) {
    const local = c.moduleKey === "" || c.moduleKey === entryKey;
    // A module that cannot be spelled from here is dropped (see `importSpecifierForKey`).
    const spec = local ? "" : importSpecifierForKey(file.imports, entryKey, c.moduleKey, resolve);
    if (!local && spec === "") continue;
    const dedupe = `${c.name} ${spec}`;
    if (taken(c.name) || out.has(dedupe)) continue;
    const edit = local ? undefined : importInsertionEdit(file, spec, c.name);
    out.set(dedupe, {
      name: c.name,
      kind: "function",
      detail: c.detail.length > 0 ? c.detail : undefined,
      doc: c.doc,
      description: local ? undefined : spec,
      ...(edit === undefined ? {} : { extraEdits: [edit] }),
    });
  }
  return [...out.values()];
};

/** A std export the auto-import may offer; `origin` is set when the module re-exports it. */
export type StdExportCandidate = {
  name: string;
  kind: CompletionKind;
  detail?: string;
  origin?: string;
};

/**
 * One auto-import item per std export not in `inScope`. Among several providers it picks a
 * module the file already imports from, else the declaring module, else the first
 * re-exporter in sorted key order.
 */
export const stdAutoImportCompletions = (
  file: SourceText,
  stdExports: Map<string, StdExportCandidate[]>,
  inScope: (name: string) => boolean,
): Completion[] => {
  const byName = new Map<string, { key: string; exp: StdExportCandidate }[]>();
  for (const key of [...stdExports.keys()].sort()) {
    for (const exp of stdExports.get(key) ?? []) {
      if (inScope(exp.name)) continue;
      const bucket = byName.get(exp.name);
      if (bucket === undefined) byName.set(exp.name, [{ key, exp }]);
      else bucket.push({ key, exp });
    }
  }
  const imported = new Set(file.imports.filter((s) => s.specs !== undefined).map((s) => s.path));
  const out: Completion[] = [];
  for (const offers of byName.values()) {
    const { key, exp } = offers.find((o) => imported.has(o.key)) ??
      offers.find((o) => o.exp.origin === undefined) ?? offers[0];
    const edit = importInsertionEdit(file, key, exp.name);
    if (edit === undefined) continue; // imported but not in scope
    out.push({ name: exp.name, kind: exp.kind, detail: exp.detail, description: key, extraEdits: [edit] });
  }
  return out;
};

/**
 * The organize-imports edits, one per statement: specifiers under an `unused` position are
 * dropped, an emptied statement goes with its lines, and the rest is spelled as `vl fmt`
 * spells it, in place. A clean file yields none, so organizing on save is byte-stable.
 */
export const organizeImportEdits = (
  file: SourceText,
  unused: readonly LspRange[],
): CompletionEdit[] =>
  file.imports.flatMap((stmt) => {
    const specs = stmt.specs ?? [];
    if (specs.length === 0) return [];
    const dead = new Set(unused.map((r) => specAt(specs, r.start)));
    if (specs.every((_, i) => dead.has(i))) {
      const shared = file.tokens.some((t) =>
        t.kind !== "comment" && (t.to <= stmt.from && t.end.line === stmt.start.line ||
          t.from >= stmt.to && t.start.line === stmt.end.line && t.text !== ";")
      );
      if (shared) return [{ range: { start: stmt.start, end: stmt.end }, newText: "" }];
      const toEnd = file.source.indexOf("\n", stmt.to) < 0;
      const end = toEnd
        ? offsetToPos(file.source, file.source.length)
        : { line: stmt.end.line + 1, character: 0 };
      return [{ range: { start: { line: stmt.start.line, character: 0 }, end }, newText: "" }];
    }
    let text = file.source.slice(stmt.from, stmt.to);
    for (let i = specs.length - 1; i >= 0; i--) {
      if (!dead.has(i)) continue;
      const next = specs[i + 1]?.from ?? specs[i].end;
      text = text.slice(0, specs[i].from - stmt.from) + text.slice(next - stmt.from);
    }
    return statementEdit(file, stmt, text);
  });
