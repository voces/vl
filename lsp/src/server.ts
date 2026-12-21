import {
  CodeAction,
  CodeActionKind,
  CodeLens,
  CodeLensRefreshRequest,
  CompletionItem,
  CompletionItemKind,
  createConnection,
  Diagnostic,
  DiagnosticRelatedInformation,
  DiagnosticSeverity,
  DiagnosticTag,
  DocumentHighlight,
  DocumentHighlightKind,
  DocumentSymbol,
  FoldingRange,
  Hover,
  InlayHint,
  InlayHintKind,
  InsertTextFormat,
  Location,
  LSPErrorCodes,
  MarkupKind,
  ProposedFeatures,
  ResponseError,
  SemanticTokens,
  SignatureHelp,
  SymbolKind,
  TextDocuments,
  TextDocumentSyncKind,
  TextEdit,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import type {
  VLDiagnostic,
  VLDiagnosticTag,
  VLSeverity,
} from "../../compiler/diagnostics.ts";
import {
  buildUnusedExportUseMap,
  crossFileUriOf,
  detectProjectRoot,
  enumerateWorkspaceFiles,
  makeWorkspaceReader,
  type UnusedExportUseMap,
  unusedExportHints,
  uriToPath,
} from "./moduleGraph.ts";
import { lintPathFor as lintPathForFile } from "./vlRoot.ts";
import { isCurrent, latestWins } from "./latestWins.ts";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadWasmChecker,
  type SeedOrigin,
  type SeedSource,
  type WasmChecker,
} from "./wasmCheckerNode.ts";
import {
  type Completion,
  type CompletionKind,
  type DocRefResolver,
  type HighlightKind,
  type OutlineNode,
  type OutlineSymbolKind,
  SEMANTIC_TOKEN_LEGEND,
} from "./typeFeatures.ts";
import { isStdKey, type StdSurfaceCache } from "./editorText.ts";
import {
  codeActionsAt,
  codeLensesAt,
  codeLensLocationsAt,
  completionPresentation,
  completionsAt,
  definitionAt,
  documentHighlightsAt,
  documentSymbolsAt,
  type FeatureContext,
  type FeatureWorkspace,
  foldingRangesAt,
  formattingEditsAt,
  hoverAt,
  inlayHintsAt,
  prepareRenameAt,
  type RefLensData,
  referencesAt,
  renameAt,
  semanticTokensAt,
  signatureHelpAt,
} from "./features.ts";

declare const process: NodeJS.Process;

// Creates the LSP connection
const connection = createConnection(ProposedFeatures.all);

// Create a manager for open text documents
const documents: TextDocuments<TextDocument> = new TextDocuments(TextDocument);

// The workspace's `std/` dir, which `withStd` reads before the embedded map. Set in
// `onInitialize`; a workspace without one falls through to the embedded map.
let workspaceStdDir: string | undefined;
const getStdDir = (): string | undefined => workspaceStdDir;

// Reads sibling `.vl` files from open buffers, then disk; `std:` keys go through `withStd`.
const workspaceReader = makeWorkspaceReader(
  {
    get: (uri: string) => documents.get(uri),
  },
  undefined,
  getStdDir,
);

// A document's module key: its filesystem path. A non-`file:` URI (an untitled buffer) has no
// resolvable relative imports, so it checks single-file.
const entryKeyOf = (uri: string): string => uriToPath(uri);

// The workspace folder this server is operating on
let workspaceFolder: string | null;

// The seed-backed checker, loaded in `onInitialize`; undefined without a usable seed, and every
// handler then answers empty.
let wasmChecker: WasmChecker | undefined;

const severityMap: Record<VLSeverity, DiagnosticSeverity> = {
  error: DiagnosticSeverity.Error,
  warning: DiagnosticSeverity.Warning,
  info: DiagnosticSeverity.Information,
  // Hint: no squiggle, not in the warning tier. With the `unnecessary` tag this
  // greys/fades the span (e.g. a `_`-prefixed intentionally-unused binding).
  hint: DiagnosticSeverity.Hint,
};

const tagMap: Record<VLDiagnosticTag, DiagnosticTag> = {
  unnecessary: DiagnosticTag.Unnecessary,
  deprecated: DiagnosticTag.Deprecated,
};

// The last published `vl` diagnostics per URI. `onCodeAction` receives only the diagnostics
// overlapping the request range, so it also offers fixes for cached ones on overlapping lines.
const diagnosticsByUri = new Map<string, VLDiagnostic[]>();

// `uri`'s path as `lint()`'s `path` argument wants it (`vlRoot.ts`).
const lintPathFor = (uri: string): string | undefined => lintPathForFile(uriToPath(uri));

// A type mismatch's payload (`mismatchData`, compiler/check_mismatch.vl) as related information:
// the declaration its closing note line names. `defPath` is spelled relative to the entry's
// directory, a `std:` key, or "" for the document itself.
const relatedOf = (
  uri: string,
  d: VLDiagnostic,
): DiagnosticRelatedInformation[] | undefined => {
  const note = d.data?.note?.[0];
  const line = Number(d.data?.defLine?.[0]);
  const col = Number(d.data?.defCol?.[0]);
  if (note === undefined || !(line > 0) || !(col > 0)) return undefined;
  const path = d.data?.defPath?.[0] ?? "";
  const target = path === ""
    ? uri
    : crossFileUriOf(
      path.startsWith("std:") || path.startsWith("/") ? path : join(dirname(uriToPath(uri)), path),
    );
  const at = { line: line - 1, character: col - 1 };
  return [{ location: { uri: target, range: { start: at, end: at } }, message: note }];
};

const toLspDiagnostic = (uri: string) => (d: VLDiagnostic): Diagnostic => ({
  message: d.message,
  severity: severityMap[d.severity],
  range: d.range,
  code: d.code,
  // The code's payload (LSP `Diagnostic.data`), so a quick-fix needs no second query. A client
  // that drops it is covered by `ufcsImportModules`' cache lookup.
  data: d.data,
  source: d.source,
  // `unnecessary` → VS Code dims/greys the span (unused/unreachable code).
  tags: d.tags?.map((t) => tagMap[t]),

  relatedInformation: relatedOf(uri, d),
});

// Unused-export hints: a workspace pass on save, or after UNUSED_EXPORT_DEBOUNCE_MS idle,
// builds the use-map over the capped crawl and re-publishes every open document with its
// hints merged into the cached lint and type diagnostics.

let lastUseMap: UnusedExportUseMap = new Map();

// Debounce timer handle (Node-style number; cleared on each new edit or save).
let useMapDebounceTimer: ReturnType<typeof setTimeout> | undefined;

// Idle time after the last edit before the workspace pass runs; a save runs it at once.
const UNUSED_EXPORT_DEBOUNCE_MS = 3000;

// Which open buffer changed when, and which module graph each document's diagnostics were
// checked over, so the workspace pass re-checks importers of a module edited since.
let editStamp = 0;
const editedAt = new Map<string, number>();
const checkedOver = new Map<string, { stamp: number; graph: string[] }>();

// Re-check every open document whose graph holds a module edited after its last check. The
// checker banks each check, so modules an edit did not reach are served.
const recheckImporters = async (checker: WasmChecker): Promise<void> => {
  for (const doc of documents.all()) {
    const key = entryKeyOf(doc.uri);
    const was = checkedOver.get(doc.uri);
    if (was === undefined) continue;
    const stale = was.graph.some((k) => k !== key && (editedAt.get(k) ?? 0) > was.stamp);
    if (!stale) continue;
    const stamp = editStamp;
    try {
      const text = doc.getText();
      const lintDiags = await checker.lintInGraph(text, lintPathFor(doc.uri), key, workspaceReader);
      const got = await checker.recheck(text, key, workspaceReader);
      diagnosticsByUri.set(doc.uri, [...got.diagnostics, ...lintDiags]);
      checkedOver.set(doc.uri, { stamp, graph: got.graph });
      connection.console.log(`[wasm-checker] re-checked ${key}: ${got.served} modules served`);
    } catch (err) {
      connection.console.log(`[wasm-checker] re-check failed: ${err}`);
    }
  }
};

const runUnusedExportPass = async (): Promise<void> => {
  // The pass runs on the checker; without one there is nothing to grade.
  if (wasmChecker === undefined) return;
  // The pass reads disk, so it sees changes made outside open buffers (a branch switch, another
  // editor); the memo must not outlive them.
  wasmChecker.bumpReaderGeneration();
  await recheckImporters(wasmChecker);
  // Determine the project root (same logic as onReferences).
  const openUris = documents.all().map((d) => d.uri);
  // Use the first open document's key to detect the root; fall back to an
  // empty crawl if there are no open documents.
  if (openUris.length === 0) return;
  const firstKey = uriToPath(openUris[0]);
  const crawlRoot = workspaceFolder
    ? uriToPath(workspaceFolder)
    : detectProjectRoot(firstKey);
  const diskFiles = enumerateWorkspaceFiles(crawlRoot);

  // Build the use-map over all project files (open buffers + disk).
  const useMap = await buildUnusedExportUseMap(
    diskFiles,
    workspaceReader,
    wasmChecker,
  );
  lastUseMap = useMap;

  // Re-publish diagnostics for every open document so hints update atomically.
  for (const doc of documents.all()) {
    const cached = diagnosticsByUri.get(doc.uri) ?? [];
    const hints = unusedExportHints(
      doc.getText(),
      uriToPath(doc.uri),
      useMap,
      wasmChecker,
    );
    connection.sendDiagnostics({
      uri: doc.uri,
      version: doc.version,
      diagnostics: [...cached, ...hints]
        .map(toLspDiagnostic(doc.uri)),
    });
  }

  // The export-count lenses (D9.4) read this map, so ask the client to re-query them.
  connection.sendRequest(CodeLensRefreshRequest.type).catch(() => {});
};

// The check behind one pause in a document's edits (`latestWins`): lint and check over the text
// the document holds now, published only while the document is still at the version it read.
const checkDocument = async (uri: string): Promise<void> => {
  const doc = documents.get(uri);
  if (doc === undefined) return;
  // The last pass's hints, republished on every keystroke until the next pass refreshes them.
  const hints = wasmChecker !== undefined
    ? unusedExportHints(
      doc.getText(),
      entryKeyOf(doc.uri),
      lastUseMap,
      wasmChecker,
    )
    : [];

  // Diagnostics only: running a program is the explicit `vl.runFile` command. The document is
  // the entry module, checked with its imports, so import errors land on its import
  // statements. The error tier (`check`) and the lint tier (`lint`) are merged.
  //
  // `check` runs last: it is the only pass that leaves a checked graph behind, and `lint` and
  // the hints' `moduleSurface` would discard it. The hover, token and inlay requests after an
  // edit then reuse it.
  const version = doc.version;
  const stamp = editStamp;
  let diagnostics: VLDiagnostic[] = [];
  if (wasmChecker !== undefined) {
    try {
      const text = doc.getText();
      // Linted inside the document's module graph, so a rule reading an imported
      // declaration agrees with `vl check`; the staging is the one `check` reuses.
      const lintDiags = await wasmChecker.lintInGraph(
        text,
        lintPathFor(doc.uri),
        entryKeyOf(doc.uri),
        workspaceReader,
      );
      const errors = await wasmChecker.check(
        text,
        entryKeyOf(doc.uri),
        workspaceReader,
      );
      diagnostics = [...errors, ...lintDiags];
      checkedOver.set(doc.uri, { stamp, graph: wasmChecker.lastGraph() });
    } catch (err) {
      connection.console.log(`[wasm-checker] check failed: ${err}`);
    }
  }

  // A newer edit superseded this check while it ran: its own check publishes.
  if (!isCurrent(version, documents.get(uri)?.version)) return;

  // Cache the raw diagnostics for `onCodeAction`'s line-overlap fixes.
  diagnosticsByUri.set(doc.uri, diagnostics);

  connection.sendDiagnostics({
    uri: doc.uri,
    version,
    diagnostics: [...diagnostics, ...hints]
      .map(toLspDiagnostic(doc.uri)),
  });
};

const checks = latestWins(checkDocument);

documents.onDidChangeContent((event) => {
  connection.console.log(
    `[Server(${process.pid}) ${workspaceFolder}] Document changed: ${event.document.uri}`,
  );

  // Any buffer change moves what `workspaceReader` answers for the documents importing this
  // one, whose own text is unchanged, so the memo must be told.
  wasmChecker?.bumpReaderGeneration();
  editedAt.set(entryKeyOf(event.document.uri), ++editStamp);
  checks.schedule(event.document.uri);

  // Arm the idle debounce timer: after UNUSED_EXPORT_DEBOUNCE_MS of no edits,
  // trigger a fresh workspace pass. A subsequent edit or a save resets the timer.
  if (useMapDebounceTimer !== undefined) clearTimeout(useMapDebounceTimer);
  useMapDebounceTimer = setTimeout(() => {
    useMapDebounceTimer = undefined;
    runUnusedExportPass().catch(() => {});
  }, UNUSED_EXPORT_DEBOUNCE_MS);
});

// Closing a document switches its reader answer from the buffer to disk, so the memo is retired.
documents.onDidClose((event) => {
  checks.cancel(event.document.uri);
  connection.console.log(
    `[Server(${process.pid}) ${workspaceFolder}] Document closed: ${event.document.uri}`,
  );
  wasmChecker?.bumpReaderGeneration();
});

// A save runs the workspace pass at once and clears the idle timer.
documents.onDidSave(async (_event) => {
  if (useMapDebounceTimer !== undefined) {
    clearTimeout(useMapDebounceTimer);
    useMapDebounceTimer = undefined;
  }
  await runUnusedExportPass().catch(() => {});
});


// The context every seed-backed feature in `features.ts` takes; undefined without a seed.
const featureContext = (uri: string): FeatureContext | undefined =>
  wasmChecker === undefined ? undefined : {
    checker: wasmChecker,
    entryKey: entryKeyOf(uri),
    reader: workspaceReader,
    log: (msg) => connection.console.log(msg),
  };

// The open buffers and the capped disk crawl under the workspace folder, or under the root
// detected from the document.
const featureWorkspace = (uri: string): FeatureWorkspace => ({
  uri,
  openDocs: () => documents.all().map((d) => ({ uri: d.uri, text: d.getText() })),
  diskFiles: () =>
    enumerateWorkspaceFiles(
      workspaceFolder
        ? uriToPath(workspaceFolder)
        : detectProjectRoot(entryKeyOf(uri)),
    ),
});

// Go-to-definition (D2): a `std:` declaration opens the workspace's `std/` file or a
// `vl-std:` URI (see `crossFileUriOf`).
connection.onDefinition(async (params): Promise<Location | null> => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return null;
  const target = await definitionAt(doc.getText(), params.position, ctx);
  if (target === null) return null;
  const uri = target.key === undefined
    ? params.textDocument.uri
    : crossFileUriOf(target.key, getStdDir);
  return Location.create(uri, target.range);
});

// Find-references: single-file, then open buffers and the crawl for a cross-module symbol.
connection.onReferences(async (params): Promise<Location[] | null> => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return null;
  const refs = await referencesAt(
    doc.getText(),
    params.position,
    params.context?.includeDeclaration ?? true,
    ctx,
    featureWorkspace(params.textDocument.uri),
  );
  return refs?.map((r) => Location.create(r.uri, r.range)) ?? null;
});

// Document highlights (D9.1): same-file occurrences, the declaration as a Write.
const highlightKindMap: Record<HighlightKind, DocumentHighlightKind> = {
  read: DocumentHighlightKind.Read,
  write: DocumentHighlightKind.Write,
};
connection.onDocumentHighlight(
  async (params): Promise<DocumentHighlight[] | null> => {
    const doc = documents.get(params.textDocument.uri);
    const ctx = featureContext(params.textDocument.uri);
    if (!doc || ctx === undefined) return null;
    const spans = await documentHighlightsAt(doc.getText(), params.position, ctx);
    return spans?.map((h) => ({
      range: h.range,
      kind: highlightKindMap[h.kind],
    })) ?? null;
  },
);

// Document symbols (D9.3): the nested outline behind the Outline view, breadcrumbs and
// sticky scroll.
const outlineKindMap: Record<OutlineSymbolKind, SymbolKind> = {
  function: SymbolKind.Function,
  variable: SymbolKind.Variable,
  constant: SymbolKind.Constant,
  // VL types are structural objects, not nominal classes — same mapping as
  // completion's `type` items.
  type: SymbolKind.Struct,
};
const outlineNodeToSymbol = (n: OutlineNode): DocumentSymbol => {
  const sym: DocumentSymbol = {
    name: n.name,
    kind: outlineKindMap[n.kind],
    range: n.range,
    selectionRange: n.selection,
  };
  if (n.exported) sym.detail = "export";
  if (n.children.length > 0) {
    sym.children = n.children.map(outlineNodeToSymbol);
  }
  return sym;
};
connection.onDocumentSymbol(
  async (params): Promise<DocumentSymbol[] | null> => {
    const doc = documents.get(params.textDocument.uri);
    const ctx = featureContext(params.textDocument.uri);
    if (!doc || ctx === undefined) return null;
    const nodes = await documentSymbolsAt(doc.getText(), ctx);
    return nodes?.map(outlineNodeToSymbol) ?? null;
  },
);

// Folding ranges (D9.9): `foldingRanges` over the host tokenizer (braces, multi-line groups,
// comment runs, the import block) plus one region per seed extent, starting at its header
// line. This is the one handler that works without a seed: the lexical scan alone still
// folds every brace, and sticky scroll's `foldingProviderModel` reads it.
connection.onFoldingRanges((params): FoldingRange[] | null => {
  const doc = documents.get(params.textDocument.uri);
  if (!doc) return null;
  return foldingRangesAt(doc.getText(), wasmChecker);
});

// Signature help (D9.10). Parameters are addressed by offset pairs into the label, since a
// substring can occur twice.
connection.onSignatureHelp(async (params): Promise<SignatureHelp | null> => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return null;
  const sig = await signatureHelpAt(doc.getText(), params.position, ctx);
  if (sig === null) return null;
  return {
    signatures: [{
      label: sig.label,
      parameters: sig.parameters.map(([start, end]) => ({ label: [start, end] })),
    }],
    activeSignature: 0,
    activeParameter: sig.activeParameter,
  };
});

// Rename (D9.7): a refusal (a std binding, an unattributable alias mix, an invalid name)
// becomes a ResponseError VS Code shows inline. `rename` re-plans against the request-time
// text. Semantics and refusals: `rename.ts`.

// Std declarations, which rename refuses: `std:` keys and files in the workspace's `std/`.
const isStdKeyForRename = (key: string): boolean => {
  if (isStdKey(key)) return true;
  const stdDir = getStdDir();
  return stdDir !== undefined && key.startsWith(stdDir + "/");
};

connection.onPrepareRename(async (params) => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return null;
  const answer = await prepareRenameAt(
    doc.getText(),
    params.position,
    ctx,
    isStdKeyForRename,
  );
  if (answer !== null && "error" in answer) {
    throw new ResponseError(LSPErrorCodes.RequestFailed, answer.error);
  }
  return answer;
});

connection.onRenameRequest(async (params) => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return null;
  const answer = await renameAt(
    doc.getText(),
    params.position,
    params.newName,
    ctx,
    featureWorkspace(params.textDocument.uri),
    isStdKeyForRename,
  );
  if (answer === null) return null;
  if ("error" in answer) {
    throw new ResponseError(LSPErrorCodes.RequestFailed, answer.error);
  }
  const changes: Record<string, TextEdit[]> = {};
  for (const [uri, edits] of Object.entries(answer.changes)) {
    changes[uri] = edits.map((e) => TextEdit.replace(e.range, e.newText));
  }
  return { changes };
});

// Hover: the ladder in `hoverAt`, rendered as markdown.
connection.onHover(async (params): Promise<Hover | null> => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return null;
  const value = await hoverAt(doc.getText(), params.position, ctx);
  return value === null ? null : { contents: { kind: "markdown", value } };
});

// Inlay hints (D6): the inferred type after each declaration that lacks a visible
// annotation (`x: i32`), within the request's range.
connection.languages.inlayHint.on(async (params): Promise<InlayHint[]> => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return [];
  const hints = await inlayHintsAt(doc.getText(), params.range, ctx);
  return hints.map((h): InlayHint => ({
    position: { line: h.line, character: h.char },
    label: h.label, // `: <type>`
    kind: InlayHintKind.Type,
    paddingLeft: true, // keep it unobtrusive: a space before `: type`
  }));
});

// Semantic tokens (D5): identifiers classified by resolved binding kind, which a
// TextMate grammar cannot tell apart, merged with the lexical layer.
connection.languages.semanticTokens.on(
  async (params): Promise<SemanticTokens> => {
    const doc = documents.get(params.textDocument.uri);
    const ctx = featureContext(params.textDocument.uri);
    if (!doc || ctx === undefined) return { data: [] };
    return { data: await semanticTokensAt(doc.getText(), ctx) };
  },
);

// Neutral completion kinds to the LSP enum. VL types are structural, so a type maps to `Struct`.
const completionKind: Record<CompletionKind, CompletionItemKind> = {
  variable: CompletionItemKind.Variable,
  parameter: CompletionItemKind.Variable,
  function: CompletionItemKind.Function,
  type: CompletionItemKind.Struct,
  keyword: CompletionItemKind.Keyword,
  snippet: CompletionItemKind.Snippet,
  property: CompletionItemKind.Property,
};

// `completionPresentation` (shared with the playground) puts the type inline and in the
// highlighted `documentation`; `detail` stays unset, since VS Code would show it twice.
// `resolve` (D7) links `[Name]` spans in the doc.
const toCompletionItem = (
  c: Completion,
  resolve?: DocRefResolver,
): CompletionItem => {
  const item: CompletionItem = { label: c.name, kind: completionKind[c.kind] };
  const { labelDetail, documentation } = completionPresentation(c, resolve);
  if (labelDetail !== undefined) item.labelDetails = { detail: labelDetail };
  if (documentation !== undefined) {
    item.documentation = { kind: MarkupKind.Markdown, value: documentation };
  }
  // Snippet items: set the insert text + format so the editor expands tab-stops.
  if (c.insertText !== undefined) {
    item.insertText = c.insertText;
    item.insertTextFormat = InsertTextFormat.Snippet;
  }
  // Auto-import items show their module and add the import on accept. They are not demoted by
  // `sortText`, which would lose to the editor's word suggestion for names already in the buffer.
  if (c.description !== undefined) {
    item.labelDetails = { ...item.labelDetails, description: c.description };
  }
  if (c.extraEdits !== undefined) {
    item.additionalTextEdits = c.extraEdits.map((e) => TextEdit.replace(e.range, e.newText));
  }
  return item;
};

// The std export surfaces `completionsAt` offers, cached across requests on each
// module's source text, so a workspace `std/` edit refreshes its entry.
const stdExportCache: StdSurfaceCache = new Map();

// Completion (D3): `completionsAt` composes the scope, member, UFCS, type, std
// auto-import, keyword and snippet sources; this maps them to protocol items.
connection.onCompletion(async (params): Promise<CompletionItem[]> => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return [];
  const items = await completionsAt(doc.getText(), params.position, ctx, stdExportCache);
  return items.map((c) => toCompletionItem(c));
});

// Formatting (D4): one full-document edit from `formatSrc`; a parse error or no seed gives no edits.
connection.onDocumentFormatting((params): TextEdit[] => {
  const doc = documents.get(params.textDocument.uri);
  if (!doc) return [];
  return formattingEditsAt(doc.getText(), wasmChecker);
});

// Code actions: lint quick-fixes and organize imports from `codeActionsAt`, with cached
// diagnostics folded in and `context.only` honoured by kind hierarchy.
connection.onCodeAction((params): CodeAction[] => {
  const doc = documents.get(params.textDocument.uri);
  if (!doc) return [];
  const uri = params.textDocument.uri;
  return codeActionsAt(
    doc.getText(),
    uri,
    params.range,
    params.context.diagnostics,
    () => (diagnosticsByUri.get(uri) ?? []).map(toLspDiagnostic(uri)),
    params.context.only,
    wasmChecker,
    lintPathFor(uri),
  );
});

// Code lens (D9.4): "N refs" per export from `lastUseMap`, so rendering costs a
// `moduleSurface` and a lookup; no lens appears before the first pass. Locations are resolved
// on click in `codeLens/resolve` through the extension's `vl.showReferences`, which revives
// the serialized arguments for `editor.action.showReferences`.

connection.onCodeLens((params): CodeLens[] => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return [];
  return codeLensesAt(doc.getText(), params.textDocument.uri, ctx, lastUseMap);
});

// A closed document or a missing seed resolves to an empty peek, not an error.
connection.onCodeLensResolve(async (lens): Promise<CodeLens> => {
  const data = lens.data as RefLensData | undefined;
  if (data === undefined) return lens;
  const doc = documents.get(data.uri);
  const ctx = featureContext(data.uri);
  const locations = doc && ctx !== undefined
    ? await codeLensLocationsAt(data, doc.getText(), ctx, featureWorkspace(data.uri))
    : [];
  lens.command = {
    title: data.title,
    command: "vl.showReferences",
    arguments: [
      data.uri,
      { line: data.line, character: data.character },
      locations,
    ],
  };
  return lens;
});

documents.listen(connection);

// Seed indicator (D9.2): the winning seed rung is sent as `vl/seedOrigin` (null when none
// loaded) and `extension.ts` shows it in the status bar. The origin fires during
// `onInitialize`, before notifications are allowed, so it is cached and flushed in
// `onInitialized`; a later reload sends at once.
const SEED_ORIGIN_NOTIFICATION = "vl/seedOrigin";
let clientInitialized = false;
let seedOriginKnown = false;
let lastSeedOrigin: SeedOrigin | undefined;
const sendSeedOrigin = (): void => {
  if (!clientInitialized || !seedOriginKnown) return;
  connection
    .sendNotification(SEED_ORIGIN_NOTIFICATION, lastSeedOrigin ?? null)
    .catch((err) => {
      connection.console.log(`[seed-origin] notify failed: ${err}`);
    });
};
connection.onInitialized(() => {
  clientInitialized = true;
  sendSeedOrigin();
});

connection.onInitialize((params) => {
  workspaceFolder = params.rootUri;
  // A missing `<root>/std/NAME.vl` falls through to the embedded map.
  workspaceStdDir = params.rootUri
    ? join(uriToPath(params.rootUri), "std")
    : undefined;
  connection.console.log(
    `[Server(${process.pid}) ${workspaceFolder}] Started and initialize received`,
  );
  // Load the seed; `compilerWasm` overrides the ladder below.
  const opts = (params.initializationOptions ?? {}) as {
    compilerWasm?: string;
  };
  const root = params.rootUri ? uriToPath(params.rootUri) : "";
  // The seed ladder (see `wasmCheckerNode.ts`), following the CLI's `--compiler →
  // $VL_COMPILER_WASM → ./build/… → embedded` order plus the rungs an editor needs.
  const seedSources: SeedSource[] = [];
  if (opts.compilerWasm) {
    seedSources.push({
      kind: "path",
      label: "vl.compilerWasm",
      path: opts.compilerWasm,
      explicit: true,
    });
  }
  if (process.env.VL_COMPILER_WASM) {
    seedSources.push({
      kind: "path",
      label: "$VL_COMPILER_WASM",
      path: process.env.VL_COMPILER_WASM,
      explicit: true,
    });
  }
  if (root) {
    seedSources.push({
      kind: "path",
      label: "workspace build/",
      path: join(root, "build", "vl-compiler.wasm"),
    });
  }
  // The last rung: the seed shipped beside the server bundle. An installed `vl` is no rung,
  // since it embeds the native compiler form, which V8 cannot run (docs/architecture/README.md §6).
  seedSources.push({
    kind: "path",
    label: "bundled seed",
    path: join(dirname(fileURLToPath(import.meta.url)), "vl-compiler.wasm"),
  });

  wasmChecker = loadWasmChecker(
    seedSources,
    (msg) => connection.console.log(msg),
    getStdDir,
    (origin) => {
      // Cache + forward the winning rung (or the no-seed state) to the client's
      // status bar (D9.2) — see SEED_ORIGIN_NOTIFICATION above.
      lastSeedOrigin = origin;
      seedOriginKnown = true;
      sendSeedOrigin();
      // No checker means every handler answers empty, which looks like a clean file, so say so.
      if (origin !== undefined) return;
      connection.window.showWarningMessage(
        "VL: no compiler seed found, so diagnostics, go-to-definition and hover " +
          "are disabled. Put `vl` on PATH, or set `vl.compilerWasm`. " +
          "(The server log lists every location tried.)",
      );
    },
    // A long-lived instance: its checks bank, so an importer re-checked after a
    // dependency's body edit is served (`recheckImporters`).
    true,
  );
  return {
    capabilities: {
      // The protocol's default, said out loud: the checker converts the seed's
      // UTF-8 byte columns at its boundary (`utf16Columns.ts`, D4490).
      positionEncoding: "utf-16",
      textDocumentSync: {
        openClose: true,
        change: TextDocumentSyncKind.Full,
        // Enable save notifications so the server can trigger the
        // project-wide unused-export workspace pass on document save.
        save: true,
      },
      completionProvider: {
        // `.` re-triggers completion so member suggestions appear right after a
        // property access; ordinary identifier completion fires on typing too.
        triggerCharacters: ["."],
      },
      definitionProvider: true,
      referencesProvider: true,
      documentHighlightProvider: true,
      documentSymbolProvider: true,
      // Folding ranges (D9.9) — purely lexical, so it is served even with no
      // compiler seed.
      foldingRangeProvider: true,
      documentFormattingProvider: true,
      codeActionProvider: {
        codeActionKinds: [
          CodeActionKind.QuickFix,
          CodeActionKind.SourceOrganizeImports,
        ],
      },
      // Export reference-count lenses (D9.4); locations resolve on click.
      codeLensProvider: { resolveProvider: true },
      // Rename symbol (D9.7); prepare returns the identifier range/placeholder
      // and refuses non-renameable positions before the client opens the box.
      renameProvider: { prepareProvider: true },
      hoverProvider: true,
      // `(` opens the popup, `,` moves the active parameter, and `)` retriggers so closing an
      // inner call hands the popup back to the outer one.
      signatureHelpProvider: {
        triggerCharacters: ["(", ","],
        retriggerCharacters: [")"],
      },
      inlayHintProvider: true,
      semanticTokensProvider: {
        legend: SEMANTIC_TOKEN_LEGEND,
        full: true,
      },
      workspace: { workspaceFolders: { supported: true } },
    },
  };
});

connection.listen();
