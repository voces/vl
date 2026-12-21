// VL's lexical grammar as a host-side tokenizer, shared by test discovery (comments dropped),
// folding (comments kept: a comment run folds and a `}` in one closes nothing) and signature
// help (comments dropped; it also re-enters template holes through `scanTemplate`).
//
// It mirrors `compiler/lexer.vl` where a lexical feature needs it: `//` and `///` comments end
// at the newline; `"…"` strings and `'…'` chars share one escape set, and a `"` string may
// span lines; `\{…}` holes interpolate both `"…"` strings and backtick templates through one
// state machine (`scanHole`), so a `"` inside a hole never ends the outer string; a template
// is one `str` token whose value is its raw inner source. Holes nest.
//
// Positions are 0-based LSP. `\n`, `\r\n` and a lone `\r` all break lines.
// `tests/node/lsp_lex_agreement_wasm.ts` holds this file to the seed's lexer over `tests/cases/`.

export interface LexPos {
  line: number;
  character: number;
}

/**
 * `ident`: identifier or keyword. `str`: a terminated `"` string (`s` decoded) or template
 * (`s` raw). `comment`: a line comment as written, without a trailing `\r`. `punct`: any
 * other single character, except a numeric run (one token, so `1.0` emits no `.`) and an
 * unterminated literal's opening quote.
 */
export type LexTokenKind = "ident" | "str" | "punct" | "comment";

export interface LexToken {
  kind: LexTokenKind;
  s: string;
  start: LexPos;
  end: LexPos;
}

export interface TokenizeOptions {
  /** Emit `comment` tokens. Off by default, so "the next token" skips comments. */
  comments?: boolean;
}

const CH_0 = 48, CH_9 = 57;
const CH_A = 65, CH_Z = 90, CH_a = 97, CH_z = 122;
const CH_UNDERSCORE = 95, CH_DOLLAR = 36;

const isDigit = (c: number): boolean => c >= CH_0 && c <= CH_9;
const isIdentStart = (c: number): boolean =>
  (c >= CH_A && c <= CH_Z) || (c >= CH_a && c <= CH_z) ||
  c === CH_UNDERSCORE || c === CH_DOLLAR;
const isIdentPart = (c: number): boolean => isIdentStart(c) || isDigit(c);

// compiler/lexer.vl's single-character escapes. Any other escaped character is kept verbatim
// (`\q` is `q`), as the lexer does.
const SIMPLE_ESCAPES: Record<string, string> = {
  n: "\n",
  t: "\t",
  r: "\r",
  "\\": "\\",
  '"': '"',
  "'": "'",
  "0": "\0",
  b: "\b",
  f: "\f",
  v: "\v",
};

const hexValue = (source: string, from: number, count: number): number => {
  let v = 0;
  for (let i = 0; i < count; i++) {
    const d = parseInt(source[from + i] ?? "", 16);
    if (Number.isNaN(d)) return -1;
    v = v * 16 + d;
  }
  return v;
};

const fromCode = (code: number): string => {
  if (code < 0 || code > 0x10ffff) return "";
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
};

export interface StringScan {
  /** Decoded value; meaningless when `terminated` is false. */
  value: string;
  /** Index one past the closing quote (or past where the scan gave up). */
  next: number;
  terminated: boolean;
}

/**
 * Scan the `"` or `'` literal opening at `source[from]`. A `"` literal interpolates: each
 * `\{` hole is skipped by {@link scanHole} and its raw source joins `value`. A `'` literal
 * does not. `holes` collects this literal's own hole spans in order (see {@link scanTemplate}).
 */
export const scanStringLiteral = (
  source: string,
  from: number,
  holes?: TemplateHole[],
): StringScan => {
  const mark = holes?.length ?? 0;
  const whole = scanQuoted(source, from, holes, false);
  if (whole.terminated || source[from] !== '"') return whole;
  holes?.splice(mark);
  return scanQuoted(source, from, holes, true);
};

const scanQuoted = (
  source: string,
  from: number,
  holes: TemplateHole[] | undefined,
  stopAtNewline: boolean,
): StringScan => {
  const quote = source[from];
  const interpolates = quote === '"';
  let value = "";
  let i = from + 1;
  while (i < source.length) {
    const c = source[i];
    if (c === quote) return { value, next: i + 1, terminated: true };
    if (c === "\n" || c === "\r") {
      // A raw newline ends a char literal and is content in a `"` literal. An unterminated `"`
      // stops at its first raw newline, so one quote typed mid-edit does not swallow the file.
      if (!interpolates || stopAtNewline) {
        return { value, next: i, terminated: false };
      }
      value += c;
      i++;
      continue;
    }
    if (c !== "\\") {
      value += c;
      i++;
      continue;
    }
    const e = source[i + 1];
    if (e === undefined) break;
    if (interpolates && e === "{") {
      const hole = scanHole(source, i, holes);
      value += source.slice(i, hole.next);
      i = hole.next;
      continue;
    }
    if (e === "\n" || e === "\r") {
      // Line continuation: the backslash, the newline and the next line's
      // indentation all disappear.
      i += source[i + 2] === "\n" && e === "\r" ? 3 : 2;
      while (source[i] === " " || source[i] === "\t") i++;
      continue;
    }
    if (e === "x") {
      const v = hexValue(source, i + 2, 2);
      if (v >= 0) {
        value += fromCode(v);
        i += 4;
        continue;
      }
    } else if (e === "u") {
      if (source[i + 2] === "{") {
        const close = source.indexOf("}", i + 3);
        if (close > i + 2 && close - (i + 3) <= 6) {
          const v = hexValue(source, i + 3, close - (i + 3));
          if (v >= 0) {
            value += fromCode(v);
            i = close + 1;
            continue;
          }
        }
      } else {
        const v = hexValue(source, i + 2, 4);
        if (v >= 0) {
          value += fromCode(v);
          i += 6;
          continue;
        }
      }
    }
    // A simple escape, or an unknown one kept verbatim.
    value += SIMPLE_ESCAPES[e] ?? e;
    i += 2;
  }
  return { value, next: source.length, terminated: false };
};

/** A `\{…}` hole's CONTENT span — offsets into the source, `\{` and `}` excluded. */
export interface TemplateHole {
  start: number;
  /** Exclusive. The source end for an unterminated hole (mid-edit). */
  end: number;
}

/**
 * Scan the hole opening at `source[from]` (the `\` of `\{`) to one past its closing `}`.
 * Braces nest, `"`/`'` literals are skipped whole by the string scanner, and templates
 * recurse. Newlines are ordinary inside, so callers count breaks in the consumed slice.
 */
export const scanHole = (
  source: string,
  from: number,
  holes?: TemplateHole[],
): { next: number; closed: boolean } => {
  let i = from + 2; // past `\{`
  const holeStart = i;
  let closed = false;
  let depth = 0;
  while (i < source.length) {
    const h = source[i];
    if (h === "}" && depth === 0) {
      i++;
      closed = true;
      break;
    }
    if (h === "{") depth++;
    else if (h === "}") depth--;
    else if (h === '"' || h === "'") i = scanStringLiteral(source, i).next - 1;
    else if (h === "`") i = scanTemplate(source, i).next - 1;
    i++;
  }
  holes?.push({ start: holeStart, end: closed ? i - 1 : source.length });
  return { next: i, closed };
};

/**
 * Scan the template opening at `source[from]` to one past its closing backtick. In text a
 * backslash escapes the next character, `` ` `` closes and `\{` opens a hole; `${` is plain
 * text. `holes` collects this template's own hole spans (not those of nested literals), which
 * signature help re-enters as expression source.
 */
export const scanTemplate = (
  source: string,
  from: number,
  holes?: TemplateHole[],
): { next: number; terminated: boolean } => {
  let i = from + 1;
  while (i < source.length) {
    const c = source[i];
    if (c === "\\") {
      // `\{` opens a hole; every other backslash escapes the next character —
      // which is what makes `\\{` an escaped backslash before an ordinary brace.
      if (source[i + 1] === "{") {
        i = scanHole(source, i, holes).next;
        continue;
      }
      i += 2;
      continue;
    }
    if (c === "`") return { next: i + 1, terminated: true };
    i++;
  }
  return { next: source.length, terminated: false };
};

/** Each line's starting offset, breaking where {@link tokenize} does: offset = `starts[line] + character`. */
export const lineStarts = (text: string): number[] => {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n" || (text[i] === "\r" && text[i + 1] !== "\n")) {
      starts.push(i + 1);
    }
  }
  return starts;
};

/**
 * Every token in order, without whitespace, comments (unless `opts.comments`) or terminated
 * char literals. Every other character is a punct token, so "identifier immediately followed
 * by `(`" means a call and `xs[it]("x")` is not one.
 */
export const tokenize = (
  source: string,
  opts: TokenizeOptions = {},
): LexToken[] => {
  const toks: LexToken[] = [];
  let i = 0;
  let line = 0;
  let lineStart = 0;
  const posAt = (idx: number): LexPos => ({
    line,
    character: idx - lineStart,
  });
  // Advance `line`/`lineStart` over the breaks in `[from, to)`.
  const crossBreaks = (from: number, to: number): void => {
    for (let k = from; k < to; k++) {
      const ch = source[k];
      if (ch === "\n" || (ch === "\r" && source[k + 1] !== "\n")) {
        line++;
        lineStart = k + 1;
      }
    }
  };
  while (i < source.length) {
    const c = source[i];
    if (c === "\n" || c === "\r") {
      crossBreaks(i, i + 1);
      i++;
      continue;
    }
    if (c === " " || c === "\t" || c === "\f" || c === "\v") {
      i++;
      continue;
    }
    if (c === "/" && source[i + 1] === "/") {
      let stop = i;
      while (stop < source.length && source[stop] !== "\n" && source[stop] !== "\r") stop++;
      if (opts.comments === true) {
        toks.push({
          kind: "comment",
          s: source.slice(i, stop),
          start: posAt(i),
          end: posAt(stop),
        });
      }
      i = stop;
      continue;
    }
    if (c === "`") {
      const start = posAt(i);
      const scan = scanTemplate(source, i);
      crossBreaks(i, scan.next);
      const end = posAt(scan.next);
      if (scan.terminated) {
        toks.push({
          kind: "str",
          s: source.slice(i + 1, scan.next - 1),
          start,
          end,
        });
      } else {
        // Unterminated: emit the opening backtick so the scan makes progress.
        toks.push({ kind: "punct", s: c, start, end });
      }
      i = scan.next;
      continue;
    }
    if (c === '"' || c === "'") {
      const start = posAt(i);
      const scan = scanStringLiteral(source, i);
      crossBreaks(i, scan.next);
      const end = posAt(scan.next);
      if (c === '"' && scan.terminated) {
        toks.push({ kind: "str", s: scan.value, start, end });
      } else if (!scan.terminated) {
        // Unterminated: emit nothing, but do not rescan the same characters.
        toks.push({ kind: "punct", s: c, start, end });
      }
      i = scan.next;
      continue;
    }
    const code = source.charCodeAt(i);
    if (isIdentStart(code)) {
      const from = i;
      while (i < source.length && isIdentPart(source.charCodeAt(i))) i++;
      toks.push({
        kind: "ident",
        s: source.slice(from, i),
        start: posAt(from),
        end: posAt(i),
      });
      continue;
    }
    if (isDigit(code)) {
      // A numeric run is one token. A decimal exponent's sign belongs to it (`1e-5`); in
      // `0x1e-5` it does not.
      const from = i;
      const radix = source[i] === "0" && /[xXbBoO]/.test(source[i + 1] ?? "");
      while (i < source.length) {
        const cc = source.charCodeAt(i);
        if (isIdentPart(cc)) i++;
        else if (source[i] === "." && isDigit(source.charCodeAt(i + 1))) i++;
        else if (
          !radix && (source[i] === "+" || source[i] === "-") &&
          (source[i - 1] === "e" || source[i - 1] === "E")
        ) i++;
        else break;
      }
      toks.push({
        kind: "punct",
        s: source.slice(from, i),
        start: posAt(from),
        end: posAt(i),
      });
      continue;
    }
    toks.push({ kind: "punct", s: c, start: posAt(i), end: posAt(i + 1) });
    i++;
  }
  return toks;
};
