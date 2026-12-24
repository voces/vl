// Unit tests for the LSP quick-fix (code action) edit logic (roadmap B17).
//
// The fixes are functions in `lsp/src/codeActions.ts` (no LSP connection needed):
// given a document and a lint diagnostic's `code` and `range`, they return plain `{ range, newText }` text edits. These tests assert
// the produced edits, and — for the keyword/prefix fixes — APPLY the edit to the
// source and check the resulting text, so a regression in the offset math fails
// loudly.
//
// Run with: node --test tests/node/lsp_code_action.ts

import { test } from "node:test";
import {
  dollarHoleFix,
  type FixableDiagnostic,
  fixableDiagnosticsForRange,
  letToConstFix,
  prefixWithUnderscoreFix,
  quickFixesForDiagnostic,
  removeImportFix,
  removeStatementFix,
  spellingFix,
} from "../../lsp/src/codeActions.ts";
import type { CompletionEdit, LspRange } from "../../lsp/src/typeFeatures.ts";
import { file } from "./support/lsp.ts";
import { SEED_SKIP } from "./support/vl.ts";

const assert = (cond: boolean, msg: string): void => {
  if (!cond) throw new Error(msg);
};

// Apply a text edit to source (test helper). Edits may span multiple lines
// (the removal edit deletes from col 0 of one line to col 0 of the next).
const applyEdit = (source: string, edit: CompletionEdit): string => {
  const lines = source.split("\n");
  const { start, end } = edit.range;
  const prefix = lines.slice(0, start.line).join("\n") +
    (start.line > 0 ? "\n" : "") +
    lines[start.line].slice(0, start.character);
  const suffix = lines[end.line].slice(end.character) +
    (end.line + 1 < lines.length
      ? "\n" + lines.slice(end.line + 1).join("\n")
      : "");
  return prefix + edit.newText + suffix;
};

const rangeOf = (
  line: number,
  startCol: number,
  endCol: number,
): LspRange => ({
  start: { line, character: startCol },
  end: { line, character: endCol },
});

test("prefixWithUnderscoreFix inserts a leading `_` at the identifier", { skip: SEED_SKIP }, () => {
  // `let y = 1` — diagnostic range covers `y` (line 0, cols 4..5).
  const src = "let y = 1\n";
  const range = rangeOf(0, 4, 5);
  const fix = prefixWithUnderscoreFix(range);
  assert(fix.title === "Prefix with `_`", `title: ${fix.title}`);
  assert(fix.edits.length === 1, "one edit");
  const edit = fix.edits[0];
  // Zero-width insert at the identifier start.
  assert(
    edit.range.start.character === 4 && edit.range.end.character === 4,
    `expected zero-width insert at col 4, got ${JSON.stringify(edit.range)}`,
  );
  assert(edit.newText === "_", `newText: ${edit.newText}`);
  assert(
    applyEdit(src, edit) === "let _y = 1\n",
    `applied: ${JSON.stringify(applyEdit(src, edit))}`,
  );
});

test("prefixWithUnderscoreFix is the preferred unused-variable fix", { skip: SEED_SKIP }, () => {
  // VS Code's "Auto Fix" command applies only the `isPreferred` quick-fix, so
  // the SAFE underscore-prefix fix must be preferred for an unused binding.
  const fix = prefixWithUnderscoreFix(rangeOf(0, 4, 5));
  assert(fix.isPreferred === true, "prefix-with-underscore is preferred");
});

test("removeStatementFix (binding) is NOT preferred (destructive alternative)", { skip: SEED_SKIP }, () => {
  // The line-deleting fix must stay a non-preferred, manually-chosen quick-fix so
  // "Auto Fix" never silently removes code.
  const fix = removeStatementFix(file("let b = 2\n"), rangeOf(0, 4, 5), "Remove unused binding");
  assert(fix !== null, "fix produced");
  assert(fix!.isPreferred !== true, "remove-binding is not preferred");
});

test("removeStatementFix (binding) deletes the whole declaration line", { skip: SEED_SKIP }, () => {
  const src = "let a = 1\nlet b = 2\nlet c = 3\n";
  // Diagnostic on `b` (line 1).
  const fix = removeStatementFix(file(src), rangeOf(1, 4, 5), "Remove unused binding");
  assert(fix !== null, "fix produced");
  const edit = fix!.edits[0];
  // Deletes line 1 entirely (col 0 of line 1 to col 0 of line 2).
  assert(
    applyEdit(src, edit) === "let a = 1\nlet c = 3\n",
    `applied: ${JSON.stringify(applyEdit(src, edit))}`,
  );
});

test("removeStatementFix (binding) on the last line deletes its content", { skip: SEED_SKIP }, () => {
  const src = "let a = 1\nlet b = 2";
  const fix = removeStatementFix(file(src), rangeOf(1, 4, 5), "Remove unused binding");
  assert(fix !== null, "fix produced");
  assert(
    applyEdit(src, fix!.edits[0]) === "let a = 1\n",
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

// --- removeImportFix: unused import (remove specifier / whole line) ----------

test("removeImportFix deletes the whole line for a sole specifier", { skip: SEED_SKIP }, () => {
  // `import { add } from "./util"` — `add` at cols 9..12; it is the only
  // specifier, so the entire import line (and its trailing newline) is removed.
  const src = 'import { add } from "./util"\nprint(1)\n';
  const fix = removeImportFix(file(src), rangeOf(0, 9, 12));
  assert(fix !== null, "fix produced");
  assert(fix!.title === "Remove unused import", `title: ${fix!.title}`);
  assert(fix!.isPreferred !== true, "remove-import is not preferred (destructive)");
  assert(
    applyEdit(src, fix!.edits[0]) === "print(1)\n",
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("removeImportFix on the file's last line deletes its content", { skip: SEED_SKIP }, () => {
  const src = 'print(1)\nimport { add } from "./util"';
  const fix = removeImportFix(file(src), rangeOf(1, 9, 12));
  assert(fix !== null, "fix produced");
  assert(
    applyEdit(src, fix!.edits[0]) === "print(1)\n",
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("removeImportFix removes the FIRST of two specifiers", { skip: SEED_SKIP }, () => {
  // `import { a, b } from "./x"` — remove `a` (cols 9..10) → `{ b }`.
  const src = 'import { a, b } from "./x"\n';
  const fix = removeImportFix(file(src), rangeOf(0, 9, 10));
  assert(fix !== null, "fix produced");
  assert(
    applyEdit(src, fix!.edits[0]) === 'import { b } from "./x"\n',
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("removeImportFix removes the LAST of two specifiers", { skip: SEED_SKIP }, () => {
  // `import { a, b } from "./x"` — remove `b` (cols 12..13) → `{ a }`.
  const src = 'import { a, b } from "./x"\n';
  const fix = removeImportFix(file(src), rangeOf(0, 12, 13));
  assert(fix !== null, "fix produced");
  assert(
    applyEdit(src, fix!.edits[0]) === 'import { a } from "./x"\n',
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("removeImportFix removes a MIDDLE specifier (no dangling comma)", { skip: SEED_SKIP }, () => {
  // `import { a, b, c } from "./x"` — remove `b` (cols 12..13) → `{ a, c }`.
  const src = 'import { a, b, c } from "./x"\n';
  const fix = removeImportFix(file(src), rangeOf(0, 12, 13));
  assert(fix !== null, "fix produced");
  assert(
    applyEdit(src, fix!.edits[0]) === 'import { a, c } from "./x"\n',
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("removeImportFix removes the whole `x as y` alias specifier", { skip: SEED_SKIP }, () => {
  // `import { add as fn } from "./util"` — `fn` at cols 16..18; the only
  // specifier, so the whole line goes (and the `add as ` prefix with it).
  const src = 'import { add as fn } from "./util"\n';
  const fix = removeImportFix(file(src), rangeOf(0, 16, 18));
  assert(fix !== null, "fix produced");
  assert(
    applyEdit(src, fix!.edits[0]) === "",
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("removeImportFix removes an alias specifier among others", { skip: SEED_SKIP }, () => {
  // `import { a, x as y } from "./m"` — remove the alias `y` (cols 14..15) →
  // `{ a }`; the entire `x as y` specifier (cols 11..18) is dropped.
  const src = 'import { a, x as y } from "./m"\n';
  const fix = removeImportFix(file(src), rangeOf(0, 17, 18));
  assert(fix !== null, "fix produced");
  assert(
    applyEdit(src, fix!.edits[0]) === 'import { a } from "./m"\n',
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("removeImportFix reaches a specifier on its own line of a multi-line import", { skip: SEED_SKIP }, () => {
  const src = 'import {\n  aa,\n  bb,\n} from "./m"\nprint(aa())\n';
  const fix = removeImportFix(file(src), rangeOf(2, 2, 4));
  const got = fix === null ? "no fix" : applyEdit(src, fix.edits[0]);
  assert(got === 'import { aa } from "./m"\nprint(aa())\n', `applied: ${JSON.stringify(got)}`);
});

test("removeStatementFix deletes every line of the statement", { skip: SEED_SKIP }, () => {
  const rows: [string, string][] = [
    ["let x = [\n  1, // one ]\n  2,\n]\nprint(1)\n", "print(1)\n"],
    ["let x = [1,\n  2]\nprint(1)\n", "print(1)\n"],
    ["let x = s\n  .length\nprint(1)\n", "print(1)\n"],
    ["let x = () =>\n  f()\nprint(1)\n", "print(1)\n"],
    ["let x = 1\n-2\n", "-2\n"],
  ];
  for (const [src, want] of rows) {
    const fix = removeStatementFix(file(src), rangeOf(0, 4, 5), "t");
    const got = fix === null ? "no fix" : applyEdit(src, fix.edits[0]);
    assert(got === want, `${JSON.stringify(src)}: got ${JSON.stringify(got)}`);
  }
});

test("removeStatementFix keeps an initializer that may do something", { skip: SEED_SKIP }, () => {
  const rows: [string, string][] = [
    ["let x = f()\nprint(1)\n", "f()\nprint(1)\n"],
    ["let x = s\n  .trim()\nprint(1)\n", "s\n  .trim()\nprint(1)\n"],
    ["let x: i32 = i++\nprint(1)\n", "i++\nprint(1)\n"],
    ["let x: A<B>= f()\nprint(1)\n", "f()\nprint(1)\n"],
    ["let x = r + r\nprint(1)\n", "r + r\nprint(1)\n"],
    ["let x = xs[9]\nprint(1)\n", "xs[9]\nprint(1)\n"],
    ["let x = { a: f() }\nprint(1)\n", "no fix"],
  ];
  for (const [src, want] of rows) {
    const fix = removeStatementFix(file(src), rangeOf(0, 4, 5), "t");
    const got = fix === null ? "no fix" : applyEdit(src, fix.edits[0]);
    assert(got === want, `${JSON.stringify(src)}: got ${JSON.stringify(got)}`);
  }
});

test("removeStatementFix refuses a line that holds more than the binding", { skip: SEED_SKIP }, () => {
  const rows: [string, number][] = [
    ["for x in xs {\n  print(1)\n}\n", 4],
    ["function f() { let x = 1; return 2 }\n", 19],
    ["let x = 1; print(2)\n", 4],
    ["let { p, x } = r\n", 9],
  ];
  for (const [src, col] of rows) {
    const fix = removeStatementFix(file(src), rangeOf(0, col, col + 1), "t");
    assert(fix === null, `${JSON.stringify(src)}: got ${JSON.stringify(fix)}`);
  }
});

test("unused-import dispatches ONLY the remove-import fix (no `_`-prefix)", { skip: SEED_SKIP }, () => {
  const src = 'import { a } from "./x"\n';
  const fixes = quickFixesForDiagnostic(file(src), { code: "unused-import", range: rangeOf(0, 9, 10) });
  assert(fixes.length === 1, `expected exactly one import fix, got ${fixes.length}`);
  assert(
    fixes[0].title === "Remove unused import",
    `unexpected fix title: ${fixes[0].title}`,
  );
  // Crucially: no `_`-prefix fix is offered for an import.
  assert(
    !fixes.some((f) => f.title === "Prefix with `_`"),
    "an unused import must NOT offer a `_`-prefix fix",
  );
});

test("duplicate-import dispatches the same remove-import fix", { skip: SEED_SKIP }, () => {
  // The `duplicate-import` lint points at the SECOND, redundant specifier's name
  // token — the same anchor shape `unused-import` uses — so the remove-import fix
  // applies unchanged and "remove one" is exactly what it does.
  const src = 'import { a, b } from "./x"\nimport { a } from "./x"\n';
  const fixes = quickFixesForDiagnostic(file(src), { code: "duplicate-import", range: rangeOf(1, 9, 10) });
  assert(fixes.length === 1, `expected exactly one import fix, got ${fixes.length}`);
  assert(
    applyEdit(src, fixes[0].edits[0]) === 'import { a, b } from "./x"\n',
    `applied: ${JSON.stringify(applyEdit(src, fixes[0].edits[0]))}`,
  );
});

test("unused-function dispatches ONLY the `_`-prefix fix", { skip: SEED_SKIP }, () => {
  // `function dead(...)` — diagnostic range starts at the name `dead` (col 9).
  const src = "function dead(n: i32): i32 {\n  return n\n}\n";
  const fixes = quickFixesForDiagnostic(file(src), { code: "unused-function", range: rangeOf(0, 9, 13) });
  assert(fixes.length === 1, `expected exactly one fn fix, got ${fixes.length}`);
  assert(
    fixes[0].title === "Prefix with `_`",
    `unexpected fix title: ${fixes[0].title}`,
  );
  // A zero-width `_` insert at the name start; no multi-line removal is offered.
  assert(
    applyEdit(src, fixes[0].edits[0]) ===
      "function _dead(n: i32): i32 {\n  return n\n}\n",
    `applied: ${JSON.stringify(applyEdit(src, fixes[0].edits[0]))}`,
  );
});

// --- removeStatementFix: unused-pure-expression (remove the statement) ------

test("removeStatementFix (expression) deletes the no-effect statement's line", { skip: SEED_SKIP }, () => {
  // The motivating shape: a stray `3` ahead of the real work. The diagnostic is
  // anchored on the expression's line (line 1, indented two columns).
  const src = "function f() {\n  3\n  print(1)\n}\n";
  const fix = removeStatementFix(file(src), rangeOf(1, 2, 3), "Remove this expression");
  assert(fix !== null, "fix produced");
  assert(fix!.title === "Remove this expression", `title: ${fix!.title}`);
  assert(fix!.isPreferred !== true, "remove-expression is not preferred (destructive)");
  assert(
    applyEdit(src, fix!.edits[0]) === "function f() {\n  print(1)\n}\n",
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("removeStatementFix (expression) on the file's last line deletes its content", { skip: SEED_SKIP }, () => {
  const src = "print(1)\n1 + 2";
  const fix = removeStatementFix(file(src), rangeOf(1, 0, 5), "Remove this expression");
  assert(fix !== null, "fix produced");
  assert(
    applyEdit(src, fix!.edits[0]) === "print(1)\n",
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("unused-pure-expression dispatches ONLY the remove-expression fix", { skip: SEED_SKIP }, () => {
  const src = "function f() {\n  3\n  print(1)\n}\n";
  const fixes = quickFixesForDiagnostic(file(src), { code: "unused-pure-expression", range: rangeOf(1, 2, 3) });
  assert(fixes.length === 1, `expected exactly one fix, got ${fixes.length}`);
  assert(
    fixes[0].title === "Remove this expression",
    `unexpected fix title: ${fixes[0].title}`,
  );
  // No `_`-prefix fix: there is no binding to mark intentionally unused.
  assert(
    !fixes.some((f) => f.title === "Prefix with `_`"),
    "a no-effect expression must NOT offer a `_`-prefix fix",
  );
});

test("letToConstFix rewrites `let` to `const` before the identifier", { skip: SEED_SKIP }, () => {
  // `let total = 1` — diagnostic range covers `total` (cols 4..9).
  const src = "let total = 1\n";
  const fix = letToConstFix(src, rangeOf(0, 4, 9));
  assert(fix !== null, "fix produced");
  assert(
    fix!.title === "Change `let` to `const`",
    `title: ${fix!.title}`,
  );
  assert(fix!.isPreferred === true, "preferred");
  const edit = fix!.edits[0];
  // Replaces `let` (cols 0..3) with `const`.
  assert(
    edit.range.start.character === 0 && edit.range.end.character === 3,
    `range: ${JSON.stringify(edit.range)}`,
  );
  assert(
    applyEdit(src, edit) === "const total = 1\n",
    `applied: ${JSON.stringify(applyEdit(src, edit))}`,
  );
});

test("dollarHoleFix turns the `$` of a hole into a backslash", { skip: SEED_SKIP }, () => {
  const src = 'print("n is ${n}")\n';
  const fix = dollarHoleFix(rangeOf(0, 12, 16));
  assert(applyEdit(src, fix.edits[0]) === 'print("n is \\{n}")\n', applyEdit(src, fix.edits[0]));
});

test("letToConstFix returns null when there is no `let` keyword", { skip: SEED_SKIP }, () => {
  // A `const` line should never produce a let->const fix (defensive).
  const src = "const x = 1\n";
  assert(letToConstFix(src, rangeOf(0, 6, 7)) === null, "no fix for const");
});

test("letToConstFix preserves indentation", { skip: SEED_SKIP }, () => {
  const src = "function f(): i32 {\n  let v = 1\n  return v\n}\n";
  // `v` on line 1, cols 6..7 (after two-space indent + `let `).
  const fix = letToConstFix(src, rangeOf(1, 6, 7));
  assert(fix !== null, "fix produced");
  assert(
    applyEdit(src, fix!.edits[0]) ===
      "function f(): i32 {\n  const v = 1\n  return v\n}\n",
    `applied: ${JSON.stringify(applyEdit(src, fix!.edits[0]))}`,
  );
});

test("spellingFix replaces the refused spelling where the message names its own", { skip: SEED_SKIP }, () => {
  const fixed = (src: string, message: string, from: number, to: number): string | null => {
    const fix = spellingFix(file(src), { message, range: rangeOf(0, from, to) });
    return fix && applyEdit(src, fix.edits[0]);
  };
  const cases: [string, string, number, number, string | null][] = [
    ["type E = { n: number }", "unknown type 'number' for field 'n'; did you mean 'f64'?", 11, 20, "type E = { n: f64 }"],
    ["print(xs.append(1))", "no method '.append' on array i32[]; did you mean '.push'?", 9, 15, "print(xs.push(1))"],
    ['if a === "x" { }', '`===` compares identity, and `"x"` has none — use `==`', 5, 8, 'if a == "x" { }'],
    // Twice in the range, or a message that names no replacement: no edit.
    ["f(a, a)", "undeclared identifier 'a'; did you mean 'b'?", 0, 7, null],
    ["print(a)", "undeclared identifier 'a'", 6, 7, null],
  ];
  for (const [src, message, from, to, want] of cases) {
    const got = fixed(src, message, from, to);
    assert(got === want, `${message}: ${got}`);
  }
});

test("quickFixesForDiagnostic dispatches on diagnostic code", { skip: SEED_SKIP }, () => {
  const src = "let total = 1\n";
  // unused-variable -> remove + prefix (2 fixes).
  const unused = quickFixesForDiagnostic(file("let y = 1\n"), { code: "unused-variable", range: rangeOf(0, 4, 5) });
  assert(unused.length === 2, `expected 2 unused fixes, got ${unused.length}`);
  assert(
    unused.some((f) => f.title === "Remove unused binding") &&
      unused.some((f) => f.title === "Prefix with `_`"),
    `titles: ${unused.map((f) => f.title).join(", ")}`,
  );

  // prefer-const -> let->const (1 fix).
  const preferConst = quickFixesForDiagnostic(file(src), { code: "prefer-const", range: rangeOf(0, 4, 9) });
  assert(
    preferConst.length === 1 &&
      preferConst[0].title === "Change `let` to `const`",
    `prefer-const fixes: ${JSON.stringify(preferConst.map((f) => f.title))}`,
  );

  // Unknown code -> no fixes.
  const none = quickFixesForDiagnostic(file(src), { code: "unreachable-code", range: rangeOf(0, 0, 1) });
  assert(none.length === 0, `expected no fixes for unknown code, got ${none.length}`);
});

// `prefer-const`'s diagnostic range sits on the `let` keyword (cols 0..3). A
// natural cursor lands on the variable name instead, so VS Code does not include
// the diagnostic in `context.diagnostics`. The server folds in cached `vl`
// diagnostics whose range line overlaps the request to keep the fix discoverable.
const preferConstDiag = (line: number): FixableDiagnostic => ({
  code: "prefer-const",
  source: "vl",
  range: rangeOf(line, 0, 3), // the `let` keyword
});

test("fixableDiagnosticsForRange surfaces a cached fix on the cursor's line", { skip: SEED_SKIP }, () => {
  // `let total = 1` — cursor on `total` (cols 6..6, a collapsed selection), the
  // diagnostic is on `let` (cols 0..3) so VS Code passes no context diagnostics.
  const cursor = rangeOf(0, 6, 6);
  const got = fixableDiagnosticsForRange([], [preferConstDiag(0)], cursor);
  assert(got.length === 1, `expected the cached fix, got ${got.length}`);
  assert(got[0].code === "prefer-const", `code: ${got[0].code}`);
});

test("fixableDiagnosticsForRange ignores cached diagnostics on other lines", { skip: SEED_SKIP }, () => {
  // Cursor on line 2; the only cached diagnostic is on line 0 — no overlap.
  const got = fixableDiagnosticsForRange([], [preferConstDiag(0)], rangeOf(2, 0, 0));
  assert(got.length === 0, `expected no fixes off-line, got ${got.length}`);
});

test("fixableDiagnosticsForRange de-duplicates context vs cached", { skip: SEED_SKIP }, () => {
  // The same diagnostic in both the editor-supplied and cached sets is offered
  // once (keyed by code + range).
  const diag = preferConstDiag(0);
  const got = fixableDiagnosticsForRange([diag], [diag], rangeOf(0, 0, 0));
  assert(got.length === 1, `expected dedup to one, got ${got.length}`);
});

test("fixableDiagnosticsForRange only surfaces `vl` diagnostics", { skip: SEED_SKIP }, () => {
  const foreign: FixableDiagnostic = {
    code: "prefer-const",
    source: "eslint",
    range: rangeOf(0, 0, 3),
  };
  const fromContext = fixableDiagnosticsForRange([foreign], [], rangeOf(0, 0, 0));
  const fromCache = fixableDiagnosticsForRange([], [foreign], rangeOf(0, 0, 0));
  assert(fromContext.length === 0, "non-vl context diagnostic ignored");
  assert(fromCache.length === 0, "non-vl cached diagnostic ignored");
});

test("cached prefer-const diagnostic yields the let->const fix end to end", { skip: SEED_SKIP }, () => {
  // The full discoverability path: cursor on the variable name, diagnostic cached
  // on the `let` keyword → the diagnostic surfaces and produces the const fix.
  const src = "let total = 1\n";
  const cursor = rangeOf(0, 6, 6); // on `total`
  const surfaced = fixableDiagnosticsForRange([], [preferConstDiag(0)], cursor);
  assert(surfaced.length === 1, "diagnostic surfaced");
  const fixes = quickFixesForDiagnostic(file(src), { code: surfaced[0].code, range: rangeOf(0, 4, 9) });
  assert(
    fixes.length === 1 && fixes[0].title === "Change `let` to `const`",
    `fixes: ${JSON.stringify(fixes.map((f) => f.title))}`,
  );
});

test("empty-container-contradicted rewrites the constructor from the diagnostic's payload", { skip: SEED_SKIP }, () => {
  // The payload the checker raises (tests/vl-instruments/diag_code.test.vl pins it).
  const src = 'const m = Map()\nm["k"] = 1\nm["j"] = "x"\n';
  const data = {
    line: ["1"],
    col: ["10"],
    endLine: ["1"],
    endCol: ["15"],
    text: ["Map<string, i32 | string>()"],
  };
  const fixes = quickFixesForDiagnostic(file(src), { code: "empty-container-contradicted", range: rangeOf(2, 9, 12), data: data });
  if (fixes.length !== 1) throw new Error(`want 1 fix, got ${fixes.length}`);
  const got = applyEdit(src, fixes[0].edits[0]);
  const want = 'const m = Map<string, i32 | string>()\nm["k"] = 1\nm["j"] = "x"\n';
  if (got !== want) throw new Error(`want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  if (fixes[0].title !== "Write `Map<string, i32 | string>()`") {
    throw new Error(`title: ${fixes[0].title}`);
  }
  // A list's fix inserts the annotation after its name.
  const lsrc = "const xs = []\nxs.push(1)\nxs.push(null)\n";
  const ldata = { line: ["1"], col: ["8"], endLine: ["1"], endCol: ["8"], text: [": (i32 | null)[]"] };
  const lf = quickFixesForDiagnostic(file(lsrc), { code: "empty-container-contradicted", range: rangeOf(2, 0, 13), data: ldata });
  const lgot = lf.length === 1 ? applyEdit(lsrc, lf[0].edits[0]) : "";
  if (!lgot.startsWith("const xs: (i32 | null)[] = []\n")) throw new Error(`got ${JSON.stringify(lgot)}`);
  if (lf[0].title !== "Annotate the list `(i32 | null)[]`") throw new Error(`title: ${lf[0].title}`);
  // No payload (a key contradiction, or a map built away from its binding): no fix.
  const none = quickFixesForDiagnostic(file(src), { code: "empty-container-contradicted", range: rangeOf(2, 0, 1), data: {} });
  if (none.length !== 0) throw new Error(`want no fix, got ${JSON.stringify(none)}`);
  // A type with a part not decided yet has no spelling.
  const open = quickFixesForDiagnostic(file(lsrc), {
    code: "empty-container-contradicted",
    range: rangeOf(2, 0, 13),
    data: { ...ldata, text: [": ({a: i32} | {a: _})[]"] },
  });
  if (open.length !== 0) throw new Error(`want no fix, got ${JSON.stringify(open)}`);
});
