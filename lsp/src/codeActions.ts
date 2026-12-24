// Quick-fix edits for VL lint diagnostics (B17), computed from a diagnostic's `code`, its
// `range` and the document's tokens as plain `{ range, newText }` edits; `server.ts` wraps them
// in `CodeAction`s. Ranges are 0-based LSP.

import { lineAt } from "./editorText.ts";
import { specAt, type Token } from "./tokens.ts";
import {
  type CompletionEdit,
  importInsertionEdit,
  type LspRange,
  organizeImportEdits,
  type SourceText,
} from "./typeFeatures.ts";

/** A computed quick-fix: a title plus the edits that apply it. */
export type QuickFix = {
  title: string;
  /** Stable id so the server can pick a `CodeActionKind` / ordering. */
  kind: "quickfix";
  /** True for the diagnostic's "preferred" (default) fix. */
  isPreferred?: boolean;
  edits: CompletionEdit[];
};

/**
 * `unused-variable`: insert `_` at the identifier start. It never deletes code, so it is the
 * preferred fix that Auto Fix applies; deleting the binding is the manual alternative.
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

/** `prefixWithUnderscoreFix`, or `null` for `self`, which makes a function a method, and where `_name` is taken. */
const underscoreFix = (file: SourceText, range: LspRange): QuickFix | null => {
  const name = lineAt(file.source, range.start.line).slice(range.start.character, range.end.character);
  const taken = file.tokens.some((t) => t.kind === "name" && t.text === `_${name}`);
  return name === "self" || taken ? null : prefixWithUnderscoreFix(range);
};

/** Whether an arrow starts at `i`: it lexes as `=` then `>`. */
const isArrow = (toks: readonly Token[], i: number): boolean => toks[i].text === "=" && toks[i + 1]?.text === ">";

/**
 * Whether evaluating `init`, an initializer's tokens, may do something beyond its value. Only a
 * literal, a name, a field and a list or record of those surely does not: a call runs code, an
 * operator can be declared, and an index or a division can trap.
 */
const mayHaveEffects = (init: readonly Token[]): boolean => {
  let depth = 0;
  for (const [i, t] of init.entries()) {
    if (t.kind === "punct" && "([{".includes(t.text)) depth++;
    if (t.kind === "punct" && ")]}".includes(t.text)) depth--;
    if (depth === 0 && isArrow(init, i)) return false; // a lambda, which is not run here
  }
  return init.some((t, i) => {
    if (t.kind === "punct") {
      const value = i > 0 && (init[i - 1].kind === "name" || [")", "]", ">"].includes(init[i - 1].text));
      return value && init[i - 1].text !== "Map" && (t.text === "(" || t.text === "[");
    }
    return !["name", "number", "string", "literal"].includes(t.kind);
  });
};

/** The last line of the statement at `code[i]`; undefined when it shares that line's end. */
const statementEnd = (code: readonly Token[], i: number): number | undefined => {
  for (let depth = 0; i < code.length; i++) {
    const t = code[i];
    const next = code[i + 1];
    if (t.kind === "punct" && "([{".includes(t.text)) depth++;
    if (t.kind === "punct" && ")]}".includes(t.text) && --depth < 0) return undefined;
    if (depth === 0 && t.kind === "punct" && t.text === ";" && next?.start.line === t.end.line) return undefined;
    if (depth > 0 || t.kind === "operator" || next?.start.line === t.end.line) continue;
    // The next line continues this one when its first token cannot begin an expression (spec L4.2).
    const more = next?.kind === "operator" ? !["-", "!", "~"].includes(next.text) : next?.kind !== "string" && [".", "?.", "is", "else"].includes(next?.text ?? "");
    if (!more) return t.end.line;
  }
  return undefined;
};

/**
 * Delete the lines of the statement `range` points into: its first token (an expression), or
 * the name after its `let`/`const`. `null` for anything else, such as a loop variable, whose
 * line holds more than the diagnostic is about. Not preferred, since it deletes code.
 */
export const removeStatementFix = (
  file: SourceText,
  range: LspRange,
  title: string,
): QuickFix | null => {
  const code = file.tokens.filter((t) => t.kind !== "comment");
  const { line, character } = range.start;
  const first = code.findIndex((t) => t.start.line === line);
  if (first < 0 || code[first - 1]?.end.line === line) return null;
  const at = code[first].text === "let" || code[first].text === "const" ? first + 1 : first;
  if (code[at]?.start.line !== line || code[at].start.character !== character) return null;
  const last = statementEnd(code, first);
  if (last === undefined) return null;
  const eq = at > first ? code.findIndex((t, i) => i > at && /^>*=$/.test(t.text) && !isArrow(code, i)) : -1;
  const init = eq < 0 ? [] : code.slice(eq + 1).filter((t) => t.end.line <= last);
  if (mayHaveEffects(init)) {
    // A `{` would open a block where a statement starts.
    if (init[0].text === "{") return null;
    const edits = [{ range: { start: code[first].start, end: init[0].start }, newText: "" }];
    return { title: `${title}, keep what it runs`, kind: "quickfix", edits };
  }
  const lines = file.source.split("\n");
  const end = last + 1 < lines.length
    ? { line: last + 1, character: 0 }
    : { line: last, character: lines[last].length };
  return {
    title,
    kind: "quickfix",
    edits: [{ range: { start: { line, character: 0 }, end }, newText: "" }],
  };
};

/**
 * `unused-import` and `duplicate-import`: organize the one statement under `range` without the
 * specifier there. `null` when no specifier is. Not preferred, since it deletes code.
 */
export const removeImportFix = (file: SourceText, range: LspRange): QuickFix | null => {
  const imports = file.imports.filter((s) => specAt(s.specs ?? [], range.start) >= 0);
  const edits = organizeImportEdits({ ...file, imports }, [range]);
  return edits.length === 0 ? null : { title: "Remove unused import", kind: "quickfix", edits };
};

/**
 * `prefer-const`: replace the first `let` at or before the diagnostic start on its line with
 * `const`. `null` when there is none.
 */
export const letToConstFix = (
  source: string,
  range: LspRange,
): QuickFix | null => {
  const line = range.start.line;
  const text = lineAt(source, line);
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

/** `dollar-brace-hole`: the `$` the diagnostic starts on becomes a `\`. */
export const dollarHoleFix = ({ start }: LspRange): QuickFix => ({
  title: "Print the value: write `\\{…}`",
  kind: "quickfix",
  isPreferred: true,
  edits: [{ range: { start, end: { ...start, character: start.character + 1 } }, newText: "\\" }],
});

/**
 * A type error that names the spelling to use in place of another: `did you mean 'f64'?`, or
 * `==` for `===`. The refused spelling is replaced where it stands once in the range.
 */
export const spellingFix = (file: SourceText, { message = "", range }: FixableDiagnostic): QuickFix | null => {
  const m = /'\.?(\w+)'.*; did you mean '\.?(\w+)'\?$/.exec(message) ?? /^`([!=]==)` .* use `([!=]=)`$/.exec(message);
  const { start, end } = range;
  if (m === null || start.line !== end.line) return null;
  const at = lineAt(file.source, start.line).slice(start.character, end.character).split(new RegExp(/\w/.test(m[1]) ? `\\b${m[1]}\\b` : m[1]));
  if (at.length !== 2) return null;
  const character = start.character + at[0].length;
  return {
    title: `Change \`${m[1]}\` to \`${m[2]}\``,
    kind: "quickfix",
    isPreferred: true,
    edits: [{
      range: { start: { line: start.line, character }, end: { line: start.line, character: character + m[1].length } },
      newText: m[2],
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

/** The stable code the missing-import diagnostic carries. */
export const UFCS_NOT_IMPORTED_CODE = "ufcs-not-imported";

/**
 * An undeclared name some module exports. Same payload as {@link UFCS_NOT_IMPORTED_CODE}
 * (`member` and one `modules` field per exporter) and the same fix.
 */
export const MISSING_IMPORT_CODE = "missing-import";

/** Whether `code` is one of the two codes whose fix is an import. */
const isImportCode = (code: string | number | undefined): boolean =>
  code === UFCS_NOT_IMPORTED_CODE || code === MISSING_IMPORT_CODE;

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
  const { start, end } = diag.range;
  const name = lineAt(source, start.line)
    .slice(start.character, end.line === start.line ? end.character : undefined);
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
  const own = dataList(diag.data, "modules");
  if (own !== undefined) return own;
  for (const d of cached) {
    if (d.code !== diag.code) continue;
    if (d.range.start.line !== diag.range.start.line) continue;
    if (d.range.start.character !== diag.range.start.character) continue;
    const twin = dataList(d.data, "modules");
    if (twin !== undefined) return twin;
  }
  return [];
};

/** `data[key]` when it really is a list of strings, else undefined. */
const dataList = (data: unknown, key: string): string[] | undefined => {
  const v = (data as Record<string, unknown> | null | undefined)?.[key];
  return Array.isArray(v) && v.every((m) => typeof m === "string") ? v : undefined;
};

/**
 * One `` Import `name` from "M" `` action per candidate specifier; several modules can export
 * the same `self`-function, so the author picks. A module whose import already binds the name
 * yields no action.
 */
export const ufcsImportFixes = (
  file: SourceText,
  name: string,
  moduleSpecs: string[],
): QuickFix[] =>
  [...new Set(moduleSpecs)].flatMap((spec): QuickFix[] => {
    const edit = spec === "" ? undefined : importInsertionEdit(file, spec, name);
    if (edit === undefined) return [];
    return [{
      title: `Import \`${name}\` from "${spec}"`,
      kind: "quickfix",
      // Preferred when it is the only candidate: with two modules exporting the
      // name there is no default, and marking one would make "Auto Fix" pick it.
      ...(moduleSpecs.length === 1 ? { isPreferred: true } : {}),
      edits: [edit],
    }];
  });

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

/**
 * `empty-container-contradicted`: the checker's payload is the edit that writes the union
 * type (`Map()` to `Map<string, i32 | string>()`, or `: (i32 | string)[]` after a list
 * binding). `line`/`endLine` are 1-based, `col`/`endCol` 0-based. `null` without one.
 */
export const emptyContainerFix = (data: unknown): QuickFix | null => {
  const one = (key: string) => {
    const v = dataList(data, key);
    return v?.length === 1 ? v[0] : undefined;
  };
  const text = one("text");
  const nums = ["line", "col", "endLine", "endCol"].map((k) => Number(one(k)));
  if (text === undefined || nums.some((n) => !Number.isInteger(n))) return null;
  const [line, col, endLine, endCol] = nums;
  // A `_` stands for a type not decided yet, which no program can spell.
  if (line < 1 || endLine < line || /\b_\b/.test(text)) return null;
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
  file: SourceText,
  diag: FixableDiagnostic,
): QuickFix[] => {
  const { code, range, data } = diag;
  const fixesOf = (): (QuickFix | null)[] => {
    switch (code) {
      case "empty-container-contradicted":
        return [emptyContainerFix(data)];
      case "unused-variable":
        return [removeStatementFix(file, range, "Remove unused binding"), underscoreFix(file, range)];
      case "unused-function":
        return [underscoreFix(file, range)];
      case "unused-import":
      case "duplicate-import":
        return [removeImportFix(file, range)];
      case "prefer-const":
        return [letToConstFix(file.source, range)];
      case "dollar-brace-hole":
        return [dollarHoleFix(range)];
      case "unused-pure-expression":
        return [removeStatementFix(file, range, "Remove this expression")];
      default:
        return [spellingFix(file, diag)];
    }
  };
  return fixesOf().filter((f) => f !== null);
};
