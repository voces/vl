/// <reference lib="dom" />
// The extension's content script: page.ts paints, and this adds what needs the compiler, asked
// of the background. Diagnostics are CSS custom highlights over the painted text, so no text node
// moves; inlay hints sit at the end of their line (an inline hint would shift every column after
// it under GitHub's selection overlay). Hover shows the type, docs and any diagnostic under the
// pointer; Ctrl or Cmd + click goes to the definition. A PR diff gets all of it on its new side.
// Positions come from the rendered glyphs (`elementsFromPoint`), which also works beneath the
// overlay GitHub lays over a file view.

import type { VLDiagnostic } from "../../../compiler/diagnostics.ts";
import { blobLine, blobLink, type Blob, type Diff, type Fence, REACT_DIFF_CELL, startPage } from "../src/page.ts";
import { highlightVl } from "../src/vl.ts";
import { ext } from "./browser.ts";
import type { Analysis, Ctx, Definition, Hint, PullHead, Request, Resolved } from "./protocol.ts";

const send = async <T>(req: Request): Promise<T> => {
  const reply = (await ext.runtime.sendMessage(req)) as { value?: T; error?: string } | undefined;
  if (!reply || reply.error !== undefined) throw new Error(reply?.error ?? "no reply");
  return reply.value as T;
};

// ---- what is on the page and what the background said about it ------------------------------

type Target = { ctx: Ctx; source: string; analysis: Analysis | null; line: (n: number) => HTMLElement | null };

let file: (Target & { path: string }) | null = null;
const snippets = new Map<HTMLElement, Target>();
const diffs = new Map<Element, Target | "pending">();

const hash = (s: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
};

// GitHub's page data names the viewed commit on a full load; after a client-side navigation it
// still names the first file, which `resolve` notices by the path.
const pageHint = (): Hint | undefined => {
  const el = document.querySelector('script[data-target="react-app.embeddedData"]');
  let found: Hint | undefined;
  const walk = (o: unknown, depth: number) => {
    if (found || depth > 6 || !o || typeof o !== "object") return;
    const r = o as { refInfo?: { currentOid?: unknown }; path?: unknown };
    if (typeof r.refInfo?.currentOid === "string" && typeof r.path === "string") {
      found = { oid: r.refInfo.currentOid, path: r.path };
      return;
    }
    for (const v of Object.values(o)) walk(v, depth + 1);
  };
  try {
    walk(JSON.parse(el?.textContent ?? "null"), 0);
  } catch { /* no page data: resolve asks the API */ }
  return found;
};

const analyzeInto = (t: Target) => {
  send<Analysis>({ op: "analyze", ctx: t.ctx, source: t.source })
    .then((a) => {
      t.analysis = a;
      decorate();
    })
    .catch((err) => console.debug("[vl] analyze:", err));
};

// A failed lookup (a network error, the API's rate limit) is retried on a paint pass after this.
const RETRY = 15_000;

let tracking = "";

const trackFile = (b: Blob) => {
  if (tracking === b.path) return;
  tracking = b.path;
  file = null;
  const m = /^\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(b.path);
  if (!m) return;
  const [, owner, repo, refAndPath] = m;
  send<Resolved>({ op: "resolve", owner, repo, refAndPath: decodeURI(refAndPath), hint: pageHint() })
    .then((r) => {
      if (!r) throw new Error("commit not resolved");
      if (tracking !== b.path) return;
      file = {
        path: b.path,
        ctx: { kind: "file", owner, repo, sha: r.sha, path: r.path },
        source: b.src,
        analysis: null,
        line: blobLine,
      };
      analyzeInto(file);
    })
    .catch((err) => {
      console.debug("[vl] resolve:", err);
      setTimeout(() => tracking === b.path && (tracking = ""), RETRY);
    });
};

const trackFence = (f: Fence) => {
  if (snippets.has(f.code)) return;
  const t: Target = {
    ctx: { kind: "snippet", id: hash(f.source) },
    source: f.source,
    analysis: null,
    line: (n) => f.code.querySelector<HTMLElement>(`span[data-vl-line="${n}"]`),
  };
  snippets.set(f.code, t);
  analyzeInto(t);
};

// A PR diff's new side is the head commit's file; deleted files and old sides get paint only.
const trackDiff = (d: Diff) => {
  if (diffs.has(d.entry)) return;
  const m = /^\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(location.pathname);
  if (!m) return;
  diffs.set(d.entry, "pending");
  send<PullHead>({ op: "pull", owner: m[1], repo: m[2], number: Number(m[3]) })
    .then(async (head) => {
      if (!head) throw new Error("no PR head");
      const { owner, repo, sha, open } = head;
      const ctx: Ctx = { kind: "file", owner, repo, sha, path: d.path, openPr: open };
      const text = await send<string | null>({ op: "source", ctx });
      if (text === null) return; // deleted on the head: paint only
      const t: Target = { ctx, source: text, analysis: null, line: d.line };
      diffs.set(d.entry, t);
      analyzeInto(t);
    })
    .catch((err) => {
      console.debug("[vl] diff:", err);
      setTimeout(() => diffs.delete(d.entry), RETRY);
    });
};

// ---- decorations ------------------------------------------------------------------------------

const css = document.createElement("style");
css.textContent = `
::highlight(vl-error) { text-decoration: underline wavy var(--fgColor-danger, #d1242f); text-decoration-skip-ink: none }
::highlight(vl-warning) { text-decoration: underline wavy var(--fgColor-attention, #9a6700); text-decoration-skip-ink: none }
::highlight(vl-info) { text-decoration: underline dotted var(--fgColor-muted, #59636e) }
span[data-vl-inlay]::after { content: attr(data-vl-inlay); margin-left: 2ch; color: var(--fgColor-muted, #59636e); font-style: italic }
span[data-vl-status] { align-self: center; margin-right: 8px; font-size: 12px; color: var(--fgColor-muted, #59636e) }
#vl-tip { position: fixed; z-index: 1000; max-width: min(640px, 90vw); padding: 8px 10px; font-size: 12px;
  background: var(--overlay-bgColor, var(--bgColor-default, #fff)); color: var(--fgColor-default, #1f2328);
  border: 1px solid var(--borderColor-default, #d1d9e0); border-radius: 6px;
  box-shadow: var(--shadow-floating-small, 0 8px 24px rgba(0,0,0,.15)) }
#vl-tip pre { margin: 4px 0; white-space: pre-wrap; font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace }
#vl-tip p { margin: 4px 0 }
#vl-tip .vl-sev-error { color: var(--fgColor-danger, #d1242f) }
#vl-tip .vl-sev-warning { color: var(--fgColor-attention, #9a6700) }`;

// The Range over UTF-16 characters [from, to) of a line element's text, or null past its end.
const rangeAt = (el: HTMLElement, from: number, to: number): Range | null => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let pos = 0;
  let started = false;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const len = n.nodeValue?.length ?? 0;
    if (!started && from <= pos + len) {
      range.setStart(n, from - pos);
      started = true;
    }
    if (started && to <= pos + len) {
      range.setEnd(n, to - pos);
      return range;
    }
    pos += len;
  }
  return null;
};

const severityName = (d: VLDiagnostic) =>
  d.severity === "error" ? "vl-error" : d.severity === "warning" ? "vl-warning" : "vl-info";

const lineLength = (t: Target, n: number) => t.source.split("\n")[n]?.length ?? 0;

// The empty inline element whose ::after shows a line's inlay hints, kept before GitHub's "\n".
const anchor = (el: HTMLElement): HTMLSpanElement => {
  const have = el.querySelector<HTMLSpanElement>("span[data-vl-inlay]");
  if (have) return have;
  const a = document.createElement("span");
  a.dataset.vlInlay = "";
  const host = el.querySelector<HTMLElement>(":scope > span[data-vl-t]") ?? el;
  const last = host.lastChild;
  if (last?.nodeType === Node.TEXT_NODE && last.nodeValue?.endsWith("\n")) host.insertBefore(a, last);
  else host.append(a);
  return a;
};

// A hint names its binding (the identifier it follows) or, after a `)`, a function's result.
const inlayText = (t: Target, h: { line: number; char: number; label: string }): string => {
  const before = (t.source.split("\n")[h.line] ?? "").slice(0, h.char);
  if (before.trimEnd().endsWith(")")) return "→ " + h.label.replace(/^:\s*/, "");
  return (/[A-Za-z_][A-Za-z0-9_]*$/.exec(before)?.[0] ?? "") + h.label;
};

const targets = (): Target[] => [
  ...(file ? [file] : []),
  ...snippets.values(),
  ...[...diffs.values()].filter((t): t is Target => t !== "pending"),
];

const decorate = () => {
  if (!css.isConnected) document.head?.append(css);
  const groups: Record<string, Range[]> = { "vl-error": [], "vl-warning": [], "vl-info": [] };
  for (const t of targets()) {
    if (!t.analysis) continue;
    for (const d of t.analysis.diagnostics) {
      const { start, end } = d.range;
      for (let n = start.line; n <= end.line; n++) {
        const el = t.line(n);
        if (!el) continue;
        const from = n === start.line ? start.character : 0;
        let to = n === end.line ? end.character : lineLength(t, n);
        if (to <= from) to = from + 1;
        const r = rangeAt(el, from, to) ?? rangeAt(el, from, from + 1);
        if (r) groups[severityName(d)].push(r);
      }
    }
    const byLine = new Map<number, string[]>();
    for (const h of t.analysis.inlays) byLine.set(h.line, [...(byLine.get(h.line) ?? []), inlayText(t, h)]);
    for (const [n, labels] of byLine) {
      const el = t.line(n);
      if (!el) continue;
      const text = labels.join("   ");
      const a = anchor(el);
      if (a.dataset.vlInlay !== text) a.dataset.vlInlay = text;
    }
  }
  const registry = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  const HighlightCtor = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (registry && HighlightCtor) {
    for (const [name, ranges] of Object.entries(groups)) registry.set(name, new HighlightCtor(...ranges));
  }
  status();
};

const status = () => {
  const link = blobLink();
  const a = file?.analysis;
  let el = document.querySelector<HTMLSpanElement>("span[data-vl-status]");
  if (!link || !a) return el?.remove();
  if (!el || el.previousElementSibling !== link) {
    el?.remove();
    el = document.createElement("span");
    el.dataset.vlStatus = "";
    link.after(el);
  }
  const count = (s: string) => a.diagnostics.filter((d) => d.severity === s).length;
  const errors = count("error"), warnings = count("warning");
  const tally = !a.diagnosticsShown ? "" : errors + warnings === 0
    ? " · no problems"
    : ` · ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`;
  const text = a.note + tally;
  if (el.textContent !== text) el.textContent = text;
};

// ---- pointer: hover and go to definition -------------------------------------------------------

type Hit = { t: Target; line: number; character: number };

const locate = (x: number, y: number): Hit | null => {
  for (const el of document.elementsFromPoint(x, y)) {
    let t: Target | undefined;
    let lineEl: HTMLElement | null = null;
    let line = -1;
    if (file && el instanceof HTMLElement && el.matches(".react-file-line[data-line-number]")) {
      t = file;
      lineEl = el;
      line = Number(el.dataset.lineNumber) - 1;
    } else if (el instanceof HTMLElement && el.closest("span[data-vl-line]")) {
      lineEl = el.closest<HTMLElement>("span[data-vl-line]");
      const code = lineEl?.closest("code");
      t = code ? snippets.get(code as HTMLElement) : undefined;
      line = Number(lineEl?.dataset.vlLine);
    }
    if (!t && el instanceof HTMLElement) {
      const classic = el.closest<HTMLElement>("td.blob-code > span.blob-code-inner");
      const react = classic ? null : el.closest<HTMLElement>(REACT_DIFF_CELL);
      lineEl = classic ?? react;
      if (lineEl) {
        let n: string | undefined;
        if (classic) {
          n = /R(\d+)$/.exec(lineEl.parentElement?.previousElementSibling?.id ?? "")?.[1];
        } else {
          const td = lineEl.closest("td");
          if (td?.getAttribute("data-diff-cell") === "text") {
            n = td.getAttribute("data-diff-side") === "right" ? (td.getAttribute("data-line-number") ?? undefined) : undefined;
          } else {
            n = /R(\d+)$/.exec(td?.getAttribute("data-line-anchor") ?? "")?.[1];
          }
        }
        for (const [entry, d] of diffs) if (d !== "pending" && entry.contains(el)) t = d;
        line = n ? Number(n) - 1 : -1;
        if (line < 0) t = undefined;
      }
    }
    if (!t || !lineEl) continue;
    const character = charAt(lineEl, x, y);
    return character === null ? null : { t, line, character };
  }
  return null;
};

// The UTF-16 offset of the glyph under (x, y) in a line element, or null off its text.
const charAt = (el: HTMLElement, x: number, y: number): number | null => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let pos = 0;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = n.nodeValue ?? "";
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "\n") continue;
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      const r = range.getBoundingClientRect();
      if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return pos + i;
    }
    pos += text.length;
  }
  return null;
};

const tip = document.createElement("div");
tip.id = "vl-tip";

// Hover markdown is code fences and paragraphs; code is highlighted, everything else is text.
const renderMarkdown = (md: string, into: HTMLElement) => {
  const parts = md.split(/```[a-z]*\n([\s\S]*?)```/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const pre = document.createElement("pre");
      highlightVl(part.replace(/\n$/, "")).forEach((spans, j) => {
        if (j > 0) pre.append("\n");
        for (const s of spans) {
          const el = document.createElement("span");
          el.className = s.cls;
          el.textContent = s.text;
          pre.append(el);
        }
      });
      into.append(pre);
      return;
    }
    for (const para of part.split(/\n{2,}/)) {
      if (!para.trim()) continue;
      const p = document.createElement("p");
      p.textContent = para.trim();
      into.append(p);
    }
  });
};

const showTip = (hit: Hit, md: string | null, x: number, y: number) => {
  const diags = hit.t.analysis?.diagnostics.filter((d) => {
    const { start, end } = d.range;
    const after = hit.line > start.line || (hit.line === start.line && hit.character >= start.character);
    const before = hit.line < end.line ||
      (hit.line === end.line && hit.character < Math.max(end.character, start.character + 1));
    return after && before;
  }) ?? [];
  if (!md && diags.length === 0) return hideTip();
  tip.replaceChildren();
  for (const d of diags) {
    const p = document.createElement("p");
    const sev = document.createElement("strong");
    sev.className = `vl-sev-${d.severity}`;
    sev.textContent = d.severity + ": ";
    p.append(sev, d.message);
    tip.append(p);
  }
  if (md) renderMarkdown(md, tip);
  if (!tip.isConnected) document.body.append(tip);
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(x + 12, innerWidth - w - 8)) + "px";
  tip.style.top = (y + 18 + h > innerHeight ? Math.max(8, y - h - 12) : y + 18) + "px";
};

const hideTip = () => tip.remove();

let timer: ReturnType<typeof setTimeout> | undefined;
let shownFor = "";

document.addEventListener("mousemove", (e) => {
  if (tip.contains(e.target as Node)) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const hit = locate(e.clientX, e.clientY);
    const key = hit ? `${hit.t.ctx.kind}:${hit.line}:${hit.character}:${hit.t.source.length}` : "";
    if (key === shownFor) return;
    shownFor = key;
    if (!hit) return hideTip();
    send<string | null>({ op: "hover", ctx: hit.t.ctx, source: hit.t.source, line: hit.line, character: hit.character })
      .then((md) => shownFor === key && showTip(hit, md, e.clientX, e.clientY))
      .catch((err) => console.debug("[vl] hover:", err));
  }, 300);
}, { passive: true });

document.addEventListener("click", (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  const hit = locate(e.clientX, e.clientY);
  if (!hit) return;
  e.preventDefault();
  e.stopPropagation();
  send<Definition>({ op: "definition", ctx: hit.t.ctx, source: hit.t.source, line: hit.line, character: hit.character })
    .then((d) => {
      if (!d) return;
      if ("url" in d) location.assign(d.url);
      else hit.t.line(d.line)?.scrollIntoView({ block: "center" });
    })
    .catch((err) => console.debug("[vl] definition:", err));
}, true);

startPage({
  afterPaint: (fences, b, ds) => {
    for (const f of fences) trackFence(f);
    for (const code of snippets.keys()) if (!code.isConnected) snippets.delete(code);
    for (const d of ds) trackDiff(d);
    for (const entry of diffs.keys()) if (!entry.isConnected) diffs.delete(entry);
    if (b) trackFile(b);
    else if (location.pathname !== tracking) {
      tracking = "";
      file = null;
    }
    decorate();
  },
});
