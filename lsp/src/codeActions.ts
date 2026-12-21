// Quick-fix edits for VL lint diagnostics (B17), computed from a diagnostic's `code`, its
// `range` and the document text as plain `{ range, newText }` edits; `server.ts` wraps them
// in `CodeAction`s. Ranges are 0-based LSP.

export type LspPosition = { line: number; character: number };
export type LspRange = { start: LspPosition; end: LspPosition };
export type LspTextEdit = { range: LspRange; newText: string };

/** A computed quick-fix: a title plus the edits that apply it. */
export type QuickFix = {
  title: string;
  /** Stable id so the server can pick a `CodeActionKind` / ordering. */
  kind: "quickfix";
  /** True for the diagnostic's "preferred" (default) fix. */
  isPreferred?: boolean;
  edits: LspTextEdit[];
};

/** Split document text into physical lines (LSP line indices index this). */
const splitLines = (source: string): string[] => source.split("\n");

/**
 * `unused-variable`: insert `_` at the identifier start. It never deletes code, so it is the
 * preferred fix that Auto Fix applies; `removeBindingFix` is the manual alternative.
 */
export const prefixWithUnderscoreFix = (range: LspRange): QuickFix => ({
  title: "Prefix with `_`",
  kind: "quickfix",
  isPreferred: true,
  edits: [{
    range: { start: range.start, end: range.start },
    newText: "_",
  }],
});

/**
 * `unused-variable`: delete the binding's whole physical line (a VL `let` is one line).
 * `null` when the line is out of range.
 */
export const removeBindingFix = (
  source: string,
  range: LspRange,
): QuickFix | null => {
  const lines = splitLines(source);
  const line = range.start.line;
  if (line < 0 || line >= lines.length) return null;
  // Delete from column 0 of this line to column 0 of the next line (drops the
  // line and its trailing newline). On the last line, delete to its end.
  const end: LspPosition = line + 1 < lines.length
    ? { line: line + 1, character: 0 }
    : { line, character: lines[line].length };
  return {
    title: "Remove unused binding",
    kind: "quickfix",
    edits: [{
      range: { start: { line, character: 0 }, end },
      newText: "",
    }],
  };
};

/** One `import` specifier located on the line: its content's [start, end) cols. */
type ImportSpecifierSpan = { contentStart: number; contentEnd: number };

/**
 * The trimmed span of each specifier in an `import { … }` line, or `null` without a `{ … }`
 * clause. Specifiers are flat (`name` or `name as local`), so a comma split is exact; a
 * trailing comma adds none.
 */
const importSpecifierSpans = (line: string): ImportSpecifierSpan[] | null => {
  const lbrace = line.indexOf("{");
  const rbrace = line.indexOf("}", lbrace + 1);
  if (lbrace < 0 || rbrace < 0) return null;
  const spans: ImportSpecifierSpan[] = [];
  // Each comma-delimited segment, trimmed; an all-whitespace segment is skipped.
  let segStart = lbrace + 1;
  const pushSeg = (from: number, to: number): void => {
    let s = from;
    let e = to;
    while (s < e && /\s/.test(line[s])) s++;
    while (e > s && /\s/.test(line[e - 1])) e--;
    if (e > s) spans.push({ contentStart: s, contentEnd: e });
  };
  for (let i = lbrace + 1; i < rbrace; i++) {
    if (line[i] === ",") {
      pushSeg(segStart, i);
      segStart = i + 1;
    }
  }
  pushSeg(segStart, rbrace);
  return spans;
};

/**
 * `unused-import`: remove the specifier holding the diagnostic's start (the local name or
 * alias). The only specifier takes its whole line with it; otherwise one adjacent comma goes
 * too, the following one or, for the last specifier, the preceding one. `null` when no
 * specifier is under the range. Not preferred, since it deletes code.
 */
export const removeImportFix = (
  source: string,
  range: LspRange,
): QuickFix | null => {
  const lines = splitLines(source);
  const lineIdx = range.start.line;
  if (lineIdx < 0 || lineIdx >= lines.length) return null;
  const line = lines[lineIdx];
  const specs = importSpecifierSpans(line);
  if (!specs || specs.length === 0) return null;

  // The target specifier is the one whose content span covers the diagnostic
  // start column (the local-identifier position).
  const col = range.start.character;
  const target = specs.findIndex(
    (s) => col >= s.contentStart && col <= s.contentEnd,
  );
  if (target < 0) return null;

  // Only specifier → remove the whole import line (incl. its trailing newline,
  // or to end-of-line when it is the last line of the file).
  if (specs.length === 1) {
    const end: LspPosition = lineIdx + 1 < lines.length
      ? { line: lineIdx + 1, character: 0 }
      : { line: lineIdx, character: line.length };
    return {
      title: "Remove unused import",
      kind: "quickfix",
      edits: [{
        range: { start: { line: lineIdx, character: 0 }, end },
        newText: "",
      }],
    };
  }

  // Multi-specifier: drop this specifier plus exactly one neighbouring comma.
  let delStart: number;
  let delEnd: number;
  if (target < specs.length - 1) {
    // Not the last: delete up to the next specifier's content start (its comma
    // and the whitespace after it go too).
    delStart = specs[target].contentStart;
    delEnd = specs[target + 1].contentStart;
  } else {
    // Last specifier: delete back from the previous specifier's content end
    // (taking the comma before this one and the whitespace around it).
    delStart = specs[target - 1].contentEnd;
    delEnd = specs[target].contentEnd;
  }
  return {
    title: "Remove unused import",
    kind: "quickfix",
    edits: [{
      range: {
        start: { line: lineIdx, character: delStart },
        end: { line: lineIdx, character: delEnd },
      },
      newText: "",
    }],
  };
};

/**
 * `unused-pure-expression`: delete the statement's physical line, newline included. `null`
 * when the line is out of range. Not preferred, since it deletes code.
 */
export const removeExpressionFix = (
  source: string,
  range: LspRange,
): QuickFix | null => {
  const lines = splitLines(source);
  const line = range.start.line;
  if (line < 0 || line >= lines.length) return null;
  const end: LspPosition = line + 1 < lines.length
    ? { line: line + 1, character: 0 }
    : { line, character: lines[line].length };
  return {
    title: "Remove this expression",
    kind: "quickfix",
    edits: [{
      range: { start: { line, character: 0 }, end },
      newText: "",
    }],
  };
};

/**
 * `prefer-const`: replace the first `let` at or before the diagnostic start on its line with
 * `const`. `null` when there is none.
 */
export const letToConstFix = (
  source: string,
  range: LspRange,
): QuickFix | null => {
  const lines = splitLines(source);
  const line = range.start.line;
  if (line < 0 || line >= lines.length) return null;
  const text = lines[line];
  // `>` rather than `>=`, so a range starting on the `let` itself is accepted.
  const m = /\blet\b/.exec(text);
  if (!m || m.index > range.start.character) return null;
  return {
    title: "Change `let` to `const`",
    kind: "quickfix",
    isPreferred: true,
    edits: [{
      range: {
        start: { line, character: m.index },
        end: { line, character: m.index + "let".length },
      },
      newText: "const",
    }],
  };
};

/** The fields code-action discovery reads; editor-supplied and cached diagnostics both fit. */
export type FixableDiagnostic = {
  code?: string | number;
  source?: string;
  range: LspRange;
  /**
   * The code's payload ({@link VLDiagnosticData}, every value a list of strings). Typed
   * `unknown` because it has crossed the client's JSON, so readers validate it.
   */
  data?: unknown;
  /** The diagnostic's text. */
  message?: string;
};

// Missing UFCS import: VL resolves `x.f()` against names in scope, never the receiver's module
// (spec E11.4), so `expect(1 + 2).toEqual(3)` needs `toEqual` imported. The diagnostic's
// `data` names the modules the checker found to supply it.

/** The stable code D1230's diagnostic carries (compile-goal track, vl-07). */
export const UFCS_NOT_IMPORTED_CODE = "ufcs-not-imported";

/**
 * An undeclared name some module exports. Same payload as {@link UFCS_NOT_IMPORTED_CODE}
 * (`member` and one `modules` field per exporter) and the same fix.
 */
export const MISSING_IMPORT_CODE = "missing-import";

/** Whether `code` is one of the two codes whose fix is an import. */
const isImportCode = (code: string | number | undefined): boolean =>
  code === UFCS_NOT_IMPORTED_CODE || code === MISSING_IMPORT_CODE;

/** The category of a diagnostic code: everything before the first `;`. */
export const diagCategory = (code: string | number | undefined): string =>
  typeof code === "string" ? (code.split(";", 1)[0] ?? "") : "";

/**
 * The member name a missing-import diagnostic is about, read from `source` at the
 * diagnostic's range (the property token), or undefined when `diag` is not one. The code is
 * compared with `===`.
 */
export const ufcsMissingImportAt = (
  source: string,
  diag: FixableDiagnostic,
): string | undefined => {
  if (!isImportCode(diag.code)) return undefined;
  const line = splitLines(source)[diag.range.start.line];
  if (line === undefined) return undefined;
  const end = diag.range.end.line === diag.range.start.line
    ? diag.range.end.character
    : line.length;
  const name = line.slice(diag.range.start.character, end);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return undefined;
  return name;
};

/**
 * The module specifiers a missing-import diagnostic offers (`data.modules`, already spelled
 * as an import writes them). `cached` is the server's copy of the same diagnostic, for a
 * client that dropped `data`. Empty means offer nothing.
 */
export const ufcsImportModules = (
  diag: FixableDiagnostic,
  cached: readonly FixableDiagnostic[] = [],
): string[] => {
  if (!isImportCode(diag.code)) return [];
  const own = dataModules(diag.data);
  if (own !== undefined) return own;
  for (const d of cached) {
    if (d.code !== diag.code) continue;
    if (d.range.start.line !== diag.range.start.line) continue;
    if (d.range.start.character !== diag.range.start.character) continue;
    const twin = dataModules(d.data);
    if (twin !== undefined) return twin;
  }
  return [];
};

/** `data.modules` when it really is a list of strings, else undefined. */
const dataModules = (data: unknown): string[] | undefined => {
  if (typeof data !== "object" || data === null) return undefined;
  const mods = (data as Record<string, unknown>).modules;
  if (!Array.isArray(mods)) return undefined;
  if (!mods.every((m) => typeof m === "string")) return undefined;
  return mods as string[];
};

/**
 * One `` Import `name` from "M" `` action per candidate specifier; several modules can export
 * the same `self`-function, so the author picks. A module whose import already binds the name
 * yields no action.
 */
export const ufcsImportFixes = (
  source: string,
  name: string,
  moduleSpecs: string[],
  importEdit: (
    source: string,
    moduleSpec: string,
    name: string,
  ) => LspTextEdit | undefined,
): QuickFix[] => {
  const fixes: QuickFix[] = [];
  const seen = new Set<string>();
  for (const spec of moduleSpecs) {
    if (spec.length === 0 || seen.has(spec)) continue;
    seen.add(spec);
    const edit = importEdit(source, spec, name);
    if (edit === undefined) continue;
    fixes.push({
      title: `Import \`${name}\` from "${spec}"`,
      kind: "quickfix",
      // Preferred when it is the only candidate: with two modules exporting the
      // name there is no default, and marking one would make "Auto Fix" pick it.
      ...(moduleSpecs.length === 1 ? { isPreferred: true } : {}),
      edits: [edit],
    });
  }
  return fixes;
};

/** Whether two ranges share any physical line. */
const rangeLinesOverlap = (a: LspRange, b: LspRange): boolean =>
  a.start.line <= b.end.line && a.end.line >= b.start.line;

/**
 * The `vl` diagnostics to offer fixes for: the editor-supplied ones (already filtered to the
 * range) plus cached ones on a line overlapping `requestRange`, so a fix still shows when the
 * cursor is off the exact range. De-duplicated by code and range.
 */
export const fixableDiagnosticsForRange = <D extends FixableDiagnostic>(
  contextDiagnostics: D[],
  cachedDiagnostics: D[],
  requestRange: LspRange,
): D[] => {
  const result: D[] = [];
  const seen = new Set<string>();
  const key = (d: D) =>
    `${d.code}:${d.range.start.line}:${d.range.start.character}:` +
    `${d.range.end.line}:${d.range.end.character}`;
  const add = (d: D) => {
    if (d.source !== "vl") return;
    const k = key(d);
    if (seen.has(k)) return;
    seen.add(k);
    result.push(d);
  };
  for (const d of contextDiagnostics) add(d);
  for (const d of cachedDiagnostics) {
    if (rangeLinesOverlap(d.range, requestRange)) add(d);
  }
  return result;
};

/** The one string `data[key]` holds, when it really is a one-string list. */
const dataOne = (data: unknown, key: string): string | undefined => {
  if (typeof data !== "object" || data === null) return undefined;
  const v = (data as Record<string, unknown>)[key];
  if (!Array.isArray(v) || v.length !== 1 || typeof v[0] !== "string") {
    return undefined;
  }
  return v[0];
};

/**
 * `empty-container-contradicted`: the checker's payload is the edit that writes the union
 * type (`Map()` to `Map<string, i32 | string>()`, or `: (i32 | string)[]` after a list
 * binding). `line`/`endLine` are 1-based, `col`/`endCol` 0-based. `null` without one.
 */
export const emptyContainerFix = (data: unknown): QuickFix | null => {
  const text = dataOne(data, "text");
  const nums = ["line", "col", "endLine", "endCol"].map((k) =>
    Number(dataOne(data, k))
  );
  if (text === undefined || nums.some((n) => !Number.isInteger(n))) return null;
  const [line, col, endLine, endCol] = nums;
  if (line < 1 || endLine < line) return null;
  return {
    title: text.startsWith(":")
      ? `Annotate the list \`${text.slice(1).trim()}\``
      : `Write \`${text}\``,
    kind: "quickfix",
    isPreferred: true,
    edits: [{
      range: {
        start: { line: line - 1, character: col },
        end: { line: endLine - 1, character: endCol },
      },
      newText: text,
    }],
  };
};

/** Every quick-fix for one lint diagnostic, by `code`; unknown codes get none. */
export const quickFixesForDiagnostic = (
  source: string,
  code: string | number | undefined,
  range: LspRange,
  data?: unknown,
): QuickFix[] => {
  switch (code) {
    case "empty-container-contradicted": {
      const fix = emptyContainerFix(data);
      return fix ? [fix] : [];
    }
    case "unused-variable": {
      const fixes: QuickFix[] = [];
      const remove = removeBindingFix(source, range);
      if (remove) fixes.push(remove);
      fixes.push(prefixWithUnderscoreFix(range));
      return fixes;
    }
    case "unused-function": {
      // Only the `_` prefix: a function spans several lines, so there is no line-delete fix.
      return [prefixWithUnderscoreFix(range)];
    }
    case "unused-import":
    case "duplicate-import": {
      // Remove the specifier, or the whole line when it is the only one. `duplicate-import`
      // points at the redundant second occurrence, so the same repair applies.
      const remove = removeImportFix(source, range);
      return remove ? [remove] : [];
    }
    case "prefer-const": {
      const fix = letToConstFix(source, range);
      return fix ? [fix] : [];
    }
    case "unused-pure-expression": {
      // The statement does nothing, so removal is the whole fix — but it deletes
      // code, so it is offered non-preferred (like the other deleting fixes).
      const remove = removeExpressionFix(source, range);
      return remove ? [remove] : [];
    }
    default:
      return [];
  }
};
