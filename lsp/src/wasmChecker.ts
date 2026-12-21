// The wasm-backed checker: drives the compiler seed (`build/vl-compiler.wasm`, the one `vl
// check` runs) through its driver exports for diagnostics, the module-fetch protocol (wired to
// a workspace reader so imports resolve against open buffers), and the symbol, token, scope,
// member, inlay, format and lint queries.
//
// {@link createWasmChecker} takes a seed instantiator and a reader wrapper, so the Node LSP
// (`wasmCheckerNode.ts`) and the playground share it. Every method answers "no result" when
// the seed is missing or fails the seed gate (`speaksAbi`). One instance serves every
// keystroke; the staged program is memoised (`ensureStaged`/`ensurePrepared`) so one editor
// request's queries share a graph check.

import type { VLDiagnostic } from "../../compiler/diagnostics.ts";
import { decodeDiagData } from "../../compiler/diagnostics.ts";
import type { ModuleReader } from "../../compiler/coreTypes.ts";
import { engineRefusal, invalidClaimedModule, invalidHeadline, softNote, softRefusals } from "./claimFallback.ts";
import { columnMap } from "./utf16Columns.ts";

/**
 * The seed's driver exports: every argument and result is an `i32`, and strings cross one
 * element at a time through `*Len`/`*CharAt` pairs.
 */
export type Exports = Record<string, (...args: number[]) => number>;

/**
 * Every seed export this checker calls. A seed missing any of them is refused whole, so no
 * query half-answers.
 */
export const REQUIRED_EXPORTS: readonly string[] = (
  "builtinKindAt builtinNameCharAt builtinNameLen builtinScan builtinTypeCharAt builtinTypeLen " +
  "checkEntryPathCommit checkEntryPathPush checkSkipArm checkSkipStat checkSrc checkSrcSym " +
  "compileSrc constAt constCharAt defAt diagCodeByte diagCodeLen diagCol diagCount diagDataByte " +
  "diagDataLen diagEndCol diagEndLine diagLine diagModule diagMsgAt diagMsgLen diagOrderKey " +
  "docAt docCharAt effectsAt effectsCharAt effectsDump effectsDumpCharAt emitFnSpanAt " +
  "emitFnSpanCol emitFnSpanKindOf emitFnSpanLine emitFnSpanModule emitFnSpanNameAt " +
  "emitFnSpanNameLen expCount expDeclColAt expDeclLineAt expKwColAt expKwLineAt expModAt " +
  "expNameCharAt expNameLen extentEndColAt extentEndLineAt extentHdrColAt extentHdrLineAt " +
  "extentKindAt extentNameCharAt extentNameLen extentParentAt extentScan extentStartColAt " +
  "extentStartLineAt findingSevByte findingSevLen fmtByteAt formatSrc hoverTypeStrAt " +
  "hoverTypeStrCharAt impCount impKeyCharAt impKeyLen impLocalCharAt impLocalLen impModAt " +
  "impNameCharAt impNameLen inlayColAt inlayKindAt inlayLineAt inlayModuleAt inlayScan " +
  "inlayTypeCharAt inlayTypeLen irShadowRowAt irShadowRowCount irShadowRowLen lexClassAt " +
  "lexColAt lexLenAt lexLineAt lexScan lintCodeByte lintCodeLen lintCol lintEnd lintLine " +
  "lintMsgByte lintMsgLen lintPathCommit lintPathPush lintPathReset lintSevByte lintSevLen " +
  "lintSrc memberColAt memberCount memberIsGetterAt memberIsMethodAt memberLenAt memberLineAt " +
  "memberScanAt memberScanDocCharAt memberScanDocLen memberScanIsFn memberScanIsGetter " +
  "memberScanNameCharAt memberScanNameLen memberScanTypeCharAt memberScanTypeLen " +
  "memberTypeStrAt memberTypeStrCharAt modCommit modCommitCached modKeyAtCharAt modKeyAtLen " +
  "modKeyCount modKeyPush modPendingAt modPendingCount modPendingLen modReset modRootCommit " +
  "modRootDirPush modRootKeyPush modSrcPush rbyteAt rbyteLen rcoalCodeByte rcoalCodeLen " +
  "rcoalColAt rcoalCount rcoalEndAt rcoalLineAt rcoalModuleAt rcoalMsgByte rcoalMsgLen " +
  "reExpCount reExpDeclColAt reExpDeclLineAt reExpKeyCharAt reExpKeyLen reExpKwColAt " +
  "reExpKwLineAt reExpModAt reExpNameCharAt reExpNameLen refAt refsCountAt resolveFromPush " +
  "resolveKeyAt resolveRun resolveSpecPush scopeAt scopeConstCharAt scopeConstLen " +
  "scopeDocCharAt scopeDocLen scopeKindAt scopeNameCharAt scopeNameLen scopeTypeCharAt " +
  "scopeTypeLen setEmitNames setLazyCheck setOptimized setTestEmitRefusal setTestUnsupported " +
  "sigAt sigParamDefaultCharAt sigParamDefaultLen sigParamNameCharAt sigParamNameLen " +
  "sigParamTypeCharAt sigParamTypeLen sigRetCharAt sigRetLen srcNeedsModules srcPush srcReset " +
  "symBindingId symCount symIsDecl symOccModuleAt symSpanEndCol symSpanEndLine symSpanStartCol " +
  "symSpanStartLine tokBindKindAt tokCount tokSpanEndCol tokSpanStartCol tokSpanStartLine " +
  "typeAliasAt typeAliasCharAt typeScan typeScanDetailCharAt typeScanDetailLen " +
  "typeScanDocCharAt typeScanDocLen typeScanNameCharAt typeScanNameLen ufcsScanAt " +
  "ufcsScanDetailCharAt ufcsScanDetailLen ufcsScanDocCharAt ufcsScanDocLen ufcsScanExportedAt " +
  "ufcsScanModuleAt ufcsScanNameCharAt ufcsScanNameLen vlRootCommit vlRootPush"
).split(" ");

/** An LSP source span (0-based line, 0-based UTF-16 character — the LSP convention). */
export type WasmRange = {
  start: { line: number; character: number };
  end: { line: number; character: number };
};

/**
 * The declaration of the binding under a cursor as resolved at that site: `key` is the
 * declaring module, `range` the name's span there, `line` its 1-based line. A method call
 * answers the candidate its receiver picked.
 */
export type WasmDefinitionSite = {
  key: string;
  range: WasmRange;
  line: number;
  name: string;
};

/**
 * One occurrence from {@link WasmChecker.referencesInEntry}: its 0-based span and whether it
 * is the declaration, so the caller can honour `includeDeclaration`.
 */
export type WasmOccurrence = {
  range: WasmRange;
  isDecl: boolean;
};

/**
 * One callee signature from the `sig*` exports (D9.10): parameters as data and the rendered
 * return type. `name` is "" for a function-typed value, whose type carries no parameter names.
 */
export type WasmSignature = {
  /** `dflt` is the default value's source text, `""` for none, so `b: i32 = 10` reads as optional. */
  params: { name: string; type: string; dflt: string }[];
  ret: string;
};

/** One identifier from `tokensAt`: `bindKind` 0=variable 1=parameter 2=function, 0-based position. */
export type WasmToken = {
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  bindKind: number; // 0=variable 1=parameter 2=function
  isDecl: boolean;
};

/** One member-access name from `memberTokensAt`; `isMethod` marks a function-typed member. 0-based. */
export type WasmMemberToken = {
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  isMethod: boolean;
  /** A getter read (`get x(self: T)`): a computed, read-only property. */
  isGetter?: boolean;
};

/**
 * One lexical token from `lexScan`: `tokenClass` is 0=keyword 1=operator 2=number 3=boolean
 * 4=comment 5=string. Identifiers, `"` strings (left to the TextMate grammar) and structural
 * punctuation are not emitted. Class 5 is template text only: a template's holes are lexed
 * as expressions, so one grammar rule from `` ` `` to `` ` `` would paint them as string.
 */
export type WasmLexicalToken = {
  line: number; // 0-based
  char: number; // 0-based
  length: number;
  tokenClass: number; // 0=keyword 1=operator 2=number 3=boolean 4=comment 5=string
};

/** What a {@link WasmExtent} describes. The order is the wire encoding (`extents.vl`): append only. */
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
 * One declaration or block extent from `extents.vl`, feeding nested document symbols and
 * folding. All positions 0-based: `header` is the name (or a block's keyword), `range` the
 * whole construct including `export`. `parent` is -1 at module level and always less than
 * the row's own index. `name` is empty for blocks and lambdas.
 */
export type WasmExtent = {
  kind: WasmExtentKind;
  name: string;
  parent: number;
  header: { line: number; character: number };
  range: WasmRange;
};

/**
 * A `type` name the cursor may complete to: this file's top-level declarations and its
 * imports. `detail` is the rendered body, empty for an imported type (the merge renames the
 * declaration); `doc` is the `///` block (D9.11).
 */
export type WasmTypeName = {
  name: string;
  detail: string;
  doc?: string;
};

/**
 * A user binding visible at the cursor, from `scopeAt`: `kind` 0=variable 1=parameter
 * 2=function, `type` rendered or "". Builtins, imports and types come from elsewhere.
 */
export type WasmScopeBinding = {
  name: string;
  kind: number; // 0=variable 1=parameter 2=function
  type: string; // rendered type, "" when none
  /** The declaration's `///` block (D9.11), the text `docAt` gives hover. */
  doc?: string;
  /** The value of an exact constant (an unannotated literal `const`), so completion shows `= 192`. */
  exact?: WasmExactConst;
};

/**
 * An exact constant's value: `kind` is `int`, `float` or `pattern` (a radix literal, read at
 * its use's width); `shown` is the exact value; `mag` is a pattern's signed decimal value.
 */
export type WasmExactConst = {
  kind: "int" | "float" | "pattern";
  shown: string;
  mag: string;
};

/** An exact constant under the cursor: its value, whether this is the declaration, and the use's type ("" at it). */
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
 * One member completion: a struct receiver's field or a `string` receiver's builtin method.
 * `isMethod` marks a function-typed member.
 */
export type WasmMemberCompletion = {
  name: string;
  detail: string;
  isMethod: boolean;
  /** A getter (`get x(self: T)`), offered as a property. */
  isGetter?: boolean;
  /**
   * The field's `///` block (D9.11). Undefined for a builtin method, and when the receiver's
   * type cannot be named (a structural `TyObj` is ambiguous).
   */
  doc?: string;
};

/**
 * A free `function f(self: T, …)` the receiver under the cursor dispatches to (`x.f(a)` is
 * `f(x, a)`). `detail` is the signature without the receiver row; `moduleKey` is the declaring
 * module (`""` for a single-file check). The name need not be in scope: UFCS is never
 * implicit (spec E11.4), and `moduleKey` lets the editor write the import.
 */
export type WasmUfcsCandidate = {
  name: string;
  detail: string;
  moduleKey: string;
  /** The declaring function's `///` block (D9.11). */
  doc?: string;
};

/**
 * An unannotated declaration and its inferred type. `kind` 0 is a value binding, 1 a
 * function's return; `line`/`col` are the name end (1-based line, UTF-16 col).
 */
export type WasmInlayCandidate = {
  kind: number; // 0=value 1=function-return
  line: number; // 1-based name-end line
  col: number; // 0-based UTF-16 name-end col
  type: string;
};

/** A builtin type name or function (`kind` 0=type 1=function). The set is fixed, so it is read once. */
export type WasmBuiltin = {
  name: string;
  kind: number; // 0=type 1=function
  detail: string;
};

/**
 * Where an imported local name is exported, keyed by the local name: the exporting module's
 * `key`, its `exportedName`, and the declaration name's `line`/`col` (1-based line, UTF-16
 * col of that module's text) and `length`.
 */
export type WasmImportedSource = {
  key: string;
  exportedName: string;
  line: number; // 1-based native line
  col: number; // 0-based UTF-16 column
  length: number; // exported name length (for the range end)
};

/**
 * One export of a module: `declLine`/`declCol` locate the name and `kwLine`/`kwCol` the
 * `export` keyword (1-based line, UTF-16 col). `origin` is `""` for a declared name and the
 * declaring module's key for a re-export; readers must pick which one they mean.
 */
export type WasmModuleExport = {
  name: string;
  declLine: number; // 1-based native line
  declCol: number; // 0-based UTF-16 column
  kwLine: number; // 1-based native line of the `export` keyword
  kwCol: number; // 0-based UTF-16 column of the `export` keyword
  origin: string; // "" when declared here; else the re-export's source module key
};

/** One resolved import: the exporting module's `key` and the exported `name`. */
export type WasmModuleImport = { key: string; name: string };

/** A module's own exports and its resolved imports; bare and unresolved imports are omitted. */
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
   * Compile `source` as the entry at `entryKey` with `compileSrc` (the `vl build` path),
   * plus its error-tier diagnostics. `bytes` is undefined when no module was produced.
   * The module uses the standard VL host-import ABI.
   */
  compile: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<{ bytes: Uint8Array | undefined; diagnostics: VLDiagnostic[] }>;
  /**
   * Emit the name and `vl-src` sections in the next `compile` (`--names`). Off by default so
   * keystroke compiles stay lean; a caller resolving traps to source lines turns it on.
   */
  setEmitNames: (on: boolean) => void;
  /**
   * Test only: refuse `__vl_test_emit_refusal__` / `__vl_test_emit_refusal_decl__` at emit
   * in the next `compile` (`vl check --test-emit-refusal`).
   */
  setTestEmitRefusal: (on: boolean) => void;
  /** Compile the next `compile` for `-O`; its bytes go on to `optimizeModule` (`compiler/optHost.ts`). */
  setOptimized: (on: boolean) => void;
  /** The declaring span of the binding at (`line`, `character`), 0-based, or undefined. */
  definitionAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmRange | undefined>;
  /** `definitionAt` with the declaring module, as resolved at that site. */
  definitionSiteAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmDefinitionSite | undefined>;
  /**
   * Every occurrence (declaration and uses) of the binding under the cursor; without
   * `includeDeclaration` the declaration is dropped.
   */
  referencesAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
    includeDeclaration: boolean,
  ) => Promise<WasmRange[]>;
  /** The hover type under the cursor (a binding's, a member's, else a type name's), as `vl type` prints it. */
  hoverTypeAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /** The exact constant under the cursor and, at a use, its type there. Undefined off one. */
  constAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmExactConstAt | undefined>;
  /** The type of the member access whose property name is under the cursor. */
  memberTypeAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /**
   * The parameter table of the callable whose name is at the cursor (D9.10), or undefined.
   * A zero-parameter function gives `{ params: [], ret }`. A UFCS call drops its `self` row,
   * so argument N is `params[N]` in both spellings.
   */
  signatureAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmSignature | undefined>;
  /** The rendered type of the user `type` name under the cursor (declaration or use). */
  typeAliasAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /**
   * The `///` block directly above the declaration the name under the cursor resolves to
   * (D9.11). A `//` comment or a block separated by a blank line is not a doc.
   */
  docAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /**
   * The one-line effects summary of the function under the cursor ("writes: none · reads:
   * none · allocates: no · cost: 3 steps · I/O: none"), or undefined.
   */
  effectsAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<string | undefined>;
  /**
   * One `name<bindings>: summary` line per top-level function and getter of the entry, each
   * followed by the instances its calls pinned. Read by `tests/node/effects_summary.ts`.
   */
  effectsDump: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<string>;
  /** Every classified identifier occurrence (binding kind, declaration flag, span). */
  tokensAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<WasmToken[]>;
  /** Every member-access property name, classified `method` or `property` from its type. */
  memberTokensAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<WasmMemberToken[]>;
  /** Every keyword, operator, literal and comment in `source`. Lexing only, so synchronous. */
  lexicalTokensAt: (source: string) => WasmLexicalToken[];
  /**
   * Declaration and block extents with their enclosing rows, for nested symbols and folding.
   * Parse-only, so a file mid-edit still outlines up to the parse error.
   */
  declExtentsAt: (source: string) => WasmExtent[];
  /** The compiler's builtin type names and functions, a fixed set. */
  builtinCompletions: () => WasmBuiltin[];
  /** The inferred type at each unannotated declaration; the caller filters annotated ones and the range. */
  inlayHintsAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<WasmInlayCandidate[]>;
  /** The user bindings visible at the 0-based cursor; builtins, imports and types are not included. */
  scopeAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmScopeBinding[]>;
  /** The `type` names offerable at the cursor. */
  typeNamesAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<WasmTypeName[]>;
  /**
   * The fields or `string` methods of the receiver at the cursor. The caller strips the
   * trailing `.` (the parser is not error-tolerant there) and points at the receiver name.
   * Empty off a typed binding or for receivers without members.
   */
  memberCompletionsAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmMemberCompletion[]>;
  /**
   * The `self`-functions the receiver at the cursor dispatches to, with their declaring
   * modules, from every module in the checked graph whether imported or not. Takes the same
   * `.`-stripped source as `memberCompletionsAt` (see `ufcsProbeSource`).
   */
  ufcsCandidatesAt: (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ) => Promise<WasmUfcsCandidate[]>;
  /**
   * For each local imported name in `source`, where its module declares it. Unresolvable
   * imports, imports of the entry itself and bare `import "x"` are omitted.
   */
  importedNameSources: (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<Record<string, WasmImportedSource>>;
  /** The entry's exports and resolved imports, for the unused-export pass. */
  moduleSurface: (
    source: string,
    entryKey: string,
  ) => WasmModuleSurface;
  /**
   * The module key `spec` names from `fromKey` per the compiler's resolver, or `""` for a
   * refused specifier or a `root:` path whose importer has no staged root.
   */
  resolveSpecifier: (spec: string, fromKey: string) => string;
  /**
   * The occurrences in `candidateSource` (staged as the entry) of the export `target`.
   * Empty when the candidate does not reach the declaring module. The caller
   * (`crossFileReferences`) checks each candidate as its own entry and unions the results.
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
  /** `source` reprinted by `formatSrc`, or undefined on a parse error. */
  formatSrc: (source: string) => string | undefined;
  /**
   * The lint pass (`lint.vl`) over `source`, each finding with its `code` and severity.
   * Parse-only. `path` (checkout-relative) feeds `lintSetPath`, so path-scoped rules see the
   * tree the CLI does; without it every path-scoped rule declines.
   */
  lint: (source: string, path?: string) => VLDiagnostic[];
  /**
   * `lint` with `source` staged as the entry of its graph, so a rule can see an imported
   * module's declarations. Shares the staging `check` reuses.
   */
  lintInGraph: (
    source: string,
    path: string | undefined,
    entryKey: string,
    read: ModuleReader,
  ) => Promise<VLDiagnostic[]>;
  /**
   * Invalidate the staging memo because a reader answer may have moved: an entry's own
   * text is unchanged when a dependency changes. The host calls this on any buffer change,
   * after the workspace pass, and when a closed document falls back to disk.
   */
  bumpReaderGeneration: () => void;
  /** Whole-graph checks run so far; tests use it to prove the memo is live. */
  graphCheckCount: () => number;
  /**
   * Module commits so far, split by whether the source crossed the boundary (`pushed`) or the
   * seed already held it (`cached`). Re-staging after an entry edit pushes one module.
   */
  stagingCounts: () => { pushed: number; cached: number };
  /**
   * Diagnostics from a plain module check; with `checkSkip`, modules an edit did not reach
   * are served from the entry's last check. `served` counts them, `reason` is
   * `checkSkipStat(0)`, and `graph` lists the checked modules, entry first. Leaves no symbol
   * tables, so the next symbol query re-checks.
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
 * Decode guest bytes as UTF-8, lossily: a malformed guest string renders rather than throwing
 * mid-keystroke (`strings-design.md` §Validity).
 */
const readString = (len: number, at: (j: number) => number): string =>
  new TextDecoder().decode(readBytes(len, at));

/** A string's UTF-8 byte length (a VL string's `.length`), counted without encoding. */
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
 * Build a checker over a seed instantiator, which returns the driver {@link Exports} or
 * undefined (every method then answers "no result") and owns its reload policy. Each query
 * calls it afresh, so a reloaded seed is picked up.
 *
 * - `wrapReader` wraps every check's {@link ModuleReader}; it is where `std:` resolves.
 * - `resolveVlRoot` gives the VL checkout root of an entry, staged as `vlCheckoutRoot` so a
 *   std file opened directly is recognised as the CLI does. The playground omits it.
 * - `resolveModuleRoot` gives a module's project root, so its stable id matches the CLI's (D5760).
 * - `checkSkip` arms the seed's per-module check skip for {@link WasmChecker.recheck}.
 * - `testUnsupported` arms the test-only capability refusal (`setTestUnsupported`).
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
    if (exp !== undefined && exp !== lazyOffFor && speaksAbi(exp)) {
      exp.setLazyCheck(0);
      lazyOffFor = exp;
    }
    return exp;
  };
  // The current instance when it can serve this checker (`speaksAbi`), else undefined.
  const usable = (): Exports | undefined => {
    const exp = instantiate();
    return exp !== undefined && speaksAbi(exp) ? exp : undefined;
  };
  // The instance the skip was last armed on: a replaced seed starts unarmed.
  let armedExp: Exports | undefined;
  /**
   * The source last pushed per module key, with its UTF-8 length. Unchanged dependencies are
   * committed by key (`modCommitCached`) so only the entry crosses the boundary. The seed is
   * the authority: a 0 from `modCommitCached` means push, so a stale entry costs a push.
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
      resolveModuleRoot !== undefined && !key.startsWith("std:")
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

  // Reset the module table, run the import-fetch loop against the reader, then stage the
  // entry source, ready for `checkSrc`/`checkSrcSym`.
  const prepare = async (
    exp: Exports,
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<void> => {
    if (checkSkip && armedExp !== exp) {
      exp.checkSkipArm(1);
      armedExp = exp;
    }
    if (testUnsupported) {
      exp.setTestUnsupported(1);
    }
    exp.modReset();
    // Re-staged every call (cheap, and memoized in `vlRootFor` itself).
    const root = resolveVlRoot?.(entryKey);
    if (root !== undefined) pushString(exp.vlRootPush, root);
    exp.vlRootCommit();
    // `checkMemSharedOrigin` (D2355) needs the RAW entry path even when `source` has
    // no imports at all, in which case `modKeyPush`/`modCommit` below never run.
    pushString(exp.checkEntryPathPush, entryKey);
    exp.checkEntryPathCommit();
    // The module-arming gate is the seed's own (`srcNeedsModules`, compiler/cli_util.vl's
    // `cliNeedsModules`), read over the staged source, so the entry is staged FIRST.
    exp.srcReset();
    pushString(exp.srcPush, source);
    if (exp.srcNeedsModules() !== 0) {
      // `std:` keys resolve through the host's reader wrapper.
      const readModule = wrapReader ? wrapReader(read) : read;
      const pushed = pushedFor(exp);
      const commit = (key: string, src: string | undefined) => {
        stageRoot(exp, key);
        pushString(exp.modKeyPush, key);
        if (src === undefined) {
          exp.modCommit(0);
          return;
        }
      // An unchanged dependency commits by key. A 0 leaves the key staged and the push below
      // finishes the commit.
        const held = pushed.get(key);
        if (
          held !== undefined && held.text === src &&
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
   * The (source, entryKey, reader, generation) staged in the instance and whether
   * `checkSrcSym` has run over it. `read` and `generation` catch dependency edits, which
   * the entry text cannot: a different reader by identity, a moved answer by
   * `bumpReaderGeneration`.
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
  // Whole-graph checks run since construction (see `graphCheckCount`).
  let graphChecks = 0;

  /**
   * `prepare`, unless the instance already holds this staging. Records the new staging only
   * when no other one started while this one awaited its fetches.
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
   * `ensureStaged` plus `checkSrcSym`, once per staging, so a hover's three-rung ladder pays
   * for one graph check.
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

  // The staging that survives pushing the entry source again: the same one when the text is
  // unchanged, else none. Never re-commits the graph.
  const restagedFor = (exp: Exports, source: string): Staged | undefined => {
    const held = staged;
    if (held === undefined) return undefined;
    if (held.exp !== exp || held.source !== source) {
      staged = undefined;
      return undefined;
    }
    return held;
  };

  // A parse-only pass (`lint`, `formatSrc`, `declExtentsAt`) re-parses into the shared
  // arena, so the staging it leaves owes a check again.
  const restagedSource = (exp: Exports, source: string): void => {
    const held = restagedFor(exp, source);
    if (held !== undefined) held.checked = false;
  };

  // The host-seed ABI generation. It matches the Rust host's `HOST_ABI` and the seed's
  // `hostAbi()`; all three change together.
  const LSP_ABI = 2;

  /**
   * Why `exp` cannot serve this checker (a different host ABI, or missing exports), or
   * undefined. Memoized per instance.
   */
  let gatedExp: Exports | undefined;
  let gateReason: string | undefined;
  const seedProblem = (exp: Exports): string | undefined => {
    if (gatedExp === exp) return gateReason;
    gatedExp = exp;
    if (typeof exp.hostAbi !== "function") {
      gateReason = "predates ABI versioning (host ABI 1 or older)";
    } else if (exp.hostAbi() !== LSP_ABI) {
      gateReason = `speaks host ABI ${exp.hostAbi()}`;
    } else {
      const missing = REQUIRED_EXPORTS.filter((n) => typeof exp[n] !== "function");
      gateReason = missing.length === 0
        ? undefined
        : `lacks ${missing.length} export(s) this extension calls (${missing.slice(0, 3).join(", ")})`;
    }
    return gateReason;
  };
  const speaksAbi = (exp: Exports): boolean => seedProblem(exp) === undefined;

  /**
   * The positionless diagnostic an incompatible seed gives instead of a check, so an empty
   * list never reads as a clean file.
   */
  const abiMismatchDiag = (exp: Exports): VLDiagnostic[] => [{
    message:
      `VL seed is incompatible with this extension: the extension speaks host ABI ` +
      `${LSP_ABI}, and the seed ${seedProblem(exp)}. Diagnostics are disabled rather ` +
      `than shown wrong. Update the extension, or rebuild the workspace seed with ` +
      `scripts/refresh-compiler.sh.`,
    severity: "error",
    source: "vl",
    code: "seed-abi-mismatch",
    range: {
      start: { line: 0, character: 0 },
      end: { line: 0, character: 0 },
    },
  }];

  // Columns (D4490): the seed's columns are UTF-8 byte offsets in the owning module's line,
  // the LSP's are UTF-16. Outgoing columns go through `columnMap(text).toUtf16`, incoming
  // through `seedCol`. Module 0 is the entry; a dependency's text is what `prepare` pushed.
  const moduleText = (exp: Exports, entry: string, m: number): string | undefined => {
    if (m <= 0) return entry;
    if (m >= exp.modKeyCount()) return undefined;
    const key = readString(exp.modKeyAtLen(m), (j) => exp.modKeyAtCharAt(m, j));
    return pushedFor(exp).get(key)?.text;
  };
  const seedCol = (source: string, line: number, character: number): number =>
    columnMap(source).toByte(line, character);

  // The k-th coordinate-set of occurrence `occ`, as a 0-based LSP range. The
  // native spans are 1-based line / 0-based byte column, in the occurrence's module.
  const occRange = (exp: Exports, occ: number, entry: string): WasmRange => {
    const m = exp.symOccModuleAt(occ);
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
    const exp = usable();
    if (exp === undefined) return undefined;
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
    const exp = usable();
    if (exp === undefined) return undefined;
    await ensurePrepared(exp, source, entryKey, read);
    const occ = exp.defAt(line + 1, seedCol(source, line, character));
    if (occ < 0) return undefined;
    const m = exp.symOccModuleAt(occ);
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
    const exp = usable();
    if (exp === undefined) return [];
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
    const exp = usable();
    if (exp === undefined) return [];
    // The candidate as its own entry: its graph includes the declaring module iff it imports it.
    await ensurePrepared(exp, candidateSource, candidateKey, read);

    // The declaring module's table index. An import-free candidate has no module table and
    // reaches the declaration only if it is the declaring file.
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

    // The canonical binding id is the declaration occurrence in the declaring module; an
    // importer's uses share it. `target.declCol` is UTF-16 in the declaring module's text.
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
    const exp = usable();
    if (exp === undefined) {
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
    const exp = usable();
    if (exp === undefined) {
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
    const exp = usable();
    if (exp === undefined) {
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
    const exp = usable();
    if (exp === undefined) {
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
        dflt: readString(exp.sigParamDefaultLen(i), (j) => exp.sigParamDefaultCharAt(i, j)),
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
    const exp = usable();
    if (exp === undefined) {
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
    const exp = usable();
    if (exp === undefined) {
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
    const exp = usable();
    if (exp === undefined) {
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
    const exp = usable();
    if (exp === undefined) {
      return "";
    }
    await ensurePrepared(exp, source, entryKey, read);
    const len = exp.effectsDump();
    if (len <= 0) return "";
    return readString(len, (j) => exp.effectsDumpCharAt(j));
  };

  const tokensAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<WasmToken[]> => {
    const exp = usable();
    if (exp === undefined) return [];
    await ensurePrepared(exp, source, entryKey, read);
    const count = exp.tokCount();
    // The occurrence table spans every committed module; keep module 0's so a dependency's
    // tokens don't render against this document. Single-file mode reports 0 for all.
    const cols = columnMap(source);
    const out: WasmToken[] = [];
    for (let i = 0; i < count; i++) {
      if (exp.symOccModuleAt(i) !== 0) continue;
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

  const memberTokensAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<WasmMemberToken[]> => {
    const exp = usable();
    if (exp === undefined) return [];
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
        isGetter: exp.memberIsGetterAt(i) === 1,
      });
    }
    return out;
  };

  const scopeAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<WasmScopeBinding[]> => {
    const exp = usable();
    if (exp === undefined) return [];
    await ensurePrepared(exp, source, entryKey, read);
    // Native lines are 1-based; the LSP cursor line is 0-based.
    const count = exp.scopeAt(line + 1, seedCol(source, line, character));
    const out: WasmScopeBinding[] = [];
    for (let i = 0; i < count; i++) {
      // The seed rebuilds its name and type buffers per index, so read one string fully
      // before the next.
      const name = readString(exp.scopeNameLen(i), (j) => exp.scopeNameCharAt(i, j));
      if (name.length === 0) continue; // defensive: a binding always has a name
      const typeLen = exp.scopeTypeLen(i);
      const type = typeLen <= 0
        ? ""
        : readString(typeLen, (j) => exp.scopeTypeCharAt(i, j));
      const docLen = exp.scopeDocLen(i);
      const doc = docLen <= 0
        ? undefined
        : readString(docLen, (j) => exp.scopeDocCharAt(i, j));
      const constLen = exp.scopeConstLen(i);
      const exact = constLen <= 0
        ? undefined
        : parseExactConst(readString(constLen, (j) => exp.scopeConstCharAt(i, j)));
      out.push({ name, kind: exp.scopeKindAt(i), type, doc, ...(exact ? { exact } : {}) });
    }
    return out;
  };

  // No position: every name this answers is in scope for the whole file (see `symTypeScan`).
  const typeNamesAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<WasmTypeName[]> => {
    const exp = usable();
    if (exp === undefined) return [];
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
    const exp = usable();
    if (exp === undefined) return [];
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
      const docLen = exp.memberScanDocLen(i);
      const doc = docLen <= 0
        ? undefined
        : readString(docLen, (j) => exp.memberScanDocCharAt(i, j));
      const isGetter = exp.memberScanIsGetter(i) === 1;
      out.push({ name, detail, isMethod: exp.memberScanIsFn(i) === 1, isGetter, doc });
    }
    return out;
  };

  const ufcsCandidatesAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<WasmUfcsCandidate[]> => {
    const exp = usable();
    if (exp === undefined) return [];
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
      const docLen = exp.ufcsScanDocLen(i);
      const doc = docLen <= 0
        ? undefined
        : readString(docLen, (j) => exp.ufcsScanDocCharAt(i, j));
      out.push({ name, detail, moduleKey: keyOf[mod] ?? "", doc });
    }
    return out;
  };

  const inlayHintsAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<WasmInlayCandidate[]> => {
    const exp = usable();
    if (exp === undefined) return [];
    await ensurePrepared(exp, source, entryKey, read);
    const count = exp.inlayScan();
    // Keep module 0's hints; a dependency's would render at its own positions in this document.
    const cols = columnMap(source);
    const out: WasmInlayCandidate[] = [];
    for (let i = 0; i < count; i++) {
      if (exp.inlayModuleAt(i) !== 0) continue;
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

  const importedNameSources = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<Record<string, WasmImportedSource>> => {
    const exp = usable();
    if (exp === undefined) return {};
    // The import/export tables are filled at commit (`modScan`), so no check is needed and the
    // staging stays reusable by a symbol query.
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

  const resolveSpecifier = (spec: string, fromKey: string): string => {
    const exp = usable();
    if (exp === undefined) return "";
    stageRoot(exp, fromKey);
    pushString(exp.resolveSpecPush, spec);
    pushString(exp.resolveFromPush, fromKey);
    return readString(exp.resolveRun(), (j) => exp.resolveKeyAt(j));
  };

  const moduleSurface = (
    source: string,
    entryKey: string,
  ): WasmModuleSurface => {
    const exp = usable();
    if (exp === undefined) {
      return { exports: [], imports: [] };
    }
    // Commit the entry alone so `modScan` fills its tables, even with no imports. No
    // dependency fetch is needed. The one-module table is not a reusable staging.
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

    // Re-exports come after declarations, so a name both declared and re-exported keeps its
    // declaration entry.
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

  // Read the error-tier diagnostic store that `checkSrc` and `compileSrc` share. Lines are
  // 1-based (0 is positionless), columns 0-based; the end column counts from `diagEndLine`.
  const readDiags = (exp: Exports, source: string): VLDiagnostic[] => {
    const count = exp.diagCount();
    const diags: VLDiagnostic[] = [];
    // Type diagnostics in module order, each module's in raise order, so armed and unarmed
    // checks publish the same list. A row with no key keeps its place.
    const rows = [...Array(count).keys()];
    const key = rows.map((i) => exp.diagOrderKey(i));
    for (let lo = 0; lo < count;) {
      let hi = lo;
      while (hi < count && key[hi] >= 0) hi++;
      const run = rows.slice(lo, hi).sort((a, b) => key[a] - key[b] || a - b);
      rows.splice(lo, run.length, ...run);
      lo = hi + 1;
    }
    for (const i of rows) {
      const message = readString(exp.diagMsgLen(i), (j) => exp.diagMsgAt(i, j));
      const line = exp.diagLine(i); // 1-based; 0 = positionless
      const col = exp.diagCol(i); // 0-based
      const endLine = Math.max(exp.diagEndLine(i), line);
      const lspLine = line > 0 ? line - 1 : 0;
      const lspEndLine = line > 0 ? endLine - 1 : 0;
      // The `col` floor holds only within one line: a span ending on a LATER line ends at
      // a column of that line, which may sit anywhere, `0` included.
      const rawEnd = exp.diagEndCol(i);
      const byteEnd = line > 0
        ? (endLine > line ? rawEnd : Math.max(rawEnd, col))
        : 0;
      // A dependency's diagnostic carries ITS module's columns.
      const cols = columnMap(moduleText(exp, source, exp.diagModule(i)));
      const startChar = line > 0 ? cols.toUtf16(lspLine, col) : 0;
      const endChar = line > 0 ? cols.toUtf16(lspEndLine, byteEnd) : 0;
      const code = readString(exp.diagCodeLen(i), (j) => exp.diagCodeByte(i, j));
      const dataLen = exp.diagDataLen(i);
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
  // code gives in the seed.
  const readFindings = (exp: Exports, source: string): VLDiagnostic[] => {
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
    // Diagnostics report a refused seed instead of answering nothing: an empty list
    // reads as "your file is clean".
    if (!speaksAbi(exp)) return abiMismatchDiag(exp);
    // One `checkSrcSym` per keystroke fills the diagnostics and leaves the tables that hover,
    // tokens and inlays reuse.
    await ensurePrepared(exp, source, entryKey, read);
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
    return {
      diagnostics: readDiags(exp, source),
      served: exp.checkSkipStat(1),
      reason: exp.checkSkipStat(0),
      graph: graphOf(exp),
    };
  };

  // The module keys the instance holds, entry first; none for a single-source check.
  const graphOf = (exp: Exports): string[] => {
    const graph: string[] = [];
    const n = exp.modKeyCount();
    for (let m = 0; m < n; m++) {
      graph.push(readString(exp.modKeyAtLen(m), (j) => exp.modKeyAtCharAt(m, j)));
    }
    return graph;
  };

  const lastGraph = (): string[] => {
    const exp = usable();
    return exp === undefined || staged?.exp !== exp ? [] : graphOf(exp);
  };

  // Emit the name and `vl-src` sections in the next compile; the browser Run path needs
  // them to resolve traps to source.
  const setEmitNames = (on: boolean): void => {
    const exp = usable();
    if (exp === undefined) return;
    exp.setEmitNames(on ? 1 : 0);
  };

  const setTestEmitRefusal = (on: boolean): void => {
    const exp = usable();
    if (exp === undefined) {
      if (on) throw new Error("setTestEmitRefusal: the seed exports no `setTestEmitRefusal`");
      return;
    }
    exp.setTestEmitRefusal(on ? 1 : 0);
  };

  const setOptimized = (on: boolean): void => {
    const exp = usable();
    if (exp === undefined) return;
    exp.setOptimized(on ? 1 : 0);
  };

  const compile = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<{ bytes: Uint8Array | undefined; diagnostics: VLDiagnostic[] }> => {
    const exp = instantiate();
    if (exp === undefined) {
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

  const formatSrc = (source: string): string | undefined => {
    const exp = usable();
    if (exp === undefined) {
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

  // The end column for a finding whose `lintEnd` does not pass its start: the identifier
  // (or one char) starting at `col` on `line`, so the squiggle is visible and a quick-fix
  // range overlaps the cursor.
  const wordEndCol = (source: string, line: number, col: number): number => {
    const lines = source.split("\n");
    const text = lines[line] ?? "";
    let end = col;
    while (end < text.length && /[A-Za-z0-9_]/.test(text[end])) end++;
    return end > col ? end : col + 1;
  };

  // Lint codes whose span is dead code, tagged `unnecessary` so editors fade it. The lint
  // store has no tag field.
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

  // Like `formatSrc`: single-file, parse-only, no `prepare`.
  const lint = (source: string, path?: string): VLDiagnostic[] => {
    const exp = usable();
    if (exp === undefined) {
      return [];
    }
    restagedSource(exp, source);
    exp.srcReset();
    pushString(exp.srcPush, source);
    // Always reset and commit the path: `scaPath` is a module global, so an unstaged lint
    // would inherit the previous document's path.
    exp.lintPathReset();
    if (path !== undefined) pushString(exp.lintPathPush, path);
    exp.lintPathCommit();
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
      // The rule's own span, exclusive (`lintEnd`), or the identifier guess above.
      const ruleEnd = exp.lintEnd(i);
      const endChar = line <= 0
        ? 0
        : ruleEnd > col
        ? cols.toUtf16(lspLine, ruleEnd)
        : wordEndCol(source, lspLine, startChar);
      out.push({
        message,
        severity: asSeverity(sev),
        source: "vl",
        code: code.length > 0 ? code : undefined,
        // Reconstruct the `unnecessary` tag from the code.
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
    const exp = usable();
    if (exp !== undefined) {
      await ensureStaged(exp, source, entryKey, read);
    }
    return lint(source, path);
  };

  // Like `formatSrc`/`lint`: single-file, parse-free, no `prepare`.
  const lexicalTokensAt = (source: string): WasmLexicalToken[] => {
    const exp = usable();
    if (exp === undefined) {
      return [];
    }
    // `lexScan` touches only its own tables and the lexer, so the check over this text survives.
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

  // Like `lexicalTokensAt`: single-file, no `prepare`.
  const declExtentsAt = (source: string): WasmExtent[] => {
    const exp = usable();
    if (exp === undefined) {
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
    // Native row → index in `out`, or its nearest surviving ancestor, so dropping a row of an
    // unknown kind re-parents its children. Parents precede children.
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

  // Called when a reader answer may have moved (see `WasmChecker.bumpReaderGeneration`).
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

  // Static (no source / `prepare`) — the builtin surface is fixed.
  const builtinCompletions = (): WasmBuiltin[] => {
    const exp = usable();
    if (exp === undefined) return [];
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
