/// <reference lib="dom" />
// The userscript's page half: finds VL code on github.com and repaints it with highlightVl.
// Two places hold VL: a markdown fence (```vl renders as `pre[lang="vl"] > code`, plain text) and
// a .vl file view (one `.react-file-line[data-line-number]` per line, TypeScript-coloured through
// .gitattributes). GitHub navigates without page loads and renders long files lazily, so one
// MutationObserver rescans; painting is idempotent, keyed on a `span[data-vl-t]` wrapper.
// Each fence and file also gets an "Open in playground" link carrying its source in the URL.

import { encodeSource } from "../../../playground/src/share.ts";
import { highlightVl, PLAYGROUND_URL, type Span, VL_EXT, VL_FENCE } from "./vl.ts";

const MARK = "data-vl-t";

const render = (spans: Span[]): HTMLSpanElement => {
  const wrap = document.createElement("span");
  wrap.setAttribute(MARK, "");
  for (const s of spans) {
    if (!s.cls) {
      wrap.append(s.text);
      continue;
    }
    const el = document.createElement("span");
    el.className = s.cls;
    el.textContent = s.text;
    wrap.append(el);
  }
  return wrap;
};

const painted = (el: Element): boolean => el.querySelector(`:scope > span[${MARK}]`) !== null;

const PLAY = "data-vl-play";

// A link that opens `source` in the playground; its href is filled once the source is encoded.
const playLink = (source: string, className: string): HTMLAnchorElement => {
  const a = document.createElement("a");
  a.setAttribute(PLAY, "");
  a.className = className;
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = "Open in playground";
  a.title = "Open this VL in the playground";
  encodeSource(source).then((hash) => (a.href = PLAYGROUND_URL + hash));
  return a;
};

// The fence link shows on hover and focus, as GitHub's copy button does, so it never covers code.
const style = document.createElement("style");
style.textContent = `.snippet-clipboard-content > a[${PLAY}] { opacity: 0 }
.snippet-clipboard-content:hover > a[${PLAY}], a[${PLAY}]:focus { opacity: 1 }`;

const paintFences = () => {
  if (!style.isConnected) document.head?.append(style);
  for (const code of document.querySelectorAll<HTMLElement>(`pre[lang="${VL_FENCE}"] > code`)) {
    if (painted(code)) continue;
    const source = code.textContent ?? "";
    // GitHub wraps a fence in a position-relative box that also holds its copy button.
    const box = code.parentElement?.parentElement;
    if (box && !box.querySelector(`:scope > a[${PLAY}]`)) {
      const a = playLink(source.replace(/\n$/, ""), "btn btn-sm");
      a.style.cssText = "position:absolute;right:8px;bottom:8px;";
      box.append(a);
    }
    const lines = highlightVl(source);
    const wrap = document.createElement("span");
    wrap.setAttribute(MARK, "");
    lines.forEach((spans, i) => {
      if (i > 0) wrap.append("\n");
      wrap.append(...render(spans).childNodes);
    });
    code.replaceChildren(wrap);
  }
};

// The raw text and spans of the .vl file this page shows, fetched once per path.
type Blob = { path: string; src: string; lines: Span[][]; text: string[] };
let blob: Blob | null = null;
let loading: string | null = null;

const blobPath = (): string | null => {
  const p = location.pathname;
  return /^\/[^/]+\/[^/]+\/blob\/.+/.test(p) && p.endsWith(VL_EXT) ? p : null;
};

const loadBlob = (path: string) => {
  if (loading === path || blob?.path === path) return;
  loading = path;
  fetch(path.replace("/blob/", "/raw/"), { credentials: "same-origin" })
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
    .then((src) => {
      if (loading !== path) return;
      const lines = highlightVl(src);
      blob = { path, src, lines, text: lines.map((l) => l.map((s) => s.text).join("")) };
      loading = null;
      schedule();
    })
    .catch(() => {
      if (loading === path) loading = null;
    });
};

const paintBlob = () => {
  const path = blobPath();
  if (!path) return;
  if (blob?.path !== path) return loadBlob(path);
  addBlobLink(blob);
  for (const el of document.querySelectorAll<HTMLElement>(".react-file-line[data-line-number]")) {
    if (painted(el)) continue;
    const n = Number(el.dataset.lineNumber) - 1;
    const want = blob.text[n];
    // A line whose text differs (an edit not yet on the server, a stale fetch) keeps GitHub's paint.
    const have = el.textContent ?? "";
    const tail = have.endsWith("\n") ? "\n" : "";
    if (want === undefined || have.slice(0, have.length - tail.length) !== want) continue;
    // GitHub ends a line with "\n"; an empty line keeps its height only through it.
    const wrap = render(blob.lines[n]);
    wrap.append(tail);
    el.replaceChildren(wrap);
  }
};

// The file header's Raw button is the anchor; the link copies its classes to match it.
const addBlobLink = (b: Blob) => {
  const old = document.querySelector<HTMLAnchorElement>(`a[${PLAY}][data-path]`);
  if (old?.dataset.path === b.path) return;
  old?.remove();
  const raw = document.querySelector<HTMLAnchorElement>('a[data-testid="raw-button"]');
  const group = raw?.parentElement?.parentElement;
  if (!raw || !group) return;
  const a = playLink(b.src, raw.className);
  a.dataset.path = b.path;
  a.style.cssText = "margin-right:8px;";
  group.before(a);
};

let queued = false;
const schedule = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    paintFences();
    paintBlob();
  });
};

new MutationObserver(schedule).observe(document, {
  childList: true,
  subtree: true,
});
schedule();
