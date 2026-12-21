// Signature help's pure half: which call the cursor is in and which argument. The hosts ask
// the checker's `sigAt` about the callee position found here.
//
// It scans `vlLex.ts` tokens, so commas in strings, nested calls and brackets are not
// separators. A cursor inside a string or template text is in that literal; a cursor inside a
// `\{…}` hole (in either quoted form) re-enters the hole as expression source and answers
// about the call written there. The scan stops at the cursor and reads the groups still
// open, so an unclosed `(` is the question rather than an error, and a stray closer is
// dropped. `repairedSource` adds the missing closers for the checker, which needs a parse.

import {
  type LexPos,
  type LexToken,
  lineStarts,
  scanStringLiteral,
  scanTemplate,
  type TemplateHole,
  tokenize,
} from "./vlLex.ts";
import { VL_HARD_KEYWORDS } from "./typeFeatures.ts";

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

const OPENERS = "([{";
const MATCHING: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

interface Group {
  open: string;
  /** Index of the opener's token, so the scan can look at what precedes it. */
  openTok: number;
  /** Commas seen at this group's own depth. */
  args: number;
}

/** A call site inside one slice of source, in that slice's own offsets. */
interface RawSite {
  name: string;
  nameStart: number;
  activeArgument: number;
  member: boolean;
  missingClosers: string;
}

const CLOSER_OF: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/**
 * Closers for the stack, innermost first, when the call is the group at `callAt`. A `{`
 * outside the call is the enclosing body, closed further down, and is left alone; one at or
 * inside the call is a literal or lambda still being typed.
 */
const closersFor = (stack: Group[], callAt: number): string => {
  let out = "";
  for (let j = stack.length - 1; j >= 0; j--) {
    if (stack[j].open === "{" && j < callAt) continue;
    out += CLOSER_OF[stack[j].open];
  }
  return out;
};

/**
 * The hole of the literal at `litStart` containing `offset` (inclusive at both ends), or
 * undefined when the offset is in the literal's text.
 */
const holeAround = (
  text: string,
  litStart: number,
  offset: number,
): TemplateHole | undefined => {
  const holes: TemplateHole[] = [];
  if (text[litStart] === "`") scanTemplate(text, litStart, holes);
  else scanStringLiteral(text, litStart, holes);
  return holes.find((h) => offset >= h.start && offset <= h.end);
};

/**
 * The innermost `(`-group that is a call (its opener follows a plain identifier, not a
 * keyword). A grouping paren reports the enclosing call.
 */
const innermostCall = (
  stack: Group[],
  toks: LexToken[],
  offsetOf: (p: LexPos) => number,
): RawSite | undefined => {
  for (let k = stack.length - 1; k >= 0; k--) {
    const g = stack[k];
    if (g.open !== "(") continue;
    const callee = toks[g.openTok - 1];
    if (callee === undefined || callee.kind !== "ident") continue;
    if (VL_HARD_KEYWORDS.includes(callee.s)) continue;
    const before = toks[g.openTok - 2];
    return {
      name: callee.s,
      nameStart: offsetOf(callee.start),
      activeArgument: g.args,
      member: before !== undefined && before.kind === "punct" && before.s === ".",
      missingClosers: closersFor(stack, k),
    };
  }
  return undefined;
};

const callSiteInSlice = (
  text: string,
  offset: number,
): RawSite | undefined => {
  const toks = tokenize(text);
  const starts = lineStarts(text);
  const offsetOf = (p: LexPos): number => (starts[p.line] ?? 0) + p.character;
  const stack: Group[] = [];

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const start = offsetOf(t.start);
    // Everything from the cursor rightward is the user's future, not their call.
    if (start >= offset) break;
    if (offsetOf(t.end) > offset) {
      // Inside this token. A `"` or template literal's holes are expression source, so
      // re-enter the one holding the cursor; any other token is opaque.
      if (t.kind === "str" && (text[start] === "`" || text[start] === '"')) {
        const hole = holeAround(text, start, offset);
        if (hole !== undefined) {
          const inner = callSiteInSlice(
            text.slice(hole.start, hole.end),
            offset - hole.start,
          );
          // A hole with no call in it (`f(\`\{x|}\`)`) falls back to the call the
          // literal is an argument of — the stack below still has it.
          if (inner !== undefined) {
            return { ...inner, nameStart: inner.nameStart + hole.start };
          }
        }
      }
      break;
    }
    if (t.kind !== "punct" || t.s.length !== 1) continue;
    if (OPENERS.includes(t.s)) {
      stack.push({ open: t.s, openTok: i, args: 0 });
    } else if (t.s in MATCHING) {
      // Pop to the nearest matching opener. A closer with no opener anywhere on
      // the stack closes nothing — mid-edit source is full of them.
      let k = stack.length - 1;
      while (k >= 0 && stack[k].open !== MATCHING[t.s]) k--;
      if (k >= 0) stack.length = k;
    } else if (t.s === "," && stack.length > 0) {
      stack[stack.length - 1].args++;
    }
  }
  return innermostCall(stack, toks, offsetOf);
};

/** The call the 0-based (`line`, `character`) is inside, or undefined. */
export const callSiteAt = (
  source: string,
  line: number,
  character: number,
): CallSite | undefined => {
  const starts = lineStarts(source);
  const lineStart = starts[line];
  if (lineStart === undefined) return undefined;
  const site = callSiteInSlice(source, lineStart + character);
  if (site === undefined) return undefined;
  // Back to a position: the callee name never straddles a newline, so the line
  // is the last line start at or before it.
  let l = 0;
  while (l + 1 < starts.length && starts[l + 1] <= site.nameStart) l++;
  return {
    name: site.name,
    callee: { line: l, character: site.nameStart - starts[l] },
    activeArgument: site.activeArgument,
    member: site.member,
    missingClosers: site.missingClosers,
  };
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
