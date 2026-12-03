// LSP quick-fix (code action) computation for VL lint diagnostics (B17).
//
// PURE logic only — no `vscode-languageserver` runtime types. Each fix is
// derived from a lint diagnostic's stable `code` plus its precise `range`
// (identifier span) and the document text, producing plain `{ range, newText }`
// text edits. `server.ts` wraps these in `CodeAction`/`WorkspaceEdit` envelopes;
// keeping the edit math here makes it Deno-checkable and unit-testable without
// standing up an LSP connection.
//
// LSP ranges are 0-based line / 0-based character (the shape the lint pass
// already emits, via `rangeFromCtx`).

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
 * Quick-fix for an `unused-variable` diagnostic: insert a leading `_` at the
 * identifier start, marking it intentionally unused. The diagnostic `range`
 * starts at the identifier, so a zero-width insert there is exact and robust.
 *
 * This is the SAFE default for an unused binding (it never deletes code), so it
 * is the `isPreferred` fix — the one VS Code's "Auto Fix" command applies — while
 * `removeBindingFix` stays a non-preferred, manually-chosen alternative.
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
 * Quick-fix for an `unused-variable` diagnostic: remove the binding's whole
 * declaration line. The diagnostic range covers only the identifier, so we
 * delete the entire physical line it sits on (`let x = …` is a single-line
 * statement in idiomatic VL). Returns `null` when the line is out of range.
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
 * Parse the specifier list of an `import { … } from "…"` line into the content
 * span (leading/trailing whitespace trimmed) of each comma-separated specifier.
 * Returns `null` if the line has no `{ … }` clause. A trailing comma yields no
 * extra (empty) specifier. Columns are 0-based offsets into `line`.
 *
 * Specifiers are simple (`name` or `name as local`) with no nesting, so a flat
 * comma split is exact — there are no commas inside a specifier to escape.
 */
const importSpecifierSpans = (line: string): ImportSpecifierSpan[] | null => {
  const lbrace = line.indexOf("{");
  const rbrace = line.indexOf("}", lbrace + 1);
  if (lbrace < 0 || rbrace < 0) return null;
  const spans: ImportSpecifierSpan[] = [];
  // Walk each comma-delimited segment in (lbrace, rbrace), trimming whitespace to
  // get the actual content span. An all-whitespace segment (e.g. after a trailing
  // comma) is skipped so it never becomes a phantom specifier.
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
 * Quick-fix for an `unused-import` diagnostic: remove the unused import. The
 * diagnostic range starts at the imported LOCAL name (`a`, or the `as`-alias `y`
 * in `{ x as y }`), which sits inside exactly one specifier of the `import { … }`
 * clause on that line.
 *
 *   - Only specifier (`import { a } from "./x"`) → delete the ENTIRE import line,
 *     including its trailing newline (nothing is left to import).
 *   - Otherwise delete just that specifier and one adjacent comma so no dangling
 *     or leading comma remains:
 *       · not the last specifier → delete from its content start up to the next
 *         specifier's content start (drops `a, ` → `{ b }` from `{ a, b }`).
 *       · the last specifier      → delete from the previous specifier's content
 *         end through this one's end (drops `, b` → `{ a }` from `{ a, b }`).
 *     For `{ x as y }` the whole `x as y` specifier is the content span, so the
 *     entire alias clause is removed.
 *
 * Returns `null` when the line is out of range or has no `{ … }` clause / no
 * specifier under the diagnostic range (defensive — the lint always points at a
 * real import local).
 *
 * Like `removeBindingFix` this DELETES code, so it is not `isPreferred` (Auto Fix
 * never silently removes an import); but it is the ONLY fix offered for an unused
 * import — there is no `_`-prefix alternative (prefixing would require aliasing).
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
 * Quick-fix for an `unused-pure-expression` diagnostic: remove the no-effect
 * expression statement's whole physical line. Same single-line model as
 * `removeBindingFix` (an idiomatic VL expression statement is one line); the
 * diagnostic is anchored on the expression's line, so deleting that line —
 * including its trailing newline — removes the statement. Returns `null` when
 * the line is out of range. Like the other deleting fixes it is NOT
 * `isPreferred`: Auto Fix never silently removes code.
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
 * Quick-fix for a `prefer-const` diagnostic: a never-reassigned `let` should be
 * `const`. We find the `let` keyword on the diagnostic's line and replace it with
 * `const`. This works regardless of whether the diagnostic range points at the
 * `let` keyword itself (the lint's current behaviour — the actionable token) or
 * at the variable identifier (its historical position): in both cases the first
 * `let` word on the line is the declaration keyword. Returns `null` if no `let`
 * keyword is found at/before the diagnostic range start.
 */
export const letToConstFix = (
  source: string,
  range: LspRange,
): QuickFix | null => {
  const lines = splitLines(source);
  const line = range.start.line;
  if (line < 0 || line >= lines.length) return null;
  const text = lines[line];
  // Match `let` as a whole word at/before the diagnostic start — the first `let`
  // word on the line is the declaration keyword. `>` (not `>=`) so a range that
  // starts exactly ON the `let` keyword (the lint's current range) is accepted.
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

/**
 * A lint diagnostic reduced to the fields code-action discovery needs: its
 * stable `code`, `source`, and `range`. Both the editor-supplied diagnostics and
 * the server's cached `VLDiagnostic`s structurally satisfy this shape.
 */
export type FixableDiagnostic = {
  code?: string | number;
  source?: string;
  range: LspRange;
  /**
   * The code's structured payload (`compiler/diagnostics.ts`
   * {@link VLDiagnosticData} — every value a list of strings), when the
   * diagnostic carries one. TYPED `unknown` ON PURPOSE: an editor-supplied
   * diagnostic has been through the client's JSON and back, so this is a real
   * untrusted boundary and the reader validates rather than asserts.
   */
  data?: unknown;
  /**
   * The diagnostic's text. Read ONLY by {@link ufcsMissingImportAt}, and only
   * while the missing-UFCS-import diagnostic has no code of its own — every other
   * fix here dispatches on `code`, which is the design and stays it.
   */
  message?: string;
};

// ---- missing UFCS import ------------------------------------------------------
//
// `expect(1 + 2).toEqual(3)` needs `toEqual` imported, because VL resolves a UFCS
// call against names IN SCOPE and never by looking into the receiver's module
// (DECISIONS.md, owner 2026-09-02). The compiler USED to report `no field 'toEqual'
// on Expectation<i32>` — true, and useless to someone who has not met the rule.
// The fix that helps is the import, and the CHECKER already decided which modules
// could supply it: the diagnostic's `data` carries them, so this file needs no
// second opinion about types.

/** The stable code D1230's diagnostic carries (compile-goal track, vl-07). */
export const UFCS_NOT_IMPORTED_CODE = "ufcs-not-imported";

/**
 * The code of an undeclared name some module exports (`undeclared identifier 'X' — `X`
 * is exported by …`). Same payload as {@link UFCS_NOT_IMPORTED_CODE} — `member` and one
 * `modules` field per exporter — and the same fix, so the readers below take either.
 */
export const MISSING_IMPORT_CODE = "missing-import";

/** Whether `code` is one of the two codes whose fix is an import. */
const isImportCode = (code: string | number | undefined): boolean =>
  code === UFCS_NOT_IMPORTED_CODE || code === MISSING_IMPORT_CODE;

/**
 * The CATEGORY of a diagnostic code — everything before the first `;`.
 *
 * KEPT AS A TOLERANT READER, DEPENDED ON BY NOTHING. A code is a bare category
 * now and the payload rides `data`, so `===` is the comparison every consumer
 * here makes. This survives because the mistake it guards against is cheap to
 * make again: a code that quietly grows a `;payload` suffix would silently stop
 * matching an equality test, which is exactly what happened once (D1230).
 */
export const diagCategory = (code: string | number | undefined): string =>
  typeof code === "string" ? (code.split(";", 1)[0] ?? "") : "";

/**
 * The member NAME a missing-UFCS-import diagnostic is about, or undefined when
 * `diag` is not one.
 *
 * THE CODE IS THE ONLY ROUTE, compared with `===`. The message-shape fallback was
 * retired when the compiler half landed and the sentence stopped being
 * `no field '<name>' on <Type>`. The NAME comes from neither the code nor the
 * message — it is read out of `source` at the diagnostic's own range, which is the
 * property token — so a future rewording needs no re-teaching here, and a
 * diagnostic whose range does not sit on an identifier is not this one.
 *
 * `data.member` says the same thing and is not used: the range read works against
 * a seed too old to carry `data` at all, and the two must agree or the range is
 * wrong, which is a bug the edit would land in the wrong place for anyway.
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
 * The module SPECIFIERS a missing-UFCS-import diagnostic offers, straight from the
 * checker's own answer — `data.modules`, one field per candidate, already spelled
 * the way this file can write it (its own import text, or a `std:` key).
 *
 * `cached` IS THE SERVER'S COPY OF THE SAME DIAGNOSTIC, and it is here because
 * `data` is an LSP 3.16 field a client is not obliged to round-trip. When the
 * editor-supplied diagnostic lost it, the identically-coded, identically-ranged
 * cached one still has it. Empty means "offer nothing" — the diagnostic is
 * unchanged and the reader keeps the sentence, which is the right failure.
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
 * One `` Import `name` from "M" `` action per candidate module — several modules
 * may export a `self`-function of the same name, and each import is a different
 * program, so the author picks rather than the editor guessing. The candidates are
 * the diagnostic's own `data.modules` ({@link ufcsImportModules}), so every one of
 * them really does export a function this receiver dispatches to: the checker
 * decided that, not this file.
 *
 * `moduleSpecs` are SPECIFIERS, the thing an import statement spells (`./shapes`),
 * not module keys (`/proj/shapes.vl`) — the payload already carries them that way.
 * The title shows the same string, so what the action promises is what lands in
 * the file.
 *
 * A module whose import already binds the name yields no action (`importEdit`
 * returns undefined) — that diagnostic is about something else, and offering a
 * no-op edit would be worse than offering nothing.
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
 * The set of `vital` lint diagnostics to offer fixes for in `onCodeAction`,
 * given the editor-supplied diagnostics (pre-filtered to the requested range)
 * and the server's most-recently-cached diagnostics for the document.
 *
 * The editor-supplied set is primary; we additionally surface any cached `vital`
 * diagnostic whose range line overlaps `requestRange`, so a fix is still offered
 * when the cursor sits on the binding's line but off the diagnostic's exact range
 * (e.g. on the variable name while `prefer-const` points at the `let` keyword).
 * De-duplicated by `code` + range so a diagnostic in both sources is offered once.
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
    if (d.source !== "vital") return;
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
 * Quick-fix for `empty-container-contradicted`: a store contradicted the type an
 * empty `Map()` or `[]` inferred from its first use, and the checker's payload is
 * the one edit that writes the union type — `Map()` replaced by
 * `Map<string, i32 | string>()`, or `: (i32 | string)[]` inserted after a list
 * binding's name. `line`/`endLine` are 1-based, `col`/`endCol` 0-based. Absent
 * when the checker found no single edit (a map built away from its binding).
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

/**
 * All quick-fixes offered for one lint diagnostic, dispatched on its `code`.
 * `code`/`range` come straight from the `VLDiagnostic`. Unknown codes yield no
 * fixes (the caller simply offers nothing).
 */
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
      // A clean mirror of the unused-variable underscore fix: insert a leading
      // `_` at the function name to mark it intentionally unused (the rule then
      // downgrades it to a hint). The diagnostic range starts at the identifier,
      // so a zero-width insert there is exact. We do NOT offer a "remove" fix:
      // `removeBindingFix` deletes a single physical line, but a function spans
      // multiple lines, so a clean removal would need the full declaration span
      // (not tracked here) — the safe, never-deletes underscore fix is the only
      // one offered (also the `export it` alternative is a manual edit, not a
      // mechanical fix).
      return [prefixWithUnderscoreFix(range)];
    }
    case "unused-import":
    case "duplicate-import": {
      // Imports get ONLY the remove-import fix — no `_`-prefix (that would need
      // aliasing, not a bare `_`-insert). Removes the specifier, or the whole
      // `import` line when it was the only one.
      //
      // `duplicate-import` shares the arm because it shares everything the fix
      // reads: the same anchor (the specifier's NAME token) and the same repair
      // (delete that specifier). Its diagnostic points at the SECOND, redundant
      // occurrence, so removing it is exactly "remove one".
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
