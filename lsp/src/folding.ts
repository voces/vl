// Folding ranges' pure half; `server.ts` maps the result onto the protocol. Regions come from
// `vlLex.ts` tokens, so a brace in a string or comment is text and folding works with no seed.
//
// A client folds `startLine + 1 … endLine`, so a bracketed block ends one line above its
// closer and the `}` stays visible; comment runs and the import block end on their last line.
// No character offsets are produced: `vscode-languageclient` drops them.

import { type LexToken, tokenize } from "./vlLex.ts";

/**
 * The protocol kinds VL produces. A bracketed block has no kind: "region" means an explicit
 * `#region` marker, which VL lacks.
 */
export type VlFoldingKind = "comment" | "imports";

export interface VlFoldingRange {
  /** 0-based; the line that stays visible when the range is collapsed. */
  startLine: number;
  /** 0-based, inclusive, and always `> startLine`. */
  endLine: number;
  kind?: VlFoldingKind;
}

const OPENERS: Record<string, string> = { "{": "}", "(": ")", "[": "]" };
const CLOSERS: Record<string, string> = { "}": "{", ")": "(", "]": "[" };

interface OpenBracket {
  ch: string;
  line: number;
}

/**
 * Multi-line `{…}`, `(…)` and `[…]` blocks, tolerant of mid-edit imbalance: a closer with no
 * opener is ignored, one matching a deeper opener discards the unclosed ones above it, and an
 * opener never closed yields no range rather than a fold to the end of the file.
 */
const bracketRanges = (toks: readonly LexToken[]): VlFoldingRange[] => {
  const out: VlFoldingRange[] = [];
  const stack: OpenBracket[] = [];
  for (const t of toks) {
    if (t.kind !== "punct") continue;
    if (OPENERS[t.s] !== undefined) {
      stack.push({ ch: t.s, line: t.start.line });
      continue;
    }
    const wants = CLOSERS[t.s];
    if (wants === undefined) continue;
    let at = -1;
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].ch === wants) {
        at = i;
        break;
      }
    }
    if (at < 0) continue; // an unmatched closer: ignored, never a region
    const open = stack[at];
    stack.length = at; // drops the matched opener and anything left unclosed
    const endLine = t.start.line - 1;
    if (endLine > open.line) out.push({ startLine: open.line, endLine });
  }
  return out;
};

/**
 * Runs of two or more own-line `//` or `///` comments. A trailing comment is not part of a run,
 * since folding it would hide the code before it.
 */
const commentRanges = (toks: readonly LexToken[]): VlFoldingRange[] => {
  const out: VlFoldingRange[] = [];
  let runStart = -1;
  let runEnd = -1;
  const flush = (): void => {
    if (runStart >= 0 && runEnd > runStart) {
      out.push({ startLine: runStart, endLine: runEnd, kind: "comment" });
    }
    runStart = -1;
    runEnd = -1;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind !== "comment") continue;
    const prev = toks[i - 1];
    // A comment is own-line when the previous token ends on an earlier line.
    const ownLine = prev === undefined || prev.end.line !== t.start.line;
    if (!ownLine) {
      flush();
      continue;
    }
    if (runStart >= 0 && t.start.line === runEnd + 1) {
      runEnd = t.start.line;
    } else {
      flush();
      runStart = t.start.line;
      runEnd = t.start.line;
    }
  }
  flush();
  return out;
};

/**
 * The leading run of `import` statements (comments between included), from the first
 * `import` to the last path literal. As in `parseImport` (compiler/parser.vl), a statement
 * ends at its path literal or at a newline at brace depth 0.
 */
const importRange = (toks: readonly LexToken[]): VlFoldingRange | undefined => {
  const code = toks.filter((t) => t.kind !== "comment");
  let i = 0;
  let startLine = -1;
  let endLine = -1;
  while (i < code.length && code[i].kind === "ident" && code[i].s === "import") {
    if (startLine < 0) startLine = code[i].start.line;
    let depth = 0;
    let lastLine = code[i].end.line;
    let j = i + 1;
    let stmtEnd = -1;
    while (j < code.length) {
      const t = code[j];
      if (depth === 0 && t.start.line > lastLine) break; // NEWLINE ends it
      if (t.kind === "str") {
        stmtEnd = t.end.line; // the path literal — the statement ends here
        j++;
        break;
      }
      if (t.kind === "punct") {
        if (t.s === "{") depth++;
        else if (t.s === "}" && depth > 0) depth--;
      }
      lastLine = t.end.line;
      j++;
    }
    if (stmtEnd < 0) break; // an unfinished import: the block ends before it
    endLine = stmtEnd;
    i = j;
  }
  if (startLine < 0 || endLine <= startLine) return undefined;
  return { startLine, endLine, kind: "imports" };
};

/**
 * A construct's region from the seed's AST, starting at its header line rather than its
 * brace, so sticky scroll pins a wrapped signature's name and not `) {`. Ends one line above
 * the closing brace.
 */
const extentRanges = (
  extents: readonly FoldableExtent[],
): VlFoldingRange[] => {
  const out: VlFoldingRange[] = [];
  for (const e of extents) {
    const endLine = e.endLine - 1;
    if (endLine > e.headerLine) {
      out.push({ startLine: e.headerLine, endLine });
    }
  }
  return out;
};

/** A seed extent reduced to its 0-based header and closing-brace lines, so folding needs no seed type. */
export type FoldableExtent = {
  headerLine: number;
  endLine: number;
};

/**
 * Every foldable region of `source`, outermost first, without duplicate line pairs.
 * `extents` is optional, so folding works with no seed. VS Code keeps one region per start
 * line, so an extent evicts the bracket regions sharing its start (a wrapped signature would
 * otherwise fold only its parameter list); pre-order lets the outermost construct win.
 */
export const foldingRanges = (
  source: string,
  extents: readonly FoldableExtent[] = [],
): VlFoldingRange[] => {
  const toks = tokenize(source, { comments: true });
  const ast: VlFoldingRange[] = [];
  const astStarts = new Set<number>();
  for (const r of extentRanges(extents)) {
    if (astStarts.has(r.startLine)) continue;
    astStarts.add(r.startLine);
    ast.push(r);
  }
  const all = [
    ...ast,
    ...bracketRanges(toks).filter((r) => !astStarts.has(r.startLine)),
    ...commentRanges(toks),
  ];
  const imports = importRange(toks);
  if (imports !== undefined) all.push(imports);
  all.sort((a, b) =>
    a.startLine - b.startLine ||
    b.endLine - a.endLine ||
    // A kinded range wins a tie so the dedup below never drops the label.
    (a.kind === undefined ? 1 : 0) - (b.kind === undefined ? 1 : 0)
  );
  const seen = new Set<string>();
  return all.filter((r) => {
    const key = `${r.startLine}:${r.endLine}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
