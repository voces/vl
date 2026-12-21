// Pure helpers that turn the wasm checker's answers (`wasmChecker.ts`) into LSP wire shapes:
// semantic tokens and their legend, inlay hints, completions, document symbols, code lenses
// and the hover-doc renderer. Nothing executable is imported from the compiler, so the Node
// server (`server.ts`) and the browser playground (`playground/src/lspAdapter.ts`) share it,
// and unit tests import it without `vscode-languageserver`.
//
// Positions: the checker reports 1-based line, 0-based column. These helpers emit plain
// 0-based positions; the host wraps them in the real LSP shapes.

import type { BindingKind, Position } from "../../compiler/coreTypes.ts";
import type { WasmExactConst, WasmExactConstAt, WasmExtent } from "./wasmChecker.ts";
import { isStdKey } from "./editorText.ts";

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

/**
 * One identifier classified by the checker's `tokensAt`. `bindKind` (0=variable
 * 1=parameter 2=function) indexes the legend's first three entries; `isDecl` sets the
 * declaration modifier. Position is 0-based.
 */
export type IdentToken = {
  line: number;
  char: number;
  length: number;
  bindKind: number; // 0=variable 1=parameter 2=function
  isDecl: boolean;
};

/** An identifier classifier's tokens as {@link ClassifiedToken}s, keyed by position. */
const identTokensByPos = (
  idents: IdentToken[],
): Map<string, ClassifiedToken> => {
  const byPos = new Map<string, ClassifiedToken>();
  for (const id of idents) {
    if (id.length <= 0) continue;
    // bindKind indexes the legend's first three entries (variable/parameter/
    // function); guard defensively against an out-of-range kind.
    if (id.bindKind < 0 || id.bindKind >= SEMANTIC_TOKEN_TYPES.length) continue;
    byPos.set(`${id.line}:${id.char}`, {
      line: id.line,
      char: id.char,
      length: id.length,
      tokenType: id.bindKind,
      tokenModifiers: id.isDecl ? DECLARATION_BIT : 0,
    });
  }
  return byPos;
};

/** One member-access name from `memberTokensAt`, classified `method` or `property`. 0-based. */
export type ExtMemberToken = {
  line: number;
  char: number;
  length: number;
  isMethod: boolean;
  /** A getter read: still a `property`, carrying the `readonly` modifier. */
  isGetter?: boolean;
};

/** External member tokens as {@link ClassifiedToken}s (the legend's method/property). */
const memberTokensFromExternal = (
  members: ExtMemberToken[],
): ClassifiedToken[] => {
  const out: ClassifiedToken[] = [];
  for (const m of members) {
    if (m.length <= 0) continue;
    out.push({
      line: m.line,
      char: m.char,
      length: m.length,
      tokenType: m.isMethod ? TT.method : TT.property,
      tokenModifiers: m.isGetter ? READONLY_BIT : 0,
    });
  }
  return out;
};

/**
 * One lexical token from `lexicalTokensAt`. `tokenClass` is the checker's lexical enum
 * (0=keyword 1=operator 2=number 3=boolean 4=comment 5=template), mapped by {@link LEX_CLASS_TOKEN_TYPE}.
 */
export type ExtLexicalToken = {
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  tokenClass: number;
};

// The checker's lexical class → legend index. The class numbers are `lexClassOf` in
// `compiler/driver.vl`.
const LEX_CLASS_TOKEN_TYPE: Record<number, number> = {
  0: TT.keyword,
  1: TT.operator,
  2: TT.number,
  3: TT.boolean,
  4: TT.comment,
  // Template literals only: a `"` string carries no class, so the TextMate grammar keeps its
  // escape scopes there.
  5: TT.string,
};

const lexicalTokensFromExternal = (
  lexical: ExtLexicalToken[],
): ClassifiedToken[] => {
  const out: ClassifiedToken[] = [];
  for (const t of lexical) {
    if (t.length <= 0) continue;
    const tokenType = LEX_CLASS_TOKEN_TYPE[t.tokenClass];
    if (tokenType === undefined) continue; // a future class the host doesn't render
    out.push({
      line: t.line,
      char: t.char,
      length: t.length,
      tokenType,
      tokenModifiers: 0,
    });
  }
  return out;
};

/**
 * Fuse the two one-char operator tokens spelling `=>` into one keyword-class token when
 * `source` confirms the lexemes, so the arrow colours as a binder like TypeScript's.
 */
const fuseArrowTokens = (
  tokens: ClassifiedToken[],
  source: string,
): ClassifiedToken[] => {
  const lines = source.split("\n");
  const out: ClassifiedToken[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    if (
      b !== undefined &&
      a.tokenType === TT.operator && b.tokenType === TT.operator &&
      a.length === 1 && b.length === 1 &&
      a.line === b.line && b.char === a.char + 1 &&
      lines[a.line]?.slice(a.char, a.char + 2) === "=>"
    ) {
      out.push({ ...a, length: 2, tokenType: TT.keyword });
      i++;
      continue;
    }
    out.push(a);
  }
  return out;
};

export const semanticTokensDataFromWasm = (
  idents: IdentToken[],
  lexical: ExtLexicalToken[],
  extMembers: ExtMemberToken[],
  source?: string,
): number[] => {
  const identTokens = identTokensByPos(idents);
  const merged: ClassifiedToken[] = [...identTokens.values()];
  const lex = source !== undefined
    ? fuseArrowTokens(lexicalTokensFromExternal(lexical), source)
    : lexicalTokensFromExternal(lexical);
  for (const t of lex) {
    if (!identTokens.has(`${t.line}:${t.char}`)) merged.push(t);
  }
  for (const t of memberTokensFromExternal(extMembers)) {
    if (!identTokens.has(`${t.line}:${t.char}`)) merged.push(t);
  }
  merged.sort((a, b) => a.line - b.line || a.char - b.char);
  return encodeSemanticTokens(merged);
};

// ---- inlay hints (D6) -------------------------------------------------------

/** One inferred-type inlay hint in 0-based coordinates; `label` is the full text (`": i32"`). */
export type TypeInlayHint = {
  line: number; // 0-based
  char: number; // 0-based, one past the identifier's last char
  label: string;
  /** The declared name, for tests / tooltips. */
  name: string;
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

/** The source split into lines; `lines[pos.line - 1][pos.column]` is the char at a VL position. */
type SourceLines = string[];

const splitLines = (source: string): SourceLines => source.split("\n");

/** The first non-whitespace character at or after `from` (newlines included), or `null` at end of input. */
const nextNonSpace = (
  lines: SourceLines,
  start: Position,
): { ch: string; pos: Position } | null => {
  let line = start.line - 1; // 0-based index into `lines`
  let col = start.column;
  while (line < lines.length) {
    const text = lines[line] ?? "";
    while (col < text.length) {
      const ch = text[col];
      if (!/\s/.test(ch)) return { ch, pos: { line: line + 1, column: col } };
      col++;
    }
    line++;
    col = 0;
  }
  return null;
};

/**
 * Whether the binding whose name ends at `idEnd` has an explicit `: Type`: VL writes the
 * annotation right after the name, so it is annotated iff the next non-space char is `:`.
 * Inlay hints skip annotated bindings.
 */
const isAnnotated = (lines: SourceLines, idEnd: Position): boolean =>
  nextNonSpace(lines, idEnd)?.ch === ":";

/**
 * The `)` closing the parameter list opened by the first `(` at or after `from`, or `null`.
 * Nested parens (defaults, parenthesised types) are depth-tracked. Places return-type hints.
 */
const closingParen = (lines: SourceLines, from: Position): Position | null => {
  let line = from.line - 1;
  let col = from.column;
  let depth = 0;
  let opened = false;
  while (line < lines.length) {
    const text = lines[line] ?? "";
    while (col < text.length) {
      const ch = text[col];
      if (ch === "(") {
        depth++;
        opened = true;
      } else if (ch === ")") {
        depth--;
        if (opened && depth === 0) return { line: line + 1, column: col + 1 };
      }
      col++;
    }
    line++;
    col = 0;
  }
  return null;
};

const toLsp = (pos: Position): { line: number; char: number } => ({
  line: pos.line - 1, // 1-based VL → 0-based LSP
  char: pos.column,
});

// Every type string the editor shows comes from `tyToStr` (compiler/typecheck.vl), a
// diagnostic renderer. Inlay hints (`: T`) and hover bodies (a `vl` fence) claim to be VL, so
// a rendering the user could not write must not reach them. `<error>` (unresolved annotation)
// and `<?>` (an unhandled arm) mark the absence of a type and are suppressed. `…` (the depth
// cap) and `_` (an inference hole) still describe the type's shape and stay. No writable
// rendering contains `<`, so a substring test is exact; `_` cannot join it because it occurs
// inside identifiers.
const ABSENT_TYPE_MARKERS = ["<error>", "<?>"];

/**
 * Whether a rendered type can show in an annotation-shaped surface: non-empty and free of
 * the {@link ABSENT_TYPE_MARKERS}.
 */
export const isDisplayableType = (rendered: string): boolean =>
  rendered.length > 0 && !ABSENT_TYPE_MARKERS.some((m) => rendered.includes(m));

/** {@link isDisplayableType} as a filter: `undefined` lets the hover chain fall through. */
export const displayableType = (
  rendered: string | undefined,
): string | undefined =>
  rendered !== undefined && isDisplayableType(rendered) ? rendered : undefined;

/**
 * One inlay candidate from `inlayHintsAt`. `kind` 0 is a value binding (hint after the name);
 * 1 is a function (return-type hint after its `)`). `line`/`col` are the name end, 1-based line.
 */
export type ExtInlayCandidate = {
  kind: number; // 0=value 1=function-return
  line: number; // 1-based name-end line
  col: number; // 0-based name-end col
  type: string;
};

/**
 * Type inlay hints from the checker's candidates, skipping annotated declarations, placing
 * function hints after `)`, and keeping only those inside `range`.
 */
export const inlayHintsFromWasm = (
  candidates: ExtInlayCandidate[],
  range: LspRange | undefined,
  source: string,
): TypeInlayHint[] => {
  const lines = splitLines(source);
  const hints: TypeInlayHint[] = [];
  for (const c of candidates) {
    // An inlay hint is a suggestion of the annotation to WRITE (`: T`), so a
    // rendering that names no type must not be offered as one.
    if (!isDisplayableType(c.type)) continue;
    const idEnd: Position = { line: c.line, column: c.col };
    // A function's return-type hint sits after the param list's `)`; a value
    // binding's after its name. Skip a function whose `)` can't be located.
    let pos: Position;
    if (c.kind === 1) {
      const close = closingParen(lines, idEnd);
      if (!close) continue;
      pos = close;
    } else {
      pos = idEnd;
    }
    // Skip a declaration the user already annotated (a `:` follows the position).
    if (isAnnotated(lines, pos)) continue;
    const lsp = toLsp(pos);
    if (range && !posInRange(lsp.line, lsp.char, range)) continue;
    hints.push({ line: lsp.line, char: lsp.char, label: `: ${c.type}`, name: "" });
  }
  return hints;
};

// Document highlights: `referencesAt` gives the occurrences and `definitionAt` the declaring
// span, which becomes the one `write`; every other occurrence is a `read`.

/** LSP-neutral highlight kind; `server.ts` maps to `DocumentHighlightKind`. */
export type HighlightKind = "read" | "write";

/** One document highlight: an occurrence span + read/write classification. */
export type DocumentHighlightSpan = { range: LspRange; kind: HighlightKind };

const sameLspRange = (a: LspRange, b: LspRange): boolean =>
  a.start.line === b.start.line && a.start.character === b.start.character &&
  a.end.line === b.end.line && a.end.character === b.end.character;

/**
 * Shape references into highlights: the span equal to `decl` is a `write`, the rest `read`.
 * With `decl` undefined every occurrence is a `read`.
 */
export const documentHighlightsFromRefs = (
  refs: LspRange[],
  decl: LspRange | undefined,
): DocumentHighlightSpan[] =>
  refs.map((range) => ({
    range,
    kind: decl !== undefined && sameLspRange(range, decl) ? "write" : "read",
  }));

// Flat document symbols, used when `declExtentsAt` returns no extents. Functions and
// module-level `let`/`const` come from decl-flagged `tokensAt` identifiers, `type` aliases
// from a line scan, and the exported flag from `moduleSurface().exports`. Parameters and
// locals are left out.

/** LSP-neutral outline kind; `server.ts` maps to `SymbolKind`. */
export type OutlineSymbolKind = "function" | "variable" | "constant" | "type";

/** One flat outline entry. Position is the NAME span (0-based, LSP). */
export type OutlineSymbol = {
  name: string;
  kind: OutlineSymbolKind;
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  exported: boolean;
};

// A module-level value declaration: the line before the binding name is exactly this prefix.
// Locals are indented (fmt guarantees it) and loop variables follow `for `, so both fail.
const MODULE_DECL_PREFIX = /^(export\s+)?(let|const)\s+$/;

// A `type` alias declaration line: `type Name = …`, optionally exported.
const TYPE_DECL_LINE = /^(export\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)/;

/**
 * The flat outline for `source`, sorted by position. An empty `exportedNames` leaves every
 * exported flag false.
 */
export const flatDocumentSymbols = (
  idents: IdentToken[],
  source: string,
  exportedNames: ReadonlySet<string>,
): OutlineSymbol[] => {
  const lines = source.split("\n");
  const out: OutlineSymbol[] = [];
  for (const t of idents) {
    if (!t.isDecl || t.length <= 0) continue;
    const lineText = lines[t.line] ?? "";
    const name = lineText.slice(t.char, t.char + t.length);
    if (name.length !== t.length) continue; // span off the line's end; defensive
    let kind: OutlineSymbolKind;
    if (t.bindKind === 2) {
      kind = "function";
    } else if (t.bindKind === 0) {
      const m = MODULE_DECL_PREFIX.exec(lineText.slice(0, t.char));
      if (m === null) continue; // a local / loop binding — not outline material
      kind = m[2] === "const" ? "constant" : "variable";
    } else {
      continue; // parameters
    }
    out.push({
      name,
      kind,
      line: t.line,
      char: t.char,
      length: t.length,
      exported: exportedNames.has(name),
    });
  }
  // `type` aliases: not in the token slice, so scanned from the source. The
  // name starts where the matched prefix ends.
  for (let i = 0; i < lines.length; i++) {
    const m = TYPE_DECL_LINE.exec(lines[i]);
    if (m === null) continue;
    const name = m[2];
    out.push({
      name,
      kind: "type",
      line: i,
      char: m[0].length - name.length,
      length: name.length,
      exported: m[1] !== undefined || exportedNames.has(name),
    });
  }
  out.sort((a, b) => a.line - b.line || a.char - b.char);
  return out;
};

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

// Intra-doc links: a `[Name]` or `` [`Name`] `` in a `///` doc-comment that resolves to a
// known symbol becomes a link to its definition; anything else is left as written.

/** The definition URL for a symbol name (e.g. `file:///…#L5`), or `undefined` when unknown. */
export type DocRefResolver = (name: string) => string | undefined;

/**
 * Rewrite `[Name]` and `` [`Name`] `` (an identifier, no `(…)`/`[…]` after it) into markdown
 * links when `resolve` knows the name, keeping the backtick. Other bracket syntax, unknown
 * names and code-fenced lines are untouched.
 */
export const linkifyDocRefs = (
  doc: string,
  resolve: DocRefResolver,
): string => {
  // Process line-by-line so fence state is tracked without complex look-behind.
  const lines = doc.split("\n");
  let insideFence = false;
  const out: string[] = [];
  for (const line of lines) {
    // A line starting with ``` toggles fence state (open or close).
    if (/^```/.test(line)) {
      insideFence = !insideFence;
      out.push(line);
      continue;
    }
    if (insideFence) {
      out.push(line);
      continue;
    }
    // `[` with an optional backtick, an identifier, the matching backtick, `]`, and no
    // following `(`, `[` or `]` (those mark a full link).
    const processed = line.replace(
      /\[(`?)([A-Za-z_][A-Za-z0-9_]*)\1\](?![([\]])/g,
      (match, tick: string, name: string) => {
        const url = resolve(name);
        if (url === undefined) return match; // unknown — leave untouched
        return `[${tick}${name}${tick}](${url})`;
      },
    );
    out.push(processed);
  }
  return out.join("\n");
};

/**
 * The hover and completion `documentation` body: the `///` doc prose (links resolved when
 * `resolve` is given), a blank line, then the fenced type. No doc gives the bare type block;
 * an empty `typeStr` gives the prose alone.
 */
export const docMarkdown = (
  typeStr: string,
  languageId: string,
  doc?: string,
  resolve?: DocRefResolver,
): string => {
  const fence = typeStr === "" ? "" : typeMarkdown(typeStr, languageId);
  const trimmed = doc?.trim();
  if (!trimmed) return fence;
  const linked = resolve ? linkifyDocRefs(trimmed, resolve) : trimmed;
  return fence ? `${linked}\n\n${fence}` : linked;
};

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

/**
 * One in-scope binding from `scopeAt`. `kind` is 0=variable 1=parameter 2=function;
 * `type` is the rendered type, empty when none.
 */
export type ScopeBinding = {
  name: string;
  kind: number; // 0=variable 1=parameter 2=function
  type: string; // rendered type, "" when none
  doc?: string; // the declaration's `///` block, absent when it carries none
  exact?: WasmExactConst; // the value of an exact constant, absent for any other binding
};

/** Map a 0/1/2 scope kind to its {@link CompletionKind} (variable/parameter/function). */
const scopeBindingKind = (kind: number): CompletionKind =>
  kind === 1 ? "parameter" : kind === 2 ? "function" : "variable";

/**
 * Completions for `scopeAt` bindings, de-duped by name (last wins). `server.ts` merges them
 * over the builtin completions, so a user binding shadows a builtin of the same name.
 */
export const scopeCompletionsFromBindings = (
  bindings: ScopeBinding[],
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

/** One `type` NAME from the wasm checker's `typeNamesAt`. */
export type ExtTypeName = { name: string; detail: string; doc?: string };

/**
 * Completions for the `type` names in scope, de-duped by name (first wins). Names in `taken`
 * (already offered as values) are skipped, so one label never carries two items.
 */
export const typeCompletionsFromWasm = (
  types: ExtTypeName[],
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

/** An external member-completion entry (the wasm checker's `memberCompletionsAt`). */
export type ExtMemberCompletion = {
  name: string;
  detail: string;
  isMethod: boolean;
  isGetter?: boolean; // a getter, offered with the `property` completion kind
  doc?: string; // the field's `///` block, absent when it carries none
};

/** An external builtin completion (the wasm checker's `builtinCompletions`). */
export type ExtBuiltin = {
  name: string;
  kind: number; // 0=type 1=function
  detail: string;
};

/** Completions from `builtinCompletions`: function-kind builtins as `function`, type-kind as `type`. */
export const builtinCompletionsFromWasm = (
  builtins: ExtBuiltin[],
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
  members: ExtMemberCompletion[],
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

// Std auto-import: completions for std exports not in scope also rewrite the import
// statement (`extraEdits`). The rewrite is spelled by the seed's `formatSrc` when the caller
// passes `formatImport`, else by an alphabetical sort, matching `vl fmt`'s placement.

/** Convert a char offset in `source` to a 0-based LSP position. */
export const offsetToPos = (
  source: string,
  offset: number,
): { line: number; character: number } => {
  let line = 0;
  let lineStart = 0;
  for (let i = 0; i < offset; i++) {
    if (source[i] === "\n") {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, character: offset - lineStart };
};

const escapeRegExp = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The compiler's resolver (`WasmChecker.resolveSpecifier`): the module key `spec` names from `fromKey`, or `""`. */
export type SpecResolver = (spec: string, fromKey: string) => string;

/**
 * The edit that imports `name` from `moduleKey` into `source`: an existing import of that
 * module is replaced with `name` merged in (fmt-sorted); otherwise a new statement goes after
 * the last import, or at the top, with the blank line fmt keeps below the import block.
 * `undefined` when the statement already binds `name`.
 */
export const importInsertionEdit = (
  source: string,
  moduleKey: string,
  name: string,
  formatImport?: (stmt: string) => string | undefined,
): CompletionEdit | undefined => {
  const existing = new RegExp(
    `import\\s*\\{([^}]*)\\}\\s*from\\s*"${escapeRegExp(moduleKey)}"`,
  ).exec(source);
  if (existing !== null) {
    const specs = existing[1].split(",").map((s) => s.trim()).filter((s) =>
      s.length > 0
    );
    // Already bound here — exactly, or as the source half of an `as` alias.
    if (specs.some((s) => s === name || s.startsWith(`${name} `))) {
      return undefined;
    }
    const stmt = `import { ${[...specs, name].join(", ")} } from "${moduleKey}"`;
    const newText = (formatImport?.(stmt + "\n") ??
      `import { ${[...specs, name].sort().join(", ")} } from "${moduleKey}"`)
      .trimEnd();
    return {
      range: {
        start: offsetToPos(source, existing.index),
        end: offsetToPos(source, existing.index + existing[0].length),
      },
      newText,
    };
  }
  // No import of this module yet: a fresh statement after the last import. The regex spans
  // statements, so a multi-line import stays whole.
  const anyImport = /import\s*(\{[^}]*\}\s*from\s*)?"[^"]*"/g;
  let lastEnd = -1;
  for (let m = anyImport.exec(source); m !== null; m = anyImport.exec(source)) {
    lastEnd = m.index + m[0].length;
  }
  // fmt keeps one blank line between the import block and the first statement, so an
  // insertion above a non-blank, non-import line carries that blank.
  const needsBlankAbove = (lineIdx: number): boolean => {
    const line = (source.split("\n")[lineIdx] ?? "").trim();
    return line !== "" && !/^(import\b|export\s*\{)/.test(line);
  };
  const stmt = `import { ${name} } from "${moduleKey}"`;
  if (lastEnd < 0) {
    return {
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      newText: stmt + (needsBlankAbove(0) ? "\n\n" : "\n"),
    };
  }
  const after = offsetToPos(source, lastEnd);
  const insertAt = { line: after.line + 1, character: 0 };
  // A last import that the file ends on without a newline: append below it.
  if (source.indexOf("\n", lastEnd) < 0) {
    return { range: { start: after, end: after }, newText: "\n" + stmt };
  }
  return {
    range: { start: insertAt, end: insertAt },
    newText: stmt + (needsBlankAbove(insertAt.line) ? "\n\n" : "\n"),
  };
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
 * The source the UFCS candidate scan runs on, and how far the cursor line moved. Two
 * rewrites: a probe property at `insertPropAt` keeps a trailing `receiver.` a real member
 * access, including for a call receiver (`undefined` when the member is already written);
 * and one aliased import per probe module not yet imported, so its `self`-functions are
 * offered. The alias never collides with the author's names.
 */
export const ufcsProbeSource = (
  source: string,
  modules: UfcsProbeModule[],
  insertPropAt?: { line: number; character: number },
): { source: string; lineOffset: number } => {
  let text = source;
  if (insertPropAt !== undefined) {
    const lines = text.split("\n");
    const l = lines[insertPropAt.line];
    if (l !== undefined) {
      const at = Math.min(insertPropAt.character, l.length);
      lines[insertPropAt.line] = l.slice(0, at) + UFCS_PROBE_PROP + l.slice(at);
      text = lines.join("\n");
    }
  }
  // A module the file already imports is in the graph already; importing it twice
  // is a `duplicate-import` the probe does not need.
  const fresh = modules.filter((m) =>
    m.anyExport.length > 0 &&
    !new RegExp(`from\\s*"${escapeRegExp(m.key)}"`).test(text)
  );
  if (fresh.length === 0) return { source: text, lineOffset: 0 };
  const prefix = fresh
    .map((m, i) => `import { ${m.anyExport} as ${UFCS_PROBE_PROP}${i} } from "${m.key}"\n`)
    .join("");
  return { source: prefix + text, lineOffset: fresh.length };
};

/**
 * How to spell `moduleKey` as an import specifier inside `entryKey`, or `""` when it cannot
 * be. A module key is not a specifier (`./shapes` resolves to `/proj/shapes.vl`). An existing
 * statement that already resolves to the key keeps its spelling; otherwise the specifier is
 * derived relative to the entry's directory.
 */
export const importSpecifierForKey = (
  source: string,
  entryKey: string,
  moduleKey: string,
  resolve: SpecResolver,
): string => {
  if (moduleKey === "" || moduleKey === entryKey) return "";
  if (isStdKey(moduleKey)) return moduleKey;
  const stmtRe = /import\s*(?:\{[^}]*\}\s*from\s*)?"([^"]*)"/g;
  for (let m = stmtRe.exec(source); m !== null; m = stmtRe.exec(source)) {
    if (resolve(m[1], entryKey) === moduleKey) return m[1];
  }
  if (!moduleKey.endsWith(".vl")) return "";
  const stem = moduleKey.slice(0, -".vl".length);
  const slash = entryKey.lastIndexOf("/");
  const dir = slash >= 0 ? entryKey.slice(0, slash) : "";
  if (dir !== "" && stem.startsWith(`${dir}/`)) {
    return `./${stem.slice(dir.length + 1)}`;
  }
  // Outside the entry's directory: walk up to the common prefix, then down. A
  // key with no shared root at all is left unspelt rather than guessed.
  const from = dir.split("/").filter((s) => s !== "");
  const to = stem.split("/").filter((s) => s !== "");
  let i = 0;
  while (i < from.length && i < to.length && from[i] === to[i]) i++;
  if (i === 0) return "";
  const up = from.length - i;
  return `${"../".repeat(up === 0 ? 1 : up)}${to.slice(i).join("/")}`;
};

/** A UFCS candidate; `doc` is the declaring function's `///` block. */
export type UfcsCandidate = {
  name: string;
  detail: string;
  moduleKey: string;
  doc?: string;
};

/**
 * Completion items for UFCS `candidates`, each with its module as `description` and, when
 * not already usable, the import rewrite. Names in `taken` (offered as fields, which win at a
 * call) are skipped. A candidate declared in this file or already imported needs no edit.
 */
export const ufcsCompletions = (
  source: string,
  entryKey: string,
  candidates: UfcsCandidate[],
  taken: (name: string) => boolean,
  resolve: SpecResolver,
  formatImport?: (stmt: string) => string | undefined,
): Completion[] => {
  const out: Completion[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    const local = c.moduleKey === "" || c.moduleKey === entryKey;
    // A module that cannot be spelled from here is dropped (see `importSpecifierForKey`).
    const spec = local ? "" : importSpecifierForKey(source, entryKey, c.moduleKey, resolve);
    if (!local && spec === "") continue;
    const dedupe = `${c.name} ${spec}`;
    if (taken(c.name) || seen.has(dedupe)) continue;
    seen.add(dedupe);
    const edit = local
      ? undefined
      : importInsertionEdit(source, spec, c.name, formatImport);
    out.push({
      name: c.name,
      kind: "function",
      detail: c.detail.length > 0 ? c.detail : undefined,
      doc: c.doc,
      description: local ? undefined : spec,
      ...(edit === undefined ? {} : { extraEdits: [edit] }),
    });
  }
  return out;
};

/** A std export the auto-import may offer; `origin` is set when the module re-exports it. */
export type StdExportCandidate = {
  name: string;
  kind: CompletionKind;
  detail?: string;
  origin?: string;
};

/** Whether `source` already has an `import { … } from "<key>"` statement. */
const importsModule = (source: string, key: string): boolean =>
  new RegExp(`import\\s*\\{[^}]*\\}\\s*from\\s*"${escapeRegExp(key)}"`)
    .test(source);

/**
 * One auto-import item per std export not in `inScope`. Among several providers it picks a
 * module the file already imports from, else the declaring module, else the first
 * re-exporter in sorted key order.
 */
export const stdAutoImportCompletions = (
  source: string,
  stdExports: Map<string, StdExportCandidate[]>,
  inScope: (name: string) => boolean,
  formatImport?: (stmt: string) => string | undefined,
): Completion[] => {
  // Group by name first: the winner among the modules offering a name cannot be
  // decided while walking one module at a time.
  const byName = new Map<string, { key: string; exp: StdExportCandidate }[]>();
  for (const key of [...stdExports.keys()].sort()) {
    for (const exp of stdExports.get(key) ?? []) {
      if (inScope(exp.name)) continue;
      const bucket = byName.get(exp.name);
      if (bucket === undefined) byName.set(exp.name, [{ key, exp }]);
      else bucket.push({ key, exp });
    }
  }

  const out: Completion[] = [];
  for (const [, offers] of byName) {
    const pick = offers.find((o) => importsModule(source, o.key)) ??
      offers.find((o) => o.exp.origin === undefined) ??
      offers[0];
    const edit = importInsertionEdit(source, pick.key, pick.exp.name, formatImport);
    if (edit === undefined) continue; // imported but not in scope; defensive
    out.push({
      name: pick.exp.name,
      kind: pick.exp.kind,
      detail: pick.exp.detail,
      description: pick.key,
      extraEdits: [edit],
    });
  }
  return out;
};

// Organize imports follows `vl fmt`: each statement's specifiers are sorted and unused ones
// dropped in place, and statements keep their order. A clean file yields no edits, so
// `editor.codeActionsOnSave` is byte-stable.

/** Convert a 0-based LSP position to a char offset in `source` (clamped). */
const posToOffset = (
  source: string,
  pos: { line: number; character: number },
): number => {
  let offset = 0;
  for (let line = 0; line < pos.line; line++) {
    const nl = source.indexOf("\n", offset);
    if (nl < 0) return source.length;
    offset = nl + 1;
  }
  return Math.min(offset + pos.character, source.length);
};

/**
 * The organize-imports edits for `source`, one per statement: specifiers covered by an
 * `unusedRanges` entry are dropped; an emptied statement is deleted with its newline; a
 * statement not in canonical form is replaced by it (spelled by `formatImport` or a sort).
 * The edits are disjoint. An empty result means already organized.
 */
export const organizeImportEdits = (
  source: string,
  unusedRanges: LspRange[],
  formatImport?: (stmt: string) => string | undefined,
): CompletionEdit[] => {
  const unusedOffsets = unusedRanges.map((r) => posToOffset(source, r.start));
  const edits: CompletionEdit[] = [];
  // Spans multi-line imports; a bare `import "…"` has no specifiers and is untouched.
  const stmtRe = /import\s*\{([^}]*)\}\s*from\s*"([^"]*)"/g;
  for (let m = stmtRe.exec(source); m !== null; m = stmtRe.exec(source)) {
    const stmtStart = m.index;
    const stmtEnd = m.index + m[0].length;
    const list = m[1];
    const listStart = stmtStart + m[0].indexOf("{") + 1;

    // Specifiers are flat (`name` or `name as local`), so a comma split is exact.
    const specs: { start: number; end: number; text: string }[] = [];
    const pushSeg = (from: number, to: number): void => {
      let s = from;
      let e = to;
      while (s < e && /\s/.test(list[s])) s++;
      while (e > s && /\s/.test(list[e - 1])) e--;
      if (e > s) {
        specs.push({
          start: listStart + s,
          end: listStart + e,
          text: list.slice(s, e).replace(/\s+/g, " "),
        });
      }
    };
    let segStart = 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i] === ",") {
        pushSeg(segStart, i);
        segStart = i + 1;
      }
    }
    pushSeg(segStart, list.length);
    if (specs.length === 0) continue; // `import {} from "…"` — nothing to organize

    // A diagnostic's start sits inside exactly one specifier's content span
    // (the lint points at the specifier — its source name or alias local).
    const surviving = specs.filter(
      (sp) => !unusedOffsets.some((o) => o >= sp.start && o <= sp.end),
    );

    if (surviving.length === 0) {
      // Delete the statement's whole line span, trailing newline included.
      const startLine = offsetToPos(source, stmtStart).line;
      const afterNl = source.indexOf("\n", stmtEnd);
      const end = afterNl >= 0
        ? { line: offsetToPos(source, afterNl).line + 1, character: 0 }
        : offsetToPos(source, source.length);
      edits.push({
        range: { start: { line: startLine, character: 0 }, end },
        newText: "",
      });
      continue;
    }

    const names = surviving.map((sp) => sp.text);
    const stmt = `import { ${names.join(", ")} } from "${m[2]}"`;
    const canonical = (formatImport?.(stmt + "\n") ??
      `import { ${[...names].sort().join(", ")} } from "${m[2]}"`).trimEnd();
    if (canonical === m[0]) continue; // already canonical, nothing unused
    edits.push({
      range: {
        start: offsetToPos(source, stmtStart),
        end: offsetToPos(source, stmtEnd),
      },
      newText: canonical,
    });
  }
  return edits;
};
