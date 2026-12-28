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
import { TOKEN_KINDS, type Token } from "./tokens.ts";
import { retokenized } from "./retokenize.ts";
import { columnMap, lineStarts } from "./utf16Columns.ts";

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
  "checkEntryPathCommit checkEntryPathPush checkSrc checkSrcSym " +
  "compileSrc constAt constCharAt defAt diagCodeByte diagCodeLen diagCol diagCount diagDataByte " +
  "diagDataLen diagEndCol diagEndLine diagLine diagModule diagMsgAt diagMsgLen diagOrderKey " +
  "docAt docCharAt dueAt dueCharAt emitFnSpanAt " +
  "emitFnSpanCol emitFnSpanKindOf emitFnSpanLine emitFnSpanModule emitFnSpanNameAt " +
  "emitFnSpanNameLen expCount expDeclColAt expDeclLineAt expKwColAt expKwLineAt expModAt " +
  "expNameCharAt expNameLen extentEndColAt extentEndLineAt extentHdrColAt extentHdrLineAt " +
  "extentKindAt extentNameCharAt extentNameLen extentParentAt extentScan extentStartColAt " +
  "extentStartLineAt findingSevByte findingSevLen fmtByteAt formatSrc hoverTypeStrAt " +
  "hoverTypeStrCharAt impCount impKeyCharAt impKeyLen impLocalCharAt impLocalLen impModAt " +
  "impNameCharAt impNameLen inlayColAt inlayKindAt inlayLineAt inlayModuleAt inlayScan " +
  "inlayTypeCharAt inlayTypeLen irShadowRowAt irShadowRowCount irShadowRowLen lexClassAt " +
  "lexColAt lexLenAt lexLineAt lexScan lexValueByte lexValueLen lintCodeByte lintCodeLen lintCol lintEnd lintLine " +
  "lintMsgByte lintMsgLen lintSevByte lintSevLen " +
  "lintSrc memberColAt memberCount memberIsGetterAt memberIsMethodAt memberLenAt memberLineAt " +
  "memberScanAt memberScanDocCharAt memberScanDocLen memberScanIsFn memberScanIsGetter " +
  "memberScanNameCharAt memberScanNameLen memberScanTypeCharAt memberScanTypeLen " +
  "mendBroken modCommit modCommitCached modKeyAtCharAt modKeyAtLen " +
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
  "typeScan typeScanDetailCharAt typeScanDetailLen " +
  "typeScanDocCharAt typeScanDocLen typeScanNameCharAt typeScanNameLen ufcsScanAt " +
  "ufcsScanDetailCharAt ufcsScanDetailLen ufcsScanDocCharAt ufcsScanDocLen ufcsScanExportedAt " +
  "ufcsScanModuleAt ufcsScanNameCharAt ufcsScanNameLen vlRootCommit vlRootPush"
).split(" ");

/** Those that it calls beside them where the new core answers (`compiler/core_ask.vl`). */
export const CORE_EXPORTS: readonly string[] = (
  "coreCallAt coreDefAt coreDueAt coreEdit coreExportsAt coreHintsAt coreHoverAt coreIsNew coreMembersAt coreNamesAt coreSpliceBegin coreSpliceEnd coreTextAt coreTypesAt coreUsesAt setChainsOnly setCoreNew"
).split(" ");

/** An LSP source span (0-based line, 0-based UTF-16 character — the LSP convention). */
export type WasmRange = {
  start: { line: number; character: number };
  end: { line: number; character: number };
};

/** An export as `referencesInEntry` looks for it: its module, its name, and that name's 1-based line and UTF-16 column. */
export type WasmExportTarget = { key: string; exportedName: string; declLine: number; declCol: number };

/** A declaration, its name's span with it. A method call answers the candidate its receiver picked. */
export type WasmDefinitionSite = WasmExportTarget & { range: WasmRange };

/**
 * One occurrence from {@link WasmChecker.referencesInEntry}: its 0-based span and whether it
 * is the declaration, so the caller can honour `includeDeclaration`.
 */
export type WasmOccurrence = {
  range: WasmRange;
  isDecl: boolean;
};

/** A name's occurrence and where its declaration's name starts, `undefined` for a builtin. */
export type WasmBinding = WasmOccurrence & { decl?: { key: string; line: number; character: number } };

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
 * What a place expects: the text of each string literal, every other member that is no record as
 * written, and the records. A record's `clashes` are the fields written with a literal it refuses.
 */
export type WasmExpected = {
  strings: string[];
  others: string[];
  records: {
    name: string;
    fields: { name: string; type: string; required: boolean; expected: WasmExpected }[];
    clashes: string[];
  }[];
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
 * function's return; `line`/`col` are the name end (1-based line, UTF-16 col). Kind 2 is an argument, which
 * starts there, with the name of its parameter for a `type`.
 */
export type WasmInlayCandidate = {
  kind: number; // 0=value 1=function-return 2=argument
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

/** One resolved import or re-export: the exporting module's `key`, the exported `name` and the name it gets here. */
export type WasmModuleImport = { key: string; name: string; local: string };

/** A module's own exports and its resolved imports; bare and unresolved imports are omitted. */
export type WasmModuleSurface = {
  exports: WasmModuleExport[];
  imports: WasmModuleImport[];
};

/** A native 1-based line as an LSP 0-based one; 0 means "no position". */
const lspLineOf = (line: number): number => (line > 0 ? line - 1 : 0);

/** The row indices of an `n`-row table; none for a negative count. */
const count = (n: number): number[] => Array.from({ length: Math.max(0, n) }, (_, i) => i);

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


/** A string's UTF-8 byte length (a VL string's `.length`). */
const utf8Length = (text: string): number => new TextEncoder().encode(text).length;

/** From how many characters on a text is worth handing over, or scanning, by what changed in it. */
const FILE = 10_000;

/** What makes `was` into `now`: the bytes of `was` that go, and the text in their place. Undefined where that is most of it. */
const editBetween = (was: string, now: string): { from: number; until: number; put: string } | undefined => {
  const least = Math.min(was.length, now.length);
  // Half of a character that takes two units stays with the other half.
  const inPair = (s: string, at: number) => (s.charCodeAt(at) & 0xfc00) === 0xdc00;
  let head = 0;
  while (head < least && was.charCodeAt(head) === now.charCodeAt(head)) head++;
  if (head > 0 && (inPair(was, head) || inPair(now, head))) head--;
  let tail = 0;
  while (tail < least - head && was.charCodeAt(was.length - 1 - tail) === now.charCodeAt(now.length - 1 - tail)) tail++;
  if (tail > 0 && inPair(was, was.length - tail)) tail--;
  if (now.length - head - tail > now.length / 2) return undefined;
  const from = utf8Length(was.slice(0, head));
  return { from, until: from + utf8Length(was.slice(head, was.length - tail)), put: now.slice(head, now.length - tail) };
};

/** The same per-byte pull, left as BYTES — what a length-prefixed payload needs
 *  (`decodeDiagData`), since its lengths are UTF-8 byte counts. */
const readBytes = (len: number, at: (j: number) => number): Uint8Array => {
  const bytes = new Uint8Array(len);
  for (let j = 0; j < len; j++) bytes[j] = at(j);
  return bytes;
};

/** Row `i` of the string column `name`: the export `<name>Len` and its element reader. */
const rowText = (exp: Exports, name: string, i: number): string => {
  const at = exp[`${name}CharAt`] ?? exp[`${name}Byte`] ?? exp[`${name}At`];
  return readString(Math.max(0, exp[`${name}Len`](i)), (j) => at(i, j));
};

const moduleKey = (exp: Exports, m: number): string => rowText(exp, "modKeyAt", m);

/** The module keys the instance holds, entry first; none for a single-source check. */
const graphOf = (exp: Exports): string[] => count(exp.modKeyCount()).map((m) => moduleKey(exp, m));

/** A one-line seed span (1-based line, byte columns) as a 0-based UTF-16 start and length. */
const spanOf = (source: string, line: number, col: number, endCol: number) => {
  const cols = columnMap(source);
  const at = lspLineOf(line);
  const char = cols.toUtf16(at, col);
  return { line: at, char, length: cols.toUtf16(at, endCol) - char };
};

/** A seed span in `text` (1-based lines, byte columns) as an LSP range; line 0 gives the origin. */
const seedRange = (
  text: string | undefined,
  line: number,
  col: number,
  endLine: number,
  endCol: number,
): WasmRange => {
  const pos = (l: number, c: number) =>
    l > 0 ? { line: l - 1, character: columnMap(text).toUtf16(l - 1, c) } : { line: 0, character: 0 };
  return { start: pos(line, col), end: pos(line > 0 ? endLine : 0, endCol) };
};

/** Whether `err` is how an engine says that the stack ran out: V8 and JavaScriptCore, then SpiderMonkey. */
const ranOutOfStack = (err: unknown): boolean =>
  err instanceof RangeError || err instanceof Error && err.name === "InternalError";

/** A severity word of the seed's; an unknown one still surfaces, as a warning. */
const asSeverity = (s: string): VLDiagnostic["severity"] =>
  s === "error" || s === "info" || s === "hint" ? s : "warning";

/**
 * Has `made` answer with the core that `named` names (`new` or `old`, as `$VL_CORE` in every `vl` command),
 * or with its own choice without one, and says whether that is the new core. Only the tooling compiler
 * (`compiler/entry_tooling.vl`) holds the new one, so another seed is refused for it.
 */
export const nameCore = (made: Exports, named: string | undefined): boolean => {
  if (named && named !== "new" && named !== "old") throw new Error(`unknown $VL_CORE \`${named}\` (new | old)`);
  if (named === "new" && made.setCoreNew === undefined) {
    throw new Error("VL_CORE=new needs a seed built from compiler/entry_tooling.vl");
  }
  if (named) made.setCoreNew?.(named === "new" ? 1 : 0);
  return made.coreIsNew === undefined ? named === "new" : made.coreIsNew() === 1;
};

/**
 * A checker over a seed instantiator, called per query so a reloaded seed is picked up. Its argument
 * is the last instance that threw: a trap or an overflowed stack stops the compiler halfway, and its
 * tables answer wrongly from then on, so the instantiator gives another in its place. `wrapReader`
 * resolves `std:`; `resolveVlRoot` and `resolveModuleRoot` stage the checkout and module roots the
 * CLI would.
 *
 * `beside` is given where the new core answers (`VL_CORE=new`): a second instance of the same seed, for
 * the passes over one text alone, so that they leave the checked program where it is. `besideKeys` are the
 * modules that it holds beside each program.
 */
export const createWasmChecker = (
  instantiateSeed: (broken?: Exports) => Exports | undefined,
  wrapReader?: (read: ModuleReader) => ModuleReader,
  resolveVlRoot?: (entryKey: string) => string | undefined,
  resolveModuleRoot?: (key: string) => string,
  testUnsupported = false,
  beside?: () => Exports | undefined,
  besideKeys: () => string[] = () => [],
) => {
  // An editor reads every std declaration (completion, hover), so each instance checks std whole:
  // the lazy dependency check is a CLI cost cut (docs/architecture/proposals/lazy-check.md).
  let lazyOffFor: Exports | undefined;
  let serving: Exports | undefined;
  let broken: Exports | undefined;
  const instantiate = (): Exports | undefined => {
    const exp = serving = instantiateSeed(broken);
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
  /**
   * The source last pushed per module key, with its UTF-8 length. Unchanged dependencies are
   * committed by key (`modCommitCached`) so only the entry crosses the boundary. The seed is
   * the authority: a 0 from `modCommitCached` means push, so a stale entry costs a push.
   */
  type PushedSource = { text: string; bytes: number };
  let pushedExp: Exports | undefined;
  let pushedByKey = new Map<string, PushedSource>();
  // Module commits since construction, by route (see `stagingCounts`).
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

  // The source the seed holds, pushed again only when it differs.
  const held = new WeakMap<Exports, string>();
  const pushSource = (exp: Exports, source: string): void => {
    const was = held.get(exp);
    if (was === source) return;
    const edit = beside !== undefined && was !== undefined && source.length >= FILE ? editBetween(was, source) : undefined;
    if (edit === undefined) {
      exp.srcReset();
      pushString(exp.srcPush, source);
    } else {
      exp.coreSpliceBegin();
      pushString(exp.srcPush, edit.put);
      exp.coreSpliceEnd(edit.from, edit.until);
    }
    held.set(exp, source);
  };

  // Reset the module table, run the import-fetch loop against the reader, then stage the
  // entry source, ready for `checkSrc`/`checkSrcSym`.
  const prepare = async (
    exp: Exports,
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<void> => {
    if (testUnsupported) {
      exp.setTestUnsupported(1);
    }
    exp.modReset();
    // Re-staged every call (cheap, and memoized in `vlRootFor` itself).
    const root = resolveVlRoot?.(entryKey);
    if (root !== undefined) pushString(exp.vlRootPush, root);
    exp.vlRootCommit();
    // `checkMemSharedOrigin` needs the RAW entry path even when `source` has
    // no imports at all, in which case `modKeyPush`/`modCommit` below never run.
    pushString(exp.checkEntryPathPush, entryKey);
    exp.checkEntryPathCommit();
    // The module-arming gate is the seed's own (`srcNeedsModules`, compiler/cli_util.vl's
    // `cliNeedsModules`), read over the staged source, so the entry is staged FIRST.
    pushSource(exp, source);
    // The new core offers the functions of all of std after a dot, so it holds them beside the program.
    const extra = beside === undefined ? [] : besideKeys();
    if (extra.length > 0 || exp.srcNeedsModules() !== 0) {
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
      for (const key of extra) commit(key, await readModule(key));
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
    // The modules of the text as written, where a damaged part names some: one that changes
    // may set the file right.
    led: string[];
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
      led: [],
    };
    if (epoch === stagingEpoch) staged = fresh;
    return fresh;
  };

  /**
   * `ensureStaged` plus `checkSrcSym`, once per staging, so a hover's three-rung ladder pays
   * for one graph check. A check that threw throws again at once for the same staging: a text the
   * compiler stops on takes seconds to fail, and every question about it would.
   */
  let threw: { over: Omit<Staged, "exp" | "checked" | "led">; err: unknown } | undefined;
  const ensurePrepared = async (
    exp: Exports,
    source: string,
    entryKey: string,
    read: ModuleReader,
    whole = false,
  ): Promise<void> => {
    if (!whole && await editOf(exp, source, entryKey, read) === 1) return;
    const was = threw?.over;
    if (
      was !== undefined && was.source === source && was.entryKey === entryKey && was.read === read &&
      was.generation === readerGeneration
    ) throw threw!.err;
    const s = await ensureStaged(exp, source, entryKey, read);
    if (s.checked) return;
    graphChecks++;
    try {
      await checkMended(s, () => exp.checkSrcSym());
    } catch (err) {
      threw = { over: { source, entryKey, read, generation: s.generation }, err };
      throw err;
    }
  };

  /**
   * Runs `check` over the staging `s`, and again over what is left of the text where a part of it is damaged.
   * `whole` is whether that checks the program, so that questions about it can follow.
   */
  const checkMended = async (s: Staged, check: (s: Staged) => void, whole = true): Promise<void> => {
    const { exp, source, entryKey, read } = s;
    // A question about another file may stage it while this one waits.
    const restage = async (): Promise<void> => {
      for (let round = 0; round < 5 && staged !== s; round++) {
        const led = s.led;
        s = await ensureStaged(exp, source, entryKey, read);
        s.led = [...new Set([...led, ...s.led])];
      }
    };
    if (staged !== s) await restage();
    if (s.checked) return;
    check(s);
    // Where a file does not parse, the seed sets the damaged declarations aside and takes the
    // rest for the file's text at the next staging: for the parse, for the files that parse then
    // brings in, for an import that leads nowhere, and for a name declared twice.
    for (let round = 0; round < 5 && exp.mendBroken() !== 0; round++) {
      const led = [...s.led, ...graphOf(exp)];
      if (staged === s) staged = undefined;
      s = await ensureStaged(exp, source, entryKey, read);
      s.led = led;
      if (staged !== s) await restage();
      if (s.checked) return;
      check(s);
    }
    if (!whole) return;
    s.checked = true;
    if (beside !== undefined) checkedLast = s;
  };

  // The staging of the program that the new core checked last.
  let checkedLast: Staged | undefined;
  /**
   * Where the new core answers: 1 when `source` differs from the text it checked last in at most one
   * statement, which it then reads alone; -1 when that one doesn't parse, and only the rest of the file
   * answers. Else 0: the text owes a check.
   */
  const editOf = async (exp: Exports, source: string, entryKey: string, read: ModuleReader): Promise<number> => {
    const last = checkedLast;
    if (last === undefined || last.exp !== exp || last.entryKey !== entryKey || last.read !== read) return 0;
    if (last.generation !== readerGeneration) {
      // A key in this very text retires what was read too, so ask whether another module's text has moved.
      const now = readerGeneration;
      const readModule = wrapReader ? wrapReader(read) : read;
      const pushed = pushedFor(exp);
      for (const key of graphOf(exp).slice(1)) {
        if (await readModule(key) !== pushed.get(key)?.text) return 0;
      }
      last.generation = now;
      if (checkedLast !== last || serving !== exp) return 0;
    }
    pushSource(exp, source);
    return exp.coreEdit();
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
      const missing = [...REQUIRED_EXPORTS, ...(beside === undefined ? [] : CORE_EXPORTS)].filter((n) => typeof exp[n] !== "function");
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

  // Columns: the seed's columns are UTF-8 byte offsets in the owning module's line,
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

  // Occurrence `occ` as a 0-based LSP range, its columns in the occurrence's own module.
  const occRange = (exp: Exports, occ: number, entry: string): WasmRange => {
    const cols = columnMap(moduleText(exp, entry, exp.symOccModuleAt(occ)));
    const pos = (line: number, col: number) => ({ line, character: cols.toUtf16(line, col) });
    return {
      start: pos(lspLineOf(exp.symSpanStartLine(occ)), exp.symSpanStartCol(occ)),
      end: pos(lspLineOf(exp.symSpanEndLine(occ)), exp.symSpanEndCol(occ)),
    };
  };

  /** A query over the checked graph of `source` as the entry at `entryKey`; `none` without a usable seed. */
  const fileQuery = <T>(none: () => T, ask: (exp: Exports, source: string, entryKey: string) => T) =>
  async (source: string, entryKey: string, read: ModuleReader): Promise<T> => {
    const exp = usable();
    if (exp === undefined) return none();
    await ensurePrepared(exp, source, entryKey, read);
    return ask(exp, source, entryKey);
  };

  /** A {@link fileQuery} at a 0-based position, which `ask` gets as the seed's 1-based line and byte column. */
  const atQuery = <T>(
    none: () => T,
    ask: (exp: Exports, line: number, col: number, source: string, entryKey: string) => T,
  ) =>
  async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
  ): Promise<T> => {
    const exp = usable();
    if (exp === undefined) return none();
    await ensurePrepared(exp, source, entryKey, read);
    return ask(exp, line + 1, seedCol(source, line, character), source, entryKey);
  };

  const nothing = () => undefined;

  /** The query of an export pair `<name>At(line, col)`, `<name>CharAt(j)` answering one string. */
  const textQuery = (name: string) =>
    atQuery<string | undefined>(nothing, (exp, line, col) => {
      const len = exp[`${name}At`](line, col);
      return len <= 0 ? undefined : readString(len, (j) => exp[`${name}CharAt`](j));
    });

  const FIELD = "\u001f", ROW = "\u001e";
  type CoreRows = { rows: string[][]; exp: Exports; source: string; entryKey: string };
  /**
   * What the new core answers to `ask` about `source` (`compiler/core_ask.vl`): rows, each an array of its
   * fields. Another question may put its own text in place while this one waits, which `coreEdit` tells.
   */
  const askCore = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    ask: (exp: Exports) => number,
    // Whether only the statement being typed can answer, so that no check helps where it doesn't parse.
    here = false,
  ): Promise<CoreRows> => {
    for (let round = 0; round < 4; round++) {
      const exp = usable();
      if (exp === undefined) break;
      // A statement that doesn't parse has to be checked for what it says itself.
      if (round === 0 && await editOf(exp, source, entryKey, read) === -1) {
        pushSource(exp, source);
        const rows = exp.coreEdit() === -1 ? rowsOf(exp, ask(exp)) : [];
        if (here || rows.length > 0) return { rows, exp, source, entryKey };
      }
      await ensurePrepared(exp, source, entryKey, read);
      if (checkedLast?.exp !== exp || checkedLast.entryKey !== entryKey) continue;
      pushSource(exp, source);
      if (exp.coreEdit() === 1) return { rows: rowsOf(exp, ask(exp)), exp, source, entryKey };
    }
    return { rows: [], exp: {}, source, entryKey };
  };
  /** The question `name` at a 0-based position. */
  const coreRows = (name: string, here = false) =>
  (source: string, entryKey: string, read: ModuleReader, line: number, character: number): Promise<CoreRows> =>
    askCore(source, entryKey, read, (exp) => exp[name](line + 1, seedCol(source, line, character)), here);
  const rowsOf = (exp: Exports, len: number): string[][] =>
    len <= 0 ? [] : readString(len, (j) => exp.coreTextAt(j)).split(ROW).map((r) => r.split(FIELD));
  const bindingsOf = (rows: string[][]): WasmScopeBinding[] =>
    rows.map(([name, standing, type, , doc, fields = ""]) => {
      const exact = parseExactConst(fields);
      const kind = standing === "function" ? 2 : standing === "parameter" ? 1 : 0;
      return { name, kind, type, doc: doc || undefined, ...(exact ? { exact } : {}) };
    });
  type At = Parameters<ReturnType<typeof coreRows>>;
  const coreHover = coreRows("coreHoverAt");
  const coreDef = coreRows("coreDefAt");
  const coreMembers = coreRows("coreMembersAt");
  const coreNames = coreRows("coreNamesAt");
  const coreTypes = coreRows("coreTypesAt"), coreCall = coreRows("coreCallAt", true);

  /** What rows of `s`, `v`, `r`, `0`, `1` and `x` say (`check_query.vl:symDueRowsAt`), undefined for none. */
  const expectedOf = (rows: string[][]): WasmExpected | undefined => {
    const none = (): WasmExpected => ({ strings: [], others: [], records: [] });
    const all = none();
    let into = all;
    for (const [kind, name, type] of rows) {
      const record = all.records.at(-1);
      if (kind === "r") all.records.push({ name, fields: [], clashes: [] });
      else if (kind === "x") record?.clashes.push(name);
      else if (kind === "s") into.strings.push(name);
      else if (kind === "v") into.others.push(name);
      else record?.fields.push({ name, type, required: kind === "1", expected: into = none() });
    }
    return rows.length > 0 ? all : undefined;
  };

  /** One name of the entry (`compiler/core/uses.vl`), its declaration's place where a text holds one. */
  type CoreUse = WasmBinding & { stands: string; short: boolean };
  const usesOf = ({ rows, exp, source, entryKey }: CoreRows): CoreUse[] => {
    const own = columnMap(source);
    const maps = new Map<number, ReturnType<typeof columnMap>>();
    return rows.map(([line, col, len, stands, short, m, declLine, declCol]) => {
      const at = Number(line) - 1;
      const start = { line: at, character: own.toUtf16(at, Number(col)) };
      const range = { start, end: { line: at, character: start.character + Number(len) } };
      if (m === undefined) return { range, isDecl: false, stands, short: short !== "" };
      const mod = Number(m), to = Number(declLine) - 1;
      if (!maps.has(mod)) maps.set(mod, columnMap(moduleText(exp, source, mod)));
      const key = mod <= 0 || mod >= exp.modKeyCount() ? entryKey : moduleKey(exp, mod);
      const decl = { key, line: to, character: maps.get(mod)!.toUtf16(to, Number(declCol)) };
      const isDecl = mod <= 0 && to === at && decl.character === start.character;
      return { range, isDecl, decl, stands, short: short !== "" };
    });
  };
  const hintsOf = ({ rows, source }: CoreRows): WasmInlayCandidate[] => {
    const cols = columnMap(source);
    return rows.map(([line, col, of, type]) => ({
      kind: ["", "result", "argument"].indexOf(of),
      line: Number(line),
      col: cols.toUtf16(Number(line) - 1, Number(col)),
      type,
    }));
  };
  /** The lines `from` until `until` of the checked text have others in their place, and those behind stand `by` further down. */
  type CoreChange = { from: number; until: number; by: number; entryKey: string; name?: { was: Spot; now: Spot } };
  type Spot = { line: number; character: number };
  /**
   * The question `name` about a whole file. The checked text's answer is read once for each check, and a key
   * asks only for the statement that it changed (`compiler/core_ask.vl:coreUsesAt`); `moved` gives an answer
   * for another line of the file as it stands now.
   */
  const wholeFile = <T>(
    name: string,
    read: (rows: CoreRows) => T[],
    lineOf: (one: T) => number,
    moved: (one: T, change: CoreChange) => T,
  ) => {
    let base: { of: Staged; all: T[] } | undefined;
    let last: { of: Staged; source: string; all: T[] } | undefined;
    return async (source: string, entryKey: string, reader: ModuleReader): Promise<T[]> => {
      let of: Staged | undefined, whole: string[][] | undefined;
      const now = await askCore(source, entryKey, reader, (exp) => {
        of = checkedLast;
        whole = base?.of === of ? undefined : rowsOf(exp, exp[name](0, 0));
        return exp[name](-1, 0);
      });
      const [head, ...rows] = now.rows;
      if (head === undefined || of === undefined) return [];
      if (whole !== undefined) base = { of, all: read({ ...now, rows: whole, source: of.source }) };
      if (last?.of === of && last.source === source) return last.all;
      let all = read({ ...now, rows });
      if (head[0] !== "") {
        const [from, until, by, ...at] = head.map(Number);
        const spot = (text: string, line: number, col: number) =>
          ({ line: line - 1, character: columnMap(text).toUtf16(line - 1, col) });
        const named = at.length > 0
          ? { was: spot(of.source, at[0], at[1]), now: spot(source, at[2], at[3]) }
          : undefined;
        const change: CoreChange = { from: from - 1, until: until - 1, by, entryKey, name: named };
        all = base!.all.filter((one) => lineOf(one) < change.from || lineOf(one) >= change.until)
          .map((one) => moved(one, change)).concat(all);
      }
      last = { of, source, all };
      return all;
    };
  };
  const movedUse = (use: CoreUse, { from, until, by, entryKey, name }: CoreChange): CoreUse => {
    const { decl, range } = use;
    const line = range.start.line, to = decl?.key === entryKey ? decl.line : -1;
    if ((line < from || by === 0) && (to < from || (to >= until && by === 0))) return use;
    const down = line < from ? 0 : by;
    const next = {
      ...use,
      range: { start: { ...range.start, line: line + down }, end: { ...range.end, line: range.end.line + down } },
    };
    if (to < from) return next;
    if (to >= until) return { ...next, decl: { ...decl!, line: to + by } };
    const isName = name !== undefined && to === name.was.line && decl!.character === name.was.character;
    return { ...next, decl: isName ? { key: entryKey, ...name.now } : undefined };
  };
  const allUses = wholeFile("coreUsesAt", usesOf, (use) => use.range.start.line, movedUse);
  const allHints = wholeFile("coreHintsAt", hintsOf, (hint) => hint.line - 1, (hint, { from, by }) =>
    hint.line - 1 < from || by === 0 ? hint : { ...hint, line: hint.line + by });
  const coreSame = coreRows("coreUsesAt");
  const isMember = ({ stands, decl }: CoreUse) => decl === undefined && ["field", "method"].includes(stands);
  const spotOf = ({ range: { start, end } }: CoreUse) =>
    ({ line: start.line, char: start.character, length: end.character - start.character });
  const BIND_KINDS = ["variable", "parameter", "function"];

  /** The queries that the new core answers in place of today's checker. */
  const coreQueries = {
    occurrencesAt: async (...at: At): Promise<WasmOccurrence[]> =>
      usesOf(await coreSame(...at)).map(({ range, isDecl }) => ({ range, isDecl })).sort((a, b) =>
        a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character),
    bindingsAt: async (source: string, entryKey: string, read: ModuleReader): Promise<WasmBinding[]> =>
      (await allUses(source, entryKey, read)).filter((u) => !isMember(u))
        .map(({ range, isDecl, decl }) => ({ range, isDecl, decl })),
    shorthandsAt: async (source: string, entryKey: string, read: ModuleReader): Promise<WasmRange[]> =>
      (await allUses(source, entryKey, read)).filter((u) => u.short).map((u) => u.range),
    tokensAt: async (source: string, entryKey: string, read: ModuleReader): Promise<WasmToken[]> =>
      (await allUses(source, entryKey, read)).filter((u) => BIND_KINDS.includes(u.stands))
        .map((u) => ({ ...spotOf(u), bindKind: BIND_KINDS.indexOf(u.stands), isDecl: u.isDecl })),
    memberTokensAt: async (source: string, entryKey: string, read: ModuleReader): Promise<WasmMemberToken[]> =>
      (await allUses(source, entryKey, read)).filter((u) => !BIND_KINDS.includes(u.stands))
        .map((u) => ({ ...spotOf(u), isMethod: u.stands === "method", isGetter: u.stands === "getter" })),
    inlayHintsAt: allHints,
    definitionSiteAt: async (...at: At): Promise<WasmDefinitionSite | undefined> => {
      const { rows: [row], exp, source, entryKey } = await coreDef(...at);
      if (row === undefined) return undefined;
      const [m, line, col] = row.map(Number);
      const range = seedRange(moduleText(exp, source, m), line, col, line, col + utf8Length(row[3]));
      const key = m <= 0 || m >= exp.modKeyCount() ? entryKey : moduleKey(exp, m);
      return { key, range, exportedName: row[3], declLine: line, declCol: range.start.character };
    },
    hoverTypeAt: async (...at: At): Promise<string | undefined> => (await coreHover(...at)).rows[0]?.[0] || undefined,
    docAt: async (...at: At): Promise<string | undefined> => (await coreHover(...at)).rows[0]?.[1] || undefined,
    constAt: async (...at: At): Promise<WasmExactConstAt | undefined> => {
      const [type, , role, fields] = (await coreHover(...at)).rows[0] ?? [];
      const value = fields === undefined ? undefined : parseExactConst(fields);
      if (value === undefined || (role !== "decl" && role !== "use")) return undefined;
      return { ...value, role, type: role === "use" ? type : "" };
    },
    signatureAt: async (...at: At): Promise<WasmSignature | undefined> => {
      const [gives, ...params] = (await coreCall(...at)).rows;
      return gives && { params: params.map(([name, type, dflt]) => ({ name, type, dflt })), ret: gives[0] };
    },
    expectedAt: async (
      source: string,
      entryKey: string,
      read: ModuleReader,
      line: number,
      character: number,
      arg = -1,
    ): Promise<WasmExpected | undefined | null> => {
      if (!await reads(source, entryKey, read)) return null;
      const ask = (exp: Exports) => exp.coreDueAt(line + 1, seedCol(source, line, character), arg);
      return expectedOf((await askCore(source, entryKey, read, ask, true)).rows);
    },
    exportsAt: async (source: string, entryKey: string, read: ModuleReader, key: string): Promise<WasmScopeBinding[]> =>
      bindingsOf((await askCore(source, entryKey, read, (exp) => exp.coreExportsAt(graphOf(exp).indexOf(key)))).rows),
    typeNamesAt: async (source: string, entryKey: string, read: ModuleReader): Promise<WasmTypeName[]> =>
      (await coreTypes(source, entryKey, read, 0, 0)).rows.map(([name, , detail, , doc]) => ({ name, detail, doc: doc || undefined })),
    scopeAt: async (...at: At): Promise<WasmScopeBinding[]> =>
      bindingsOf((await coreNames(...at)).rows),
    memberCompletionsAt: async (...at: At): Promise<WasmMemberCompletion[]> =>
      (await coreMembers(...at)).rows.filter(([, standing]) => standing !== "function").map((
        [name, standing, detail, , doc],
      ) => ({ name, detail, isMethod: standing === "method" || (standing !== "getter" && detail.includes(") => ")), isGetter: standing === "getter", doc: doc || undefined })),
    ufcsCandidatesAt: async (...at: At): Promise<WasmUfcsCandidate[]> => {
      const { rows, exp } = await coreMembers(...at);
      const keys = rows.length === 0 ? [] : graphOf(exp);
      return rows.filter(([, standing]) => standing === "function").map(([name, , detail, m, doc]) => ({
        name,
        detail,
        moduleKey: keys[Number(m)] ?? "",
        doc: doc || undefined,
      }));
    },
  };

  /** The declaration of the binding at the cursor, with its module, as resolved at that site. */
  const definitionSiteAt = atQuery<WasmDefinitionSite | undefined>(nothing, (exp, line, col, source, entryKey) => {
    const occ = exp.defAt(line, col);
    if (occ < 0) return undefined;
    const m = exp.symOccModuleAt(occ);
    const key = m <= 0 || m >= exp.modKeyCount() ? entryKey : moduleKey(exp, m);
    const range = occRange(exp, occ, source);
    const declLine = (moduleText(exp, source, m) ?? "").split(/\r\n|\r|\n/)[range.start.line] ?? "";
    const name = declLine.slice(range.start.character, range.end.character);
    return { key, range, exportedName: name, declLine: exp.symSpanStartLine(occ), declCol: range.start.character };
  });

  /**
   * What is expected of the value or `match` whose own token starts at the position, or of
   * argument `arg` of the function named there: undefined when nothing is, null when the source did
   * not parse. The rows are `symDueRowsAt`'s.
   */
  const expectedAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
    arg = -1,
  ): Promise<WasmExpected | undefined | null> => {
    const query = atQuery(() => "", (exp, l, c) => readString(exp.dueAt(l, c, arg), (j) => exp.dueCharAt(j)));
    const text = await query(source, entryKey, read, line, character);
    if (text.startsWith("u")) return null;
    return expectedOf(text.split("\n").slice(0, -1).map((r) => r.split("\t")));
  };

  /** Every occurrence of the binding at the cursor, each marked when it is the declaration. */
  const occurrencesAt = atQuery<WasmOccurrence[]>(() => [], (exp, line, col, source) =>
    count(exp.refsCountAt(line, col))
      .map((k) => exp.refAt(line, col, k))
      .filter((occ) => occ >= 0)
      .map((occ) => ({ range: occRange(exp, occ, source), isDecl: (exp.symIsDecl(occ) & 1) === 1 })));

  /** `query`, or the new core's in its place. */
  const chosen = <K extends keyof typeof coreQueries, Q>(name: K, query: Q) =>
    beside === undefined ? query : coreQueries[name];

  /** The spans of {@link occurrencesAt}, without the declaration when `includeDeclaration` is false. */
  const referencesAt = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    line: number,
    character: number,
    includeDeclaration: boolean,
  ): Promise<WasmRange[]> =>
    (await chosen("occurrencesAt", occurrencesAt)(source, entryKey, read, line, character))
      .filter((o) => includeDeclaration || !o.isDecl)
      .map((o) => o.range);

  /** Every name in `source` the checker knows, with the declaration it is bound to unless builtin. */
  const bindingsAt = fileQuery<WasmBinding[]>(() => [], (exp, source, entryKey) => {
    const rows = count(exp.symCount());
    const declRow = new Map<number, number>();
    for (const i of rows) {
      const binding = exp.symBindingId(i);
      if (binding >= 0 && (exp.symIsDecl(i) & 1) === 1 && !declRow.has(binding)) declRow.set(binding, i);
    }
    const sites = new Map<number, WasmBinding["decl"]>();
    const siteOf = (occ: number): WasmBinding["decl"] => {
      const m = exp.symOccModuleAt(occ);
      const key = m <= 0 || m >= exp.modKeyCount() ? entryKey : moduleKey(exp, m);
      const site = sites.get(occ) ?? { key, ...occRange(exp, occ, source).start };
      sites.set(occ, site);
      return site;
    };
    return rows.filter((i) => exp.symOccModuleAt(i) === 0 && exp.tokBindKindAt(i) >= 0).map((i) => {
      const decl = declRow.get(exp.symBindingId(i));
      return {
        range: occRange(exp, i, source),
        isDecl: (exp.symIsDecl(i) & 1) === 1,
        decl: decl === undefined ? undefined : siteOf(decl),
      };
    });
  });

  /** The occurrences in `source` of the export `target`; none when it does not reach the declaring module. */
  const referencesInEntry = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
    target: WasmExportTarget,
  ): Promise<WasmOccurrence[]> =>
    (await chosen("bindingsAt", bindingsAt)(source, entryKey, read)).filter(({ decl }) =>
      decl?.key === target.key && decl.line === target.declLine - 1 && decl.character === target.declCol
    ).map(({ range, isDecl }) => ({ range, isDecl }));

  /** The exact constant under the cursor and, at a use, its type there. Undefined off one. */
  const constAt = async (
    ...at: Parameters<typeof constText>
  ): Promise<WasmExactConstAt | undefined> => {
    const [role, type, ...fields] = (await constText(...at) ?? "").split("\n");
    if (role !== "decl" && role !== "use") return undefined;
    const value = parseExactConst(fields.join("\n"));
    return value === undefined ? undefined : { ...value, role, type };
  };
  const constText = textQuery("const");

  /**
   * The parameter table of the callable whose name is at the cursor (D9.10), or undefined. A UFCS
   * call drops its `self` row, so argument N is `params[N]` in both spellings.
   */
  const signatureAt = atQuery<WasmSignature | undefined>(nothing, (exp, line, col) => {
    // -1 is "nothing callable here"; 0 is a zero-parameter signature.
    const n = exp.sigAt(line, col);
    if (n < 0) return undefined;
    return {
      params: count(n).map((i) => ({
        name: rowText(exp, "sigParamName", i),
        type: rowText(exp, "sigParamType", i),
        dflt: rowText(exp, "sigParamDefault", i),
      })),
      ret: readString(exp.sigRetLen(), (j) => exp.sigRetCharAt(j)),
    };
  });

  /** The entry's names that are a record field's name too, in a literal or a pattern: `{ a }`. */
  const shorthandsAt = fileQuery<WasmRange[]>(() => [], (exp, source) =>
    count(exp.symCount())
      .filter((i) => exp.symOccModuleAt(i) === 0 && (exp.symIsDecl(i) & 2) !== 0)
      .map((i) => occRange(exp, i, source)));

  /** Every identifier of the entry with a known binding kind. */
  const tokensAt = fileQuery<WasmToken[]>(() => [], (exp, source) =>
    count(exp.tokCount())
      // The table spans every committed module; module 0 is this document.
      .filter((i) => exp.symOccModuleAt(i) === 0 && exp.tokBindKindAt(i) >= 0)
      .map((i) => ({
        ...spanOf(source, exp.tokSpanStartLine(i), exp.tokSpanStartCol(i), exp.tokSpanEndCol(i)),
        bindKind: exp.tokBindKindAt(i),
        isDecl: (exp.symIsDecl(i) & 1) === 1,
      }))
      .filter((t) => t.length > 0));

  /** Every member-access property name, classified by its type. */
  const memberTokensAt = fileQuery<WasmMemberToken[]>(() => [], (exp, source) =>
    count(exp.memberCount())
      .map((i) => ({
        ...spanOf(source, exp.memberLineAt(i), exp.memberColAt(i), exp.memberColAt(i) + exp.memberLenAt(i)),
        isMethod: exp.memberIsMethodAt(i) === 1,
        isGetter: exp.memberIsGetterAt(i) === 1,
      }))
      .filter((t) => t.length > 0));

  /** The user bindings visible at the cursor; builtins, imports and types are not included. */
  const scopeAt = atQuery<WasmScopeBinding[]>(() => [], (exp, line, col) =>
    count(exp.scopeAt(line, col)).map((i) => {
      const exact = parseExactConst(rowText(exp, "scopeConst", i));
      return {
        name: rowText(exp, "scopeName", i),
        kind: exp.scopeKindAt(i),
        type: rowText(exp, "scopeType", i),
        doc: rowText(exp, "scopeDoc", i) || undefined,
        ...(exact ? { exact } : {}),
      };
    }));

  /** The `type` names offerable anywhere in the file. */
  const typeNamesAt = fileQuery<WasmTypeName[]>(() => [], (exp) =>
    count(exp.typeScan()).map((i) => ({
      name: rowText(exp, "typeScanName", i),
      detail: rowText(exp, "typeScanDetail", i),
      doc: rowText(exp, "typeScanDoc", i) || undefined,
    })));

  /**
   * The fields or `string` methods of the receiver at the cursor. The caller strips the trailing
   * `.` (the parser is not error-tolerant there) and points at the receiver name.
   */
  const memberCompletionsAt = atQuery<WasmMemberCompletion[]>(() => [], (exp, line, col) =>
    count(exp.memberScanAt(line, col)).map((i) => ({
      name: rowText(exp, "memberScanName", i),
      detail: rowText(exp, "memberScanType", i),
      isMethod: exp.memberScanIsFn(i) === 1,
      isGetter: exp.memberScanIsGetter(i) === 1,
      doc: rowText(exp, "memberScanDoc", i) || undefined,
    })));

  /**
   * The `self`-functions the receiver at the cursor dispatches to, from every module of the graph,
   * imported or not. Takes the source `ufcsProbeSource` writes.
   */
  const ufcsCandidatesAt = atQuery<WasmUfcsCandidate[]>(() => [], (exp, line, col) => {
    const rows = count(exp.ufcsScanAt(line, col));
    const keyOf = graphOf(exp);
    return rows
      // Another module's function must be exported, or the import written for it is refused.
      .filter((i) => exp.ufcsScanModuleAt(i) === 0 || exp.ufcsScanExportedAt(i) === 1)
      .map((i) => ({
        name: rowText(exp, "ufcsScanName", i),
        detail: rowText(exp, "ufcsScanDetail", i),
        moduleKey: keyOf[exp.ufcsScanModuleAt(i)] ?? "",
        doc: rowText(exp, "ufcsScanDoc", i) || undefined,
      }));
  });

  /** The inferred type at each unannotated declaration; the caller filters annotated ones and the range. */
  const inlayHintsAt = fileQuery<WasmInlayCandidate[]>(() => [], (exp, source) => {
    const cols = columnMap(source);
    return count(exp.inlayScan())
      .filter((i) => exp.inlayModuleAt(i) === 0 && exp.inlayTypeLen(i) > 0)
      .map((i) => ({
        kind: exp.inlayKindAt(i),
        line: exp.inlayLineAt(i),
        col: cols.toUtf16(lspLineOf(exp.inlayLineAt(i)), exp.inlayColAt(i)),
        type: rowText(exp, "inlayType", i),
      }));
  });

  // One row of the export table (`exp`) or the re-export table (`reExp`), its columns in `text`.
  const exportRow = (exp: Exports, table: "exp" | "reExp", i: number, text: string | undefined): WasmModuleExport => {
    const at = (line: number, col: number) => columnMap(text).toUtf16(lspLineOf(line), col);
    const field = (name: string) => exp[table + name](i);
    return {
      name: rowText(exp, `${table}Name`, i),
      declLine: field("DeclLineAt"),
      declCol: at(field("DeclLineAt"), field("DeclColAt")),
      kwLine: field("KwLineAt"),
      kwCol: at(field("KwLineAt"), field("KwColAt")),
      origin: table === "exp" ? "" : rowText(exp, "reExpKey", i),
    };
  };

  // The resolved, named imports of the entry module: bare and unresolved ones are left out.
  const entryImports = (exp: Exports) =>
    count(exp.impCount())
      .filter((i) => exp.impModAt(i) === 0)
      .map((i) => ({
        key: rowText(exp, "impKey", i),
        name: rowText(exp, "impName", i),
        local: rowText(exp, "impLocal", i),
      }))
      .filter((m) => m.key !== "" && m.name !== "");

  /**
   * The module key `spec` names from `fromKey` per the compiler's resolver, or `""` for a
   * refused specifier or a `root:` path whose importer has no staged root.
   */
  const resolveSpecifier = (spec: string, fromKey: string): string => {
    const exp = usable();
    if (exp === undefined) return "";
    stageRoot(exp, fromKey);
    pushString(exp.resolveSpecPush, spec);
    pushString(exp.resolveFromPush, fromKey);
    return readString(exp.resolveRun(), (j) => exp.resolveKeyAt(j));
  };

  /** The entry's own exports and resolved imports, for the unused-export pass. */
  const moduleSurface = (source: string, entryKey: string): WasmModuleSurface => {
    const exp = alone();
    if (exp === undefined) return { exports: [], imports: [] };
    if (beside !== undefined) stageRoot(exp, entryKey);
    // Commit the entry alone so `modScan` fills its tables; no dependency fetch is needed. The
    // one-module table is not a reusable staging.
    if (staged?.exp === exp) staged = undefined;
    exp.modReset();
    pushString(exp.modKeyPush, entryKey);
    pushString(exp.modSrcPush, source);
    exp.modCommit(1);
    // This push is what the seed's cache now holds for `entryKey`.
    if (exp === serving) pushedFor(exp).set(entryKey, { text: source, bytes: utf8Length(source) });

    const exports = count(exp.expCount())
      .filter((i) => exp.expModAt(i) === 0)
      .map((i) => exportRow(exp, "exp", i, source));
    // A name both declared and re-exported keeps its declaration entry.
    const seen = new Set(exports.map((e) => e.name));
    for (const i of count(exp.reExpCount())) {
      if (exp.reExpModAt(i) !== 0) continue;
      const row = exportRow(exp, "reExp", i, source);
      if (seen.has(row.name)) continue;
      seen.add(row.name);
      if (row.origin !== "") exports.push(row); // an unresolved specifier names no origin
    }
    return { exports, imports: entryImports(exp) };
  };

  /** Where the export `name` of module `key` is declared, through any modules that re-export it. */
  const exportNamed = async (key: string, name: string, read: ModuleReader): Promise<WasmDefinitionSite | undefined> => {
    const readModule = wrapReader ? wrapReader(read) : read;
    for (const seen = new Set<string>(); !seen.has(`${key} ${name}`);) {
      seen.add(`${key} ${name}`);
      const source = await readModule(key);
      const { exports, imports } = source === undefined ? { exports: [], imports: [] } : moduleSurface(source, key);
      const found = exports.find((e) => e.name === name);
      if (found === undefined) return undefined;
      if (found.origin === "") {
        const { declLine, declCol } = found;
        const at = (character: number) => ({ line: lspLineOf(declLine), character });
        return { key, exportedName: name, declLine, declCol, range: { start: at(declCol), end: at(declCol + name.length) } };
      }
      const from = imports.find((i) => i.local === name && i.key === found.origin);
      if (from === undefined) return undefined;
      ({ key, name } = from);
    }
    return undefined;
  };

  // The error-tier diagnostics `checkSrc` and `compileSrc` share. Lines are 1-based (0 is
  // positionless), columns 0-based; the end column counts from `diagEndLine`.
  const readDiags = (exp: Exports, source: string): VLDiagnostic[] => {
    const total = exp.diagCount();
    // Type diagnostics in module order, each module's in raise order, so armed and unarmed
    // checks publish the same list. A row with no key keeps its place.
    const rows = count(total);
    const key = rows.map((i) => exp.diagOrderKey(i));
    for (let lo = 0; lo < total;) {
      let hi = lo;
      while (hi < total && key[hi] >= 0) hi++;
      const run = rows.slice(lo, hi).sort((a, b) => key[a] - key[b] || a - b);
      rows.splice(lo, run.length, ...run);
      lo = hi + 1;
    }
    const diags = rows.map((i): VLDiagnostic => {
      const line = exp.diagLine(i);
      const col = exp.diagCol(i);
      const endLine = Math.max(exp.diagEndLine(i), line);
      // The `col` floor holds only within one line: a span ending on a later line ends at any
      // column of that line.
      const endCol = endLine > line ? exp.diagEndCol(i) : Math.max(exp.diagEndCol(i), col);
      // A dependency's diagnostic carries its own module's columns.
      const text = moduleText(exp, source, exp.diagModule(i));
      const code = rowText(exp, "diagCode", i);
      const dataLen = exp.diagDataLen(i);
      return {
        message: rowText(exp, "diagMsg", i),
        severity: "error",
        source: "vl",
        ...(code === "" ? {} : { code }),
        ...(dataLen > 0
          ? { data: decodeDiagData(readBytes(dataLen, (j) => exp.diagDataByte(i, j))) }
          : {}),
        range: seedRange(text, line, col, endLine, endCol),
      };
    });
    return diags.concat(readFindings(exp, source));
  };

  // The checker's finding table: the entry module's warnings, infos and hints whose condition
  // reads a checked fact, each with the severity its code gives in the seed.
  const readFindings = (exp: Exports, source: string): VLDiagnostic[] =>
    count(exp.rcoalCount())
      .filter((i) => exp.rcoalModuleAt(i) === 0 && exp.findingSevLen(i) > 0)
      .map((i) => {
        const line = exp.rcoalLineAt(i);
        return {
          message: rowText(exp, "rcoalMsg", i),
          severity: asSeverity(rowText(exp, "findingSev", i)),
          source: "vl",
          code: rowText(exp, "rcoalCode", i),
          range: seedRange(source, line, exp.rcoalColAt(i), line, exp.rcoalEndAt(i)),
        };
      });

  /** Diagnostics for `source` as the entry module at `entryKey`. */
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
    try {
      await ensurePrepared(exp, source, entryKey, read, true);
    } catch (err) {
      const told = await chainDiags(err, source, entryKey, read);
      if (told === undefined) {
        checkedGraph = [];
        throw err;
      }
      return told;
    }
    checkedGraph = stagedGraph(exp);
    return readDiags(exp, source);
  };

  // Kept with the check, because another file may be staged by the time that `checkGraph` is asked.
  let checkedGraph: string[] = [];
  const stagedGraph = (exp: Exports): string[] =>
    staged?.exp !== exp ? [] : [...new Set([...graphOf(exp), ...staged.led])];

  // What `chainDiags` answered for the error it saw last.
  let toldOver: { err: unknown; diags: VLDiagnostic[] | undefined; graph: string[] } | undefined;
  /**
   * What to tell of `source` after `err` stopped the compiler on it: its longest chain of `else if`s or `match`
   * arms, where the stack ran out and there is a long one. Else undefined, and `err` stands. A new instance
   * looks for the chain, because the one that stopped may hold half of anything.
   */
  const chainDiags = async (
    err: unknown,
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<VLDiagnostic[] | undefined> => {
    if (beside === undefined || !ranOutOfStack(err)) return undefined;
    if (toldOver !== undefined && toldOver.err === err) {
      checkedGraph = toldOver.graph;
      return toldOver.diags;
    }
    giveUp(err);
    checkedLast = staged = undefined;
    const exp = usable();
    // With no instance yet, the next check asks again.
    if (exp === undefined) return undefined;
    let diags: VLDiagnostic[] | undefined;
    try {
      await checkMended(await ensureStaged(exp, source, entryKey, read), (now) => {
        if (staged !== now) throw err;
        exp.setChainsOnly(1);
        try {
          diags = exp.checkSrcSym() === 2 ? readDiags(exp, source) : undefined;
          checkedGraph = stagedGraph(exp);
        } finally {
          exp.setChainsOnly(0);
        }
      }, false);
    } catch (again) {
      // Another staging took the instance, so the next check may ask again.
      if (again === err) return undefined;
      // This instance stopped too. The first error is the one to tell.
      broken = exp;
    }
    toldOver = { err, diags, graph: checkedGraph };
    return diags;
  };

  /** The module keys of the program staged last, entry first. */
  const lastGraph = (): string[] => {
    const exp = usable();
    return exp === undefined ? [] : stagedGraph(exp);
  };

  /** Those of the program that the last `check` answered for, whatever is staged since; none where it threw. */
  const checkGraph = (): string[] => checkedGraph;

  /**
   * Emit the name and `vl-src` sections in the next `compile` (`--names`). Off by default so
   * keystroke compiles stay lean; a caller resolving traps to source lines turns it on.
   */
  const setEmitNames = (on: boolean): void => {
    usable()?.setEmitNames(on ? 1 : 0);
  };

  /**
   * Test only: refuse `__vl_test_emit_refusal__` / `__vl_test_emit_refusal_decl__` at emit
   * in the next `compile` (`vl check --test-emit-refusal`).
   */
  const setTestEmitRefusal = (on: boolean): void => {
    const exp = usable();
    if (exp === undefined && on) throw new Error("setTestEmitRefusal: no usable seed");
    exp?.setTestEmitRefusal(on ? 1 : 0);
  };

  /** Compile the next `compile` for `-O`; its bytes go on to `optimizeModule` (`compiler/optHost.ts`). */
  const setOptimized = (on: boolean): void => {
    usable()?.setOptimized(on ? 1 : 0);
  };

  /**
   * Compile `source` as the entry at `entryKey` with `compileSrc` (the `vl build` path), plus its
   * error-tier diagnostics. `bytes` is undefined when no module was produced. The module uses the
   * standard VL host-import ABI.
   */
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
    let status: number; // 0 ok; 1 lex/parse; 2 type; 3 emit
    try {
      status = exp.compileSrc();
    } catch (err) {
      const told = await chainDiags(err, source, entryKey, read);
      if (told === undefined) throw err;
      return { bytes: undefined, diagnostics: told };
    }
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

  // The instance for a pass over one text.
  const alone = (): Exports | undefined => {
    const exp = usable();
    return exp === undefined || beside === undefined ? exp : beside();
  };

  // Stage `source` alone for a pass that never resolves imports. `parses` is whether the pass
  // re-parses into the shared arena, so the staging it leaves owes a check again.
  const stageText = (source: string, parses: boolean, over = alone()): Exports | undefined => {
    const exp = over;
    if (exp === undefined) return undefined;
    if (staged !== undefined && staged.exp === exp) {
      if (staged.source !== source) staged = undefined;
      else if (parses) staged.checked = false;
    }
    pushSource(exp, source);
    return exp;
  };

  /** `source` reprinted by `formatSrc`, or undefined on a parse error. */
  const formatSrc = (source: string): string | undefined => {
    const exp = stageText(source, true);
    const len = exp?.formatSrc() ?? -1;
    return exp === undefined || len < 0 ? undefined : readString(len, (j) => exp.fmtByteAt(j));
  };

  // The end column for a finding whose `lintEnd` does not pass its start: the identifier
  // (or one char) starting at `col` on `line`, so the squiggle is visible and a quick-fix
  // range overlaps the cursor.
  const wordEndCol = (source: string, line: number, col: number): number => {
    const text = source.split("\n")[line] ?? "";
    return col + (/^\w+/.exec(text.slice(col))?.[0].length ?? 1);
  };

  // Lint codes whose span is dead code, tagged `unnecessary` so editors fade it. The lint
  // store has no tag field.
  const UNNECESSARY_CODES = new Set([
    "unused-import",
    // A repeated specifier binds nothing new: dead in the same sense.
    "duplicate-import",
    "unused-variable",
    "unused-function",
    "constant-condition",
    "unreachable-code",
    "unused-pure-expression",
  ]);

  /** The lint pass (`lint.vl`) over `source`, each finding with its `code` and severity. Parse-only. */
  const lint = (source: string, over = alone()): VLDiagnostic[] => {
    const exp = stageText(source, true, over);
    if (exp === undefined) return [];
    return count(exp.lintSrc()).map((i) => { // -1 is a parse error: no rows
      const code = rowText(exp, "lintCode", i);
      const line = exp.lintLine(i);
      const range = seedRange(source, line, exp.lintCol(i), line, exp.lintEnd(i));
      if (line > 0 && exp.lintEnd(i) <= exp.lintCol(i)) {
        range.end.character = wordEndCol(source, range.start.line, range.start.character);
      }
      return {
        message: rowText(exp, "lintMsg", i),
        severity: asSeverity(rowText(exp, "lintSev", i)),
        source: "vl",
        code: code === "" ? undefined : code,
        tags: UNNECESSARY_CODES.has(code) ? ["unnecessary"] : undefined,
        range,
      };
    });
  };

  /** Whether `source` lexes and parses. */
  const parses = (source: string): boolean => (stageText(source, true)?.lintSrc() ?? 0) >= 0;

  /** The same for a text that the next questions are about, which the new core may read a part of. */
  const reads = async (source: string, entryKey: string, read: ModuleReader): Promise<boolean> => {
    const exp = usable();
    const near = exp === undefined ? 0 : await editOf(exp, source, entryKey, read);
    return near === 0 ? parses(source) : near === 1;
  };

  /**
   * `lint` with `source` staged as the entry of its graph, so a rule can see an imported
   * module's declarations. Shares the staging `check` reuses.
   */
  const lintInGraph = async (
    source: string,
    entryKey: string,
    read: ModuleReader,
  ): Promise<VLDiagnostic[]> => {
    const exp = usable();
    if (exp !== undefined) await ensureStaged(exp, source, entryKey, read);
    return lint(source, exp);
  };

  const scanTokens = (exp: Exports, source: string): Token[] => {
    const starts = lineStarts(source);
    const cols = columnMap(source);
    return count(exp.lexScan()).map((i): Token => {
      const line = lspLineOf(exp.lexLineAt(i));
      const start = { line, character: cols.toUtf16(line, exp.lexColAt(i)) };
      const from = starts[line] + start.character;
      const to = cols.past(from, exp.lexLenAt(i));
      const raw = source.slice(from, to);
      const kind = TOKEN_KINDS[exp.lexClassAt(i)];
      let endLine = line;
      while (endLine + 1 < starts.length && starts[endLine + 1] <= to) endLine++;
      return {
        kind,
        text: kind !== "string"
          ? raw
          : raw.includes("\\")
          ? readString(exp.lexValueLen(i), (j) => exp.lexValueByte(j))
          : raw.slice(1, -1),
        start,
        end: { line: endLine, character: to - starts[endLine] },
        from,
        to,
      };
    }).sort((a, b) => a.from - b.from);
  };

  // `scanTokens` over the staged `source`, with a `"` never closed ended at its line.
  const tokensOf = (exp: Exports, source: string): Token[] => {
    const toks = scanTokens(exp, source);
    const last = toks.filter((t) => t.kind !== "comment").at(-1);
    const lexeme = last === undefined ? "" : source.slice(last.from, last.to);
    if (last?.kind !== "string" && last?.kind !== "template" || /.["{]$/s.test(lexeme)) return toks;
    const open = toks.filter((t) => source[t.from] === '"' && t.from <= last.from).at(-1)!;
    const eol = /[\r\n]/.exec(source.slice(open.from));
    if (eol === null) return toks;
    const blank = source.slice(0, open.from) + " ".repeat(eol.index) + source.slice(open.from + eol.index);
    return tokensOf(stageText(blank, false)!, blank);
  };

  // One edit asks for the same text several times: folds, colours, hints, the open call. The next one
  // differs from it in a line or so.
  type Scanned = { exp: Exports; source: string; toks: readonly Token[] };
  let lastTokens: Scanned | undefined;
  let lastFile: Scanned | undefined;

  /**
   * Every token of `source` in order, comments included. Lexing only, so synchronous and good
   * mid-edit: a `"` never closed ends at its own line instead of taking the rest of the file.
   */
  const tokens = (source: string): readonly Token[] => {
    const now = alone();
    if (lastTokens !== undefined && lastTokens.exp === now && lastTokens.source === source) return lastTokens.toks;
    if (now === undefined) return [];
    const near = source.length >= FILE && lastFile?.exp === now
      ? retokenized(lastFile.source, lastFile.toks, source, (part) => scanTokens(stageText(part, false)!, part))
      : undefined;
    lastTokens = { exp: now, source, toks: near ?? tokensOf(stageText(source, false)!, source) };
    if (source.length >= FILE) lastFile = lastTokens;
    return lastTokens.toks;
  };

  /**
   * Declaration and block extents with their enclosing rows, for nested symbols and folding.
   * Parse-only, so a file mid-edit still outlines up to the parse error.
   */
  const declExtentsAt = (source: string): WasmExtent[] => {
    const exp = stageText(source, true);
    if (exp === undefined) return [];
    return count(exp.extentScan()).map((i) => {
      const at = seedRange(source, exp.extentHdrLineAt(i), exp.extentHdrColAt(i), exp.extentHdrLineAt(i), 0);
      return {
        kind: EXTENT_KINDS[exp.extentKindAt(i)],
        name: rowText(exp, "extentName", i),
        parent: exp.extentParentAt(i),
        header: at.start,
        range: seedRange(
          source,
          exp.extentStartLineAt(i),
          exp.extentStartColAt(i),
          exp.extentEndLineAt(i),
          exp.extentEndColAt(i),
        ),
      };
    });
  };

  /**
   * Invalidate the staging memo because a reader answer may have moved: an entry's own
   * text is unchanged when a dependency changes. The host calls this on any buffer change,
   * after the workspace pass, and when a closed document falls back to disk.
   */
  const bumpReaderGeneration = (): void => {
    readerGeneration++;
  };

  /** Whole-graph checks run so far; tests use it to prove the memo is live. */
  const graphCheckCount = (): number => graphChecks;

  /**
   * Module commits so far, split by whether the source crossed the boundary (`pushed`) or the
   * seed already held it (`cached`). Re-staging after an entry edit pushes one module.
   */
  const stagingCounts = (): { pushed: number; cached: number } => ({
    pushed: pushedCommits,
    cached: cachedCommits,
  });

  /** The compiler's builtin type names and functions, a fixed set. */
  const builtinCompletions = (): WasmBuiltin[] => {
    const exp = usable();
    return exp === undefined ? [] : count(exp.builtinScan()).map((i) => ({
      name: rowText(exp, "builtinName", i),
      kind: exp.builtinKindAt(i),
      detail: rowText(exp, "builtinType", i),
    }));
  };

  // Gives up the instance that threw `err`, once per error: `ensurePrepared` repeats one without running.
  let gaveUpOver: unknown;
  const giveUp = (err: unknown): void => {
    if (err !== gaveUpOver) broken = serving;
    gaveUpOver = err;
  };
  // `query`, giving up the instance it ran on when it throws.
  const guarded = <A extends unknown[], R>(query: (...args: A) => R) => (...args: A): R => {
    const failed = (err: unknown): never => {
      giveUp(err);
      throw err;
    };
    try {
      const answer = query(...args);
      return answer instanceof Promise ? answer.catch(failed) as R : answer;
    } catch (err) {
      return failed(err);
    }
  };

  // `query`, once those before it have answered. Two that stage files at once would mix their modules in the instance.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <A extends unknown[], R>(query: (...args: A) => Promise<R>) => (...args: A): Promise<R> => {
    const answer = last.then(() => query(...args));
    last = answer.catch(() => {});
    return answer;
  };

  const queries = {
    check: inTurn(check),
    compile: inTurn(compile),
    setEmitNames,
    setTestEmitRefusal,
    setOptimized,
    definitionSiteAt,
    occurrencesAt,
    referencesAt,
    referencesInEntry,
    bindingsAt,
    /** The hover type under the cursor (a binding's, a member's, else a type name's), as `vl type` prints it. */
    hoverTypeAt: textQuery("hoverTypeStr"),
    constAt,
    signatureAt,
    /** The `///` block directly above the declaration the name under the cursor resolves to (D9.11). */
    docAt: textQuery("doc"),
    expectedAt,
    tokensAt,
    memberTokensAt,
    shorthandsAt,
    tokens,
    declExtentsAt,
    builtinCompletions,
    inlayHintsAt,
    scopeAt,
    typeNamesAt,
    memberCompletionsAt,
    ufcsCandidatesAt,
    moduleSurface,
    exportNamed,
    resolveSpecifier,
    formatSrc,
    lint,
    parses,
    reads,
    /** Whether the new core answers. */
    asksCore: () => beside !== undefined,
    /** What module `key`, held beside the program, exports: the new core's alone to answer. */
    exportsAt: coreQueries.exportsAt,
    lintInGraph: inTurn(lintInGraph),
    bumpReaderGeneration,
    graphCheckCount,
    stagingCounts,
    lastGraph,
    checkGraph,
    ...(beside === undefined ? {} : coreQueries),
  };
  return Object.fromEntries(
    Object.entries(queries).map(([name, query]) => [name, guarded(query as (...args: unknown[]) => unknown)]),
  ) as typeof queries;
};

export type WasmChecker = ReturnType<typeof createWasmChecker>;

/** A checker over one instance from `make`, and over a second one where the new core answers. */
export const checkerOver = (
  make: () => Exports,
  named?: string,
  wrapReader?: (read: ModuleReader) => ModuleReader,
  besideKeys?: () => string[],
): WasmChecker => {
  const serving = make();
  let second: Exports | undefined;
  const beside = () => {
    if (second === undefined) nameCore(second = make(), named);
    return second;
  };
  return createWasmChecker(
    () => serving,
    wrapReader,
    undefined,
    undefined,
    false,
    nameCore(serving, named) ? beside : undefined,
    besideKeys,
  );
};
