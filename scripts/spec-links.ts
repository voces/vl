// Gives every docs/spec rule a stable anchor and turns every cross-reference in the spec's prose
// into a markdown link: rule ids (`T4.6`, `§T2`, `types.md §T2.3`), chapter names
// (`narrowing.md`), OPEN-QUESTIONS sections (`§Q1`) and DECISIONS.md section citations
// (`DECISIONS.md §"Title"`, where the title starts exactly one heading). Code is left alone.
// The spec links only within itself and to DECISIONS.md, never to docs/internals.
//
// Run: node scripts/spec-links.ts            rewrite docs/spec in place (idempotent)
//      node scripts/spec-links.ts --check    list what is unlinked or does not resolve
// tests/node/spec_examples.ts runs the check.
//
// Kind: codemod
// Siblings: scripts/codemods/label-at.vl rewrites labels in VL source; this one rewrites markdown
// cross-references in docs/spec, a different input with no shared code.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SPEC = join(ROOT, "docs/spec");
const DECISIONS = "../../DECISIONS.md";

// A rule-id prefix names its chapter.
const CHAPTER: Record<string, string> = {
  D: "diagnostics.md",
  E: "expressions.md",
  L: "lexical.md",
  M: "modules.md",
  N: "narrowing.md",
  S: "statements.md",
  STD: "std.md",
  T: "types.md",
  Q: "OPEN-QUESTIONS.md",
};
const CHAPTERS = Object.values(CHAPTER);

// The anchor of a rule or section id: `T4.8` is `t4-8`, `L7.3a` is `l7-3a`, `T2` is `t2`.
export function anchorOf(id: string): string {
  return id.toLowerCase().replace(/\./g, "-");
}

// GitHub's heading slug: lowercased, punctuation dropped, each space a hyphen; a repeat gets -1, -2.
function slugs(text: string): string[] {
  const seen = new Map<string, number>();
  const out: string[] = [];
  let fence = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    const h = !fence && /^#{1,6} (.*?)\s*#*\s*$/.exec(line);
    if (!h) continue;
    const base = h[1].toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu, "").replace(/ /g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push(n ? `${base}-${n}` : base);
  }
  return out;
}

type Heading = { text: string; slug: string };

function decisionsHeadings(): Heading[] {
  const text = readFileSync(join(ROOT, "DECISIONS.md"), "utf8");
  const heads: string[] = [];
  let fence = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    const h = !fence && /^#{1,6} (.*?)\s*#*\s*$/.exec(line);
    if (h) heads.push(h[1]);
  }
  const s = slugs(text);
  return heads.map((t, i) => ({ text: t, slug: s[i] }));
}

// A quoted title as it reads with its line breaks and blockquote markers folded away.
function flat(s: string): string {
  return s.replace(/\n\s*>?\s*/g, " ").replace(/\s+/g, " ").replace(/…$/, "").trim();
}

// The DECISIONS.md slug a quoted section title names, when it starts exactly one heading.
function decisionsSlug(heads: Heading[], title: string): string | null {
  const t = flat(title);
  const hits = heads.filter((h) => flat(h.text).startsWith(t));
  return hits.length === 1 ? hits[0].slug : null;
}

type Spec = { file: string; text: string };

function specFiles(): Spec[] {
  return readdirSync(SPEC).filter((n) => n.endsWith(".md")).sort()
    .map((f) => ({ file: f, text: readFileSync(join(SPEC, f), "utf8") }));
}

const RULE_LINE = /^(<a id="[^"]*"><\/a>)?\*\*([A-Z]{1,3}\d+\.\d+[a-z]?)\*\*/;
const SECTION_LINE = /^## (<a id="[^"]*"><\/a>)?([A-Z]{1,3}\d+)\. /;

// Every rule and section id each chapter defines, by file.
function defined(specs: Spec[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const { file, text } of specs) {
    const ids = new Set<string>();
    for (const line of text.split("\n")) {
      const m = RULE_LINE.exec(line) ?? SECTION_LINE.exec(line);
      if (m) ids.add(m[2]);
    }
    out.set(file, ids);
  }
  return out;
}

// The chapter an id belongs to, from its prefix.
function chapterOf(id: string): string | null {
  const p = /^[A-Z]+/.exec(id)![0];
  return CHAPTER[p] ?? null;
}

// Splits text into fenced code (kept) and prose (rewritten by `f`).
function mapProse(text: string, f: (prose: string) => string): string {
  return text.split(/(^```[^\n]*\n[\s\S]*?^```[^\n]*$)/m).map((part, i) => (i % 2 ? part : f(part))).join("");
}

// A link whose text may hold one level of brackets (`is T[]`), or an anchor.
const LINK = String.raw`\[(?:[^\[\]\\]|\\.|\[[^\[\]]*\])*\]\([^)\s]*\)|<a id="[^"]*"><\/a>`;
const KEEP = LINK + "|`[^`\\n]*`";
const DEC = String.raw`DECISIONS\.md\s+§"([^"]+)"`;
const ID = String.raw`[A-Z]{1,3}\d+\.\d+[a-z]?`;
const CH = String.raw`(?:${CHAPTERS.map((c) => c.replace(".", "\\.")).join("|")})`;
// A chapter name with an optional id after it; a § id; a bare rule id. Never inside a path or word.
const REF = String.raw`(?<![\w/.#-])(?:(${CH})(?:\s+(§?)(${ID}|[A-Z]{1,3}\d+(?![.\d])))?|§(${ID}|[A-Z]{1,3}\d+)|(${ID}))(?![\w])`;

export function rewrite(file: string, text: string, ids: Map<string, Set<string>>, heads: Heading[]): string {
  const has = (id: string) => {
    const c = chapterOf(id);
    return c !== null && (ids.get(c)?.has(id) ?? false);
  };
  const target = (id: string) => (chapterOf(id) === file ? "" : chapterOf(id)!) + "#" + anchorOf(id);
  // Anchors.
  text = text.split("\n").map((line) => {
    const r = RULE_LINE.exec(line);
    if (r && !r[1]) return `<a id="${anchorOf(r[2])}"></a>` + line;
    const s = SECTION_LINE.exec(line);
    if (s && !s[1]) return line.replace("## ", `## <a id="${anchorOf(s[2])}"></a>`);
    return line;
  }).join("\n");
  return mapProse(text, (prose) => {
    // DECISIONS citations first: their titles hold code spans.
    // A DECISIONS link already written is re-pointed when its heading's slug has moved.
    const linked = String.raw`\[(${DEC})\]\(\.\./\.\./DECISIONS\.md#[^)]*\)`;
    prose = prose.replace(new RegExp(`${linked}|${LINK}|${DEC}`, "g"), (m, cite, linkedTitle, title) => {
      if (cite) {
        const slug = decisionsSlug(heads, linkedTitle);
        return slug ? `[${cite}](${DECISIONS}#${slug})` : m;
      }
      if (!title) return m;
      const slug = decisionsSlug(heads, title);
      return slug ? `[${m}](${DECISIONS}#${slug})` : m;
    });
    return prose.replace(new RegExp(`${KEEP}|${REF}`, "g"), (m, ch, _sect, chId, secId, bare) => {
      if (m.startsWith("[") || m.startsWith("<") || m.startsWith("`")) return m;
      // A rule's own definition is its anchor, not a reference.
      if (ch) {
        if (chId) {
          if (chapterOf(chId) !== ch || !has(chId)) return m;
          return `[${m}](${ch === file ? "" : ch}#${anchorOf(chId)})`;
        }
        return ch === file ? m : `[${m}](${ch})`;
      }
      const id = secId ?? bare;
      if (!has(id)) return m;
      return `[${m}](${target(id)})`;
    });
  }).replace(/\*\*\[([A-Z]{1,3}\d+\.\d+[a-z]?)\]\(#[^)]*\)\*\*/g, "**$1**");
}

// What is wrong with the spec's anchors and links: duplicate anchors, a rule with no anchor, a
// link that resolves to nothing, and a reference left unlinked.
export function problems(): string[] {
  const specs = specFiles();
  const ids = defined(specs);
  const heads = decisionsHeadings();
  const decSlugs = new Set(heads.map((h) => h.slug));
  const anchors = new Map<string, Set<string>>();
  const out: string[] = [];
  for (const { file, text } of specs) {
    const seen = new Set<string>();
    for (const m of text.matchAll(/<a id="([^"]*)"><\/a>/g)) {
      if (seen.has(m[1])) out.push(`${file}: anchor #${m[1]} is defined twice`);
      seen.add(m[1]);
    }
    // A heading's own GitHub slug resolves too.
    for (const s of slugs(text.replace(/<a id="[^"]*"><\/a>/g, ""))) seen.add(s);
    anchors.set(file, seen);
    text.split("\n").forEach((line, i) => {
      const r = RULE_LINE.exec(line) ?? SECTION_LINE.exec(line);
      if (r && r[1] !== `<a id="${anchorOf(r[2])}"></a>`) out.push(`${file}:${i + 1}: ${r[2]} has no anchor #${anchorOf(r[2])}`);
    });
  }
  // The script is idempotent, and the spec is its fixed point: a second run changes nothing.
  for (const { file, text } of specs) {
    const once = rewrite(file, text, ids, heads);
    if (rewrite(file, once, ids, heads) !== once) out.push(`${file}: a second run of the script changes it again (not idempotent)`);
    else if (once !== text) out.push(`${file}: is not the script's output; run node scripts/spec-links.ts`);
  }
  for (const { file, text } of specs) {
    mapProse(text, (prose) => {
      for (const m of prose.matchAll(/\]\(([^)\s]*)\)/g)) {
        const [path, frag] = m[1].split("#");
        if (/^https?:/.test(path)) continue;
        if (path === DECISIONS) {
          if (frag && !decSlugs.has(frag)) out.push(`${file}: DECISIONS.md#${frag} names no heading`);
        } else if (path.startsWith("..")) {
          out.push(`${file}: links outside the spec (${m[1]}); the spec links only within itself and to DECISIONS.md`);
        } else {
          const f = path || file;
          if (!anchors.has(f)) out.push(`${file}: link to ${m[1]}: no such chapter`);
          else if (frag && !anchors.get(f)!.has(frag)) out.push(`${file}: link to ${m[1]}: no such rule`);
        }
      }
      if (prose.includes(")](")) out.push(`${file}: a link nested inside another link's text`);
      const loose = prose.replace(new RegExp(KEEP, "g"), "").replace(/^\*\*[A-Z]{1,3}\d+\.\d+[a-z]?\*\*/gm, "");
      for (const m of loose.matchAll(new RegExp(`(?<![\\w/.#-])(§?${ID}|§[A-Z]{1,3}\\d+)(?![\\w])`, "g"))) {
        const id = m[1].replace("§", "");
        if (!chapterOf(id)) continue;
        const known = ids.get(chapterOf(id)!)?.has(id);
        // A dotless `§D1832` cites another document's section, not a spec rule.
        if (!known && !id.includes(".")) continue;
        out.push(`${file}: ${m[1]} ${known ? "is not linked (run node scripts/spec-links.ts)" : "names no rule"}`);
      }
      return prose;
    });
  }
  return out;
}

if (import.meta.main) {
  if (process.argv.includes("--check")) {
    const p = problems();
    for (const l of p) console.log(l);
    console.log(`spec-links: ${p.length} problem(s)`);
    process.exit(p.length ? 1 : 0);
  }
  const specs = specFiles();
  const ids = defined(specs);
  const heads = decisionsHeadings();
  for (const { file, text } of specs) {
    const out = rewrite(file, text, ids, heads);
    if (out !== text) writeFileSync(join(SPEC, file), out);
  }
}
