import {
  type CancellationToken,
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
  DidChangeWatchedFilesNotification,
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
  type RequestMessage,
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
  pathToUri,
  type UnusedExportUseMap,
  unusedExportHints,
  uriToPath,
  workspaceTexts,
} from "./moduleGraph.ts";
import type { OpenDocument } from "./exportUsers.ts";
import { CHECK_DEBOUNCE_MS, isCurrent, latestWins } from "./latestWins.ts";
import { DISCOVER_TESTS, type DiscoveredTest, discoverTests } from "./testDiscovery.ts";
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
  type HighlightKind,
  refCountLensTitle,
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
  stoppedDiagnostic,
} from "./features.ts";

declare const process: NodeJS.Process;

// Creates the LSP connection. A request cancelled while it waits is answered at once, so a burst
// of typing leaves no queue of checks over texts the editor has moved past.
const connection = createConnection(ProposedFeatures.all, {
  cancelUndispatched: (message) => ({
    jsonrpc: "2.0",
    id: (message as RequestMessage).id,
    error: { code: LSPErrorCodes.RequestCancelled, message: "cancelled" },
  }),
});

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

// The last check of each open document: the version it read, its diagnostics, the module graph it
// covered and how long it took. `onCodeAction` receives only the diagnostics overlapping the
// request range, so it also offers fixes for these on overlapping lines.
type Checked = { version: number; diagnostics: VLDiagnostic[]; graph: string[]; took: number };
const checkedByUri = new Map<string, Checked>();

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

// Bumped by each change, which ends a workspace pass still running over the texts before it.
let changes = 0;

// Lets the requests that wait be answered.
const breathe = (): Promise<void> => new Promise((next) => setImmediate(next));

const runUnusedExportPass = async (): Promise<void> => {
  // The pass runs on the checker; without one there is nothing to grade.
  if (wasmChecker === undefined) return;
  // The pass reads disk, so it sees changes made outside open buffers (a branch switch, another
  // editor); the memo must not outlive them.
  wasmChecker.bumpReaderGeneration();
  const open = documents.all().map((d) => entryKeyOf(d.uri));
  if (open.length === 0) return;
  const started = changes;
  lastUseMap = await buildUnusedExportUseMap(
    await projectDocs(documents.all()[0].uri, true),
    workspaceReader,
    wasmChecker,
    new Set(open),
    {
      fileOf,
      pause: async () => {
        await breathe();
        if (changes !== started) throw new Error("a file changed");
      },
    },
  );

  // Re-publish every open document whose check is current, so hints update atomically.
  for (const doc of documents.all()) publish(doc, exportHints(doc));

  // The export-count lenses (D9.4) read this map, so ask the client to re-query them.
  connection.sendRequest(CodeLensRefreshRequest.type).catch(() => {});
};

const armUnusedExportPass = (delayMs: number): void => {
  if (useMapDebounceTimer !== undefined) clearTimeout(useMapDebounceTimer);
  useMapDebounceTimer = setTimeout(() => {
    useMapDebounceTimer = undefined;
    runUnusedExportPass().catch((err) => connection.console.log(`[unused-export] pass ended: ${err}`));
  }, delayMs);
};

// The last pass's hints, placed in the text the document holds now.
const exportHints = (doc: TextDocument): VLDiagnostic[] =>
  wasmChecker === undefined
    ? []
    : unusedExportHints(doc.getText(), entryKeyOf(doc.uri), lastUseMap, wasmChecker);

// Sends a document's checked diagnostics with `hints`, unless it has been edited since its check:
// the check that edit scheduled publishes.
const publish = (doc: TextDocument, hints: VLDiagnostic[]): void => {
  const checked = checkedByUri.get(doc.uri);
  if (checked === undefined || !isCurrent(checked.version, doc.version)) return;
  connection.sendDiagnostics({
    uri: doc.uri,
    version: doc.version,
    diagnostics: [...checked.diagnostics, ...hints].map(toLspDiagnostic(doc.uri)),
  });
};

// The check behind one pause in a document's edits (`latestWins`): lint and check over the text
// the document holds now, published only while the document is still at the version it read.
const checkDocument = async (uri: string): Promise<void> => {
  const doc = documents.get(uri);
  if (doc === undefined) return;
  // Diagnostics only (running is `vl.runFile`). `check` runs last: it alone leaves a checked
  // graph, which `lint` and `moduleSurface` would discard and the next hover or tokens reuse.
  const hints = exportHints(doc);
  const { version } = doc;
  const began = Date.now();
  let diagnostics: VLDiagnostic[] = [];
  let graph: string[] = [];
  if (wasmChecker !== undefined) {
    try {
      const text = doc.getText();
      const key = entryKeyOf(uri);
      // Linted inside the document's module graph, so a rule reading an imported
      // declaration agrees with `vl check`; the staging is the one `check` reuses.
      const lintDiags = await wasmChecker.lintInGraph(text, key, workspaceReader);
      const errors = await wasmChecker.check(text, key, workspaceReader);
      diagnostics = [...errors, ...lintDiags];
      graph = wasmChecker.checkGraph();
    } catch (err) {
      connection.console.log(`[wasm-checker] check failed: ${err}`);
      diagnostics = [stoppedDiagnostic()];
    }
  }
  // A newer edit superseded this check while it ran: its own check publishes.
  if (!isCurrent(version, documents.get(uri)?.version)) return;
  checkedByUri.set(uri, { version, diagnostics, graph, took: Date.now() - began });
  publish(doc, hints);
};

const checks = latestWins(checkDocument);
// A second scheduler for documents whose imports changed, so its longer waits never delay the
// check of a document's own edit.
const importerChecks = latestWins(checkDocument);

// The module keys a path answers to: itself, and `std:NAME` for a file of the workspace's `std/`.
const keysOf = (path: string): string[] => {
  const stdDir = getStdDir();
  return stdDir !== undefined && path.startsWith(`${stdDir}/`)
    ? [path, `std:${path.slice(stdDir.length + 1).replace(/\.vl$/, "")}`]
    : [path];
};

// The text `workspaceReader` gives for `uris` has moved: retire the staging memo, re-check each
// open document that imports one, and start the idle time of the workspace pass over. While the import is being `typed`, an importer waits ten times
// its last check, at most until the idle pass, so a large one does not check at every pause.
const importsMoved = (uris: string[], typed: boolean): void => {
  changes++;
  armUnusedExportPass(UNUSED_EXPORT_DEBOUNCE_MS);
  wasmChecker?.bumpReaderGeneration();
  const moved = new Set(uris.flatMap((uri) => keysOf(entryKeyOf(uri))));
  for (const [uri, { graph, took }] of checkedByUri) {
    if (uris.includes(uri) || !graph.some((k) => moved.has(k))) continue;
    importerChecks.schedule(
      uri,
      typed ? Math.min(UNUSED_EXPORT_DEBOUNCE_MS, Math.max(CHECK_DEBOUNCE_MS, 10 * took)) : CHECK_DEBOUNCE_MS,
    );
  }
};

documents.onDidChangeContent(({ document: { uri } }) => {
  connection.console.log(`[Server(${process.pid}) ${workspaceFolder}] Document changed: ${uri}`);
  // The new core answers a key without a check, so one that takes long waits for as long a pause.
  const took = wasmChecker?.asksCore() ? checkedByUri.get(uri)?.took ?? 0 : 0;
  checks.schedule(uri, Math.min(CHECK_DEBOUNCE_MS + took, 1000));
  importsMoved([uri], true);
});

// Closing a document drops its problems, which the editor shows for open documents only, and
// switches its reader answer from the buffer to disk.
documents.onDidClose(async ({ document }) => {
  const { uri } = document;
  connection.console.log(`[Server(${process.pid}) ${workspaceFolder}] Document closed: ${uri}`);
  checks.cancel(uri);
  importerChecks.cancel(uri);
  checkedByUri.delete(uri);
  connection.sendDiagnostics({ uri, diagnostics: [] });
  if (await workspaceReader(entryKeyOf(uri)) !== document.getText()) importsMoved([uri], false);
});

// A save runs the importer checks still waiting, then the workspace pass behind them.
documents.onDidSave(() => {
  for (const uri of checkedByUri.keys()) {
    if (importerChecks.waiting(uri)) importerChecks.schedule(uri);
  }
  armUnusedExportPass(2 * CHECK_DEBOUNCE_MS);
});

// Files changed on disk, by another program or a branch switch. An open buffer hides its file.
connection.onDidChangeWatchedFiles(({ changes: files }) => {
  const uris = files.map((f) => pathToUri(uriToPath(f.uri))).filter((uri) => documents.get(uri) === undefined);
  if (uris.length > 0) importsMoved(uris, false);
});

// The context every seed-backed feature in `features.ts` takes; undefined without a seed.
const featureContext = (uri: string): FeatureContext | undefined =>
  wasmChecker === undefined ? undefined : {
    checker: wasmChecker,
    entryKey: entryKeyOf(uri),
    reader: workspaceReader,
    log: (msg) => connection.console.log(msg),
  };

// The file a module key names: the workspace's `std/` serves `std:` keys when it has the module.
const fileOf = (key: string): string => uriToPath(crossFileUriOf(key, getStdDir));

// The project's documents: the open buffers, and the disk under the workspace folder, or under the
// root detected from `uri`. Requests asked together share one reading. It serves until a file is
// known to have changed or HELD_MS pass, which bounds how long an unreported change stays unseen;
// `afresh` reads at once.
const HELD_MS = 2000;
let held: { root: string; at: number; change: number; docs: Promise<Map<string, OpenDocument>> } | undefined;
const projectDocs = (uri: string, afresh = false): Promise<Map<string, OpenDocument>> => {
  const root = workspaceFolder ? uriToPath(workspaceFolder) : detectProjectRoot(entryKeyOf(uri));
  const was = held;
  if (!afresh && was?.root === root && was.change === changes && Date.now() - was.at < HELD_MS) return was.docs;
  const open = documents.all().map((d) => ({ uri: d.uri, text: d.getText() }));
  const read = async () =>
    workspaceTexts(open, enumerateWorkspaceFiles(root), workspaceReader, await was?.docs, breathe);
  const docs = read();
  held = { root, at: Date.now(), change: changes, docs };
  return docs;
};

// `search`'s answer, unless a file changed since `started`: the client asks again after an edit.
const unlessMoved = async <T>(started: number, search: () => Promise<T>): Promise<T> => {
  const answer = started === changes ? await search() : undefined;
  if (started !== changes) throw new ResponseError(LSPErrorCodes.ContentModified, "a file changed");
  return answer as T;
};

const featureWorkspace = (uri: string, token: CancellationToken, afresh = false): FeatureWorkspace => ({
  uri,
  fileOf,
  pause: async () => {
    await breathe();
    if (token.isCancellationRequested) throw new ResponseError(LSPErrorCodes.RequestCancelled, "cancelled");
  },
  docs: () => projectDocs(uri, afresh),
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

// Find-references: this file for a local symbol, the open buffers and the crawl for an exported one.
connection.onReferences(async (params, token): Promise<Location[] | null> => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return null;
  const declaration = params.context?.includeDeclaration ?? true;
  const workspace = featureWorkspace(params.textDocument.uri, token);
  const refs = await unlessMoved(
    changes,
    () => referencesAt(doc.getText(), params.position, declaration, ctx, workspace),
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
  (params): DocumentSymbol[] | null => {
    const doc = documents.get(params.textDocument.uri);
    const ctx = featureContext(params.textDocument.uri);
    if (!doc || ctx === undefined) return null;
    return documentSymbolsAt(doc.getText(), ctx).map(outlineNodeToSymbol);
  },
);

// Folding ranges (D9.9): `foldingRanges` over the seed's tokens (braces, multi-line groups,
// comment runs, the import block) plus one region per extent, starting at its header line.
// Sticky scroll's `foldingProviderModel` reads them too.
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

connection.onRenameRequest(async (params, token) => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return null;
  const started = changes;
  const answer = await renameAt(
    doc.getText(),
    params.position,
    params.newName,
    ctx,
    featureWorkspace(params.textDocument.uri, token, true),
    isStdKeyForRename,
  );
  if (answer === null) return null;
  if (changes !== started) throw new ResponseError(LSPErrorCodes.RequestFailed, "a file changed during the rename: try again");
  if ("error" in answer) {
    throw new ResponseError(LSPErrorCodes.RequestFailed, answer.error);
  }
  const edited: Record<string, TextEdit[]> = {};
  for (const [uri, edits] of Object.entries(answer.changes)) {
    edited[uri] = edits.map((e) => TextEdit.replace(e.range, e.newText));
  }
  return { changes: edited };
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
// annotation (`x: i32`), and with the new core the parameter of each literal argument, within the request's range.
connection.languages.inlayHint.on(async (params): Promise<InlayHint[]> => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return [];
  const hints = await inlayHintsAt(doc.getText(), params.range, ctx);
  return hints.map((h): InlayHint => ({
    position: { line: h.line, character: h.char },
    label: h.label, // `: <type>`, or `<parameter>:`
    kind: h.ofArgument ? InlayHintKind.Parameter : InlayHintKind.Type,
    ...(h.ofArgument ? { paddingRight: true } : { paddingLeft: true }), // a space between it and the code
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
  value: CompletionItemKind.EnumMember,
};

// `completionPresentation` (shared with the playground) puts the type inline and in the
// highlighted `documentation`; `detail` stays unset, since VS Code would show it twice.
const toCompletionItem = (c: Completion): CompletionItem => {
  const item: CompletionItem = { label: c.name, kind: completionKind[c.kind] };
  const { labelDetail, documentation } = completionPresentation(c);
  if (labelDetail !== undefined) item.labelDetails = { detail: labelDetail };
  if (documentation !== undefined) {
    item.documentation = { kind: MarkupKind.Markdown, value: documentation };
  }
  // Snippet items: set the insert text + format so the editor expands tab-stops.
  if (c.insertText !== undefined) {
    item.insertText = c.insertText;
    item.insertTextFormat = InsertTextFormat.Snippet;
  }
  if (c.range !== undefined) item.textEdit = TextEdit.replace(c.range, c.insertText ?? c.name);
  if (c.sortText !== undefined) item.sortText = c.sortText;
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
  return items.map(toCompletionItem);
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
    () => (checkedByUri.get(uri)?.diagnostics ?? []).map(toLspDiagnostic(uri)),
    params.context.only,
    wasmChecker,
  );
});

// Code lens (D9.4): "N refs" per export `lastUseMap` has, so none appears before the first pass.
// `codeLens/resolve`, asked for each lens in view, finds the references and counts them; a click
// opens them through the extension's `vl.showReferences`, which revives the serialized arguments for
// `editor.action.showReferences`.

connection.onCodeLens((params): CodeLens[] => {
  const doc = documents.get(params.textDocument.uri);
  const ctx = featureContext(params.textDocument.uri);
  if (!doc || ctx === undefined) return [];
  return codeLensesAt(doc.getText(), params.textDocument.uri, ctx, lastUseMap);
});

// The lenses in view are resolved in turn, so another request waits for one step of one search.
let lensTurn: Promise<unknown> = Promise.resolve();
connection.onCodeLensResolve((lens, token): Promise<CodeLens> => {
  const started = changes;
  const resolved = lensTurn.then(() => unlessMoved(started, () => resolveLens(lens, token)));
  lensTurn = resolved.catch(() => {});
  return resolved;
});

// A closed document or a missing seed resolves to an empty peek, not an error.
const resolveLens = async (lens: CodeLens, token: CancellationToken): Promise<CodeLens> => {
  const data = lens.data as RefLensData | undefined;
  if (data === undefined) return lens;
  const doc = documents.get(data.uri);
  const ctx = featureContext(data.uri);
  const locations = doc && ctx !== undefined
    ? await codeLensLocationsAt(data, doc.getText(), ctx, featureWorkspace(data.uri, token))
    : [];
  lens.command = {
    title: refCountLensTitle(locations.length),
    command: "vl.showReferences",
    arguments: [
      data.uri,
      { line: data.line, character: data.character },
      locations,
    ],
  };
  return lens;
};

// The Test Explorer's registrations in a `*.test.vl` text: the extension has no seed of its own.
connection.onRequest(DISCOVER_TESTS, ({ text }: { text: string }): DiscoveredTest[] =>
  discoverTests(wasmChecker?.tokens(text) ?? []));

documents.listen(connection);

// Seed indicator (D9.2): the winning seed rung is sent as `vl/seedOrigin` (null when none
// loaded) and `extension.ts` shows it in the status bar. The origin fires during
// `onInitialize`, before notifications are allowed, so it is cached and flushed in
// `onInitialized`; a later reload sends at once.
const SEED_ORIGIN_NOTIFICATION = "vl/seedOrigin";
let clientInitialized = false;
let watchesFiles = false;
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
  if (watchesFiles) {
    connection.client.register(DidChangeWatchedFilesNotification.type, { watchers: [{ globPattern: "**/*.vl" }] })
      .catch((err) => connection.console.log(`[watch] refused: ${err}`));
  }
});

connection.onInitialize((params) => {
  workspaceFolder = params.rootUri;
  watchesFiles = params.capabilities.workspace?.didChangeWatchedFiles?.dynamicRegistration === true;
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
  );
  return {
    capabilities: {
      // The protocol's default, said out loud: the checker converts the seed's
      // UTF-8 byte columns at its boundary (`utf16Columns.ts`).
      positionEncoding: "utf-16",
      textDocumentSync: {
        openClose: true,
        change: TextDocumentSyncKind.Incremental,
        // Enable save notifications so the server can trigger the
        // project-wide unused-export workspace pass on document save.
        save: true,
      },
      completionProvider: {
        // `.` re-triggers completion so member suggestions appear right after a
        // property access, and an opening quote asks for the literals that fit there; ordinary
        // identifier completion fires on typing too.
        triggerCharacters: [".", '"'],
      },
      definitionProvider: true,
      referencesProvider: true,
      documentHighlightProvider: true,
      documentSymbolProvider: true,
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
