// The wasm-backed checker — the LSP-on-wasm core (ROADMAP "Kill the TS host").
// Drives the SELF-HOSTED compiler seed (`build/vl-compiler.wasm`, the same one
// `vl check` runs) through its driver exports: per-keystroke diagnostics
// (`srcReset`/`srcPush` + `checkSrc` + the structured `diagCount`/`diagMsg*`/
// `diagLine`/`diagCol`/`diagEndLine`/`diagEndCol` reads), the H3 module-fetch protocol
// (`modReset`/`modKeyPush`/`modSrcPush`/`modCommit`/`modPending*`) wired to a
// workspace reader so sibling imports resolve against open buffers, plus the
// Stage-2/3 symbol/token/scope/member/inlay + format + lint query families.
//
// This module is ENVIRONMENT-AGNOSTIC: {@link createWasmChecker} takes a seed
// `instantiate`r and a reader wrapper, with no `node:fs`/DOM coupling, so the
// same driver protocol backs both the Node LSP (`wasmCheckerNode.ts` loads the
// seed off disk and re-reads on its mtime) and the browser playground (which
// fetches the seed bytes once). Every method degrades to a "no result" when the
// seed is unavailable or predates an export, so a host whose V8 lacks WasmGC, or
// an older seed, never errors.
//
// Latency contract (measured in the spike): cold compile+instantiate ~2 ms,
// steady-state `checkSrc` ~0.1–1.3 ms on editor-sized files, ~75 ms on the
// full 31k-line compiler assembly — one instance is reused across keystrokes
// (`checkSrc` resets all compiler state; `modReset` clears the module table,
// which `checkSrc` does NOT reset, so a check that changes the graph calls it).
// What the instance currently holds is memoised in ONE entry (`ensureStaged` /
// `ensurePrepared`), so the several queries one editor request makes over the
// same unchanged text share a single graph check.

import type { VLDiagnostic } from "../../compiler/diagnostics.ts";
import { decodeDiagData } from "../../compiler/diagnostics.ts";
import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { engineRefusal, invalidClaimedModule, invalidHeadline, softNote, softRefusals } from "./claimFallback.ts";
import { columnMap } from "./utf16Columns.ts";

/**
 * The seed's driver exports, as a flat numeric ABI (every arg/return is an
 * `i32`; strings cross the boundary code-point-by-code-point via the
 * `*Len`/`*CharAt` accessor pattern). Supplied to {@link createWasmChecker} by
 * the host — `wasmCheckerNode.ts` instantiates from a file path (`node:fs`), the
 * playground from fetched bytes — so this module stays environment-agnostic.
 */
export type Exports = Record<string, (...args: number[]) => number>;

/** An LSP source span (0-based line, 0-based UTF-16 character — the LSP convention). */
export type WasmRange = {
  start: { line: number; character: number };
  end: { line: number; character: number };
};

/**
 * Where the binding under a cursor is declared, as the checker resolved it at that
 * site: `key` is the declaring module (the entry's own key for a local binding),
 * `range` the declaration name's span in that module, `line` its 1-based native line,
 * and `name` the declared spelling. A method call answers the candidate its receiver
 * picked, so two same-named `self`-functions are told apart.
 */
export type WasmDefinitionSite = {
  key: string;
  range: WasmRange;
  line: number;
  name: string;
};

/**
 * One occurrence from the cross-file references pass (kill-TS step 3-C Stage 3):
 * the occurrence's 0-based LSP span plus whether it is the binding's DECLARATION,
 * so the orchestrator can honor `includeDeclaration` (drop the decl when false).
 * Only the entry module's (table index 0) occurrences of the target binding are
 * returned — the per-candidate compile model means each candidate file surfaces
 * just its own references (see {@link WasmChecker.referencesInEntry}).
 */
export type WasmOccurrence = {
  range: WasmRange;
  isDecl: boolean;
};

/**
 * One classified identifier from the wasm semantic-token pass (Stage 2). The
 * native checker records only IDENTIFIER occurrences with their binding kind, so
 * `bindKind` is 0=variable / 1=parameter / 2=function; `isDecl` marks the
 * declaring occurrence. Position is 0-based line, 0-based char (LSP). The host
 * maps `bindKind` onto its semantic-token legend and keeps its own lexical pass
 * for keywords/operators/literals/comments + member walk for properties.
 */
/**
 * One resolved callee signature from the native `sig*` family (D9.10): the
 * parameters as DATA, plus the rendered return type. `name` is "" when the
 * checker has no declaration to take it from — a function-typed value's `TyFunc`
 * carries parameter types but no names, by design.
 */
export type WasmSignature = {
  /**
   * `dflt` is the parameter's default value as source text, `""` when it has
   * none — so a signature renders as `b: i32 = 10` and a defaulted parameter
   * reads as optional, which the protocol has no flag for. It is `""` for every
   * parameter against a seed older than the `sigParamDefault*` exports, which is
   * exactly the pre-defaults render.
   */
  params: { name: string; type: string; dflt: string }[];
  ret: string;
};

export type WasmToken = {
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  bindKind: number; // 0=variable 1=parameter 2=function
  isDecl: boolean;
};

/**
 * One member-access property name from the wasm semantic-token pass — the native
 * equivalent of the host's AST member walk. `isMethod` is true for a
 * function-typed member (`xs.get`, `s.slice`), false for an object field (`o.x`);
 * the host maps these onto its `method`/`property` legend entries. Position is
 * 0-based line, 0-based char (LSP).
 */
export type WasmMemberToken = {
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  isMethod: boolean;
  /** A getter read (`get x(self: T)`): a computed, read-only property. False on an older seed. */
  isGetter?: boolean;
};

/**
 * One classified lexical token from the wasm lexical pass (kill-TS) — the native
 * counterpart of the host's TS `tokenize` + `lexicalTokenType` + comment scan.
 * `tokenClass` is a stable small enum the host maps onto its semantic-token
 * legend: 0=keyword, 1=operator, 2=number, 3=boolean, 4=comment, 5=string.
 * Identifiers (owned by the symbol slice), `"` strings (left to the TextMate
 * grammar, whose finer escape scopes survive) and structural punctuation carry no
 * class and are not emitted. Position is 0-based line, 0-based char (LSP).
 *
 * Class 5 is emitted for TEMPLATE literals only, and the reason is that a
 * template is not one token: its text runs arrive as four kinds with the hole
 * EXPRESSIONS lexed in between, so a grammar rule spanning `` ` `` to `` ` ``
 * would paint a hole's identifiers as string content. Class 5 covers exactly the
 * text parts and the `${` / `}` delimiters riding on them.
 */
export type WasmLexicalToken = {
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  tokenClass: number; // 0=keyword 1=operator 2=number 3=boolean 4=comment 5=string
};

/**
 * What a {@link WasmExtent} describes. The order IS the wire encoding — the
 * compiler's `extents.vl` pushes these indices — so entries may be appended but
 * never reordered or removed.
 */
export const EXTENT_KINDS = [
  "function",
  "lambda",
  "type",
  "const",
  "let",
  "block-if",
  "block-else",
  "block-for",
  "block-while",
  "block-match",
  "block-bare",
] as const;

export type WasmExtentKind = typeof EXTENT_KINDS[number];

/**
 * One declaration or block extent from the wasm AST walk (`extents.vl`), the
 * source of both the NESTED document-symbol tree and body folding.
 *
 * Three positions, all 0-based LSP. `header` is the declared name, or the leading
 * keyword for a block — a document symbol's `selectionRange` and a folding range's
 * start line. `range` spans the whole construct, from its `export` keyword (or its
 * own first token) to just past its closing brace.
 *
 * `parent` indexes the same array and is -1 at module level. A row always precedes
 * the rows it encloses, so `parent < i` for every row: one forward pass builds the
 * tree. `name` is empty for a block and for a lambda.
 */
export type WasmExtent = {
  kind: WasmExtentKind;
  name: string;
  parent: number;
  header: { line: number; character: number };
  range: WasmRange;
};

/**
 * One in-scope binding from the wasm scope-at-position pass — a
 * variable/parameter/function visible at the cursor, the native counterpart of
 * the host's `bindingsInScopeAt` walk. `kind` is 0=variable / 1=parameter /
 * 2=function (the same convention as {@link WasmToken}'s `bindKind`); `type` is
 * the rendered type string, empty when the binding has no retained type. The
 * native set covers only USER bindings — builtins/imports/types stay host-side.
 */
/**
 * One `type` NAME the cursor may complete to — this file's own top-level declarations plus
 * the ones it imports. `detail` is the rendered body, EMPTY for an imported type (the merge
 * renames the declaration, so the checker has no entry under the local spelling); `doc` is
 * the declaration's `///` block (D9.11), which reaches an imported type all the same.
 */
export type WasmTypeName = {
  name: string;
  detail: string;
  doc?: string;
};

export type WasmScopeBinding = {
  name: string;
  kind: number; // 0=variable 1=parameter 2=function
  type: string; // rendered type, "" when none
  /**
   * The declaration's `///` block (D9.11), the same text `docAt` gives hover.
   * Undefined when it carries none, or when the seed predates the export — so an
   * old seed degrades to the type-only completion item it produced before.
   */
  doc?: string;
  /**
   * The binding's value when it is an exact constant (an un-annotated literal `const`,
   * typed at each use), so completion shows `= 192` rather than one type. Undefined for
   * any other binding, or when the seed predates the export.
   */
  exact?: WasmExactConst;
};

/**
 * An exact constant's value (an un-annotated literal `const`): `kind` is `int`, `float` or
 * `pattern` (a radix literal, a bit pattern of its use's width); `shown` is the exact value
 * (a pattern as written, a float as its exact decimal or a long scientific form); `mag` is a
 * pattern's signed value in decimal, "" otherwise.
 */
export type WasmExactConst = {
  kind: "int" | "float" | "pattern";
  shown: string;
  mag: string;
};

/**
 * An exact constant under the cursor: its value, whether the name is its declaration or a
 * use, and the type the use took there ("" at the declaration).
 */
export type WasmExactConstAt = WasmExactConst & {
  role: "decl" | "use";
  type: string;
};

/** Parse the seed's `kind\nshown\nmag` fields, or undefined when they are not three lines. */
export const parseExactConst = (fields: string): WasmExactConst | undefined => {
  const [kind, shown, mag, ...rest] = fields.split("\n");
  if (rest.length > 0 || mag === undefined || shown === "") return undefined;
  if (kind !== "int" && kind !== "float" && kind !== "pattern") return undefined;
  return { kind, shown, mag };
};

/**
 * One member-completion entry from the wasm member-completion pass (kill-TS) — a
 * field of a struct receiver, or a builtin method of a `string` receiver. The
 * native counterpart of the host's `receiverObjectType` + `memberCompletions`.
 * `name` is the member identifier; `detail` its rendered type; `isMethod` true for
 * a function-typed member (→ the `function` completion kind), else a plain field.
 */
export type WasmMemberCompletion = {
  name: string;
  detail: string;
  isMethod: boolean;
  /** A getter (`get x(self: T)`), offered as a property. False on an older seed. */
  isGetter?: boolean;
  /**
   * The field's `///` block (D9.11) — the same text `docAt` gives hover for that
   * field's declaration. Undefined for a `string` builtin method (no source
   * declaration), when the receiver's `type` cannot be named (a `TyObj` is
   * structural, so two identical `type`s are ambiguous), and on an older seed.
   */
  doc?: string;
};

/**
 * One UFCS candidate from the wasm UFCS pass — a free `function f(self: T, …)`
 * the receiver under the cursor DISPATCHES to (`x.f(a)` is `f(x, a)`), which the
 * field-set scan behind {@link WasmMemberCompletion} structurally cannot see.
 * `detail` is the rendered signature with the receiver row dropped (argument N is
 * parameter N, the same convention {@link WasmSignature} keeps); `moduleKey` is
 * the resolved key of the module that DECLARES it, `""` for a single-file check
 * with no module table.
 *
 * The candidate's name is NOT necessarily in scope — that is the point. VL never
 * resolves UFCS implicitly (spec E11.4), so a `self`-function
 * whose module the entry merely reaches is a call the author must import first,
 * and `moduleKey` is what lets the editor write that import.
 */
export type WasmUfcsCandidate = {
  name: string;
  detail: string;
  moduleKey: string;
  /**
   * The declaring function's `///` block (D9.11) — the same text `docAt` gives
   * hover for that declaration. Undefined when it carries none, or when the seed
   * predates the export, so an old seed degrades to the item it produced before.
   */
  doc?: string;
};

/**
 * One inlay-hint candidate from the wasm inlay pass (kill-TS) — an unannotated
 * declaration with its inferred type, the native counterpart of the host's
 * `deriveInlayHints` symbol-table walk. `kind` 0 = a value binding (hint after the
 * name), 1 = a function (RETURN type, hint after the `)`); `line`/`col` are the
 * NAME end (1-based line, 0-based UTF-16 col); `type` the rendered inferred type. The
 * host applies the source-scan annotation/range filters.
 */
export type WasmInlayCandidate = {
  kind: number; // 0=value 1=function-return
  line: number; // 1-based name-end line
  col: number; // 0-based UTF-16 name-end col
  type: string;
};

/**
 * One builtin completion from the wasm builtin pass (kill-TS) — a numeric/string
 * TYPE name or a builtin FUNCTION (`print`/`Map`/`Set`/…), the native source for
 * the builtin half the host used to fold in from the TS `defaultScope`. `kind` is
 * 0=type / 1=function; `detail` its rendered type. The set is fixed (the
 * compiler's builtin surface), so the host reads it once and reuses it.
 */
export type WasmBuiltin = {
  name: string;
  kind: number; // 0=type 1=function
  detail: string;
};

/**
 * One resolved cross-file imported source, from the wasm import/export pass — the
 * native counterpart of the host's `importedNameSources`. Keyed (in the returned
 * record) by the LOCAL binding name; `key` is the exporting sibling module's
 * resolved KEY, `exportedName` the name the sibling declares it under (the `name`
 * side of a `{ name as local }` specifier), `line`/`col` the export decl-name
 * token (1-based native line, 0-based UTF-16 col of the SIBLING's text), `length` the
 * exported name's length so the host can shape the decl-name end column. The host
 * maps these onto its `CrossFileSource` (0-based LSP range + `file://` URI); the
 * canonical-export resolver in `crossFileReferences` uses `exportedName`.
 */
export type WasmImportedSource = {
  key: string;
  exportedName: string;
  line: number; // 1-based native line
  col: number; // 0-based UTF-16 column
  length: number; // exported name length (for the range end)
};

/**
 * One export of a module's surface, from the wasm import/export pass — the native
 * counterpart of the host's `exportedDeclRanges` plus the `export`-keyword span.
 * `name` is the exported name; `declLine`/`declCol` locate the decl NAME (1-based
 * line, 0-based UTF-16 col), `kwLine`/`kwCol` the `export`
 * KEYWORD. Used by the project-wide unused-export pass to place its hints.
 *
 * `origin` is `""` for a name this module DECLARES and the resolved key of the
 * declaring module for a RE-EXPORT (`export { a } from "std:str"`) — the two are
 * one surface to an importer and two different things to a reader that wants to
 * edit the declaration, so every reader must decide which it means.
 */
export type WasmModuleExport = {
  name: string;
  declLine: number; // 1-based native line
  declCol: number; // 0-based UTF-16 column
  kwLine: number; // 1-based native line of the `export` keyword
  kwCol: number; // 0-based UTF-16 column of the `export` keyword
  origin: string; // "" when declared here; else the re-export's source module key
};

/**
 * One resolved import of a module's surface, from the wasm import/export pass:
 * the exporting sibling module's resolved `key` plus the exported source `name`.
 * Bare imports (`import "x"`) and unresolved/unexported specifiers are omitted by
 * {@link WasmChecker.moduleSurface}.
 */
export type WasmModuleImport = { key: string; name: string };

/**
 * A module's import/export surface, from the wasm import/export pass — the native
 * counterpart of the host's single-file symbol scan in the unused-export pass.
 * `exports` are the module's own `export`ed decls; `imports` are its resolved
 * cross-file references. Both are empty when the seed predates the import/export
 * exports (the caller then treats the module as having no surface).
 */
export type WasmModuleSurface = {
  exports: WasmModuleExport[];
  imports: WasmModuleImport[];
};

export type WasmChecker = {
  /** Diagnostics for `source` as the entry module at `entryKey`. */
  check: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<VLDiagnostic[]>;
  /**
   * Compile `source` (as the entry at `entryKey`) to a wasm module via the
   * self-hosted emitter (`compileSrc` — the same path `vl build` runs),
   * alongside its error-tier diagnostics. `bytes` is undefined when compilation
   * didn't reach a module (a lex/parse/type/emit error — see `diagnostics`) or
   * the seed predates `compileSrc`. The module uses the standard VL host-import
   * ABI, so the caller runs it by instantiating with the matching imports.
   */
  compile: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<{ bytes: Uint8Array | undefined; diagnostics: VLDiagnostic[] }>;
  /**
   * Toggle the emitter's name + `vl-src` sections for the NEXT `compile`
   * (`setEmitNames` on the seed — the section rides `--names`, docs/internals/cli-design.md).
   * Off by default so editor-keystroke compiles stay lean and every golden emit
   * is byte-identical; a caller that means to run the module and resolve a trap
   * to its source line turns it on around that one compile. A no-op on a seed
   * that predates the export, so the frames simply do not resolve.
   */
  setEmitNames: (on: boolean) => void;
  /**
   * Test harness only: refuse a call to `__vl_test_emit_refusal__` (node-anchored) or
   * `__vl_test_emit_refusal_decl__` (declaration-anchored) at emit in the NEXT `compile`
   * (`setTestEmitRefusal` on the seed, `vl check --test-emit-refusal`). Throws when asked to
   * turn it on over a seed without the export, so a test cannot pass measuring nothing.
   */
  setTestEmitRefusal: (on: boolean) => void;
  /**
   * Compile the NEXT `compile` for `-O` (`setOptimized` on the seed): the emitter keeps map
   * stores inline, where binaryen can scalarise them. Its bytes go on to `optimizeModule`
   * (`compiler/optHost.ts`). A no-op on a seed that predates the export.
   */
  setOptimized: (on: boolean) => void;
  /**
   * Go-to-definition (Stage 2): the declaring span for the binding under
   * (`line`, `character`) (both 0-based, LSP), or undefined when the cursor is
   * off any tracked binding (or the seed predates the symbol exports).
   */
  definitionAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmRange | undefined>;
  /**
   * `definitionAt` with the declaring module: the site-resolved declaration of the
   * binding under (`line`, `character`), or undefined off any tracked binding.
   */
  definitionSiteAt?: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmDefinitionSite | undefined>;
  /**
   * Find-references (Stage 2): every occurrence span (declaration + uses) of the
   * binding under the cursor. `includeDeclaration` drops the declaration's own
   * span when false. Empty when the cursor is off any tracked binding.
   */
  referencesAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
    includeDeclaration: boolean,
  ) => Promise<WasmRange[]>;
  /**
   * Hover-types: the seed's hover type text under the cursor (`hoverTypeStrAt`: a
   * binding's, else a member access's, else a `type` name's), the same text `vl type`
   * prints. Undefined when no rung answers or the seed predates the exports.
   */
  hoverTypeAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /**
   * Exact-constant hover: the value of the un-annotated literal `const` under the cursor
   * and, at a use, the type it took there. Undefined off such a name, or when the seed
   * predates the export — the hover then falls back to `hoverTypeAt`.
   */
  constAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmExactConstAt | undefined>;
  /**
   * Member hover: the rendered type string of the member access (`o.x` / `o?.y`)
   * whose PROPERTY NAME is under the cursor, or undefined when the cursor is off
   * any recorded member / the seed predates the export. Lets the wasm path serve
   * member hover that `hoverTypeAt` (binding-only) can't.
   */
  memberTypeAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /**
   * Signature help (D9.10): the parameter table of the function whose NAME is at
   * (line, character) — the CLEAN grade the survey's §6 "Signature table" names,
   * so the host never re-parses a rendered `(a: i32, b: string) => T` back into
   * fields. undefined when nothing there is callable or the seed predates the
   * export; a zero-parameter function returns `{ params: [], ret }`, which is a
   * signature and not an absence.
   *
   * A UFCS member call (`x.f(a)` over a free `function f(self, a)`) comes back
   * with its `self` row already dropped, so argument index N is `params[N]` at
   * both spellings and no caller applies an offset.
   */
  signatureAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmSignature | undefined>;
  /**
   * Type-alias hover (kill-TS): the rendered type of the user `type` NAME (a
   * struct/union alias) under the cursor — its decl name or a use in an
   * annotation — which `hoverTypeAt` (value-binding only) can't serve. Resolves
   * the token at the position through the checker's declared-types map. undefined
   * when the cursor is off a known user type / the seed predates the export.
   */
  typeAliasAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /**
   * Hover DOCS (D9.11): the `///` block written directly above the declaration the
   * name under the cursor resolves to, joined with newlines — a use shows its
   * declaration's docs, not the docs above the use. undefined when the declaration
   * carries none, which is also the answer for a `//` comment and for a block a blank
   * line separates from the declaration, and when the seed predates the export.
   */
  docAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /**
   * Hover EFFECTS (function-effects-design §D): the summary of the function the name
   * under the cursor resolves to, one line — "writes: none · reads: none · allocates: no ·
   * cost: 3 steps · I/O: none". undefined off a function, and when the seed predates the export.
   */
  effectsAt?: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /**
   * The effects dump: one `name<bindings>: summary` line per top-level function and
   * getter of the entry module, each followed by the instances its calls pinned. The
   * fixture reader for `tests/node/effects_summary.ts`. "" when the seed predates it.
   */
  effectsDump?: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<string>;
  /**
   * Semantic tokens (Stage 2): every classified IDENTIFIER occurrence in the
   * document (binding kind + declaration flag + span). Empty when the seed
   * predates the token exports — the host then falls back to its TS pass.
   */
  tokensAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<WasmToken[]>;
  /**
   * Semantic tokens, member slice (kill-TS): every member-access property name
   * the checker resolved, each classified `method`/`property` from its native
   * type. Lets the wasm semantic-tokens path drop the TS AST member walk. Empty
   * when the seed predates the member exports — the host then keeps its TS walk.
   */
  memberTokensAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<WasmMemberToken[]>;
  /**
   * Semantic tokens, lexical slice (kill-TS): every keyword / operator / numeric
   * or boolean literal / comment in `source`, each tagged with its
   * {@link WasmLexicalToken.tokenClass}. The native counterpart of the host's TS
   * `tokenize` + `lexicalTokenType` + comment scan, letting the wasm
   * semantic-tokens path drop the last TS lexer dependency. Synchronous +
   * single-file: lexing resolves no imports, so the source is staged directly (no
   * `prepare`). Empty when the seed predates the lexical exports — the host then
   * keeps its TS lexical pass.
   */
  lexicalTokensAt: (source: string) => WasmLexicalToken[];
  /**
   * Declaration and block extents: every function, type, module-level binding,
   * lambda and braced control-flow block, with the row that encloses each. Feeds
   * the nested document-symbol tree and the body half of folding. Synchronous +
   * single-file and PARSE-ONLY — no typecheck, no import resolution — so a file
   * mid-edit still outlines, and a parse error yields the extents that closed.
   * Empty when the seed predates the export; the host then keeps its flat outline
   * and its purely lexical folding.
   */
  declExtentsAt: (source: string) => WasmExtent[];
  /**
   * Builtin completions (kill-TS): the compiler's builtin surface — numeric/string
   * type names + builtin functions — the host folds into identifier completion,
   * replacing the TS `defaultScope`. A fixed set (no source / `prepare`); empty
   * when the seed predates the export, so the host then keeps its TS builtins.
   */
  builtinCompletions: () => WasmBuiltin[];
  /**
   * Inlay hints (kill-TS): the inferred type at each UNANNOTATED declaration —
   * value bindings + function returns — the native counterpart of
   * `deriveInlayHints`. The caller applies the source-scan annotation/range
   * filters. Empty when the seed predates the export — the host then keeps its TS
   * `deriveInlayHints`.
   */
  inlayHintsAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<WasmInlayCandidate[]>;
  /**
   * Scope-at-position completions (kill-TS): every user binding
   * (variable/parameter/function) visible at (`line`, `character`) — both
   * 0-based, LSP — the native counterpart of the host's `bindingsInScopeAt`
   * walk. The set excludes builtins/imports/types (the host folds those in), so
   * the completion path merges these over the builtin-derived items. Empty when
   * the seed predates the scope exports — the host then falls back to its TS
   * `identifierCompletions`.
   */
  scopeAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmScopeBinding[]>;
  /**
   * The `type` NAMES offerable at the cursor. Empty when the seed predates the export, so
   * the host offers what it offered before this existed: nothing of the type namespace.
   */
  typeNamesAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<WasmTypeName[]>;
  /**
   * Member-completion (kill-TS): the members of the receiver whose binding is
   * under (`line`, `character`) — both 0-based, LSP — a struct receiver's fields
   * or a `string` receiver's builtin methods, the native counterpart of the
   * host's `receiverObjectType` + `memberCompletions`. The caller passes the
   * source with the trailing `.` STRIPPED (so the receiver parses as a bare
   * expression — the native parser isn't error-tolerant for `receiver.`) and a
   * position on the receiver name. Empty when the cursor is off a typed binding,
   * the receiver has no completable members (arrays/maps, like the host), or the
   * seed predates the exports — the host then falls back to its TS member path.
   */
  memberCompletionsAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmMemberCompletion[]>;
  /**
   * UFCS candidates (the LSP's half of "UFCS is never implicit"): the free
   * `self`-functions the receiver under (`line`, `character`) — both 0-based,
   * LSP — dispatches to, each with the module that declares it. The caller
   * passes the same `.`-STRIPPED source `memberCompletionsAt` takes and a
   * position on the receiver name, so one repaired source serves both queries.
   *
   * The set spans EVERY module in the checked graph, imported names or not — a
   * module reached only by a bare `import "std:str"` the caller prepended
   * contributes its functions while binding nothing, which is exactly the
   * "offer it, and write the import" shape (see `ufcsProbeSource`). Empty when
   * the cursor is off a typed binding, nothing dispatches, or the seed predates
   * the exports.
   */
  ufcsCandidatesAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmUfcsCandidate[]>;
  /**
   * Cross-file imported sources (kill-TS step 3-C): for each LOCAL imported name
   * in `source` (as the entry module at `entryKey`), the exporting sibling
   * module's decl-name location — the native counterpart of the host's
   * `importedNameSources`. Powers cross-file go-to-definition and doc-xref links
   * off the self-hosted checker. Names whose import is unresolvable (bad
   * specifier, missing module, not-exported) or that resolve to the entry itself
   * are omitted; a bare `import "x"` is skipped. Empty when the seed predates the
   * import/export exports — the host then falls back to its TS path.
   */
  importedNameSources: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<Record<string, WasmImportedSource>>;
  /**
   * Module import/export surface (kill-TS step 3-C Stage 2): the ENTRY module's
   * own `export`ed decls (name + decl-name span + `export`-keyword span) and its
   * RESOLVED cross-file imports (sibling key + exported source name). Powers the
   * project-wide unused-export pass off the self-hosted checker. Bare imports and
   * unresolved/unexported specifiers are omitted. `{exports:[],imports:[]}` when
   * the seed predates the import/export exports — the caller then treats the
   * module as surface-less.
   */
  moduleSurface: (
    source: string,
    entryKey: string,
  ) => WasmModuleSurface;
  /**
   * The module key `spec` names when written in the module at `fromKey`, resolved by the
   * compiler's own resolver (`modResolveSpecifier`), or `""` for a refused specifier, a
   * `root:` path whose importer has no staged root, or a seed without the resolver channel.
   */
  resolveSpecifier: (spec: string, fromKey: string) => string;
  /**
   * Cross-file find-references, per-candidate slice (kill-TS step 3-C Stage 3):
   * the occurrences IN `candidateSource` (committed as the entry, module 0) that
   * refer to the canonical export `target` (its declaring file `key` + exported
   * `name` + 1-based decl-name `declLine` / 0-based UTF-16 `declCol`). Empty when the
   * candidate doesn't reach the declaring module, the declaration isn't found at
   * `target`'s position, or the seed predates the module-tag exports. The
   * orchestrator (`crossFileReferences`) compiles each candidate file as its own
   * entry — an entry's committed graph only spans modules it imports, so refs in
   * OTHER importers live in those importers' own compiles — and unions the
   * results, honoring `includeDeclaration` via each occurrence's `isDecl`.
   */
  referencesInEntry: (
    candidateSource: string,
    candidateKey: string,
    read: ModuleReader,
    target: {
      key: string;
      exportedName: string;
      declLine: number; // 1-based native line of the decl name
      declCol: number; // 0-based UTF-16 column of the decl name
    },
  ) => Promise<WasmOccurrence[]>;
  /**
   * Whole-document formatting: the canonical reprint of `source` via the
   * self-hosted formatter (`format.vl`'s `formatSrc`), or undefined when the
   * source has a parse error (the driver returns -1) or the seed predates the
   * format exports — the host then makes no edits. Synchronous: formatting is
   * single-file, so no module fetch / `prepare` is needed.
   */
  formatSrc: (source: string) => string | undefined;
  /**
   * Lint diagnostics (Stage 3): the AST-derivable lint pass (`lint.vl`) over
   * `source` — `unused-variable`, `prefer-const`, `unused-import`, … — each with
   * its stable `code` (for quick-fixes), `severity` (warning/info/hint), and
   * position. The error tier (`check`) excludes these, so the diagnostics path
   * merges both. Empty on a parse error or a seed without the lint exports.
   * Synchronous + single-file: the lint pass is parse-only and resolves no
   * imports, so the source is staged directly (no `prepare`).
   *
   * `path`, when given, is staged into the seed's `lintSetPath` channel before
   * the pass runs — checkout-root-relative, e.g. `compiler/typecheck.vl` — so a
   * path-scoped rule (`prefer-interpolation`'s and `compiler-no-interpolation`'s
   * `compiler/` scoping, `std-comment-audience`'s `std/` scoping) sees the same
   * tree the CLI does. Omitted, it is as if the file has no path: every such
   * rule declines. An older seed without the staging exports is unaffected —
   * the guard below just skips them, the same fallback the lint's other
   * exports already use.
   */
  lint: (source: string, path?: string) => VLDiagnostic[];
  /**
   * `lint` over `source` staged as the entry of its module graph (`entryKey`, with
   * `read` resolving its imports), so a rule that needs a sibling module's
   * declarations sees them — `sentinel-index-unguarded` exempts a subscript of a
   * map global the file IMPORTS. The staging is the one `check` reuses, so a
   * caller that lints and then checks one document still stages it once.
   */
  lintInGraph: (
    source: string,
    path: string | undefined,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<VLDiagnostic[]>;
  /**
   * Tell the checker a READER ANSWER may have moved, so the prepared-state memo
   * stops being reusable.
   *
   * The memo is keyed on (source, entryKey, reader, generation), and an entry
   * file's own text does not change when a module it IMPORTS does — so without
   * this a hover in A would keep answering with the types A's dependency B had
   * before B was edited. A DIFFERENT reader is caught by identity; one reader
   * whose answers move needs telling. The host bumps from
   * `documents.onDidChangeContent` (any open buffer, not just this entry), from
   * the workspace pass, and when a document closes and the reader falls back to
   * disk.
   */
  bumpReaderGeneration: () => void;
  /**
   * How many whole-module-graph checks this checker has run since it was built.
   *
   * An INSTRUMENT, not a feature — nothing user-visible reads it. It is what
   * distinguishes a memo that is present from one that is live: a hover on an
   * unchanged document must cost exactly one, and the next query over that same
   * document zero.
   */
  graphCheckCount: () => number;
  /**
   * How many module commits this checker has made, split by whether the module's
   * SOURCE had to cross the boundary (`pushed`) or the seed already held it under
   * that key (`cached`).
   *
   * The same kind of instrument as {@link graphCheckCount}: it distinguishes a
   * staging cache that is present from one that is live. Re-staging a 30-module
   * graph after an edit to the entry must push exactly one module.
   */
  stagingCounts: () => { pushed: number; cached: number };
  /**
   * Diagnostics for `source` as the entry at `entryKey` from a plain module check,
   * which a checker built with `checkSkip` serves from the entry's last check for
   * every module an edit did not reach. The rows are `check`'s; `served` is how many
   * modules came from that bank (0 on a seed or a checker without the skip), `reason`
   * the seed's `checkSkipStat(0)` (-1 without one), and
   * `graph` the module keys of the checked program, entry first. Leaves no symbol
   * tables behind, so the next symbol query on any document re-checks.
   */
  recheck: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<{ diagnostics: VLDiagnostic[]; served: number; reason: number; graph: string[] }>;
  /** The module keys of the program the last check staged, entry first. */
  lastGraph: () => string[];
};

/** A native 1-based line as an LSP 0-based one; 0 means "no position". */
const lspLineOf = (line: number): number => (line > 0 ? line - 1 : 0);

/** One wasm call per code point — fine at editor scale (~0.2 ms/file). */
const pushString = (push: (cp: number) => number, text: string) => {
  for (const ch of text) push(ch.codePointAt(0)!);
};

/**
 * STAGE 2c: the element is a UTF-8 BYTE. `TextDecoder` takes the whole buffer, so the
 * chunking this used to need is gone with the reason for it: `String.fromCodePoint(...cps)`
 * spread each element as a JS ARGUMENT and V8 caps a call's argument count at the stack
 * size, which made an MB-scale string (`formatSrc` returning a whole file) throw
 * RangeError. Nothing is spread now, so one call handles any length.
 *
 * Lossy by design (`strings-design.md` §Validity): a guest string is bytes that are usually
 * UTF-8, and the editor must render a malformed one rather than throw inside a keystroke.
 */
const readString = (len: number, at: (j: number) => number): string =>
  new TextDecoder().decode(readBytes(len, at));

/** A string's UTF-8 byte length — the unit a VL string's own `.length` counts, and
 *  what the seed compares a cached module's source against. Counted rather than
 *  encoded: the caller holds megabytes of module text per keystroke. */
const utf8Length = (text: string): number => {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00) {
      n += 4;
      i++; // the low surrogate belongs to the code point just counted
    } else n += 3;
  }
  return n;
};

/** The same per-byte pull, left as BYTES — what a length-prefixed payload needs
 *  (`decodeDiagData`), since its lengths are UTF-8 byte counts. */
const readBytes = (len: number, at: (j: number) => number): Uint8Array => {
  const bytes = new Uint8Array(len);
  for (let j = 0; j < len; j++) bytes[j] = at(j);
  return bytes;
};

/**
 * Build a checker over a seed `instantiate`r — the environment-agnostic core of
 * the LSP-on-wasm path. `instantiate` returns the live driver {@link Exports}
 * (or undefined when the seed is unavailable — every method then degrades to a
 * "no result"); it owns whatever caching/reload policy fits the host
 * (`wasmCheckerNode.ts` re-reads on the seed file's mtime, the browser caches
 * the fetched bytes once). Each query method calls it afresh so a mid-session
 * reload is picked up transparently.
 *
 * `wrapReader` wraps every check's {@link ModuleReader} before the import-fetch
 * loop — the std-resolution layer. The Node loader passes `withStd` (workspace
 * `std/` dir over the embedded map); the browser passes an embedded-map reader.
 * Omitted, the reader is used as-is (no std overlay).
 *
 * `resolveVlRoot` answers the VL checkout root an `entryKey` (a document's path)
 * sits under, or undefined outside any — staged into the seed's `vlCheckoutRoot`
 * (`vlRootPush`/`vlRootCommit`, driver.vl) so `checkMemSharedOrigin` can recognize
 * a std file opened DIRECTLY (its own module key is a bare path, never `std:`) the
 * same way the CLI does for `vl check std/…`. The Node loader passes `vlRootFor`
 * (`vlRoot.ts`, filesystem-based); the browser has no checkout to find and omits
 * it, so a playground snippet is never std — correctly, since it never is one.
 * `node:fs`/`node:path` stay out of this module either way.
 *
 * `resolveModuleRoot` answers a module key's project root ("" for none), staged per
 * module (`modRootKeyPush`/`modRootDirPush`/`modRootCommit`) so its stable id is the
 * one the CLI gives it (D5760). The Node loader passes `projectRootFor` (`vlRoot.ts`).
 *
 * `checkSkip` arms the seed's module-check skip (`checkSkipArm`) on every instance
 * this checker stages into, so each check banks its result per entry and a
 * {@link WasmChecker.recheck} serves the modules an edit did not reach. Only a
 * long-lived host passes it (the Node server); the playground does not.
 *
 * `testUnsupported` is a test harness's opt-in only: it arms the seed's test-only capability
 * refusal (`setTestUnsupported`), so a test pins the `unsupported-lowering` channel without
 * leaning on an open gap. No host passes it.
 */
export const createWasmChecker = (
  instantiateSeed: () => Exports | undefined,
  wrapReader?: (read: ModuleReader) => ModuleReader,
  resolveVlRoot?: (entryKey: string) => string | undefined,
  resolveModuleRoot?: (key: string) => string,
  checkSkip = false,
  testUnsupported = false,
): WasmChecker => {
  // An editor reads every std declaration (completion, hover), so each instance checks std whole:
  // the lazy dependency check is a CLI cost cut (docs/architecture/proposals/lazy-check.md).
  let lazyOffFor: Exports | undefined;
  const instantiate = (): Exports | undefined => {
    const exp = instantiateSeed();
    if (exp !== undefined && exp !== lazyOffFor) {
      if (typeof exp.setLazyCheck === "function") exp.setLazyCheck(0);
      lazyOffFor = exp;
    }
    return exp;
  };
  // The instance the skip was last armed on: a replaced seed starts unarmed.
  let armedExp: Exports | undefined;
  /**
   * What the instance's per-module scan cache holds, AS THE HOST LAST WROTE IT:
   * module key → the exact source pushed for it, and that source's UTF-8 length.
   *
   * This is the staging half of the per-module cache. A whole-graph check re-commits
   * every module on every keystroke, and all but the edited one are byte-identical
   * to what the seed already holds — so the entry alone need cross the boundary, and
   * `modCommitCached` commits the rest by key.
   *
   * The SEED is the authority, not this map: `modCommitCached` answers 0 whenever its
   * own slot is gone (evicted) or disagrees about the length, and the host then pushes.
   * So a stale entry here costs a push, never a wrong answer. It is dropped whole when
   * the instance is replaced (a mid-session `refresh-compiler.sh`), since a fresh
   * instance holds no cache at all.
   */
  type PushedSource = { text: string; bytes: number };
  let pushedExp: Exports | undefined;
  let pushedByKey = new Map<string, PushedSource>();
  // Module commits since this checker was built, by route. An instrument, not a
  // feature — `stagingCounts` is what proves the cache is live.
  let pushedCommits = 0;
  let cachedCommits = 0;
  // Stages `key`'s root (`resolveModuleRoot`) in the seed, as the host stages each module it
  // reads, so its stable id and its `root:` imports read one root.
  const stageRoot = (exp: Exports, key: string) => {
    if (
      resolveModuleRoot !== undefined && !key.startsWith("std:") &&
      typeof exp.modRootCommit === "function"
    ) {
      pushString(exp.modRootKeyPush, key);
      pushString(exp.modRootDirPush, resolveModuleRoot(key));
      exp.modRootCommit();
    }
  };

  const pushedFor = (exp: Exports): Map<string, PushedSource> => {
    if (pushedExp !== exp) {
      pushedExp = exp;
      pushedByKey = new Map();
    }
    return pushedByKey;
  };

  // Shared setup for every query: reset the module table (it persists across
  // checks by design — an LSP check is a fresh program every time), run the
  // import fetch loop against the workspace reader, then stage the entry source.
  // Leaves the instance ready for a `checkSrc`/`checkSrcSym` call by the caller.
  const prepare = async (
    exp: Exports,
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<void> => {
    if (checkSkip && armedExp !== exp && typeof exp.checkSkipArm === "function") {
      exp.checkSkipArm(1);
      armedExp = exp;
    }
    if (testUnsupported && typeof exp.setTestUnsupported === "function") {
      exp.setTestUnsupported(1);
    }
    exp.modReset();
    // Re-staged every call (cheap, and memoized in `vlRootFor` itself): an older
    // seed lacks the two exports and every path-scoped rule just declines, as
    // it did before this channel existed.
    if (
      typeof exp.vlRootPush === "function" &&
      typeof exp.vlRootCommit === "function"
    ) {
      const root = resolveVlRoot?.(entryKey);
      if (root !== undefined) pushString(exp.vlRootPush, root);
      exp.vlRootCommit();
    }
    // `checkMemSharedOrigin` (D2355) needs the RAW entry path even when `source` has
    // no imports at all, in which case `modKeyPush`/`modCommit` below never run.
    if (
      typeof exp.checkEntryPathPush === "function" &&
      typeof exp.checkEntryPathCommit === "function"
    ) {
      pushString(exp.checkEntryPathPush, entryKey);
      exp.checkEntryPathCommit();
    }
    // The module-arming gate is the seed's own (`srcNeedsModules`, compiler/cli_util.vl's
    // `cliNeedsModules`), read over the staged source, so the entry is staged FIRST. A seed
    // without it is refused by name: a gate that declines does not arm the fetch loop, and an
    // unresolved import would then report nothing.
    exp.srcReset();
    pushString(exp.srcPush, source);
    if (typeof exp.srcNeedsModules !== "function") {
      throw new Error(
        "this seed exports no `srcNeedsModules` (the module gate); rebuild it from a current compiler",
      );
    }
    if (exp.srcNeedsModules() !== 0) {
      // `std:` keys resolve through the host's reader wrapper (the Node loader's
      // `withStd`: workspace `std/` dir first, then the embedded map — same
      // precedence as the TS checker's workspace reader, so the two agree about
      // std). With no wrapper, the reader is used as-is.
      const readModule = wrapReader ? wrapReader(read) : read;
      const pushed = pushedFor(exp);
      const commit = (key: string, src: string | undefined) => {
        stageRoot(exp, key);
        pushString(exp.modKeyPush, key);
        if (src === undefined) {
          exp.modCommit(0);
          return;
        }
        // An UNCHANGED dependency: the seed still holds this key's source, so commit
        // it by key and its text never crosses the boundary. A 0 leaves the key
        // staged (the seed has no such slot, or disagrees about its length), and the
        // push below finishes the same commit.
        const held = pushed.get(key);
        if (
          held !== undefined && held.text === src &&
          typeof exp.modCommitCached === "function" &&
          exp.modCommitCached(held.bytes) === 1
        ) {
          cachedCommits++;
          return;
        }
        pushString(exp.modSrcPush, src);
        exp.modCommit(1);
        pushedCommits++;
        pushed.set(key, { text: src, bytes: utf8Length(src) });
      };
      commit(entryKey, source);
      for (;;) {
        const n = exp.modPendingCount();
        if (n === 0) break;
        // Snapshot the pending keys FIRST — committing mutates the set.
        const keys: string[] = [];
        for (let i = 0; i < n; i++) {
          keys.push(readString(exp.modPendingLen(i), (j) => exp.modPendingAt(i, j)));
        }
        for (const key of keys) {
          commit(key, await readModule(key));
        }
      }
    }
  };

  /**
   * What the seed instance currently HOLDS: the (source, entryKey, reader,
   * generation) `prepare` staged into it, and whether `checkSrcSym` has since
   * run over that staging. One entry, because an editor request asks about one
   * document.
   *
   * The last two components are both about the READER, and they answer
   * different questions — an entry's own text is unchanged when a DEPENDENCY
   * moves, so the first two components cannot see a cross-file edit at all.
   * `read` is WHICH reader (two callers with different sibling sources are two
   * different programs, and a test that swaps the reader between two checks of
   * one entry is the case that found this); `generation` is WHEN, for the one
   * reader whose own answers move under it — the workspace reader, bumped by
   * the host whenever an open buffer, the disk or the document set changed
   * (`bumpReaderGeneration`).
   */
  type Staged = {
    exp: Exports;
    source: string;
    entryKey: string;
    read: ModuleReader;
    generation: number;
    checked: boolean;
  };
  let staged: Staged | undefined;
  let readerGeneration = 0;
  // Monotonic id of the last staging STARTED — the publish guard below.
  let stagingEpoch = 0;
  // Whole-module-graph checks run since this checker was built. An instrument,
  // not a feature: it is what proves the memo is live (a second query over an
  // unchanged document must cost zero) rather than merely present.
  let graphChecks = 0;

  /**
   * `prepare`, unless the instance already holds exactly this staging.
   *
   * Publishes the new entry only when no OTHER staging started while this one
   * awaited its module fetches. Two in-flight requests already clobber each
   * other's module table (`prepare` calls `modReset`) and always have; the guard
   * keeps that transient rather than letting the loser record a claim about an
   * instance the winner has since re-staged.
   */
  const ensureStaged = async (
    exp: Exports,
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<Staged> => {
    const held = staged;
    if (
      held !== undefined && held.exp === exp &&
      held.read === read && held.generation === readerGeneration &&
      held.entryKey === entryKey && held.source === source
    ) return held;
    const epoch = ++stagingEpoch;
    staged = undefined;
    await prepare(exp, source, entryKey, read);
    const fresh: Staged = {
      exp,
      source,
      entryKey,
      read,
      generation: readerGeneration,
      checked: false,
    };
    if (epoch === stagingEpoch) staged = fresh;
    return fresh;
  };

  /**
   * `ensureStaged` + `checkSrcSym` — the whole-module-graph check every symbol
   * query needs, run once per staging.
   *
   * This is the memo's point: `onHover` is a three-rung ladder (`hoverTypeAt` →
   * `memberTypeAt` → `typeAliasAt`) over one unchanged document, and a graph
   * check on `compiler/entry.vl` (26 modules) is seconds, not milliseconds.
   */
  const ensurePrepared = async (
    exp: Exports,
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<void> => {
    const s = await ensureStaged(exp, source, entryKey, read);
    if (s.checked) return;
    graphChecks++;
    exp.checkSrcSym();
    s.checked = true;
  };

  // The module table is gone (`moduleSurface` resets it and commits one module),
  // so nothing about the previous staging survives.
  const dropStaging = (): void => {
    staged = undefined;
  };

  // What survives a pass that pushes the ENTRY SOURCE again: the same entry when
  // the text being pushed is the text the instance already held, and nothing
  // otherwise — a different source makes the instance hold a program the memo does
  // not describe. The module table is untouched either way, so this never
  // re-commits the graph. Returns the surviving entry, for a caller to downgrade.
  const restagedFor = (exp: Exports, source: string): Staged | undefined => {
    const held = staged;
    if (held === undefined) return undefined;
    if (held.exp !== exp || held.source !== source) {
      staged = undefined;
      return undefined;
    }
    return held;
  };

  // A parse-only pass (`lint` / `formatSrc` / `declExtentsAt`) additionally
  // DESTROYS the checked tables — it re-lexes into `P.toks` and re-parses the
  // shared node arena — so the staging it leaves behind owes a check again.
  // `lexicalTokensAt` is NOT one of these and calls `restagedFor` itself.
  const restagedSource = (exp: Exports, source: string): void => {
    const held = restagedFor(exp, source);
    if (held !== undefined) held.checked = false;
  };

  // THE HOST<->SEED ABI GENERATION this checker speaks. Kept in step with the Rust
  // host's `HOST_ABI` and the seed's `hostAbi()` — bump all three in the same commit
  // that changes the contract (the guest->host string element unit, the bulk
  // Load/Store packing, or the CMD_* table). `docs/internals/cli-design.md`.
  const LSP_ABI = 2;

  /**
   * Whether this checker can talk to `exp` at all.
   *
   * NOT A CAPABILITY GATE, unlike `hasSymbols` below, and the difference is why this
   * is separate. A capability gate asks "is this seed OLDER than the feature" and
   * degrading is the right answer. This asks "do we disagree about what a string IS",
   * where the failure is not a missing result — it is a WRONG one. #1848 changed a
   * string's element unit from a UTF-32 code point to a UTF-8 byte while adding,
   * removing and re-typing NOTHING, so every `typeof exp.foo === "function"` probe
   * still passes on a mismatched seed and the reader quietly returns mojibake.
   *
   * A VS Code extension is pinned independently of the workspace's seed, so this pair
   * really does drift: the extension updates from the marketplace and the seed from
   * the repo. That is the same shape as the CLI bug this comes from, where a
   * four-month-old binary printed raw UTF-32 at exit 0.
   *
   * A seed exporting nothing here predates the stamp, which is exactly the vintage
   * that produces the bug — so absent is a mismatch, not a pass.
   */
  const speaksAbi = (exp: Exports): boolean =>
    typeof exp.hostAbi === "function" && exp.hostAbi() === LSP_ABI;

  /**
   * The single diagnostic an incompatible seed produces, in place of the check it
   * cannot safely run. Positionless (line 0, zero-width) because it is about the
   * TOOLCHAIN rather than about the file.
   *
   * Every other query degrades to "no result" on a mismatch — the existing safe
   * idiom, which drops the LSP back to its TS path. That is right for them and wrong
   * here alone: diagnostics are the one surface where silence is indistinguishable
   * from "your file is clean", so this says why out loud instead.
   */
  const abiMismatchDiag = (exp: Exports): VLDiagnostic[] => {
    const seed = typeof exp.hostAbi === "function"
      ? `speaks host ABI ${exp.hostAbi()}`
      : "predates ABI versioning (host ABI 1 or older)";
    return [{
      message:
        `VL seed is incompatible with this extension — the extension speaks host ` +
        `ABI ${LSP_ABI}, the seed ${seed}. Diagnostics are disabled rather than ` +
        `shown wrong: the two disagree about how strings cross the boundary, so ` +
        `every message read from this seed would be mis-decoded. Update the ` +
        `extension, or rebuild the workspace seed with scripts/refresh-compiler.sh.`,
      severity: "error",
      source: "vl",
      code: "seed-abi-mismatch",
      range: {
        start: { line: 0, character: 0 },
        end: { line: 0, character: 0 },
      },
    }];
  };

  // The symbol-query exports land in a single Stage-2 seed. An older Stage-1 seed
  // (diagnostics only) lacks them; the methods degrade to "no result" so the LSP
  // falls back to its TS path rather than crashing on a missing export.
  const hasSymbols = (exp: Exports): boolean =>
    typeof exp.checkSrcSym === "function" &&
    typeof exp.defAt === "function" &&
    typeof exp.symSpanStartLine === "function";

  // THE COLUMN BOUNDARY (D4490). Every column the seed reports is a UTF-8 byte
  // offset into the line of the module that owns it, and every column it takes
  // is one too; the LSP's are UTF-16. So a column leaving the seed goes through
  // `columnMap(<owning module's text>).toUtf16`, and a cursor entering it through
  // `seedCol`. Module 0, and a single-file compile, is the entry; a dependency's
  // text is what `prepare` last pushed under its key (unknown → identity).
  const moduleText = (exp: Exports, entry: string, m: number): string | undefined => {
    if (m <= 0 || typeof exp.modKeyCount !== "function") return entry;
    if (m >= exp.modKeyCount()) return undefined;
    const key = readString(exp.modKeyAtLen(m), (j) => exp.modKeyAtCharAt(m, j));
    return pushedFor(exp).get(key)?.text;
  };
  const seedCol = (source: string, line: number, character: number): number =>
    columnMap(source).toByte(line, character);

  // The k-th coordinate-set of occurrence `occ`, as a 0-based LSP range. The
  // native spans are 1-based line / 0-based byte column, in the occurrence's module.
  const occRange = (exp: Exports, occ: number, entry: string): WasmRange => {
    const m = hasModuleTags(exp) ? exp.symOccModuleAt(occ) : 0;
    const cols = columnMap(moduleText(exp, entry, m));
    const sl = lspLineOf(exp.symSpanStartLine(occ));
    const el = lspLineOf(exp.symSpanEndLine(occ));
    return {
      start: { line: sl, character: cols.toUtf16(sl, exp.symSpanStartCol(occ)) },
      end: { line: el, character: cols.toUtf16(el, exp.symSpanEndCol(occ)) },
    };
  };

  const definitionAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<WasmRange | undefined> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp)) return undefined;
    await ensurePrepared(exp, source, entryKey, read);
    // Native lines are 1-based; the LSP cursor line is 0-based.
    const occ = exp.defAt(line + 1, seedCol(source, line, character));
    return occ >= 0 ? occRange(exp, occ, source) : undefined;
  };

  const definitionSiteAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<WasmDefinitionSite | undefined> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp)) return undefined;
    await ensurePrepared(exp, source, entryKey, read);
    const occ = exp.defAt(line + 1, seedCol(source, line, character));
    if (occ < 0) return undefined;
    const m = hasModuleTags(exp) ? exp.symOccModuleAt(occ) : 0;
    const key = m <= 0 || m >= exp.modKeyCount()
      ? entryKey
      : readString(exp.modKeyAtLen(m), (j) => exp.modKeyAtCharAt(m, j));
    const range = occRange(exp, occ, source);
    const declLine = (moduleText(exp, source, m) ?? "").split(/\r\n|\r|\n/)[range.start.line] ?? "";
    const name = declLine.slice(range.start.character, range.end.character);
    return { key, range, line: exp.symSpanStartLine(occ), name };
  };

  const referencesAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
    includeDeclaration: boolean,
  ): Promise<WasmRange[]> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp)) return [];
    await ensurePrepared(exp, source, entryKey, read);
    const nativeLine = line + 1;
    const col = seedCol(source, line, character);
    const count = exp.refsCountAt(nativeLine, col);
    const out: WasmRange[] = [];
    for (let k = 0; k < count; k++) {
      const occ = exp.refAt(nativeLine, col, k);
      if (occ < 0) continue;
      if (!includeDeclaration && exp.symIsDecl(occ) === 1) continue;
      out.push(occRange(exp, occ, source));
    }
    return out;
  };

  // The per-occurrence module-tag exports (`symOccModuleAt`/`modKeyCount`) ride a
  // Stage-3 seed; an older Stage-2 seed has the occurrence spans but no module
  // tag, so cross-file references degrades to [] (the host keeps its TS crawl).
  const hasModuleTags = (exp: Exports): boolean =>
    typeof exp.symOccModuleAt === "function" &&
    typeof exp.modKeyCount === "function";

  const referencesInEntry = async (
    candidateSource: string,
    candidateKey: string,
    read: ModuleReader,
    target: {
      key: string;
      exportedName: string;
      declLine: number;
      declCol: number;
    },
  ): Promise<WasmOccurrence[]> => {
    const exp = instantiate();
    if (
      exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      !hasModuleTags(exp)
    ) return [];
    // Compile this candidate as its own entry (module 0) + its transitive deps,
    // so its committed graph includes the declaring module IFF the candidate
    // reaches it via imports.
    await ensurePrepared(exp, candidateSource, candidateKey, read);

    // The declaring module's table index — the candidate may not reach it (then
    // it holds no occurrence of the target binding) → no refs here. An import-free
    // candidate compiles single-file (no module table, `modKeyCount() === 0`): it
    // is its own module 0, so it reaches the declaration IFF it IS the declaring
    // file (e.g. the exporting module with no imports of its own).
    const modCount = exp.modKeyCount();
    let declModuleIndex = -1;
    if (modCount === 0) {
      declModuleIndex = candidateKey === target.key ? 0 : -1;
    } else {
      for (let m = 0; m < modCount; m++) {
        const k = readString(exp.modKeyAtLen(m), (j) => exp.modKeyAtCharAt(m, j));
        if (k === target.key) {
          declModuleIndex = m;
          break;
        }
      }
    }
    if (declModuleIndex < 0) return [];

    // The canonical binding id: the declaration occurrence in the declaring
    // module at `target`'s decl-name position. Every other occurrence of this
    // binding — including an importer's uses, which the merge rewrites to the
    // canonical symbol — shares this id.
    // `target.declCol` is a UTF-16 column of the DECLARING module's text.
    const declCol = columnMap(moduleText(exp, candidateSource, declModuleIndex))
      .toByte(lspLineOf(target.declLine), target.declCol);
    const count = exp.symCount();
    let canonicalBinding = -1;
    for (let i = 0; i < count; i++) {
      if (exp.symOccModuleAt(i) !== declModuleIndex) continue;
      if (exp.symIsDecl(i) !== 1) continue;
      if (exp.symSpanStartLine(i) !== target.declLine) continue;
      if (exp.symSpanStartCol(i) !== declCol) continue;
      canonicalBinding = exp.symBindingId(i);
      break;
    }
    if (canonicalBinding < 0) return [];

    // Collect only THIS candidate's own occurrences (module 0) of the binding.
    const out: WasmOccurrence[] = [];
    for (let i = 0; i < count; i++) {
      if (exp.symOccModuleAt(i) !== 0) continue;
      if (exp.symBindingId(i) !== canonicalBinding) continue;
      out.push({ range: occRange(exp, i, candidateSource), isDecl: exp.symIsDecl(i) === 1 });
    }
    return out;
  };

  const hoverTypeAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<string | undefined> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      typeof exp.hoverTypeStrAt !== "function") {
      return undefined;
    }
    await ensurePrepared(exp, source, entryKey, read);
    // The seed's whole type ladder (binding, member, type name), the text `vl type` prints.
    const len = exp.hoverTypeStrAt(line + 1, seedCol(source, line, character));
    if (len <= 0) return undefined;
    return readString(len, (j) => exp.hoverTypeStrCharAt(j));
  };

  const constAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<WasmExactConstAt | undefined> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      typeof exp.constAt !== "function") {
      return undefined;
    }
    await ensurePrepared(exp, source, entryKey, read);
    const len = exp.constAt(line + 1, seedCol(source, line, character));
    if (len <= 0) return undefined;
    const [role, type, ...fields] = readString(len, (j) => exp.constCharAt(j)).split("\n");
    if (role !== "decl" && role !== "use") return undefined;
    const value = parseExactConst(fields.join("\n"));
    return value === undefined ? undefined : { ...value, role, type };
  };

  const memberTypeAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<string | undefined> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      typeof exp.memberTypeStrAt !== "function") {
      return undefined;
    }
    await ensurePrepared(exp, source, entryKey, read);
    const len = exp.memberTypeStrAt(line + 1, seedCol(source, line, character));
    if (len <= 0) return undefined;
    return readString(len, (j) => exp.memberTypeStrCharAt(j));
  };

  const signatureAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<WasmSignature | undefined> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      typeof exp.sigAt !== "function") {
      return undefined;
    }
    await ensurePrepared(exp, source, entryKey, read);
    // -1 is "nothing callable here"; 0 is a real zero-parameter signature, so
    // the sign is the only thing that separates them.
    const count = exp.sigAt(line + 1, seedCol(source, line, character));
    if (count < 0) return undefined;
    const params: { name: string; type: string; dflt: string }[] = [];
    for (let i = 0; i < count; i++) {
      params.push({
        name: readString(exp.sigParamNameLen(i), (j) => exp.sigParamNameCharAt(i, j)),
        type: readString(exp.sigParamTypeLen(i), (j) => exp.sigParamTypeCharAt(i, j)),
        // Feature-detected, like every other export this bridge grew: a seed
        // predating parameter defaults has no such export, and "" is precisely
        // the render that seed's signatures had.
        dflt: typeof exp.sigParamDefaultLen === "function"
          ? readString(
            exp.sigParamDefaultLen(i),
            (j) => exp.sigParamDefaultCharAt(i, j),
          )
          : "",
      });
    }
    return {
      params,
      ret: readString(exp.sigRetLen(), (j) => exp.sigRetCharAt(j)),
    };
  };

  const typeAliasAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<string | undefined> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      typeof exp.typeAliasAt !== "function") {
      return undefined;
    }
    await ensurePrepared(exp, source, entryKey, read);
    const len = exp.typeAliasAt(line + 1, seedCol(source, line, character));
    if (len <= 0) return undefined;
    return readString(len, (j) => exp.typeAliasCharAt(j));
  };

  const docAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<string | undefined> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      typeof exp.docAt !== "function") {
      return undefined;
    }
    await ensurePrepared(exp, source, entryKey, read);
    const len = exp.docAt(line + 1, seedCol(source, line, character));
    if (len <= 0) return undefined;
    return readString(len, (j) => exp.docCharAt(j));
  };

  const effectsAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<string | undefined> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      typeof exp.effectsAt !== "function") {
      return undefined;
    }
    await ensurePrepared(exp, source, entryKey, read);
    const len = exp.effectsAt(line + 1, seedCol(source, line, character));
    if (len <= 0) return undefined;
    return readString(len, (j) => exp.effectsCharAt(j));
  };

  const effectsDump = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<string> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      typeof exp.effectsDump !== "function") {
      return "";
    }
    await ensurePrepared(exp, source, entryKey, read);
    const len = exp.effectsDump();
    if (len <= 0) return "";
    return readString(len, (j) => exp.effectsDumpCharAt(j));
  };

  // The token exports ride the same Stage-2 seed as the symbol exports; an older
  // seed lacks them, so the method yields [] (the host falls back to TS).
  const hasTokens = (exp: Exports): boolean =>
    typeof exp.tokCount === "function" &&
    typeof exp.tokBindKindAt === "function" &&
    typeof exp.tokSpanStartLine === "function";

  const tokensAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<WasmToken[]> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) || !hasTokens(exp)) return [];
    await ensurePrepared(exp, source, entryKey, read);
    const count = exp.tokCount();
    // In a multi-module compile the occurrence table spans EVERY committed module,
    // each carrying its own module-local line/col. Keep only the entry module's
    // (table index 0) occurrences — a dependency's tokens would otherwise render at
    // their own line/col against THIS document, corrupting an importer's
    // highlighting (`./mathx`'s decls bleeding onto the `import` line). Single-file
    // mode has no module table, so `symOccModuleAt` returns 0 for all (no filter).
    const byModule = hasModuleTags(exp);
    const cols = columnMap(source);
    const out: WasmToken[] = [];
    for (let i = 0; i < count; i++) {
      if (byModule && exp.symOccModuleAt(i) !== 0) continue;
      const bindKind = exp.tokBindKindAt(i);
      // Only identifiers with a known binding kind are coloured by this slice;
      // a -1 (not a tracked binding) is skipped (the host's lexical pass owns it).
      if (bindKind < 0) continue;
      const line = lspLineOf(exp.tokSpanStartLine(i));
      const startCol = cols.toUtf16(line, exp.tokSpanStartCol(i));
      const length = cols.toUtf16(line, exp.tokSpanEndCol(i)) - startCol;
      if (length <= 0) continue; // defensive: a name never has a zero-width span
      out.push({
        line,
        char: startCol,
        length,
        bindKind,
        isDecl: exp.symIsDecl(i) === 1,
      });
    }
    return out;
  };

  // The member exports ride the same seed as the symbol exports; an older seed
  // lacks them, so the member slice yields [] (the host keeps its TS walk).
  const hasMembers = (exp: Exports): boolean =>
    typeof exp.memberCount === "function" &&
    typeof exp.memberLineAt === "function" &&
    typeof exp.memberIsMethodAt === "function";

  const memberTokensAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<WasmMemberToken[]> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) || !hasMembers(exp)) return [];
    await ensurePrepared(exp, source, entryKey, read);
    const count = exp.memberCount();
    const cols = columnMap(source);
    const out: WasmMemberToken[] = [];
    for (let i = 0; i < count; i++) {
      const bytes = exp.memberLenAt(i);
      if (bytes <= 0) continue; // defensive: a name never has a zero-width span
      const line = lspLineOf(exp.memberLineAt(i));
      const col = exp.memberColAt(i);
      const char = cols.toUtf16(line, col);
      out.push({
        line,
        char,
        length: cols.toUtf16(line, col + bytes) - char,
        isMethod: exp.memberIsMethodAt(i) === 1,
        // Younger than the rest of the member ABI, so probed per call.
        isGetter: typeof exp.memberIsGetterAt === "function" && exp.memberIsGetterAt(i) === 1,
      });
    }
    return out;
  };

  // The scope exports ride the same Stage-2 seed as the symbol exports; an older
  // seed lacks them, so the method yields [] (the host falls back to its TS
  // `identifierCompletions`).
  const hasScope = (exp: Exports): boolean =>
    typeof exp.scopeAt === "function" &&
    typeof exp.scopeNameLen === "function" &&
    typeof exp.scopeKindAt === "function";

  const scopeAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<WasmScopeBinding[]> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) || !hasScope(exp)) return [];
    await ensurePrepared(exp, source, entryKey, read);
    // Native lines are 1-based; the LSP cursor line is 0-based.
    const count = exp.scopeAt(line + 1, seedCol(source, line, character));
    const out: WasmScopeBinding[] = [];
    for (let i = 0; i < count; i++) {
      // The native side rebuilds the per-index NAME buffer on each
      // `scopeNameLen(i)`/`scopeNameCharAt(i, j)` call keyed by `i`, then the
      // TYPE buffer likewise — so read all of one name, then all of one type,
      // for a given `i` before moving on (nothing interleaves another index).
      const name = readString(exp.scopeNameLen(i), (j) => exp.scopeNameCharAt(i, j));
      if (name.length === 0) continue; // defensive: a binding always has a name
      const typeLen = exp.scopeTypeLen(i);
      const type = typeLen <= 0
        ? ""
        : readString(typeLen, (j) => exp.scopeTypeCharAt(i, j));
      // The doc pair is younger than the rest of the scope ABI, so it is probed
      // per call rather than folded into `hasScope`: a seed that speaks scope but
      // not docs must still answer with the bindings it does have.
      const docLen = typeof exp.scopeDocLen === "function" ? exp.scopeDocLen(i) : 0;
      const doc = docLen <= 0
        ? undefined
        : readString(docLen, (j) => exp.scopeDocCharAt(i, j));
      // Probed per call like the doc pair: a seed older than exact constants has no such export.
      const constLen = typeof exp.scopeConstLen === "function" ? exp.scopeConstLen(i) : 0;
      const exact = constLen <= 0
        ? undefined
        : parseExactConst(readString(constLen, (j) => exp.scopeConstCharAt(i, j)));
      out.push({ name, kind: exp.scopeKindAt(i), type, doc, ...(exact ? { exact } : {}) });
    }
    return out;
  };

  // The member-completion exports ride the same Stage-2+ seed as the symbol
  // exports; an older seed lacks them, so the method yields [] (the host falls
  // back to its TS `memberCompletions`).
  const hasMemberScan = (exp: Exports): boolean =>
    typeof exp.memberScanAt === "function" &&
    typeof exp.memberScanNameLen === "function" &&
    typeof exp.memberScanIsFn === "function";

  // The type-name exports are newer than the scope ones, so a seed can speak scope and not
  // this; the method then yields [] and the host offers no type items.
  const hasTypeScan = (exp: Exports): boolean =>
    typeof exp.typeScan === "function" &&
    typeof exp.typeScanNameLen === "function";

  // No position: every name this answers is in scope for the whole file (see `symTypeScan`).
  const typeNamesAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<WasmTypeName[]> => {
    const exp = instantiate();
    if (
      exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) || !hasTypeScan(exp)
    ) return [];
    await ensurePrepared(exp, source, entryKey, read);
    const count = exp.typeScan();
    const out: WasmTypeName[] = [];
    for (let i = 0; i < count; i++) {
      const name = readString(exp.typeScanNameLen(i), (j) => exp.typeScanNameCharAt(i, j));
      if (name.length === 0) continue; // defensive: a declaration always has a name
      const dLen = exp.typeScanDetailLen(i);
      const detail = dLen <= 0 ? "" : readString(dLen, (j) => exp.typeScanDetailCharAt(i, j));
      const docLen = exp.typeScanDocLen(i);
      const doc = docLen <= 0
        ? undefined
        : readString(docLen, (j) => exp.typeScanDocCharAt(i, j));
      out.push({ name, detail, doc });
    }
    return out;
  };

  const memberCompletionsAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<WasmMemberCompletion[]> => {
    const exp = instantiate();
    if (
      exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      !hasMemberScan(exp)
    ) return [];
    await ensurePrepared(exp, source, entryKey, read);
    // Native lines are 1-based; the LSP cursor line is 0-based.
    const count = exp.memberScanAt(line + 1, seedCol(source, line, character));
    const out: WasmMemberCompletion[] = [];
    for (let i = 0; i < count; i++) {
      // Per-index buffers (like `scopeAt`): read this index's NAME fully, then its
      // detail TYPE fully, before moving on.
      const name = readString(
        exp.memberScanNameLen(i),
        (j) => exp.memberScanNameCharAt(i, j),
      );
      if (name.length === 0) continue; // defensive: a member always has a name
      const detailLen = exp.memberScanTypeLen(i);
      const detail = detailLen <= 0
        ? ""
        : readString(detailLen, (j) => exp.memberScanTypeCharAt(i, j));
      // The doc pair is younger than the rest of the member-scan ABI, so it is probed
      // per call rather than folded into `hasMemberScan`: a seed that speaks the scan
      // but not docs must still answer with the members it does have.
      const docLen = typeof exp.memberScanDocLen === "function"
        ? exp.memberScanDocLen(i)
        : 0;
      const doc = docLen <= 0
        ? undefined
        : readString(docLen, (j) => exp.memberScanDocCharAt(i, j));
      const isGetter = typeof exp.memberScanIsGetter === "function" &&
        exp.memberScanIsGetter(i) === 1;
      out.push({ name, detail, isMethod: exp.memberScanIsFn(i) === 1, isGetter, doc });
    }
    return out;
  };

  // The UFCS-candidate exports are newer than the member-scan ones, so a seed can
  // speak member completion and not this; the method then yields [] and the host
  // offers fields alone (what it offered before this existed).
  const hasUfcsScan = (exp: Exports): boolean =>
    typeof exp.ufcsScanAt === "function" &&
    typeof exp.ufcsScanNameLen === "function" &&
    typeof exp.ufcsScanModuleAt === "function" &&
    typeof exp.ufcsScanExportedAt === "function" &&
    typeof exp.modKeyAtLen === "function";

  const ufcsCandidatesAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<WasmUfcsCandidate[]> => {
    const exp = instantiate();
    if (
      exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      !hasUfcsScan(exp)
    ) return [];
    await ensurePrepared(exp, source, entryKey, read);
    // Native lines are 1-based; the LSP cursor line is 0-based.
    const count = exp.ufcsScanAt(line + 1, seedCol(source, line, character));
    // The module table is read ONCE and indexed — a candidate names its module by
    // table index, and re-reading the key per candidate would be O(candidates ×
    // key length) wasm calls for a table of at most a dozen entries.
    const modCount = exp.modKeyCount();
    const keyOf: string[] = [];
    for (let m = 0; m < modCount; m++) {
      keyOf[m] = readString(exp.modKeyAtLen(m), (j) => exp.modKeyAtCharAt(m, j));
    }
    const out: WasmUfcsCandidate[] = [];
    for (let i = 0; i < count; i++) {
      // Module 0 is the ENTRY: its own `self`-functions are in scope already and
      // need no `export` to be callable. Everything else is reached by an import,
      // so a candidate that is not exported is not offerable — `std:str`'s private
      // `mapAsciiCase` fits `self: string` exactly like `trim` does, and offering
      // it would write an import the checker then refuses.
      const mod = exp.ufcsScanModuleAt(i);
      if (mod !== 0 && exp.ufcsScanExportedAt(i) !== 1) continue;
      const name = readString(
        exp.ufcsScanNameLen(i),
        (j) => exp.ufcsScanNameCharAt(i, j),
      );
      if (name.length === 0) continue; // defensive: a declaration always has a name
      const detailLen = exp.ufcsScanDetailLen(i);
      const detail = detailLen <= 0
        ? ""
        : readString(detailLen, (j) => exp.ufcsScanDetailCharAt(i, j));
      // The doc pair is younger than the rest of the UFCS ABI, so it is probed per
      // call rather than folded into `hasUfcsScan`: a seed that speaks the scan but
      // not docs must still answer with the candidates it does have.
      const docLen = typeof exp.ufcsScanDocLen === "function" ? exp.ufcsScanDocLen(i) : 0;
      const doc = docLen <= 0
        ? undefined
        : readString(docLen, (j) => exp.ufcsScanDocCharAt(i, j));
      out.push({ name, detail, moduleKey: keyOf[mod] ?? "", doc });
    }
    return out;
  };

  // The inlay exports ride the same Stage-2+ seed as the symbol exports; an older
  // seed lacks them, so this yields [] (the host keeps its TS `deriveInlayHints`).
  const hasInlay = (exp: Exports): boolean =>
    typeof exp.inlayScan === "function" &&
    typeof exp.inlayKindAt === "function";

  const inlayHintsAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<WasmInlayCandidate[]> => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) || !hasInlay(exp)) return [];
    await ensurePrepared(exp, source, entryKey, read);
    const count = exp.inlayScan();
    // A whole-program compile records a hint for EVERY committed module's
    // unannotated decls, each carrying its own module-local line/col. Keep only
    // the entry module's (table index 0) — a dependency's hints would otherwise
    // render at their own line/col against THIS document (`./mathx`'s
    // function-return hints bleeding onto the `import` line, into a string
    // literal, …). Mirrors `tokensAt`'s module-0 filter; an older seed without
    // `inlayModuleAt` keeps every hint (single-file mode is module 0 throughout).
    const byModule = typeof exp.inlayModuleAt === "function";
    const cols = columnMap(source);
    const out: WasmInlayCandidate[] = [];
    for (let i = 0; i < count; i++) {
      if (byModule && exp.inlayModuleAt(i) !== 0) continue;
      const typeLen = exp.inlayTypeLen(i);
      if (typeLen <= 0) continue; // no renderable type — nothing to hint
      const type = readString(typeLen, (j) => exp.inlayTypeCharAt(i, j));
      out.push({
        kind: exp.inlayKindAt(i),
        line: exp.inlayLineAt(i),
        col: cols.toUtf16(lspLineOf(exp.inlayLineAt(i)), exp.inlayColAt(i)),
        type,
      });
    }
    return out;
  };

  // The import/export tables ride the same Stage-2+ seed as the symbol exports;
  // an older seed lacks them, so the method yields {} (the host falls back to its
  // TS `importedNameSources`).
  const hasCrossFile = (exp: Exports): boolean =>
    typeof exp.impCount === "function" &&
    typeof exp.expCount === "function" &&
    typeof exp.modKeyCount === "function" &&
    typeof exp.expDeclLineAt === "function";

  const importedNameSources = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<Record<string, WasmImportedSource>> => {
    const exp = instantiate();
    if (
      exp === undefined || !speaksAbi(exp) || !hasSymbols(exp) ||
      !hasCrossFile(exp)
    ) return {};
    // Staging commits the entry (table index 0) plus its transitive deps, so
    // the import/export tables below cover every committed module. No
    // `checkSrcSym`: the tables are filled by the COMMIT (`modScan`), and the
    // check never rewrites them — so this query reads a staging a symbol query
    // left behind, and leaves one a symbol query can finish.
    await ensureStaged(exp, source, entryKey, read);

    // Module KEY by table index — the bridge between an import's resolved key and
    // the export entry's owning module.
    const modCount = exp.modKeyCount();
    const keyOf = new Array<string>(modCount);
    for (let m = 0; m < modCount; m++) {
      keyOf[m] = readString(exp.modKeyAtLen(m), (j) => exp.modKeyAtCharAt(m, j));
    }

    // Index every export by `${moduleKey} ${exportName}` so an import resolves in
    // one lookup. Native line is 1-based, col 0-based.
    const exportsByKey = new Map<string, { line: number; col: number }>();
    const expCount = exp.expCount();
    for (let i = 0; i < expCount; i++) {
      const mod = exp.expModAt(i);
      const modKey = mod >= 0 && mod < modCount ? keyOf[mod] : "";
      if (modKey === "") continue;
      const name = readString(exp.expNameLen(i), (j) => exp.expNameCharAt(i, j));
      if (name.length === 0) continue;
      const line = exp.expDeclLineAt(i);
      const cols = columnMap(moduleText(exp, source, mod));
      exportsByKey.set(`${modKey} ${name}`, {
        line,
        col: cols.toUtf16(lspLineOf(line), exp.expDeclColAt(i)),
      });
    }

    const out: Record<string, WasmImportedSource> = {};
    const impCount = exp.impCount();
    for (let i = 0; i < impCount; i++) {
      // Only the entry module's own imports (table index 0); a transitive dep's
      // imports are not the current file's.
      if (exp.impModAt(i) !== 0) continue;
      const key = readString(exp.impKeyLen(i), (j) => exp.impKeyCharAt(i, j));
      if (key === "" || key === entryKey) continue; // unresolved or self
      const name = readString(exp.impNameLen(i), (j) => exp.impNameCharAt(i, j));
      if (name.length === 0) continue; // bare `import "x"` — no name to resolve
      const decl = exportsByKey.get(`${key} ${name}`);
      if (decl === undefined) continue; // not exported by the resolved module
      const local = readString(
        exp.impLocalLen(i),
        (j) => exp.impLocalCharAt(i, j),
      );
      if (local.length === 0) continue; // defensive: an import always binds a name
      out[local] = {
        key,
        exportedName: name,
        line: decl.line,
        col: decl.col,
        length: name.length,
      };
    }
    return out;
  };

  // The `export`-keyword span exports ride the same Stage-2+ seed as the rest of
  // the import/export table; an older seed has the decl-name span (`hasCrossFile`)
  // but not the keyword span, so the surface query degrades to an empty result.
  const hasExportKw = (exp: Exports): boolean =>
    typeof exp.expKwLineAt === "function" &&
    typeof exp.expKwColAt === "function";

  // The RE-export table (`export { a } from "spec"`) rides a later seed than the
  // declaration table. An older seed reports declarations only — the surface a
  // reader gets is then narrower, never wrong.
  const hasReExports = (exp: Exports): boolean =>
    typeof exp.reExpCount === "function" &&
    typeof exp.reExpNameLen === "function" &&
    typeof exp.reExpKeyLen === "function";

  const resolveSpecifier = (spec: string, fromKey: string): string => {
    const exp = instantiate();
    if (
      exp === undefined ||
      typeof exp.resolveSpecPush !== "function" ||
      typeof exp.resolveFromPush !== "function" ||
      typeof exp.resolveRun !== "function" ||
      typeof exp.resolveKeyAt !== "function"
    ) return "";
    stageRoot(exp, fromKey);
    pushString(exp.resolveSpecPush, spec);
    pushString(exp.resolveFromPush, fromKey);
    return readString(exp.resolveRun(), (j) => exp.resolveKeyAt(j));
  };

  const moduleSurface = (
    source: string,
    entryKey: string,
  ): WasmModuleSurface => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || !hasCrossFile(exp) || !hasExportKw(exp)) {
      return { exports: [], imports: [] };
    }
    // Commit the entry (table index 0) so `modScan` fills the import/export tables
    // for it. Unlike `prepare` — whose graph commit is import-gated (a single-file
    // check needs no module table) — the entry must be committed here even when it
    // has no imports, since we read its EXPORTS. A module's own surface (its
    // exports + its imports' resolved keys) comes from its own tokens, so no
    // dependency fetch is needed; key resolution is pure string math. The
    // one-module table this leaves is not a staging any query could reuse, so
    // the memo's entry goes with it.
    dropStaging();
    exp.modReset();
    pushString(exp.modKeyPush, entryKey);
    pushString(exp.modSrcPush, source);
    exp.modCommit(1);
    // This push is what the seed's cache now holds for `entryKey`; recording it keeps
    // the staging memo describing the instance rather than only `prepare`'s own writes.
    pushedFor(exp).set(entryKey, { text: source, bytes: utf8Length(source) });

    const cols = columnMap(source);
    const at = (line: number, col: number) => cols.toUtf16(lspLineOf(line), col);
    const exports: WasmModuleExport[] = [];
    const expCount = exp.expCount();
    for (let i = 0; i < expCount; i++) {
      if (exp.expModAt(i) !== 0) continue; // entry module only
      const name = readString(exp.expNameLen(i), (j) => exp.expNameCharAt(i, j));
      if (name.length === 0) continue;
      exports.push({
        name,
        declLine: exp.expDeclLineAt(i),
        declCol: at(exp.expDeclLineAt(i), exp.expDeclColAt(i)),
        kwLine: exp.expKwLineAt(i),
        kwCol: at(exp.expKwLineAt(i), exp.expKwColAt(i)),
        origin: "",
      });
    }

    // Re-exports, appended after the declarations so a name this module both
    // declares and re-exports keeps its DECLARATION entry (the readers here all
    // take the first entry for a name).
    if (hasReExports(exp)) {
      const declared = new Set(exports.map((e) => e.name));
      const reCount = exp.reExpCount();
      for (let i = 0; i < reCount; i++) {
        if (exp.reExpModAt(i) !== 0) continue; // entry module only
        const name = readString(
          exp.reExpNameLen(i),
          (j) => exp.reExpNameCharAt(i, j),
        );
        if (name.length === 0 || declared.has(name)) continue;
        declared.add(name);
        const origin = readString(
          exp.reExpKeyLen(i),
          (j) => exp.reExpKeyCharAt(i, j),
        );
        if (origin.length === 0) continue; // unresolved specifier — no origin to name
        exports.push({
          name,
          declLine: exp.reExpDeclLineAt(i),
          declCol: at(exp.reExpDeclLineAt(i), exp.reExpDeclColAt(i)),
          kwLine: exp.reExpKwLineAt(i),
          kwCol: at(exp.reExpKwLineAt(i), exp.reExpKwColAt(i)),
          origin,
        });
      }
    }

    const imports: WasmModuleImport[] = [];
    const impCount = exp.impCount();
    for (let i = 0; i < impCount; i++) {
      if (exp.impModAt(i) !== 0) continue; // entry module only
      const key = readString(exp.impKeyLen(i), (j) => exp.impKeyCharAt(i, j));
      if (key.length === 0) continue; // unresolved specifier
      const name = readString(exp.impNameLen(i), (j) => exp.impNameCharAt(i, j));
      if (name.length === 0) continue; // bare `import "x"`
      imports.push({ key, name });
    }

    return { exports, imports };
  };

  // Read the error-tier diagnostic store (`diagCount`/`diagMsg*`/`diagLine`/
  // `diagCol`/`diagEndLine`/`diagEndCol`) — shared by `checkSrc` AND `compileSrc`,
  // which write the same store — into LSP-shaped diagnostics. Native line is 1-based
  // (0 = positionless); col 0-based, and the end column counts from `diagEndLine`.
  const readDiags = (exp: Exports, source: string): VLDiagnostic[] => {
    const count = exp.diagCount();
    const diags: VLDiagnostic[] = [];
    // An older seed predates `diagEndCol`; degrade to zero-width ranges.
    const endColOf = typeof exp.diagEndCol === "function"
      ? (i: number) => exp.diagEndCol(i)
      : (i: number) => exp.diagCol(i);
    // `diagEndCol` is a column on `diagEndLine`, not on `diagLine`. A seed predating the
    // end line reports every span on one line, which is what this fallback says.
    const endLineOf = typeof exp.diagEndLine === "function"
      ? (i: number) => exp.diagEndLine(i)
      : (i: number) => exp.diagLine(i);
    // The stable per-diagnostic category code (`unsupported-lowering`, …) rides
    // the `diagCodeLen`/`diagCodeByte` exports; an older seed lacks them, so the
    // code is simply absent (editors show the bare message).
    const hasCodes = typeof exp.diagCodeLen === "function" &&
      typeof exp.diagCodeByte === "function";
    // The code's STRUCTURED PAYLOAD rides the parallel `diagDataLen`/
    // `diagDataByte` pair. A seed predating it degrades to no data — which is
    // also what a seed WITH the pair says for every diagnostic that has none, so
    // there is one absent-payload path and not two.
    const hasData = typeof exp.diagDataLen === "function" &&
      typeof exp.diagDataByte === "function";
    // Type diagnostics in module order, each module's in the order raised: the order a
    // check that served some modules lists them in, so an armed and an unarmed check of
    // one program publish the same list. A seed without `diagOrderKey` keeps its own.
    // A row with no key (-1, not a type diagnostic) keeps its place.
    const rows = [...Array(count).keys()];
    if (typeof exp.diagOrderKey === "function") {
      const key = rows.map((i) => exp.diagOrderKey(i));
      for (let lo = 0; lo < count;) {
        let hi = lo;
        while (hi < count && key[hi] >= 0) hi++;
        const run = rows.slice(lo, hi).sort((a, b) => key[a] - key[b] || a - b);
        rows.splice(lo, run.length, ...run);
        lo = hi + 1;
      }
    }
    for (const i of rows) {
      const message = readString(exp.diagMsgLen(i), (j) => exp.diagMsgAt(i, j));
      const line = exp.diagLine(i); // 1-based; 0 = positionless
      const col = exp.diagCol(i); // 0-based
      const endLine = Math.max(endLineOf(i), line);
      const lspLine = line > 0 ? line - 1 : 0;
      const lspEndLine = line > 0 ? endLine - 1 : 0;
      // The `col` floor holds only within one line: a span ending on a LATER line ends at
      // a column of that line, which may sit anywhere, `0` included.
      const rawEnd = endColOf(i);
      const byteEnd = line > 0
        ? (endLine > line ? rawEnd : Math.max(rawEnd, col))
        : 0;
      // A dependency's diagnostic carries ITS module's columns.
      const cols = columnMap(
        moduleText(exp, source, typeof exp.diagModule === "function" ? exp.diagModule(i) : 0),
      );
      const startChar = line > 0 ? cols.toUtf16(lspLine, col) : 0;
      const endChar = line > 0 ? cols.toUtf16(lspEndLine, byteEnd) : 0;
      const code = hasCodes
        ? readString(exp.diagCodeLen(i), (j) => exp.diagCodeByte(i, j))
        : "";
      const dataLen = hasData ? exp.diagDataLen(i) : 0;
      const data = dataLen > 0
        ? decodeDiagData(readBytes(dataLen, (j) => exp.diagDataByte(i, j)))
        : undefined;
      diags.push({
        message,
        severity: "error",
        source: "vl",
        ...(code.length > 0 ? { code } : {}),
        ...(data !== undefined ? { data } : {}),
        range: {
          start: { line: lspLine, character: startChar },
          end: { line: lspEndLine, character: endChar },
        },
      });
    }
    return diags.concat(readFindings(exp, source));
  };

  // Read the checker's finding table (`rcoalCount`/`rcoal*`/`findingSev*`): the entry module's
  // warnings, infos and hints whose condition reads a checked fact, each with the severity its
  // code gives in the seed. An older seed lacks the table and yields none.
  const readFindings = (exp: Exports, source: string): VLDiagnostic[] => {
    if (
      typeof exp.rcoalCount !== "function" ||
      typeof exp.findingSevLen !== "function" ||
      typeof exp.rcoalCodeLen !== "function" ||
      typeof exp.rcoalModuleAt !== "function"
    ) {
      return [];
    }
    const cols = columnMap(source);
    const out: VLDiagnostic[] = [];
    const n = exp.rcoalCount();
    for (let i = 0; i < n; i++) {
      if (exp.rcoalModuleAt(i) !== 0) continue; // entry module only
      const sev = readString(exp.findingSevLen(i), (j) => exp.findingSevByte(i, j));
      if (sev.length === 0) continue;
      const line = exp.rcoalLineAt(i); // 1-based
      const lspLine = line > 0 ? line - 1 : 0;
      const startChar = line > 0 ? cols.toUtf16(lspLine, exp.rcoalColAt(i)) : 0;
      const endChar = line > 0 ? cols.toUtf16(lspLine, exp.rcoalEndAt(i)) : 0;
      out.push({
        message: readString(exp.rcoalMsgLen(i), (j) => exp.rcoalMsgByte(i, j)),
        severity: asSeverity(sev),
        source: "vl",
        code: readString(exp.rcoalCodeLen(i), (j) => exp.rcoalCodeByte(i, j)),
        range: {
          start: { line: lspLine, character: startChar },
          end: { line: lspLine, character: endChar },
        },
      });
    }
    return out;
  };

  const check = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<VLDiagnostic[]> => {
    const exp = instantiate();
    if (exp === undefined) {
      throw new Error("wasm checker became unavailable (seed removed?)");
    }
    // The one surface that REPORTS the mismatch instead of degrading: an empty
    // diagnostic list is indistinguishable from "your file is clean", which is the
    // worst possible answer here. Everything else falls back to the TS path silently
    // (correctly — it produces a right answer by another route); diagnostics cannot,
    // because every message read from a mismatched seed would be mis-decoded.
    if (!speaksAbi(exp)) return abiMismatchDiag(exp);
    // ONE check for the whole keystroke: `checkSrcSym` fills the SAME diagnostic
    // store and leaves the occurrence tables the hover / tokens / inlay that
    // follow would otherwise pay a second graph check to rebuild.
    if (hasSymbols(exp) && typeof exp.checkSymDiagsComplete === "function") {
      await ensurePrepared(exp, source, entryKey, read);
      return readDiags(exp, source);
    }
    // A seed whose `checkSrcSym` skips the deep-`is` second pass reports FEWER
    // diagnostics than `checkSrc`, and this is the one surface that may not
    // degrade silently — so it runs the plain check, as every seed used to.
    const s = await ensureStaged(exp, source, entryKey, read);
    graphChecks++;
    exp.checkSrc();
    s.checked = false; // ran with the symbol table off — the sym tables are gone
    return readDiags(exp, source);
  };

  const recheck = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<{ diagnostics: VLDiagnostic[]; served: number; reason: number; graph: string[] }> => {
    const exp = instantiate();
    if (exp === undefined) {
      throw new Error("wasm checker became unavailable (seed removed?)");
    }
    if (!speaksAbi(exp)) return { diagnostics: abiMismatchDiag(exp), served: 0, reason: -1, graph: [] };
    const s = await ensureStaged(exp, source, entryKey, read);
    graphChecks++;
    exp.checkSrc();
    s.checked = false;
    const served = typeof exp.checkSkipStat === "function" ? exp.checkSkipStat(1) : 0;
    const reason = typeof exp.checkSkipStat === "function" ? exp.checkSkipStat(0) : -1;
    return { diagnostics: readDiags(exp, source), served, reason, graph: graphOf(exp) };
  };

  // The module keys the instance holds, entry first; none for a single-source check.
  const graphOf = (exp: Exports): string[] => {
    const graph: string[] = [];
    const n = typeof exp.modKeyCount === "function" ? exp.modKeyCount() : 0;
    for (let m = 0; m < n; m++) {
      graph.push(readString(exp.modKeyAtLen(m), (j) => exp.modKeyAtCharAt(m, j)));
    }
    return graph;
  };

  const lastGraph = (): string[] => {
    const exp = instantiate();
    return exp === undefined || staged?.exp !== exp ? [] : graphOf(exp);
  };

  // Whole-program codegen (the playground's Run path): compile `source` (as the
  // entry at `entryKey`, with `read` resolving sibling/`std:` imports) to a wasm
  // module via the self-hosted emitter (`compileSrc` + the `rbyte*` reads — the
  // SAME path `vl build` runs), alongside the error-tier diagnostics. `bytes` is
  // undefined when compilation didn't reach a module (`compileSrc` returns a
  // non-zero status: lex/parse, type, or emit error) or the seed predates
  // `compileSrc`. The emitted module uses the standard VL host-import ABI
  // (`imports.__print_*__`/`__log*__`/`memory`), so the caller instantiates it
  // with that import object to run it.
  // Turn the emitter's name + `vl-src` sections on/off for the next compile. The
  // driver leaves them off, so this is the ONLY way the browser Run path gets the
  // section a trap-frame resolver needs. Gated: a seed without `setEmitNames` just
  // ignores the request and the frames stay unresolved.
  const setEmitNames = (on: boolean): void => {
    const exp = instantiate();
    if (exp === undefined || typeof exp.setEmitNames !== "function") return;
    exp.setEmitNames(on ? 1 : 0);
  };

  const setTestEmitRefusal = (on: boolean): void => {
    const exp = instantiate();
    if (exp === undefined || typeof exp.setTestEmitRefusal !== "function") {
      if (on) throw new Error("setTestEmitRefusal: the seed exports no `setTestEmitRefusal`");
      return;
    }
    exp.setTestEmitRefusal(on ? 1 : 0);
  };

  const setOptimized = (on: boolean): void => {
    const exp = instantiate();
    if (exp === undefined || typeof exp.setOptimized !== "function") return;
    exp.setOptimized(on ? 1 : 0);
  };

  const compile = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<{ bytes: Uint8Array | undefined; diagnostics: VLDiagnostic[] }> => {
    const exp = instantiate();
    if (exp === undefined || typeof exp.compileSrc !== "function") {
      return { bytes: undefined, diagnostics: [] };
    }
    // This path RETURNS diagnostics alongside its bytes, so it can say why rather
    // than hand back a silent empty module (the playground's Run button).
    if (!speaksAbi(exp)) {
      return { bytes: undefined, diagnostics: abiMismatchDiag(exp) };
    }
    const staging = await ensureStaged(exp, source, entryKey, read);
    graphChecks++;
    const status = exp.compileSrc(); // 0 ok; 1 lex/parse; 2 type; 3 emit
    staging.checked = false; // the emit path leaves no symbol tables behind
    const diagnostics = readDiags(exp, source);
    // A claim that recorded a refusal declined, so the compile refused: the note names the claim.
    const soft = softRefusals(exp);
    const top = { line: 0, character: 0 };
    const notice = (message: string, severity: VLDiagnostic["severity"]): VLDiagnostic =>
      ({ message, severity, range: { start: top, end: top }, source: "vl" });
    if (status !== 0) {
      const notes = soft.map(([name, msg]) => notice(softNote(name, msg), "info"));
      return { bytes: undefined, diagnostics: [...diagnostics, ...notes] };
    }
    const bytes = moduleBytes(exp);
    // A recorded refusal beside a module, or a module the engine refuses, is the compiler's bug.
    if (soft.length > 0) {
      const [name, msg] = soft[0];
      const bug = `inside \`${name}\`: ${msg}: an IR claim refused, yet the compile wrote a module (a bug in vl)`;
      return { bytes: undefined, diagnostics: [...diagnostics, notice(bug, "error")] };
    }
    if (!invalidClaimedModule(exp, bytes)) return { bytes, diagnostics };
    const where = invalidHeadline(exp, engineRefusal(bytes), entryKey);
    const at = where.line !== undefined && where.file === entryKey
      ? { line: where.line - 1, character: where.col ?? 0 }
      : { line: 0, character: 0 };
    const said = (message: string, severity: VLDiagnostic["severity"]): VLDiagnostic =>
      ({ message, severity, range: { start: at, end: at }, source: "vl" });
    const bug = `invalid module: ${where.headline} (a bug in vl, not in your program)`;
    return { bytes: undefined, diagnostics: [...diagnostics, said(bug, "error")] };
  };

  const moduleBytes = (exp: Exports): Uint8Array => {
    const n = exp.rbyteLen();
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = exp.rbyteAt(i);
    return bytes;
  };

  // Formatting rides the same seed as the other Stage-1+ exports; an older seed
  // (or a future one built without the formatter) lacks `formatSrc`/`fmtByteAt`,
  // so the method yields undefined and the host makes no edits.
  const formatSrc = (source: string): string | undefined => {
    const exp = instantiate();
    if (
      exp === undefined ||
      typeof exp.formatSrc !== "function" ||
      typeof exp.fmtByteAt !== "function"
    ) {
      return undefined;
    }
    // No `prepare`: the formatter is purely syntactic (lex → parse → print) and
    // never resolves imports, so the source is staged directly.
    restagedSource(exp, source);
    exp.srcReset();
    pushString(exp.srcPush, source);
    const len = exp.formatSrc();
    if (len < 0) return undefined; // parse error — the driver signals -1
    return readString(len, (j) => exp.fmtByteAt(j));
  };

  // Coerce the native severity lexeme to a VLSeverity; an unknown value (a future
  // tier) degrades to "warning" so it still surfaces.
  const asSeverity = (s: string): VLDiagnostic["severity"] =>
    s === "error" || s === "warning" || s === "info" || s === "hint"
      ? s
      : "warning";

  // A seed that predates `lintEnd` reports a start line/col and no end, so the host
  // guesses: widen to the identifier (or one char) starting at `col` on `line`, so the
  // squiggle is visible and a quick-fix range overlaps the cursor. A current seed
  // carries each rule's own span and this is not consulted — the guess and the CLI's
  // `col + 1` were two different answers, neither of them the rule's.
  const wordEndCol = (source: string, line: number, col: number): number => {
    const lines = source.split("\n");
    const text = lines[line] ?? "";
    let end = col;
    while (end < text.length && /[A-Za-z0-9_]/.test(text[end])) end++;
    return end > col ? end : col + 1;
  };

  // Lint codes whose span is DEAD (unused / unreachable / always-the-same) and so
  // carries the `unnecessary` tag — editors grey/fade it. Mirrors the set the TS
  // lint (`compiler/lint.ts`) tagged; the driver's lint store has no tag field, so
  // the host reconstructs it from the code. (`prefer-const`/`empty-intersection`
  // are advisories, not dead code — not tagged.)
  const UNNECESSARY_CODES = new Set([
    "unused-import",
    // A repeated specifier binds nothing new — dead in the same sense.
    "duplicate-import",
    "unused-variable",
    "unused-function",
    "constant-condition",
    "unreachable-code",
    "unused-pure-expression",
  ]);

  // Lint diagnostics ride the same seed as the Stage-1+ exports; an older seed
  // (or one built before the lint code/pos exports) lacks them, so this yields []
  // and the diagnostics path keeps its TS lint. Like `formatSrc`: single-file,
  // parse-only, no `prepare`.
  const lint = (source: string, path?: string): VLDiagnostic[] => {
    const exp = instantiate();
    if (
      exp === undefined ||
      typeof exp.lintSrc !== "function" ||
      typeof exp.lintCodeLen !== "function"
    ) {
      return [];
    }
    restagedSource(exp, source);
    exp.srcReset();
    pushString(exp.srcPush, source);
    // Stage the path BEFORE `lintSrc` runs — `scaPath` (compiler/lint.vl) is read
    // during the pass, not after — into its own accumulator (`lintPathPush` never
    // touches `vcAcc`, so this cannot corrupt the source just staged). ALWAYS
    // reset+commit, `path` given or not: this instance is REUSED across documents
    // (one per keystroke, `wasmCheckerNode.ts`), and `scaPath` is a module global
    // that otherwise carries the LAST staged path forward — an early return inside
    // the seed (a parse error) never reaches the point that would clear it, so a
    // conditional stage here left an unparseable "compiler/x.vl"'s path applied to
    // the next, unrelated document's lint (review round 2). Committing with nothing
    // pushed sets it to "", same as a caller that never staged one.
    if (
      typeof exp.lintPathReset === "function" &&
      typeof exp.lintPathPush === "function" &&
      typeof exp.lintPathCommit === "function"
    ) {
      exp.lintPathReset();
      if (path !== undefined) pushString(exp.lintPathPush, path);
      exp.lintPathCommit();
    }
    const n = exp.lintSrc();
    if (n <= 0) return []; // -1 = parse error, 0 = no lint diagnostics
    const cols = columnMap(source);
    const out: VLDiagnostic[] = [];
    for (let i = 0; i < n; i++) {
      const message = readString(exp.lintMsgLen(i), (j) => exp.lintMsgByte(i, j));
      const code = readString(exp.lintCodeLen(i), (j) => exp.lintCodeByte(i, j));
      const sev = readString(exp.lintSevLen(i), (j) => exp.lintSevByte(i, j));
      const line = exp.lintLine(i); // 1-based; 0 = positionless
      const col = exp.lintCol(i); // 0-based
      const lspLine = line > 0 ? line - 1 : 0;
      const startChar = line > 0 ? cols.toUtf16(lspLine, col) : 0;
      // The rule's own span, exclusive, when the seed carries one (`lintEnd`); an
      // older seed falls back to the identifier guess above.
      const ruleEnd = typeof exp.lintEnd === "function"
        ? exp.lintEnd(i)
        : undefined;
      const endChar = line <= 0
        ? 0
        : ruleEnd !== undefined && ruleEnd > col
        ? cols.toUtf16(lspLine, ruleEnd)
        : wordEndCol(source, lspLine, startChar);
      out.push({
        message,
        severity: asSeverity(sev),
        source: "vl",
        code: code.length > 0 ? code : undefined,
        // The driver's lint store carries no tags; reconstruct the `unnecessary`
        // tag from the code so editors GREY/FADE dead spans (unused bindings,
        // unreachable/constant-condition code) — the same set the TS lint tagged.
        tags: code.length > 0 && UNNECESSARY_CODES.has(code)
          ? ["unnecessary"]
          : undefined,
        range: {
          start: { line: lspLine, character: startChar },
          end: { line: lspLine, character: endChar },
        },
      });
    }
    return out;
  };

  // The seed's single-source lint reads the import tables of a staged graph whose entry
  // is this same text, and of nothing else; staging first is what hands it those.
  const lintInGraph = async (
    source: string,
    path: string | undefined,
    entryKey: string,
    read: ModuleReader,
  ): Promise<VLDiagnostic[]> => {
    const exp = instantiate();
    if (exp !== undefined && speaksAbi(exp)) {
      await ensureStaged(exp, source, entryKey, read);
    }
    return lint(source, path);
  };

  // The lexical-token exports ride the same seed as the Stage-1+ exports; an older
  // seed lacks them, so this yields [] and the host keeps its TS lexical pass.
  // Like `formatSrc`/`lint`: single-file, parse-free, no `prepare`.
  const lexicalTokensAt = (source: string): WasmLexicalToken[] => {
    const exp = instantiate();
    if (
      exp === undefined ||
      typeof exp.lexScan !== "function" ||
      typeof exp.lexClassAt !== "function"
    ) {
      return [];
    }
    // `restagedFor`, not `restagedSource`: `lexScan` writes only its own four span
    // tables and calls `tokenize`, whose state is the lexer's own scanner globals —
    // it never touches `P.toks`, the node arena or the occurrence tables. So over
    // the text already staged the CHECK survives, and the query after it is free.
    restagedFor(exp, source);
    exp.srcReset();
    pushString(exp.srcPush, source);
    const n = exp.lexScan();
    const cols = columnMap(source);
    const out: WasmLexicalToken[] = [];
    for (let i = 0; i < n; i++) {
      const bytes = exp.lexLenAt(i);
      if (bytes <= 0) continue; // defensive: a coloured token never has zero width
      const line = lspLineOf(exp.lexLineAt(i));
      const col = exp.lexColAt(i);
      const char = cols.toUtf16(line, col);
      out.push({
        line,
        char,
        length: cols.toUtf16(line, col + bytes) - char,
        tokenClass: exp.lexClassAt(i),
      });
    }
    return out;
  };

  // The extent exports ride the same seed as the Stage-1+ exports; an older seed
  // lacks them, so this yields [] and the host keeps the flat outline and the
  // lexical-only folding. Like `lexicalTokensAt`: single-file, no `prepare`.
  const declExtentsAt = (source: string): WasmExtent[] => {
    const exp = instantiate();
    if (
      exp === undefined ||
      typeof exp.extentScan !== "function" ||
      typeof exp.extentKindAt !== "function"
    ) {
      return [];
    }
    restagedSource(exp, source);
    exp.srcReset();
    pushString(exp.srcPush, source);
    const n = exp.extentScan();
    const cols = columnMap(source);
    const pos = (line: number, col: number) => {
      const l = lspLineOf(line);
      return { line: l, character: cols.toUtf16(l, col) };
    };
    const out: WasmExtent[] = [];
    // Native row index → its index in `out`, or the nearest ANCESTOR that survived.
    // A seed one kind ahead of this extension emits rows this build cannot name;
    // dropping one must re-parent its children rather than leave them pointing at a
    // shifted index. Every parent precedes its children, so this is filled in time.
    const mapped: number[] = [];
    for (let i = 0; i < n; i++) {
      const nativeParent = exp.extentParentAt(i);
      const parent = nativeParent >= 0 && nativeParent < mapped.length
        ? mapped[nativeParent]
        : -1;
      const kind = EXTENT_KINDS[exp.extentKindAt(i)];
      if (kind === undefined) {
        mapped.push(parent);
        continue;
      }
      mapped.push(out.length);
      const nameLen = exp.extentNameLen(i);
      out.push({
        kind,
        name: nameLen <= 0
          ? ""
          : readString(nameLen, (j) => exp.extentNameCharAt(i, j)),
        parent,
        header: pos(exp.extentHdrLineAt(i), exp.extentHdrColAt(i)),
        range: {
          start: pos(exp.extentStartLineAt(i), exp.extentStartColAt(i)),
          end: pos(exp.extentEndLineAt(i), exp.extentEndColAt(i)),
        },
      });
    }
    return out;
  };

  // A reader answer may have moved (an open buffer changed, the workspace pass
  // ran, a document closed): this is the key component that carries that — see
  // `WasmChecker.bumpReaderGeneration`.
  const bumpReaderGeneration = (): void => {
    readerGeneration++;
  };

  // The graph-check counter, for the tests that grade the memo (see
  // `WasmChecker.graphCheckCount`).
  const graphCheckCount = (): number => graphChecks;

  // The staging counters, for the test that grades the per-module cache (see
  // `WasmChecker.stagingCounts`).
  const stagingCounts = (): { pushed: number; cached: number } => ({
    pushed: pushedCommits,
    cached: cachedCommits,
  });

  // The builtin-completion export rides the same seed as the Stage-2+ exports; an
  // older seed lacks it, so this yields [] and the host keeps its TS builtins.
  // Static (no source / `prepare`) — the builtin surface is fixed.
  const builtinCompletions = (): WasmBuiltin[] => {
    const exp = instantiate();
    if (exp === undefined || !speaksAbi(exp) || typeof exp.builtinScan !== "function") return [];
    const n = exp.builtinScan();
    const out: WasmBuiltin[] = [];
    for (let i = 0; i < n; i++) {
      const name = readString(
        exp.builtinNameLen(i),
        (j) => exp.builtinNameCharAt(i, j),
      );
      if (name.length === 0) continue;
      const detailLen = exp.builtinTypeLen(i);
      const detail = detailLen <= 0
        ? ""
        : readString(detailLen, (j) => exp.builtinTypeCharAt(i, j));
      out.push({ name, kind: exp.builtinKindAt(i), detail });
    }
    return out;
  };

  return {
    check,
    compile,
    setEmitNames,
    setTestEmitRefusal,
    setOptimized,
    definitionAt,
    definitionSiteAt,
    referencesAt,
    referencesInEntry,
    hoverTypeAt,
    constAt,
    memberTypeAt,
    signatureAt,
    typeAliasAt,
    docAt,
    effectsAt,
    effectsDump,
    tokensAt,
    memberTokensAt,
    lexicalTokensAt,
    declExtentsAt,
    builtinCompletions,
    inlayHintsAt,
    scopeAt,
    typeNamesAt,
    memberCompletionsAt,
    ufcsCandidatesAt,
    importedNameSources,
    moduleSurface,
    resolveSpecifier,
    formatSrc,
    lint,
    lintInGraph,
    bumpReaderGeneration,
    graphCheckCount,
    stagingCounts,
    recheck,
    lastGraph,
  };
};

/**
 * Divergence report between the TS checker's ERROR diagnostics and the wasm
 * checker's, for `"both"` mode logging. Lint warnings/hints are excluded — the
 * wasm side has no lint tier yet (Stage 3). Message TEXTS are expected to
 * differ in places (REJECT parity pins verdicts, not wording), so the
 * comparison is structural: error count and start positions.
 */
export const diffDiagnostics = (
  ts: VLDiagnostic[],
  wasm: VLDiagnostic[],
): string | undefined => {
  const tsErrors = ts.filter((d) => d.severity === "error");
  const fmt = (d: VLDiagnostic) =>
    `${d.range.start.line + 1}:${d.range.start.character}: ${d.message}`;
  const posKey = (d: VLDiagnostic) =>
    `${d.range.start.line}:${d.range.start.character}`;
  const tsPos = new Set(tsErrors.map(posKey));
  const wasmPos = new Set(wasm.map(posKey));
  const samePositions = tsErrors.length === wasm.length &&
    tsErrors.every((d) => wasmPos.has(posKey(d))) &&
    wasm.every((d) => tsPos.has(posKey(d)));
  if (samePositions) return undefined;
  return [
    `ts errors (${tsErrors.length}):`,
    ...tsErrors.map((d) => `  ${fmt(d)}`),
    `wasm errors (${wasm.length}):`,
    ...wasm.map((d) => `  ${fmt(d)}`),
  ].join("\n");
};

const rangeKey = (r: WasmRange): string =>
  `${r.start.line}:${r.start.character}-${r.end.line}:${r.end.character}`;

/**
 * Divergence between the TS and wasm go-to-definition spans for `"both"` mode
 * logging. Compares only the start position (the span the editor jumps to), so a
 * difference in span WIDTH — the wasm side anchors to the name token, the TS side
 * may range the whole declaration — is not flagged. Undefined = agree (including
 * both-undefined).
 */
export const diffDefinition = (
  ts: WasmRange | undefined,
  wasm: WasmRange | undefined,
): string | undefined => {
  const k = (r: WasmRange | undefined) =>
    r ? `${r.start.line}:${r.start.character}` : "none";
  if (k(ts) === k(wasm)) return undefined;
  return `def: ts ${k(ts)} vs wasm ${k(wasm)}`;
};

/**
 * Divergence between the TS and wasm find-references span SETS (order-
 * independent), for `"both"` mode logging. Undefined = the two sets match.
 */
export const diffReferences = (
  ts: WasmRange[],
  wasm: WasmRange[],
): string | undefined => {
  const tsSet = new Set(ts.map(rangeKey));
  const wasmSet = new Set(wasm.map(rangeKey));
  const same = tsSet.size === wasmSet.size &&
    [...tsSet].every((k) => wasmSet.has(k));
  if (same) return undefined;
  return `refs: ts {${[...tsSet].sort().join(", ")}} vs wasm {${
    [...wasmSet].sort().join(", ")
  }}`;
};

/**
 * Divergence between the TS and wasm hover type STRINGS, for `"both"` mode
 * logging. Exact-string comparison (the native renderer's output is allowed to
 * differ from `stringifyType` — this is the instrument that surfaces where).
 * Undefined = identical (including both-empty).
 */
export const diffHoverType = (
  ts: string | undefined,
  wasm: string | undefined,
): string | undefined => {
  const a = ts ?? "";
  const b = wasm ?? "";
  if (a === b) return undefined;
  return `hover: ts ${JSON.stringify(a)} vs wasm ${JSON.stringify(b)}`;
};

/** One TS-side classified identifier token, for `diffSemanticTokens`. */
export type TsIdentToken = {
  line: number;
  char: number;
  length: number;
  bindKind: number; // 0=variable 1=parameter 2=function (the legend's first 3)
  isDecl: boolean;
};

const tokenKey = (t: WasmToken | TsIdentToken): string =>
  `${t.line}:${t.char}+${t.length}/${t.bindKind}${t.isDecl ? "d" : ""}`;

/**
 * Divergence between the TS and wasm SEMANTIC-TOKEN identifier sets (order-
 * independent), for `"both"` mode logging. This slice classifies identifiers
 * ONLY (variable/parameter/function); the caller filters the TS tokens to that
 * same subset before comparing, so keywords/operators/literals/comments/members
 * — which stay TS-only — never count as divergence. Undefined = the sets match.
 */
export const diffSemanticTokens = (
  ts: TsIdentToken[],
  wasm: WasmToken[],
): string | undefined => {
  const tsSet = new Set(ts.map(tokenKey));
  const wasmSet = new Set(wasm.map(tokenKey));
  const same = tsSet.size === wasmSet.size &&
    [...tsSet].every((k) => wasmSet.has(k));
  if (same) return undefined;
  return `semtok: ts {${[...tsSet].sort().join(", ")}} vs wasm {${
    [...wasmSet].sort().join(", ")
  }}`;
};
