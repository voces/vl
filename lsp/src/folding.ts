// Folding ranges' pure half; `server.ts` maps the result onto the protocol. Regions come from
// the seed's tokens, so a brace in a string or comment is text.
//
// A client folds `startLine + 1 … endLine`, so a bracketed block ends one line above its
// closer and the `}` stays visible; comment runs and the import block end on their last line.
// No character offsets are produced: `vscode-languageclient` drops them.

import { importStatements, type Token } from "./tokens.ts";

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
const bracketRanges = (toks: readonly Token[]): VlFoldingRange[] => {
  const out: VlFoldingRange[] = [];
  const stack: OpenBracket[] = [];
  for (const t of toks) {
    if (t.kind !== "punct") continue;
    if (OPENERS[t.text] !== undefined) {
      stack.push({ ch: t.text, line: t.start.line });
      continue;
    }
    const wants = CLOSERS[t.text];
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
const commentRanges = (toks: readonly Token[]): VlFoldingRange[] => {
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

/** The leading run of `import` statements, comments between included. */
const importRange = (toks: readonly Token[]): VlFoldingRange | undefined => {
  const code = toks.filter((t) => t.kind !== "comment");
  const stmts = importStatements(toks);
  let run = 0;
  let next = 0; // the token after the run
  while (run < stmts.length && stmts[run].from === code[next]?.from) {
    while (next < code.length && code[next].from < stmts[run].to) next++;
    run++;
  }
  if (run === 0) return undefined;
  const startLine = stmts[0].start.line;
  const endLine = stmts[run - 1].end.line;
  return endLine > startLine ? { startLine, endLine, kind: "imports" } : undefined;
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

/** A seed extent reduced to its 0-based header and closing-brace lines. */
export type FoldableExtent = {
  headerLine: number;
  endLine: number;
};

/**
 * Every foldable region of a file, outermost first, without duplicate line pairs. VS Code
 * keeps one region per start line, so an extent evicts the bracket regions sharing its start
 * (a wrapped signature would otherwise fold only its parameter list); pre-order lets the
 * outermost construct win.
 */
export const foldingRanges = (
  toks: readonly Token[],
  extents: readonly FoldableExtent[] = [],
): VlFoldingRange[] => {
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
