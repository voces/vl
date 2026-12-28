// LSP features over the shared `WasmChecker`, as pure functions of the document
// text and a `FeatureContext`. `server.ts` is transport: it fetches the document,
// calls in here and maps the result onto the protocol's shapes. A feature moves
// here when it has no connection or document-store dependency; the playground
// adapter can then call the same function.
//
// Imports no `vscode-languageserver` runtime values, so the module loads in the
// playground bundle and under Node.

import type { VLDiagnostic } from "../../compiler/diagnostics.ts";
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
  type StdSurfaceCache,
  stdExportSurfaces,
  wordAt,
} from "./editorText.ts";
import { expectedCompletions, filledAt, lastBefore, stringAt } from "./expected.ts";
import { moduleSpecs, type OpenDocument, type SearchHost } from "./exportUsers.ts";
import { foldingRanges, type VlFoldingKind } from "./folding.ts";
import {
  crossFileReferences,
  importedAt,
  type UnusedExportUseMap,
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
  inlayHintsFromWasm,
  keywordCompletions,
  type LspRange,
  memberCompletionsFromWasm,
  nestedDocumentSymbols,
  organizeImportEdits,
  type OutlineNode,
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
  UFCS_PROBE_PROP,
} from "./typeFeatures.ts";
import { type ImportStatement, importStatements, type Token, touches } from "./tokens.ts";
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
export type FeatureWorkspace = SearchHost & {
  uri: string;
  /** Every document of the project by module key, open buffers first (`workspaceTexts`). */
  docs: () => Promise<ReadonlyMap<string, OpenDocument>>;
};

// The project's documents, with the request's own text for its file.
const docsWith = async (text: string, { entryKey }: FeatureContext, { uri, docs }: FeatureWorkspace) => {
  const all = await docs();
  return all.get(entryKey)?.text === text ? all : new Map(all).set(entryKey, { uri, text });
};

/** The markdown fence info string: the language id the extension registers. */
export const VL_LANGUAGE_ID = "vl";

// `query`'s answer, or `none` with a log line when it rejects.
const ask = <T, N>(ctx: FeatureContext, query: Promise<T>, none: N): Promise<T | N> =>
  query.catch((err) => {
    ctx.log(`[wasm-checker] query failed: ${err?.stack ?? err}`);
    return none;
  });

/** What a file shows when the compiler stopped on it, since a list without errors reads as a clean one. */
export const stoppedDiagnostic = (): VLDiagnostic => ({
  message: "The VL compiler stopped while checking this file, so its errors are not shown. " +
    "This is a bug in vl, not in your program.",
  severity: "error",
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
  source: "vl",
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
  const { word = "" } = wordAt(text, pos) ?? {};
  const site = await ask(ctx, checker.definitionSiteAt(text, entryKey, reader, pos.line, pos.character), undefined) ??
    await ask(ctx, importedAt(word, text, entryKey, reader, checker, pos), undefined);
  if (site === undefined) return null;
  return site.key === entryKey ? { range: site.range } : { key: site.key, range: site.range };
};

// ---- find references --------------------------------------------------------

/** One occurrence, in the document `uri`. */
export type FeatureLocation = { uri: string; range: LspRange };

/**
 * Every occurrence of the binding at `pos`: across the open buffers and the disk crawl for an
 * exported one, else in this file. Null when there is none.
 */
export const referencesAt = async (
  text: string,
  pos: FeaturePosition,
  includeDeclaration: boolean,
  ctx: FeatureContext,
  workspace: FeatureWorkspace,
): Promise<FeatureLocation[] | null> => {
  const { checker, entryKey, reader } = ctx;
  const word = wordAt(text, pos)?.word;
  if (word === undefined) return null;
  const docs = () => docsWith(text, ctx, workspace);
  const everywhere = await ask(
    ctx,
    crossFileReferences(word, text, entryKey, docs, reader, checker, includeDeclaration, pos, workspace),
    null,
  );
  if (everywhere !== undefined) return everywhere;
  const here = await ask(
    ctx,
    checker.referencesAt(text, entryKey, reader, pos.line, pos.character, includeDeclaration),
    [],
  );
  return here.length === 0 ? null : here.map((range) => ({ uri: workspace.uri, range }));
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
  const repaired = repairedSource(text, pos.line, pos.character, site);
  let sig: Awaited<ReturnType<typeof signature>>;
  if (checker.asksCore()) {
    // The new core reads the statement alone: the first of these that parses, a quote being open in the third.
    const tries = [text, repaired, repairedSource(text, pos.line, pos.character, { ...site, missingClosers: `"${site.missingClosers}` })];
    let read = repaired ?? text;
    for (const one of [...tries, closeLineAt(text, pos.line, pos.character, checker)]) {
      if (one === undefined || !await checker.reads(one, entryKey, reader)) continue;
      read = one;
      break;
    }
    sig = await signature(read);
  } else {
    sig = await signature(text) ?? (repaired === undefined ? undefined : await signature(repaired));
  }
  if (sig === undefined) return null;
  const { label, parameters } = signatureLabel(site.name, sig);
  return { label, parameters, activeParameter: site.activeArgument };
};

// ---- hover ------------------------------------------------------------------

// The `///` block as prose, then the code as a fenced `vl` block, then a note of an exact constant.
const hoverMarkdown = (code: string, doc?: string, note?: string): string =>
  [docMarkdown(code, VL_LANGUAGE_ID, doc), note?.trim()].filter(Boolean).join("\n\n");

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
  if (!t) return await hoverImportAt(word, text, pos, ctx);
  return hoverMarkdown(`${word}: ${t}`, doc);
};

/** What the declaring module's own hover says of the name at `pos` in an import or re-export. */
const hoverImportAt = async (
  word: string,
  text: string,
  pos: FeaturePosition,
  ctx: FeatureContext,
): Promise<string | null> => {
  const { checker, entryKey, reader } = ctx;
  if (!moduleSpecs(text, entryKey, checker).some((s) => [s.name, s.alias].some((t) => t && touches(t, pos)))) {
    return null;
  }
  const site = await ask(ctx, importedAt(word, text, entryKey, reader, checker, pos), undefined);
  const home = site && await reader(site.key);
  // By name, since the workspace's copy of a std module can place it elsewhere than the checker's.
  const decl = home && checker.moduleSurface(home, site.key).exports.find((e) => e.name === site.exportedName);
  if (!decl) return null;
  return hoverAt(home, { line: decl.declLine - 1, character: decl.declCol }, { ...ctx, entryKey: site.key });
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
  const { entryKey, reader, checker } = ctx;
  const texts = await docsWith(text, ctx, workspace);
  const answer = await renameEdits(plan, newName, text, entryKey, workspace.uri, texts, reader, checker, workspace);
  if ("error" in answer) return answer;
  const changes = await keepFieldNames(answer.changes, plan.word, texts, checker, workspace);
  const hazard = await renameHazard(changes, plan, newName, texts, reader, checker, workspace);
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

const CLOSERS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/**
 * `source` with the line being typed cut at (`line`, `character`) and closed there: a block for
 * each `if`, `while`, `for` or `match` still without one, and every bracket the line opened.
 */
const closeLineAt = (source: string, line: number, character: number, checker: Pick<WasmChecker, "tokens">): string => {
  const lines = source.split("\n");
  const open: string[] = [];
  for (const t of checker.tokens(lines[line].slice(0, character))) {
    if (["if", "while", "for", "match"].includes(t.text)) open.push(" {}");
    else if (t.kind === "punct" && t.text in CLOSERS) {
      if (t.text === "{" && open.at(-1) === " {}") open.pop();
      open.push(CLOSERS[t.text]);
    } else if (t.kind === "punct" && t.text === open.at(-1)) open.pop();
  }
  lines[line] = lines[line].slice(0, character) + open.reverse().join("");
  return lines.join("\n");
};

const before = (a: FeaturePosition, b: FeaturePosition): boolean =>
  a.line < b.line || (a.line === b.line && a.character < b.character);

/** Whether `pos` is in a string's text or a comment, where nothing is a name. */
const inPlainText = (toks: readonly Token[], pos: FeaturePosition): boolean => {
  const t = toks[lastBefore(toks, pos)];
  return t !== undefined && ["string", "template", "comment"].includes(t.kind) &&
    (before(pos, t.end) || (t.kind === "comment" && t.text.startsWith("//") && !before(t.end, pos)));
};

/** The import whose braces hold `pos`. */
const importListAt = (
  imports: readonly ImportStatement[],
  toks: readonly Token[],
  pos: FeaturePosition,
): ImportStatement | undefined => {
  const last = toks[lastBefore(toks, pos)];
  return imports.find((stmt) => {
    if (last === undefined || last.from < stmt.from || last.to > stmt.to) return false;
    const inside = toks.filter((t) => t.from >= stmt.from && t.to <= stmt.to);
    const [open, close] = ["{", "}"].map((b) => inside.find((t) => t.text === b && t.kind === "punct"));
    return open !== undefined && close !== undefined && !before(pos, open.end) && !before(close.start, pos);
  });
};

/**
 * Completions at `pos`. After a `.`: the receiver's fields, then the UFCS functions it
 * dispatches to (with an import edit when unimported). In an import's braces: what its module
 * exports. In a comment: nothing. In a record literal: the fields it lacks. Elsewhere: the
 * literals or `match` patterns expected there, which are all a string gets, then builtins, scope
 * bindings, type names, unimported std exports, keywords and snippets. `stdCache` memoises std
 * surfaces.
 */
export const completionsAt = async (
  text: string,
  pos: FeaturePosition,
  ctx: FeatureContext,
  stdCache: StdSurfaceCache,
): Promise<Completion[]> => {
  const { checker, entryKey, reader } = ctx;
  const file = sourceTextOf(text, checker);
  const linePrefix = lineAt(text, pos.line).slice(0, pos.character);
  const held = stringAt(file.tokens, pos);
  if (held === undefined && inPlainText(file.tokens, pos)) return [];
  const listed = importListAt(file.imports, file.tokens, pos);
  if (listed !== undefined) {
    const key = checker.resolveSpecifier(listed.path, entryKey);
    const names = new Set(checker.moduleSurface((await reader(key)) ?? "", key).exports.map((e) => e.name));
    for (const spec of listed.specs ?? []) names.delete(spec.name.text);
    return [...names].map((name) => ({ name, kind: "variable" }));
  }
  const dotted = held === undefined && linePrefix.endsWith(".");
  // A word being typed is read as it stands, so a keystroke costs no check but the document's.
  const asWritten = dotted || (held === undefined && wordAt(text, pos) !== undefined);
  const unread = !asWritten &&
    await ask(ctx, checker.expectedAt(text, entryKey, reader, 0, 0), undefined) === null;
  const parses = checker.asksCore() ? (s: string) => checker.reads(s, entryKey, reader) : checker.parses;
  const source = unread ? await filledAt(text, pos, held, parses) : text;
  const expected = dotted ? [] : await expectedCompletions(
    source === text ? file.tokens : checker.tokens(source),
    pos,
    async (at, arg) =>
      await ask(ctx, checker.expectedAt(source, entryKey, reader, at.line, at.character, arg), undefined) ?? undefined,
  );
  if (held !== undefined || expected[0]?.kind === "property") return expected;
  const std = (beside?: [string, string]) => stdExportSurfaces(checker, reader, reader, stdCache, beside);

  if (dotted) {
    // One source answers both halves: the receiver's fields, then its UFCS functions, over the
    // file's graph plus every std module, which the new core holds without an import.
    const probe = ufcsProbeSource(text, file.imports, checker.asksCore() ? [] : ufcsProbeModules(await std()), pos);
    if (!await checker.reads(probe.source, entryKey, reader)) probe.source = closeLineAt(probe.source, pos.line + probe.lineOffset, pos.character + UFCS_PROBE_PROP.length, checker);
    const at = [probe.source, entryKey, reader, pos.line + probe.lineOffset, pos.character] as const;
    const fields = memberCompletionsFromWasm(await ask(ctx, checker.memberCompletionsAt(...at), []));
    const byName = new Set(fields.map((f) => f.name));
    const candidates = await ask(ctx, checker.ufcsCandidatesAt(...at), []);
    const taken = (name: string) => byName.has(name);
    // What the receiver has itself comes before a function that takes it.
    const own = fields.map((f) => ({ ...f, sortText: `0${f.name}` }));
    return [...own, ...ufcsCompletions(file, entryKey, candidates, taken, checker.resolveSpecifier)];
  }

  // The new core reads the names that a name there could have, so the text holds one.
  let named = source;
  if (checker.asksCore()) {
    const line = lineAt(text, pos.line), word = asWritten ? wordAt(text, pos) : undefined;
    const from = word?.range.start.character ?? pos.character, to = word?.range.end.character ?? pos.character;
    const lines = text.split("\n");
    const withLine = (now: string) => [...lines.slice(0, pos.line), now, ...lines.slice(pos.line + 1)].join("\n");
    const probed = withLine(line.slice(0, from) + UFCS_PROBE_PROP + line.slice(to));
    const closed = (t: string, end: number) => closeLineAt(t, pos.line, end, checker);
    const past = from + UFCS_PROBE_PROP.length;
    // A keyword is no name, and a longer word may be meant.
    const kept = word !== undefined && file.tokens[lastBefore(file.tokens, pos)]?.kind !== "keyword";
    const tries = [
      ...(kept ? [() => source, () => closed(source, pos.character)] : [() => probed, () => closed(probed, past)]),
      // Where no name can stand, what a statement there could start with.
      () => withLine(line.slice(0, from).replace(/\S/g, " ") + UFCS_PROBE_PROP),
    ];
    named = tries[1]();
    for (const one of tries) {
      const now = one();
      if (!await checker.reads(now, entryKey, reader)) continue;
      named = now;
      break;
    }
  }
  const stdExports = await std([named, entryKey]);
  const bindings = await ask(
    ctx,
    checker.scopeAt(named, entryKey, reader, pos.line, pos.character),
    [],
  );
  const byName = new Map<string, Completion>();
  for (const c of builtinCompletionsFromWasm(checker.builtinCompletions())) {
    byName.set(c.name, c);
  }
  for (const c of scopeCompletionsFromBindings(bindings)) byName.set(c.name, c);
  // Type names never take a label a value already holds: at a use site the value is
  // what the author reaches for.
  const typeNames = await ask(ctx, checker.typeNamesAt(named, entryKey, reader), []);
  for (const c of typeCompletionsFromWasm(typeNames, (n) => byName.has(n))) {
    byName.set(c.name, c);
  }
  const autoImports = stdAutoImportCompletions(file, stdExports, (name) => byName.has(name));
  return [
    ...expected,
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
  checker: Pick<WasmChecker, "lint" | "formatSrc" | "tokens" | "parses"> | undefined,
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
  // Where the file does not parse, a use may stand in the part that was not read.
  if (kindMatchesOnly(ORGANIZE_IMPORTS, only) && checker.parses(text)) {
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
  line: number; // 0-based decl-name line
  character: number; // 0-based decl-name col
};

/**
 * One lens per export of `text` that `useMap`, the unused-export pass's last result, has a row
 * for. Its count is the number of locations {@link codeLensLocationsAt} finds.
 */
export const codeLensesAt = (
  text: string,
  uri: string,
  ctx: FeatureContext,
  useMap: UnusedExportUseMap,
): { range: LspRange; data: RefLensData }[] => {
  const counted = useMap.get(ctx.entryKey);
  const { exports } = ctx.checker.moduleSurface(text, ctx.entryKey);
  // The first declaration of a name wins.
  return exports.filter((e, i) => counted?.has(e.name) && exports.findIndex((f) => f.name === e.name) === i).map((e) => {
    const start = { line: Math.max(0, e.declLine - 1), character: e.declCol };
    return { range: { start, end: { ...start, character: e.declCol + e.name.length } }, data: { uri, ...start } };
  });
};

/**
 * The references a lens counts and opens, without the declaration it stands on, from the export's
 * own document `text`. Empty when the search fails.
 */
export const codeLensLocationsAt = async (
  data: RefLensData,
  text: string,
  ctx: FeatureContext,
  workspace: FeatureWorkspace,
): Promise<FeatureLocation[]> => {
  const at = { line: data.line, character: data.character };
  const refs = await referencesAt(text, at, false, ctx, workspace);
  return refs ?? [];
};
