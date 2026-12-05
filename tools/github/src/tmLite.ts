// A line tokenizer for the TextMate subset that lsp/syntaxes/vital.tmLanguage.json uses: `match`,
// `begin`/`end`, `name`, `captures`/`beginCaptures`/`endCaptures` (names only), `patterns`,
// `include` of `#rule` and `$self`. Any other rule key throws when the grammar compiles, so a
// grammar change that needs more of TextMate fails here loudly instead of painting wrong.
// Regexes run as JS RegExp; `$` is the end of the line, as in TextMate.

export type Token = { text: string; scopes: string[] };

type RawRule = Record<string, unknown>;
type Captures = Record<string, { name?: string }>;

type Rule =
  | { kind: "match"; re: RegExp; name?: string; captures?: Captures }
  | {
    kind: "begin";
    re: RegExp;
    end: string;
    name?: string;
    beginCaptures?: Captures;
    endCaptures?: Captures;
    patterns: Rule[];
  }
  | { kind: "group"; patterns: Rule[] };

const ALLOWED = new Set([
  "match", "begin", "end", "name", "captures", "beginCaptures", "endCaptures", "patterns",
  "include", "comment",
]);

const compileRe = (src: string): RegExp => new RegExp(src, "dg");

/** Compiles a grammar's root `patterns` and `repository`; throws on a key outside the subset. */
export const compileGrammar = (
  grammar: { patterns: RawRule[]; repository: Record<string, RawRule> },
): Rule[] => {
  const repo = new Map<string, Rule>();
  const root: Rule[] = [];
  const pending: Array<[RawRule, (r: Rule) => void]> = [];
  const build = (raw: RawRule): Rule => {
    for (const k of Object.keys(raw)) {
      if (!ALLOWED.has(k)) throw new Error(`tmLite: unsupported grammar key "${k}"`);
    }
    if (typeof raw.include === "string") {
      const inc = raw.include;
      // Resolved after the repository is built, so forward and recursive includes work.
      const proxy: Rule = { kind: "group", patterns: [] };
      pending.push([raw, (r) => {
        (proxy as { patterns: Rule[] }).patterns = r.kind === "group" ? r.patterns : [r];
      }]);
      if (inc !== "$self" && !inc.startsWith("#")) throw new Error(`tmLite: include "${inc}"`);
      return proxy;
    }
    const patterns = ((raw.patterns as RawRule[] | undefined) ?? []).map(build);
    const name = raw.name as string | undefined;
    if (typeof raw.match === "string") {
      return { kind: "match", re: compileRe(raw.match), name, captures: raw.captures as Captures };
    }
    if (typeof raw.begin === "string") {
      if (/\\\d/.test(String(raw.end))) throw new Error("tmLite: back-reference in end");
      return {
        kind: "begin",
        re: compileRe(raw.begin),
        end: String(raw.end),
        name,
        beginCaptures: (raw.beginCaptures ?? raw.captures) as Captures,
        endCaptures: (raw.endCaptures ?? raw.captures) as Captures,
        patterns,
      };
    }
    return { kind: "group", patterns };
  };
  for (const [key, raw] of Object.entries(grammar.repository)) repo.set(key, build(raw));
  for (const raw of grammar.patterns) root.push(build(raw));
  const self: Rule = { kind: "group", patterns: root };
  for (const [raw, set] of pending) {
    const inc = raw.include as string;
    const target = inc === "$self" ? self : repo.get(inc.slice(1));
    if (!target) throw new Error(`tmLite: unknown include "${inc}"`);
    set(target);
  }
  return root;
};

const flat = new WeakMap<Rule[], Rule[]>();

type Frame = { rule: Extract<Rule, { kind: "begin" }>; end: RegExp; scopes: string[] };

/** The tokenizer state carried from one line to the next. */
export type LineState = Frame[];

const flatten = (rules: Rule[], out: Rule[] = [], seen = new Set<Rule>()): Rule[] => {
  for (const r of rules) {
    if (r.kind === "group") {
      if (seen.has(r)) continue;
      seen.add(r);
      flatten(r.patterns, out, seen);
    } else out.push(r);
  }
  return out;
};

const paint = (
  m: RegExpExecArray,
  base: string[],
  name: string | undefined,
  caps: Captures | undefined,
  push: (from: number, to: number, scopes: string[]) => void,
) => {
  const start = m.index, stop = m.index + m[0].length;
  if (stop === start) return;
  const outer = name ? [...base, name] : base;
  const per: string[][] = [];
  for (let i = start; i < stop; i++) per.push(outer);
  const idx = m.indices!;
  for (const [k, c] of Object.entries(caps ?? {})) {
    const span = idx[Number(k)];
    if (!span || !c.name) continue;
    for (let i = span[0]; i < span[1]; i++) per[i - start] = [...per[i - start], c.name];
  }
  let from = start;
  for (let i = start + 1; i <= stop; i++) {
    if (i === stop || per[i - start] !== per[from - start]) {
      push(from, i, per[from - start]);
      from = i;
    }
  }
};

/** Tokenizes one line (no newline) from `state`; returns its tokens and the next line's state. */
export const tokenizeLine = (
  root: Rule[],
  line: string,
  state: LineState,
  baseScope: string,
): { tokens: Token[]; state: LineState } => {
  const stack = [...state];
  const tokens: Token[] = [];
  const push = (from: number, to: number, scopes: string[]) => {
    if (to > from) tokens.push({ text: line.slice(from, to), scopes });
  };
  // A regex's leftmost match from an earlier position stays its answer while that match starts at
  // or after `pos`; reusing it keeps a long line linear instead of rescanning its tail per token.
  const cache = new Map<RegExp, RegExpExecArray | null>();
  const search = (re: RegExp, at: number): RegExpExecArray | null => {
    const hit = cache.get(re);
    if (hit === null || (hit && hit.index >= at)) return hit;
    re.lastIndex = at;
    const m = re.exec(line);
    cache.set(re, m);
    return m;
  };
  let pos = 0;
  for (let guard = 0; guard < line.length * 4 + 64; guard++) {
    const top = stack[stack.length - 1];
    const scopes = top ? top.scopes : [baseScope];
    const list = top ? top.rule.patterns : root;
    let rules = flat.get(list);
    if (!rules) flat.set(list, rules = flatten(list));
    let best: { m: RegExpExecArray; rule: Rule | null } | null = null;
    if (top) {
      const m = search(top.end, pos);
      if (m) best = { m, rule: null };
    }
    for (const r of rules) {
      if (r.kind === "group") continue;
      const m = search(r.re, pos);
      if (m && (!best || m.index < best.m.index)) best = { m, rule: r };
    }
    if (!best) break;
    const { m, rule } = best;
    push(pos, m.index, scopes);
    if (rule === null) {
      paint(m, scopes, undefined, top!.rule.endCaptures, push);
      stack.pop();
    } else if (rule.kind === "match") {
      paint(m, scopes, rule.name, rule.captures, push);
    } else if (rule.kind === "begin") {
      const inner = rule.name ? [...scopes, rule.name] : scopes;
      paint(m, inner, undefined, rule.beginCaptures, push);
      stack.push({ rule, end: compileRe(rule.end), scopes: inner });
    }
    const next = m.index + m[0].length;
    if (next === pos && m[0].length === 0 && rule !== null && rule.kind === "match") {
      // A zero-width match that changes nothing: step past one character.
      push(pos, pos + 1, scopes);
      pos++;
      continue;
    }
    pos = next;
    if (pos > line.length) break;
  }
  const top = stack[stack.length - 1];
  push(pos, line.length, top ? top.scopes : [baseScope]);
  return { tokens, state: stack };
};
