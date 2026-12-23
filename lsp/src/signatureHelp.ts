// Signature help's pure half: which call the cursor is in and which argument. The hosts ask
// the checker's `sigAt` about the callee position found here.
//
// It reads the seed's tokens, so commas in strings, nested calls and brackets are not
// separators. A cursor inside a string's text is in that literal; one inside a `\{…}` hole is
// among the hole's own tokens and answers about the call written there. The scan stops at the
// cursor and reads the groups still open, so an unclosed `(` is the question rather than an
// error, and a stray closer is dropped. `repairedSource` adds the missing closers for the
// checker, which needs a parse.

import type { Token } from "./tokens.ts";
import { lineStarts } from "./utf16Columns.ts";

/** A 0-based LSP position. */
export interface SigPosition {
  line: number;
  character: number;
}

/** The call the cursor sits inside. */
export interface CallSite {
  /** The callee identifier as written (`greet`, or the property of `x.greet(…)`). */
  name: string;
  /** 0-based position of the callee name's first character; `sigAt` takes 1-based lines. */
  callee: SigPosition;
  /** 0-based index of the argument the cursor is in (`f(a, |b)` → 1). */
  activeArgument: number;
  /** True for a member spelling `recv.name(…)` — the UFCS/method form. */
  member: boolean;
  /**
   * Closers balancing the groups open at the cursor, innermost first ("" for none). The scan
   * stops at the cursor, so this does not say the document is unbalanced; use it only after
   * the checker refused the buffer as written ({@link repairedSource}).
   */
  missingClosers: string;
}

/** One parameter of a resolved signature, as the checker reports it. */
export interface SigParam {
  /** "" when the name is not knowable (a function-typed value whose type named none). */
  name: string;
  type: string;
  /** The parameter's default value as source text; absent or "" when it has none. */
  dflt?: string;
}

/** A signature the checker resolved: its parameter table and return type. */
export interface SigParts {
  params: SigParam[];
  ret: string;
}

/** A rendered signature label plus each parameter's slice of it. */
export interface SigLabel {
  label: string;
  /** `[start, end)` offsets into `label`, one per parameter, in order. */
  parameters: [number, number][];
}

/** The closer of each group opener. A string with holes is a group: `\{` opens it, its last part closes it. */
const CLOSER_OF: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const HOLE = "\\{";

interface Group {
  open: string;
  /** Index of the opener's token, so the scan can look at what precedes it. */
  openTok: number;
  /** Commas seen at this group's own depth. */
  args: number;
}

/**
 * Closers for the stack, innermost first, when the call is the group at `callAt`. A `{`
 * outside the call is the enclosing body, closed further down, and is left alone, as is
 * everything outside the string whose hole holds the call; one at or inside the call is a
 * literal or lambda still being typed.
 */
const closersFor = (stack: Group[], callAt: number): string => {
  let out = "";
  for (let j = stack.length - 1; j >= 0; j--) {
    const { open } = stack[j];
    if (open === HOLE && j < callAt) break;
    if (open === HOLE || (open === "{" && j < callAt)) continue;
    out += CLOSER_OF[open];
  }
  return out;
};

/** The groups open at the 0-based (`line`, `character`), outermost first. */
const openGroups = (toks: readonly Token[], line: number, character: number): Group[] => {
  const stack: Group[] = [];
  const close = (open: string): void => {
    // Pop to the nearest matching opener. A closer with no opener anywhere on the stack closes
    // nothing: mid-edit source is full of them.
    const k = stack.map((g) => g.open).lastIndexOf(open);
    if (k >= 0) stack.length = k;
  };
  const reached = (p: { line: number; character: number }): boolean =>
    p.line < line || (p.line === line && p.character <= character);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    // Everything from the cursor rightward is the user's future, and a token the cursor is
    // inside is opaque.
    if (!reached(t.end)) break;
    if (t.kind === "template") {
      if (t.text[0] === "}") close(HOLE);
      if (t.text.endsWith(HOLE)) stack.push({ open: HOLE, openTok: i, args: 0 });
    }
    if (t.kind !== "punct") continue;
    if (t.text in CLOSER_OF) stack.push({ open: t.text, openTok: i, args: 0 });
    else if (t.text === "," && stack.length > 0) stack[stack.length - 1].args++;
    else {
      const open = Object.keys(CLOSER_OF).find((o) => CLOSER_OF[o] === t.text);
      if (open !== undefined) close(open);
    }
  }
  return stack;
};

/**
 * The call the 0-based (`line`, `character`) is inside, or undefined: the innermost `(` that
 * follows a name. A grouping paren reports the enclosing call.
 */
export const callSiteAt = (
  tokens: readonly Token[],
  line: number,
  character: number,
): CallSite | undefined => {
  const toks = tokens.filter((t) => t.kind !== "comment");
  const stack = openGroups(toks, line, character);
  for (let k = stack.length - 1; k >= 0; k--) {
    const g = stack[k];
    const callee = toks[g.openTok - 1];
    if (g.open !== "(" || callee?.kind !== "name") continue;
    return {
      name: callee.text,
      callee: callee.start,
      activeArgument: g.args,
      member: toks[g.openTok - 2]?.text === ".",
      missingClosers: closersFor(stack, k),
    };
  }
  return undefined;
};

/**
 * `source` with `site.missingClosers` inserted at the cursor, or undefined when there is
 * nothing to close. Try it only after the buffer as written gave no signature. It only adds
 * closers at the cursor, so the callee position and its binding do not move.
 */
export const repairedSource = (
  source: string,
  line: number,
  character: number,
  site: CallSite,
): string | undefined => {
  if (site.missingClosers === "") return undefined;
  const starts = lineStarts(source);
  const lineStart = starts[line];
  if (lineStart === undefined) return undefined;
  const at = lineStart + character;
  return source.slice(0, at) + site.missingClosers + source.slice(at);
};

/**
 * Render `name(p, …) => ret` with each parameter's offset pair into the label. A parameter
 * without a name renders as its type. A default renders inside its pair (`b: i32 = 10`),
 * which is how the protocol shows optionality.
 */
export const signatureLabel = (name: string, sig: SigParts): SigLabel => {
  const parameters: [number, number][] = [];
  let label = `${name}(`;
  sig.params.forEach((p, i) => {
    if (i > 0) label += ", ";
    const head = p.name === "" ? p.type : `${p.name}: ${p.type}`;
    const text = p.dflt ? `${head} = ${p.dflt}` : head;
    parameters.push([label.length, label.length + text.length]);
    label += text;
  });
  label += ")";
  if (sig.ret !== "") label += ` => ${sig.ret}`;
  return { label, parameters };
};
