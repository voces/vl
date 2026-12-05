/// <reference lib="dom" />
// The extension's background (a service worker in Chromium, a background page in Firefox): it
// owns the compiler seed and answers the content script. The seed is the rolling release, kept in
// the Cache API under its published SHA-256 and re-checked at most hourly. Imports and std are read
// at the viewed commit from raw.githubusercontent.com and cached forever (a sha names fixed bytes).
// Diagnostics are shown only for a commit the seed's own commit precedes: an older commit was
// written against an older language, and today's compiler would report what was legal then.
// All checker calls run one at a time; the seed instance is not re-entrant across awaits.

import { loadBrowserChecker } from "../../../playground/src/wasmCheckerBrowser.ts";
import type { WasmChecker } from "../../../lsp/src/wasmChecker.ts";
import type { ModuleReader } from "../../../compiler/coreTypes.ts";
import { type FeatureContext, hoverAt, inlayHintsAt } from "../../../lsp/src/features.ts";
import { SEED_URL, stdPath, VL_REPO } from "../src/vl.ts";
import { ext } from "./browser.ts";
import type { Analysis, Ctx, Definition, PullHead, Request, Resolved } from "./protocol.ts";

const HOUR = 3600_000;
const short = (sha: string) => sha.slice(0, 7);
const isSha = (s: string) => /^[0-9a-f]{40}$/.test(s);

// ---- the seed -------------------------------------------------------------------------------

type SeedInfo = { sha256: string; commit: string; checkedAt: number };

const fetchText = async (url: string): Promise<string> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return await r.text();
};

// The published checksum and source commit, from storage while under an hour old.
const seedInfo = async (): Promise<SeedInfo> => {
  const stored = (await ext.storage.local.get("seed")).seed as SeedInfo | undefined;
  if (stored && Date.now() - stored.checkedAt < HOUR) return stored;
  try {
    const sha256 = (await fetchText(SEED_URL + "vl-compiler.wasm.sha256")).trim().split(/\s+/)[0];
    const fp = await fetchText(SEED_URL + "seed-fingerprint.txt");
    const commit = /^commit:\s*([0-9a-f]{40})/m.exec(fp)?.[1] ?? "";
    const info = { sha256, commit, checkedAt: Date.now() };
    await ext.storage.local.set({ seed: info });
    return info;
  } catch (err) {
    if (stored) return stored;
    throw err;
  }
};

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// The seed's bytes, from the cache when its checksum matches, else downloaded and verified.
const seedResponse = async (info: SeedInfo): Promise<Response> => {
  const cache = await caches.open("vl-seed");
  const key = SEED_URL + "vl-compiler.wasm?sha256=" + info.sha256;
  const hit = await cache.match(key);
  if (hit) return hit;
  const r = await fetch(SEED_URL + "vl-compiler.wasm");
  if (!r.ok) throw new Error(`seed download: ${r.status}`);
  const bytes = await r.arrayBuffer();
  const got = hex(await crypto.subtle.digest("SHA-256", bytes));
  if (got !== info.sha256) throw new Error(`seed checksum ${got} is not the published ${info.sha256}`);
  for (const old of await cache.keys()) await cache.delete(old);
  await cache.put(key, new Response(bytes, { headers: { "content-type": "application/wasm" } }));
  return (await cache.match(key))!;
};

let seed: Promise<{ checker: WasmChecker; info: SeedInfo }> | undefined;
const getSeed = () => {
  seed ??= (async () => {
    const info = await seedInfo();
    const checker = await loadBrowserChecker(() => seedResponse(info));
    if (!checker) throw new Error("the compiler seed did not load");
    return { checker, info };
  })();
  seed.catch(() => (seed = undefined));
  return seed;
};

let tail: Promise<unknown> = Promise.resolve();
const serial = <T>(f: () => Promise<T>): Promise<T> => {
  const run = tail.then(f, f);
  tail = run.catch(() => {});
  return run;
};

// ---- sources at a commit --------------------------------------------------------------------

const raw = (owner: string, repo: string, sha: string, path: string) =>
  `https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${path}`;

const source = async (url: string): Promise<string | undefined> => {
  const cache = await caches.open("vl-src");
  const hit = await cache.match(url);
  if (hit) return await hit.text();
  const r = await fetch(url);
  if (!r.ok) return undefined;
  const text = await r.text();
  await cache.put(url, new Response(text));
  return text;
};

// A file's module key is a path that names its commit, so relative imports resolve inside it.
const entryKey = (ctx: Ctx): string =>
  ctx.kind === "file"
    ? `/${ctx.owner}/${ctx.repo}/${ctx.sha}/${ctx.path}`
    : `/snippet/${ctx.id}.vl`;

// std comes from the viewed commit in the VL repository, else from the seed's own commit.
const stdCommit = (ctx: Ctx, info: SeedInfo): string =>
  ctx.kind === "file" && ctx.owner === VL_REPO.owner && ctx.repo === VL_REPO.repo
    ? ctx.sha
    : info.commit;

const readerFor = (ctx: Ctx, info: SeedInfo): ModuleReader => (key) => {
  if (key.startsWith("std:")) {
    return source(raw(VL_REPO.owner, VL_REPO.repo, stdCommit(ctx, info), stdPath(key)));
  }
  if (ctx.kind !== "file") return undefined;
  const prefix = `/${ctx.owner}/${ctx.repo}/${ctx.sha}/`;
  return key.startsWith(prefix)
    ? source(raw(ctx.owner, ctx.repo, ctx.sha, key.slice(prefix.length)))
    : undefined;
};

// ---- requests -------------------------------------------------------------------------------

const api = async (path: string, accept = "application/vnd.github+json"): Promise<Response> =>
  await fetch("https://api.github.com" + path, { headers: { accept } });

const refs = new Map<string, { sha: string; at: number }>();

// `refAndPath` is the URL tail after /blob/: a ref that may hold slashes, then the file path.
const resolve = async (
  owner: string,
  repo: string,
  refAndPath: string,
  hint?: { oid: string; path: string },
): Promise<Resolved> => {
  if (hint && isSha(hint.oid) && refAndPath.endsWith("/" + hint.path)) {
    return { sha: hint.oid, path: hint.path };
  }
  const parts = refAndPath.split("/");
  if (isSha(parts[0])) return { sha: parts[0], path: parts.slice(1).join("/") };
  for (let i = 1; i < parts.length; i++) {
    const ref = parts.slice(0, i).join("/");
    const memo = refs.get(`${owner}/${repo}@${ref}`);
    if (memo && Date.now() - memo.at < 5 * 60_000) return { sha: memo.sha, path: parts.slice(i).join("/") };
    const r = await api(`/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`, "application/vnd.github.sha");
    if (r.status === 404 || r.status === 422) continue;
    if (!r.ok) return null;
    const sha = (await r.text()).trim();
    refs.set(`${owner}/${repo}@${ref}`, { sha, at: Date.now() });
    return { sha, path: parts.slice(i).join("/") };
  }
  return null;
};

const heads = new Map<string, { head: PullHead; at: number }>();

// A PR's head commit, re-read after a minute so a push to the PR is picked up on the next view.
const pull = async (owner: string, repo: string, number: number): Promise<PullHead> => {
  const key = `${owner}/${repo}#${number}`;
  const memo = heads.get(key);
  if (memo && Date.now() - memo.at < 60_000) return memo.head;
  const r = await api(`/repos/${owner}/${repo}/pulls/${number}`);
  if (!r.ok) return null;
  const pr = (await r.json()) as {
    state?: string;
    head?: { sha?: string; repo?: { name?: string; owner?: { login?: string } } };
  };
  const h = pr.head;
  const head = h?.sha && h.repo?.name && h.repo.owner?.login
    ? { owner: h.repo.owner.login, repo: h.repo.name, sha: h.sha, open: pr.state === "open" }
    : null;
  heads.set(key, { head, at: Date.now() });
  return head;
};

const fileSource = (ctx: Ctx): Promise<string | undefined> =>
  ctx.kind === "file" ? source(raw(ctx.owner, ctx.repo, ctx.sha, ctx.path)) : Promise.resolve(undefined);

const descends = new Map<string, boolean>();

// Whether the seed's commit is `sha` or one of its ancestors, for a file in the VL repository;
// an open PR's head and anything outside the VL repository are always checked.
const diagnosticsShown = async (ctx: Ctx, info: SeedInfo): Promise<boolean> => {
  if (ctx.kind !== "file" || ctx.openPr) return true;
  if (ctx.owner !== VL_REPO.owner || ctx.repo !== VL_REPO.repo) return true;
  if (ctx.sha === info.commit) return true;
  const key = info.commit + ".." + ctx.sha;
  const memo = descends.get(key);
  if (memo !== undefined) return memo;
  const r = await api(`/repos/${VL_REPO.owner}/${VL_REPO.repo}/compare/${info.commit}...${ctx.sha}?per_page=1`);
  if (!r.ok) return false;
  const status = ((await r.json()) as { status?: string }).status;
  const shown = status === "ahead" || status === "identical";
  descends.set(key, shown);
  return shown;
};

const featureCtx = (ctx: Ctx, checker: WasmChecker, info: SeedInfo): FeatureContext => ({
  checker,
  entryKey: entryKey(ctx),
  reader: readerFor(ctx, info),
  log: (msg) => console.debug("[vl]", msg),
});

const analyze = async (ctx: Ctx, text: string): Promise<Analysis> => {
  const { checker, info } = await getSeed();
  const shown = await diagnosticsShown(ctx, info);
  return serial(async () => {
    const fc = featureCtx(ctx, checker, info);
    const diagnostics = shown
      ? [...await checker.check(text, fc.entryKey, fc.reader), ...checker.lint(text, fc.entryKey)]
      : [];
    const all = { start: { line: 0, character: 0 }, end: { line: 1 << 30, character: 0 } };
    const inlays = await inlayHintsAt(text, all, fc);
    const note = `VL: checked with the compiler at ${short(info.commit)}` +
      (shown ? "" : "; diagnostics hidden, this commit predates it");
    return { diagnostics, inlays, note, diagnosticsShown: shown };
  });
};

const hover = async (ctx: Ctx, text: string, line: number, character: number) => {
  const { checker, info } = await getSeed();
  return serial(() => hoverAt(text, { line, character }, featureCtx(ctx, checker, info)));
};

// A declaration in another module opens that file at the same commit; a std one opens std there.
const definition = async (
  ctx: Ctx,
  text: string,
  line: number,
  character: number,
): Promise<Definition> => {
  const { checker, info } = await getSeed();
  const fc = featureCtx(ctx, checker, info);
  const site = await serial(() =>
    checker.definitionSiteAt?.(text, fc.entryKey, fc.reader, line, character) ?? Promise.resolve(undefined)
  );
  if (!site) return null;
  const at = site.range.start.line;
  if (site.key === fc.entryKey && ctx.kind === "snippet") return { line: at };
  if (site.key.startsWith("std:")) {
    const { owner, repo } = VL_REPO;
    return { url: `https://github.com/${owner}/${repo}/blob/${stdCommit(ctx, info)}/${stdPath(site.key)}#L${at + 1}` };
  }
  if (ctx.kind !== "file") return null;
  const prefix = `/${ctx.owner}/${ctx.repo}/${ctx.sha}/`;
  if (!site.key.startsWith(prefix)) return null;
  const path = site.key.slice(prefix.length);
  return { url: `https://github.com/${ctx.owner}/${ctx.repo}/blob/${ctx.sha}/${path}#L${at + 1}` };
};

const handle = (req: Request): Promise<unknown> => {
  switch (req.op) {
    case "resolve":
      return resolve(req.owner, req.repo, req.refAndPath, req.hint);
    case "pull":
      return pull(req.owner, req.repo, req.number);
    case "source":
      return fileSource(req.ctx).then((t) => t ?? null);
    case "analyze":
      return analyze(req.ctx, req.source);
    case "hover":
      return hover(req.ctx, req.source, req.line, req.character);
    case "definition":
      return definition(req.ctx, req.source, req.line, req.character);
  }
};

ext.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handle(msg as Request).then(
    (value) => sendResponse({ value }),
    (err) => sendResponse({ error: String(err) }),
  );
  return true;
});
