// The tokens of a text that differs from one whose tokens are at hand in a few lines, for the price of
// scanning those lines. A text of 20,000 lines has some 200,000 tokens, and every key makes another text.

import type { Token } from "./tokens.ts";

// Whether scanning goes on after `toks`, those of `text` from `from` until `to`, as it began before them: no
// string or hole of a template is still open.
const isClosed = (text: string, from: number, to: number, toks: readonly Token[]): boolean => {
  let holes = 0, at = from;
  for (const t of toks) {
    const s = text.slice(t.from, t.to);
    if (text.slice(at, t.from).includes("`") || (s.startsWith("`") && !/^`[^`]*`$/.test(s))) return false;
    at = t.to;
    if (t.kind === "template") {
      if (s.startsWith("}")) holes--;
      if (holes < 0) return false;
      if (s.endsWith("{")) holes++;
      else if (!/[^\\]"$/s.test(s)) return false;
    }
    if (t.kind === "string" && !/^"(.*[^\\])?"$/s.test(s)) return false;
  }
  return holes === 0 && !text.slice(at, to).includes("`");
};

// Whether a backtick stands between the first `count` of `toks`.
const isLoose = (text: string, toks: readonly Token[], count: number): boolean => {
  let at = 0;
  for (let k = 0; k < count; k++) {
    if (toks[k].from > at && text.slice(at, toks[k].from).includes("`")) return true;
    at = toks[k].to;
  }
  return false;
};

/**
 * The tokens of `now`, given `toks`, those of `was`: only the lines between the first and the last that
 * differ go to `scan`. Undefined when something there reaches past them, so all of `now` is to be scanned.
 */
export const retokenized = (
  was: string,
  toks: readonly Token[],
  now: string,
  scan: (part: string) => readonly Token[],
): readonly Token[] | undefined => {
  const least = Math.min(was.length, now.length);
  let same = 0;
  while (same < least && was.charCodeAt(same) === now.charCodeAt(same)) same++;
  let tail = 0;
  while (tail < least - same && was.charCodeAt(was.length - 1 - tail) === now.charCodeAt(now.length - 1 - tail)) tail++;
  const from = same === 0 ? 0 : was.lastIndexOf("\n", same - 1) + 1;
  const eol = was.indexOf("\n", was.length - tail);
  const to = eol < 0 ? was.length : eol;
  const moved = now.length - was.length;

  const firstFrom = (at: number): number => {
    let lo = 0, hi = toks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (toks[mid].from < at) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const i = firstFrom(from), j = firstFrom(to);
  const old = toks.slice(i, j);
  if (i > 0 && toks[i - 1].to > from || old.length > 0 && old[old.length - 1].to > to) return undefined;
  // A `/* */` comment is no token, so one is looked for in the text between the tokens around the lines.
  if (was.slice(toks[i - 1]?.to ?? 0, toks[j]?.from ?? was.length).includes("/*")) return undefined;
  // In a hole of a template around the lines, a brace may be the one that ends it.
  let holes = 0;
  for (let k = 0; k < i; k++) {
    const t = toks[k];
    if (t.kind === "template") holes += (t.text.endsWith("{") ? 1 : 0) - (t.text.startsWith("}") ? 1 : 0);
  }
  if (holes !== 0) return undefined;
  if (!isClosed(was, from, to, old)) return undefined;
  const part = now.slice(from, to + moved);
  if (part.includes("/*")) return undefined;
  // A backtick that opens nothing above, for want of another, would end here.
  if (part.includes("`") && isLoose(was, toks, i)) return undefined;
  const fresh = scan(part);
  if (!isClosed(part, 0, part.length, fresh)) return undefined;

  const shift = (t: Token, by: number, lines: number): Token => ({
    kind: t.kind,
    text: t.text,
    start: lines === 0 ? t.start : { line: t.start.line + lines, character: t.start.character },
    end: lines === 0 ? t.end : { line: t.end.line + lines, character: t.end.character },
    from: t.from + by,
    to: t.to + by,
  });
  const lines = (s: string): number => s.split("\n").length - 1;
  const above = i > 0 ? toks[i - 1] : undefined;
  const top = above === undefined ? lines(was.slice(0, from)) : above.end.line + lines(was.slice(above.to, from));
  const further = lines(part) - lines(was.slice(from, to));
  const out = toks.slice(0, i);
  for (const t of fresh) out.push(shift(t, from, top));
  if (moved === 0 && further === 0) for (let k = j; k < toks.length; k++) out.push(toks[k]);
  else for (let k = j; k < toks.length; k++) out.push(shift(toks[k], moved, further));
  return out;
};
