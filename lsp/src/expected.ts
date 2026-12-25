// Completions from the type a place expects: the fields a record literal lacks, the members a
// `match` has no arm for, and the literals a value can be. The checker says what each place
// expects (`expectedAt`); this reads the tokens around the cursor to find the place, and drops
// what is written there already.

import type { Token } from "./tokens.ts";
import type { Completion } from "./typeFeatures.ts";
import { callSiteAt } from "./signatureHelp.ts";
import { lineStarts } from "./utf16Columns.ts";
import type { WasmExpected } from "./wasmChecker.ts";

type Pos = { line: number; character: number };
/** Asks what is expected at a token's start, or of argument `arg` of the function named there. */
type Ask = (at: Pos, arg?: number) => Promise<WasmExpected | undefined>;

const before = (a: Pos, b: Pos): boolean => a.line < b.line || (a.line === b.line && a.character < b.character);

/** The index of the last token that starts before `pos`, or -1. */
export const lastBefore = (toks: readonly Token[], pos: Pos): number => {
  let [lo, hi] = [0, toks.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (before(toks[mid].start, pos)) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
};

/** The string whose text holds `pos`. */
export const stringAt = (toks: readonly Token[], pos: Pos): Token | undefined => {
  const t = toks[lastBefore(toks, pos)];
  return t?.kind === "string" && before(pos, t.end) ? t : undefined;
};

/**
 * `text`, which does not parse, with what the place at `pos` lacks when it parses with that: a
 * value, a pattern's arm, or a condition's block. Everything before the cursor stays where it is.
 */
export const filledAt = async (
  text: string,
  pos: Pos,
  held: Token | undefined,
  parses: (s: string) => boolean | Promise<boolean>,
): Promise<string> => {
  const at = held?.to ?? lineStarts(text)[pos.line] + pos.character;
  const fills = held === undefined ? ['""', '"" => {}', '"" {}'] : [" => {}", " {}"];
  for (const f of fills) {
    const filled = text.slice(0, at) + f + text.slice(at);
    if (await parses(filled)) return filled;
  }
  return text;
};

const OPENERS = ["{", "(", "["];
const CLOSERS = ["}", ")", "]"];
const isOne = (t: Token | undefined, of: readonly string[]): boolean =>
  t !== undefined && t.kind !== "string" && t.kind !== "template" && of.includes(t.text);

const literals = (e: WasmExpected, held: boolean, arms = false): Completion[] => [
  ...e.strings.map((s) => ({ name: held ? s : `"${s}"`, kind: "value" as const })),
  ...(held ? [] : [...e.others, ...(arms ? e.records.map((r) => r.name) : [])]
    .filter((o) => (arms ? /^-?\w+$/ : /^-?\d/).test(o)).map((name) => ({ name, kind: "value" as const }))),
];

/** What fits at `pos` of a parsing text with tokens `all`, the first the likeliest. */
export const expectedCompletions = async (all: readonly Token[], pos: Pos, ask: Ask): Promise<Completion[]> => {
  const toks = all.filter((t) => t.kind !== "comment");
  const held = stringAt(toks, pos);
  const last = lastBefore(toks, pos);
  const word = toks[last]?.kind !== "punct" && toks[last]?.kind !== "operator" && !before(toks[last]?.end ?? pos, pos);
  const cur = held !== undefined || word ? last : -1;
  const prev = cur >= 0 ? last - 1 : last;
  const answer = (items: Completion[]): Completion[] =>
    items.map((c, i) => ({
      ...c,
      sortText: `0${String(i).padStart(4, "0")}`,
      ...(held && {
        range: {
          start: { ...held.start, character: held.start.character + 1 },
          end: { ...held.end, character: held.end.character - 1 },
        },
      }),
    }));

  let open = prev;
  for (let depth = 0; open >= 0; open--) {
    if (isOne(toks[open], CLOSERS)) depth++;
    else if (isOne(toks[open], OPENERS) && depth-- === 0) break;
  }
  // The two tokens of a `=>`.
  const arrowAt = (i: number) => isOne(toks[i], ["="]) && isOne(toks[i + 1], [">"]) && toks[i].to === toks[i + 1].from;
  const first = prev === open || isOne(toks[prev], [","]);

  if (toks[open]?.text === "{") {
    // The names the bracket's own level writes before a `:`, and its patterns before a `=>`.
    const named = new Set<string>();
    const patterns = new Set<string>();
    let close = open;
    for (let depth = 0; close < toks.length; close++) {
      const t = toks[close];
      if (isOne(t, OPENERS)) depth++;
      else if (isOne(t, CLOSERS) && --depth === 0) break;
      if (depth !== 1 || close === cur) continue;
      const [was, next] = [toks[close - 1], toks[close + 1]];
      if (isOne(was, ["{", ","]) && isOne(next, [":", ",", "}"])) named.add(t.text);
      if (isOne(next, ["|"]) || arrowAt(close + 1)) patterns.add(t.text);
    }
    const inField = !first && isOne(toks[prev], [":"]);
    const record = (first || inField) && close < toks.length ? await ask(toks[close].start) : undefined;
    if (record !== undefined) {
      const typed = first ? toks[cur]?.text : toks[prev - 1].text;
      if (!first) named.delete(typed!);
      const fits = record.records.filter((r) =>
        r.clashes.every((c) => c === typed) && [...named].every((n) => r.fields.some((f) => f.name === n))
      );
      const fields = (fits.length > 0 ? fits : record.records).flatMap((r) => r.fields);
      if (!first) {
        const own = fields.filter((f) => f.name === typed).flatMap((f) => literals(f.expected, held !== undefined));
        return answer(own.filter((c, i) => own.findIndex((d) => d.name === c.name) === i));
      }
      const lacking = fields.filter((f, i) =>
        !named.has(f.name) && /^[A-Za-z_]\w*$/.test(f.name) && fields.findIndex((g) => g.name === f.name) === i
      );
      return answer([true, false].flatMap((required) =>
        lacking.filter((f) => f.required === required).map((f) => ({
          name: f.name,
          kind: "property" as const,
          detail: f.type,
          insertText: `${f.name}: `,
        }))
      ));
    }
    const newArm = !arrowAt(prev - 1) && toks[prev].end.line < pos.line;
    const match = first || newArm || isOne(toks[prev], ["|"]) ? await ask(toks[open].start) : undefined;
    if (match !== undefined) {
      const written = (c: Completion) => patterns.has(held ? c.name : c.name.replaceAll('"', ""));
      return answer(literals(match, held !== undefined, true).filter((c) => !written(c)));
    }
  }

  const value = toks[prev + 1];
  const here = cur >= 0 || (value?.start.line === pos.line && value.start.character === pos.character);
  const due = here ? await ask(value.start) : undefined;
  if (due !== undefined) return answer(literals(due, held !== undefined));
  const call = first && cur < 0 ? callSiteAt(all, pos.line, pos.character) : undefined;
  const arg = call && await ask(call.callee, call.activeArgument);
  return arg === undefined ? [] : answer(literals(arg, false));
};
