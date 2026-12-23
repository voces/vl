// LSP features over the shared `WasmChecker`, as pure functions of the document
// text and a `FeatureContext`. `server.ts` is transport: it fetches the document,
// calls in here and maps the result onto the protocol's shapes. A feature moves
// here when it has no connection or document-store dependency; the playground
// adapter can then call the same function.
//
// Imports no `vscode-languageserver` runtime values, so the module loads in the
// playground bundle and under Node.

import type { ModuleReader } from "../../compiler/coreTypes.ts";
import {
  type FixableDiagnostic,
  fixableDiagnosticsForRange,
  quickFixesForDiagnostic,
  ufcsImportFixes,
  ufcsImportModules,
  ufcsMissingImportAt,
} from "./codeActions.ts";
import {
  lineAt,
  removeCharAt,
  type StdSurfaceCache,
  stdExportSurfaces,
  wordAt,
  wordEndingBefore,
} from "./editorText.ts";
import { foldingRanges, type VlFoldingKind } from "./folding.ts";
import {
  crossFileReferences,
  type OpenDocument,
  type UnusedExportUseMap,
  workspaceTexts,
} from "./moduleGraph.ts";
import {
  invalidNewNameReason,
  keepFieldNames,
  planRenameAt,
  type RenamePlan,
  renameEdits,
  renameHazard,
} from "./rename.ts";
import { callSiteAt, repairedSource, signatureLabel } from "./signatureHelp.ts";
import {
  builtinCompletionsFromWasm,
  type Completion,
  docMarkdown,
  type DocumentHighlightSpan,
  documentHighlights,
  exactConstHover,
  exportRefLenses,
  inlayHintsFromWasm,
  keywordCompletions,
  type LspRange,
  memberCompletionsFromWasm,
  nestedDocumentSymbols,
  organizeImportEdits,
  type OutlineNode,
  refCountLensTitle,
  scopeCompletionsFromBindings,
  semanticTokensDataFromWasm,
  snippetCompletions,
  type SourceText,
  stdAutoImportCompletions,
  type StdExportCandidate,
  type TypeInlayHint,
  typeCompletionsFromWasm,
  typeLabelDetail,
  ufcsCompletions,
  type UfcsProbeModule,
  ufcsProbeSource,
  withEffects,
} from "./typeFeatures.ts";
import { importStatements } from "./tokens.ts";
import type { WasmChecker } from "./wasmChecker.ts";

/**
 * A protocol `FoldingRange` (lines only; see `folding.ts` for why no columns).
 * `kind` is the protocol's own string: `FoldingRangeKind.Comment` is "comment"
 * and `FoldingRangeKind.Imports` is "imports", which `VlFoldingKind` mirrors.
 */
export type FeatureFoldingRange = {
  startLine: number;
  endLine: number;
  kind?: VlFoldingKind;
};

/** Foldable regions of `text`; none before a seed loads. */
export const foldingRangesAt = (
  text: string,
  checker: Pick<WasmChecker, "declExtentsAt" | "tokens"> | undefined,
): FeatureFoldingRange[] => {
  if (checker === undefined) return [];
  const extents = checker.declExtentsAt(text)
    .map((e) => ({ headerLine: e.header.line, endLine: e.range.end.line }));
  return foldingRanges(checker.tokens(text), extents);
};

// ---- the request context ----------------------------------------------------

/** A 0-based line and character, the protocol's position. */
export type FeaturePosition = { line: number; character: number };

/**
 * What a seed-backed feature reads besides the document text: the checker, the
 * document's module key, the reader that resolves its imports, and the host's log.
 * A checker query that rejects is logged here and answered as "no result".
 */
export type FeatureContext = {
  checker: WasmChecker;
  entryKey: string;
  reader: ModuleReader;
  log: (msg: string) => void;
};

/**
 * The workspace a cross-module feature crawls: the document's own URI, every open
 * buffer, and the capped on-disk file list. The two lists are thunks because a
 * single-file answer never needs them.
 */
export type FeatureWorkspace = {
  uri: string;
  openDocs: () => OpenDocument[];
  diskFiles: () => string[];
};

/** The markdown fence info string: the language id the extension registers. */
export const VL_LANGUAGE_ID = "vl";

// `query`'s answer, or `none` with a log line when it rejects.
const ask = <T, N>(ctx: FeatureContext, query: Promise<T>, none: N): Promise<T | N> =>
  query.catch((err) => {
    ctx.log(`[wasm-checker] query failed: ${err?.stack ?? err}`);
    return none;
  });

// ---- go-to-definition (D2) --------------------------------------------------

/** A definition target: `key` names the declaring module when it is not this one. */
export type DefinitionTarget = { key?: string; range: LspRange };

/**
 * The declaration the name at `pos` resolves to, as the checker resolved that site (a method
 * call names its receiver's candidate). Off a tracked binding, such as an import specifier, an
 * imported name answers with the exporting module's declaration; member properties never do.
 */
export const definitionAt = async (
  text: string,
  pos: FeaturePosition,
  ctx: FeatureContext,
): Promise<DefinitionTarget | null> => {
  const { checker, entryKey, reader } = ctx;
  const site = await ask(
    ctx,
    checker.definitionSiteAt(text, entryKey, reader, pos.line, pos.character),
    undefined,
  );
  if (site) return site.key === entryKey ? { range: site.range } : { key: site.key, range: site.range };
  const at = wordAt(text, pos);
  if (at === undefined || at.member) return null;
  const sources = await ask(ctx, checker.importedNameSources(text, entryKey, reader), undefined);
  const s = sources?.[at.word];
  if (s === undefined) return null;
  const line = Math.max(0, s.declLine - 1);
  return {
    key: s.key,
    range: {
      start: { line, character: s.declCol },
      end: { line, character: s.declCol + s.exportedName.length },
    },
  };
};

// ---- find references --------------------------------------------------------

/** One occurrence, in the document `uri`. */
export type FeatureLocation = { uri: string; range: LspRange };

/**
 * Every occurrence of the binding at `pos`. The checker answers single-file; on a
 * miss the symbol may be cross-module, and the open buffers plus the capped disk
 * crawl are searched for it by name, unless it is a member property, which a name
 * does not identify. Null when neither finds anything.
 */
export const referencesAt = async (
  text: string,
  pos: FeaturePosition,
  includeDeclaration: boolean,
  ctx: FeatureContext,
  workspace: FeatureWorkspace,
): Promise<FeatureLocation[] | null> => {
  const { checker, entryKey, reader } = ctx;
  const localRefs = await ask(
    ctx,
    checker.referencesAt(text, entryKey, reader, pos.line, pos.character, includeDeclaration),
    [],
  );
  if (localRefs.length > 0) {
    return localRefs.map((range) => ({ uri: workspace.uri, range }));
  }
  const at = wordAt(text, pos);
  if (at === undefined || at.member) return null;
  const crossRefs = await ask(
    ctx,
    crossFileReferences(
      at.word,
      text,
      entryKey,
      workspace.openDocs(),
      reader,
      checker,
      includeDeclaration,
      workspace.diskFiles(),
      pos,
    ),
    undefined,
  );
  return crossRefs ?? null;
};

// ---- document highlights (D9.1) ---------------------------------------------

/** Same-file occurrences of the symbol at `pos`, the declaration as a write and the rest as reads. */
export const documentHighlightsAt = async (
  text: string,
  pos: FeaturePosition,
  ctx: FeatureContext,
): Promise<DocumentHighlightSpan[] | null> => {
  const { checker, entryKey, reader } = ctx;
  const found = await ask(
    ctx,
    checker.occurrencesAt(text, entryKey, reader, pos.line, pos.character),
    [],
  );
  return found.length === 0 ? null : documentHighlights(found);
};

// ---- document symbols (D9.3) ------------------------------------------------

/** The outline, nested by declaration extent. */
export const documentSymbolsAt = (text: string, { checker, entryKey }: FeatureContext): OutlineNode[] =>
  nestedDocumentSymbols(
    checker.declExtentsAt(text),
    new Set(checker.moduleSurface(text, entryKey).exports.map((e) => e.name)),
  );

// ---- signature help (D9.10) -------------------------------------------------

/**
 * The signature of the call around a position. `parameters` are offset pairs into
 * `label`; `activeParameter` is unclamped, so a surplus argument highlights nothing.
 */
export type FeatureSignature = {
  label: string;
  parameters: [number, number][];
  activeParameter: number;
};

/**
 * Signature help: `callSiteAt` finds the call and argument lexically, the checker
 * answers the callee's parameters. The buffer as written is asked first, the
 * missing-`)` repair only when that has no answer.
 */
export const signatureHelpAt = async (
  text: string,
  pos: FeaturePosition,
  ctx: FeatureContext,
): Promise<FeatureSignature | null> => {
  const { checker, entryKey, reader } = ctx;
  const site = callSiteAt(checker.tokens(text), pos.line, pos.character);
  if (site === undefined) return null;
  const { line, character } = site.callee;
  const signature = (source: string) =>
    ask(ctx, checker.signatureAt(source, entryKey, reader, line, character), undefined);
  let sig = await signature(text);
  if (sig === undefined) {
    const repaired = repairedSource(text, pos.line, pos.character, site);
    if (repaired !== undefined) sig = await signature(repaired);
  }
  if (sig === undefined) return null;
  const { label, parameters } = signatureLabel(site.name, sig);
  return { label, parameters, activeParameter: site.activeArgument };
};

// ---- hover ------------------------------------------------------------------

// The `///` block as prose, then the code as a fenced `vl` block, then effects.
const hoverMarkdown = (code: string, doc?: string, effects?: string): string =>
  withEffects(docMarkdown(code, VL_LANGUAGE_ID, doc), effects);

/**
 * Hover markdown for the word at `pos`: an exact constant, else the seed's type
 * ladder (`hoverTypeAt`: a binding, a member, a `type` name or a builtin).
 */
export const hoverAt = async (
  text: string,
  pos: FeaturePosition,
  ctx: FeatureContext,
): Promise<string | null> => {
  const { checker, entryKey, reader } = ctx;
  const word = wordAt(text, pos)?.word;
  if (word === undefined) return null;
  const at = [text, entryKey, reader, pos.line, pos.character] as const;
  const doc = await ask(ctx, checker.docAt(...at), undefined);
  const exact = await ask(ctx, checker.constAt(...at), undefined);
  if (exact) {
    const { code, note } = exactConstHover(word, exact);
    return hoverMarkdown(code, doc, note);
  }
  // The seed's whole type ladder, printed as given: `vl type` prints the same answer.
  const t = await ask(ctx, checker.hoverTypeAt(...at), undefined);
  if (!t) return null;
  return hoverMarkdown(`${word}: ${t}`, doc, await ask(ctx, checker.effectsAt(...at), undefined));
};

// ---- inlay hints (D6) -------------------------------------------------------

/** Inferred-type hints for the un-annotated declarations inside `range`. */
export const inlayHintsAt = async (
  text: string,
  range: LspRange,
  ctx: FeatureContext,
): Promise<TypeInlayHint[]> => {
  const { checker, entryKey, reader } = ctx;
  const candidates = await ask(ctx, checker.inlayHintsAt(text, entryKey, reader), []);
  return inlayHintsFromWasm(candidates, range, checker.tokens(text));
};

// ---- semantic tokens (D5) ---------------------------------------------------

/**
 * The whole document's delta-encoded semantic-token data: identifiers by resolved
 * binding kind, member names, and the lexical layer. A slice whose query fails
 * contributes nothing.
 */
export const semanticTokensAt = async (
  text: string,
  ctx: FeatureContext,
): Promise<number[]> => {
  const { checker, entryKey, reader } = ctx;
  const idents = await ask(ctx, checker.tokensAt(text, entryKey, reader), []);
  const members = await ask(ctx, checker.memberTokensAt(text, entryKey, reader), []);
  return semanticTokensDataFromWasm(idents, checker.tokens(text), members);
};

// ---- rename -----------------------------------------------------------------

/** A request the feature refuses, with the sentence the editor shows. */
export type FeatureRefusal = { error: string };

/** A text edit in the protocol's shape. */
export type FeatureTextEdit = { range: LspRange; newText: string };

/**
 * The span and current name a rename at `pos` would replace. `isStdDecl` says
 * which declaring module keys are std, whose names are refused. Null when the
 * cursor is on nothing renameable.
 */
export const prepareRenameAt = async (
  text: string,
  pos: FeaturePosition,
  ctx: FeatureContext,
  isStdDecl: (key: string) => boolean,
): Promise<{ range: LspRange; placeholder: string } | FeatureRefusal | null> => {
  const plan = await renamePlan(text, pos, ctx, isStdDecl);
  if (plan === undefined) return null;
  if (plan.kind === "refused") return { error: plan.reason };
  return { range: plan.range, placeholder: plan.word };
};

/**
 * The edits renaming the symbol at `pos` to `newName`, by document URI. An export
 * rename searches the same workspace as find-references; a local one never reads it.
 */
export const renameAt = async (
  text: string,
  pos: FeaturePosition,
  newName: string,
  ctx: FeatureContext,
  workspace: FeatureWorkspace,
  isStdDecl: (key: string) => boolean,
): Promise<{ changes: Record<string, FeatureTextEdit[]> } | FeatureRefusal | null> => {
  const badName = invalidNewNameReason(newName);
  if (badName !== undefined) return { error: badName };
  const plan = await renamePlan(text, pos, ctx, isStdDecl);
  if (plan === undefined) return null;
  if (plan.kind === "refused") return { error: plan.reason };
  const openDocs = workspace.openDocs();
  const diskFiles = workspace.diskFiles();
  const answer = await renameEdits(
    plan,
    newName,
    text,
    ctx.entryKey,
    workspace.uri,
    openDocs,
    diskFiles,
    ctx.reader,
    ctx.checker,
  );
  if ("error" in answer) return answer;
  const entry = { uri: workspace.uri, text };
  const texts = await workspaceTexts(ctx.entryKey, entry, openDocs, diskFiles, ctx.reader);
  const changes = await keepFieldNames(answer.changes, plan.word, texts, ctx.reader, ctx.checker);
  const hazard = await renameHazard(changes, plan.word, newName, texts, ctx.reader, ctx.checker);
  return hazard === undefined ? { changes } : { error: hazard };
};

const renamePlan = (
  text: string,
  pos: FeaturePosition,
  ctx: FeatureContext,
  isStdDecl: (key: string) => boolean,
): Promise<RenamePlan | undefined> =>
  ask(
    ctx,
    planRenameAt(text, ctx.entryKey, ctx.reader, ctx.checker, pos.line, pos.character, isStdDecl),
    undefined,
  );

// ---- completion (D3) --------------------------------------------------------

/** `text` as the import edits and quick fixes read it. */
export const sourceTextOf = (text: string, checker: Pick<WasmChecker, "tokens" | "formatSrc">): SourceText => {
  const tokens = checker.tokens(text);
  return { source: text, tokens, imports: importStatements(tokens), format: checker.formatSrc };
};

// Every std module, named by one of its exports, for the UFCS probe to import.
// Workspace modules are not probed: the probe would compile up to the crawl cap on
// every `.`, and the module declaring the receiver's type is already in the graph.
const ufcsProbeModules = (
  stdExports: Map<string, StdExportCandidate[]>,
): UfcsProbeModule[] =>
  [...stdExports].flatMap(([key, exports]) =>
    exports.length > 0 ? [{ key, anyExport: exports[0].name }] : []
  );

/**
 * Completions at `pos`. After a `.`: the receiver's fields, then the UFCS functions it
 * dispatches to (with an import edit when unimported). Elsewhere: builtins, scope bindings,
 * type names, unimported std exports, keywords and snippets. `stdCache` memoises std surfaces.
 */
export const completionsAt = async (
  text: string,
  pos: FeaturePosition,
  ctx: FeatureContext,
  stdCache: StdSurfaceCache,
): Promise<Completion[]> => {
  const { checker, entryKey, reader } = ctx;
  const file = sourceTextOf(text, checker);
  const stdExports = await stdExportSurfaces(checker, reader, reader, stdCache);
  const linePrefix = lineAt(text, pos.line).slice(0, pos.character);

  if (linePrefix[linePrefix.length - 1] === ".") {
    // The parser is not error-tolerant for `receiver.`, so the `.` is removed and a
    // bare-identifier receiver is resolved at its own position.
    const receiver = wordEndingBefore(linePrefix, linePrefix.length - 1);
    const dotCol = pos.character - 1;
    const members = receiver === null ? [] : await ask(
      ctx,
      checker.memberCompletionsAt(
        removeCharAt(text, pos.line, dotCol),
        entryKey,
        reader,
        pos.line,
        dotCol - receiver.length,
      ),
      [],
    );
    const fields = memberCompletionsFromWasm(members);
    const byName = new Set(fields.map((f) => f.name));
    // The receiver's UFCS functions, over the file's graph plus every std module.
    const probe = ufcsProbeSource(text, file.imports, ufcsProbeModules(stdExports), pos);
    const candidates = await ask(
      ctx,
      checker.ufcsCandidatesAt(probe.source, entryKey, reader, pos.line + probe.lineOffset, pos.character),
      [],
    );
    const taken = (name: string) => byName.has(name);
    return [...fields, ...ufcsCompletions(file, entryKey, candidates, taken, checker.resolveSpecifier)];
  }

  const bindings = await ask(
    ctx,
    checker.scopeAt(text, entryKey, reader, pos.line, pos.character),
    [],
  );
  const byName = new Map<string, Completion>();
  for (const c of builtinCompletionsFromWasm(checker.builtinCompletions())) {
    byName.set(c.name, c);
  }
  for (const c of scopeCompletionsFromBindings(bindings)) byName.set(c.name, c);
  // Type names never take a label a value already holds: at a use site the value is
  // what the author reaches for.
  const typeNames = await ask(ctx, checker.typeNamesAt(text, entryKey, reader), []);
  for (const c of typeCompletionsFromWasm(typeNames, (n) => byName.has(n))) {
    byName.set(c.name, c);
  }
  const autoImports = stdAutoImportCompletions(file, stdExports, (name) => byName.has(name));
  return [
    ...byName.values(),
    ...autoImports,
    ...keywordCompletions(false),
    ...snippetCompletions(false),
  ];
};

/**
 * Where a completion shows its type: once inline (`labelDetail`, a compact
 * `: <type>`) and once as markdown, the `///` prose above a fenced block
 * (`documentation`). An item with neither a type nor a doc gets neither.
 */
export const completionPresentation = (
  c: Completion,
): { labelDetail?: string; documentation?: string } => {
  const out: { labelDetail?: string; documentation?: string } = {};
  if (c.detail !== undefined) out.labelDetail = c.labelDetail ?? typeLabelDetail(c.detail);
  const documentation = docMarkdown(c.detail ?? "", VL_LANGUAGE_ID, c.doc);
  if (documentation !== "") out.documentation = documentation;
  return out;
};

// ---- document formatting (D4) -----------------------------------------------

/**
 * The whole document through the seed's formatter, as one full-range edit. No
 * edit when the text is already formatted, does not parse, or no seed loaded.
 */
export const formattingEditsAt = (
  text: string,
  checker: Pick<WasmChecker, "formatSrc"> | undefined,
): FeatureTextEdit[] => {
  const formatted = checker?.formatSrc?.(text);
  if (formatted === undefined || formatted === text) return [];
  const lines = text.split(/\r\n|\r|\n/);
  const end = { line: lines.length - 1, character: lines[lines.length - 1].length };
  return [{ range: { start: { line: 0, character: 0 }, end }, newText: formatted }];
};

// ---- code actions (B17, D9) -------------------------------------------------

const QUICK_FIX = "quickfix";
const ORGANIZE_IMPORTS = "source.organizeImports";

/** A code action in the protocol's shape, over the host's diagnostic type `D`. */
export type FeatureCodeAction<D> = {
  title: string;
  kind: typeof QUICK_FIX | typeof ORGANIZE_IMPORTS;
  diagnostics?: D[];
  isPreferred?: boolean;
  edit: { changes: Record<string, FeatureTextEdit[]> };
};

// A filter matches a kind equal to it or nested under it, per the protocol.
const kindMatchesOnly = (kind: string, only: string[] | undefined): boolean =>
  only === undefined ||
  only.some((k) => kind === k || kind.startsWith(k + "."));

/**
 * Quick fixes for the diagnostics over `range` (the client's, plus this host's `cached` ones
 * so the cursor need not sit on the exact range), then organize imports when it would change
 * something. `only` is the request's kind filter.
 */
export const codeActionsAt = <D extends FixableDiagnostic>(
  text: string,
  uri: string,
  range: LspRange,
  contextDiagnostics: D[],
  cached: () => D[],
  only: string[] | undefined,
  checker: Pick<WasmChecker, "lint" | "formatSrc" | "tokens"> | undefined,
): FeatureCodeAction<D>[] => {
  if (checker === undefined) return [];
  const file = sourceTextOf(text, checker);
  const actions: FeatureCodeAction<D>[] = [];
  if (kindMatchesOnly(QUICK_FIX, only)) {
    const known = cached();
    for (const diag of fixableDiagnosticsForRange(contextDiagnostics, known, range)) {
      const fixes = quickFixesForDiagnostic(file, diag);
      // The modules that can supply a missing UFCS import ride the diagnostic.
      const ufcsName = ufcsMissingImportAt(text, diag);
      if (ufcsName !== undefined) {
        fixes.push(...ufcsImportFixes(file, ufcsName, ufcsImportModules(diag, known)));
      }
      for (const fix of fixes) {
        actions.push({
          title: fix.title,
          kind: QUICK_FIX,
          diagnostics: [diag],
          isPreferred: fix.isPreferred,
          edit: { changes: { [uri]: fix.edits } },
        });
      }
    }
  }
  if (kindMatchesOnly(ORGANIZE_IMPORTS, only)) {
    const redundant = checker.lint(text)
      .filter((d) => d.code === "unused-import" || d.code === "duplicate-import")
      .map((d) => d.range);
    const edits = organizeImportEdits(file, redundant);
    if (edits.length > 0) {
      actions.push({
        title: "Organize imports",
        kind: ORGANIZE_IMPORTS,
        edit: { changes: { [uri]: edits } },
      });
    }
  }
  return actions;
};

// ---- code lens: export reference counts (D9.4) ------------------------------

/** What a lens carries from compute to resolve (`CodeLens.data`, JSON-safe). */
export type RefLensData = {
  uri: string;
  name: string;
  line: number; // 0-based decl-name line
  character: number; // 0-based decl-name col
  title: string;
};

/**
 * One "N refs" lens per export of `text`, counted from `useMap`, the unused-export
 * pass's last result. An export the pass has not counted yet gets no lens.
 */
export const codeLensesAt = (
  text: string,
  uri: string,
  ctx: FeatureContext,
  useMap: UnusedExportUseMap,
): { range: LspRange; data: RefLensData }[] => {
  const surface = ctx.checker.moduleSurface(text, ctx.entryKey);
  return exportRefLenses(surface.exports, useMap.get(ctx.entryKey)).map((l) => ({
    range: {
      start: { line: l.line, character: l.char },
      end: { line: l.line, character: l.char + l.length },
    },
    data: {
      uri,
      name: l.name,
      line: l.line,
      character: l.char,
      title: refCountLensTitle(l.count),
    },
  }));
};

/**
 * The locations behind a lens's count, found on click by the cross-file search
 * find-references uses, from the export's own document `text`. Empty when the
 * search fails.
 */
export const codeLensLocationsAt = async (
  data: RefLensData,
  text: string,
  ctx: FeatureContext,
  workspace: FeatureWorkspace,
): Promise<FeatureLocation[]> => {
  const refs = await ask(
    ctx,
    crossFileReferences(
      data.name,
      text,
      ctx.entryKey,
      workspace.openDocs(),
      ctx.reader,
      ctx.checker,
      true,
      workspace.diskFiles(),
      { line: data.line, character: data.character },
    ),
    undefined,
  );
  return refs ?? [];
};
