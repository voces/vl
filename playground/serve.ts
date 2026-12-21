// A static file server for playground/dist/, the deployable build output, so `index.html` can
// load its ESM bundle (a `file://` page will not run module scripts). It sends the cache
// headers assets.ts defines: hashed assets `immutable`, `index.html` `no-cache`.
//
// Run via `npm run playground` (build, then serve) or `npm run playground:serve -- [--port 8000]`.

import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import process from "node:process";
import { cacheControl } from "./assets.ts";

const HERE = new URL(".", import.meta.url);
const ROOT = new URL("dist/", HERE);

const PORT = (() => {
  const i = process.argv.indexOf("--port");
  return i !== -1 ? Number(process.argv[i + 1]) : 8000;
})();

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
};

const contentType = (path: string): string => {
  const dot = path.lastIndexOf(".");
  return (dot !== -1 && MIME[path.slice(dot)]) || "application/octet-stream";
};

const send = (
  res: ServerResponse,
  status: number,
  body: string | Uint8Array,
  headers: Record<string, string>,
): void => {
  res.writeHead(status, headers);
  res.end(body);
};

const PLAIN = { "content-type": "text/plain; charset=utf-8" };

const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const url = new URL(req.url ?? "/", "http://localhost");
  // Resolve against ROOT (index.html by default) and refuse a result outside it.
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  if (rel === "" || rel.endsWith("/")) rel += "index.html";
  const target = new URL(rel, ROOT);
  if (!target.href.startsWith(ROOT.href)) return send(res, 403, "forbidden", PLAIN);
  let body: Uint8Array;
  try {
    body = await readFile(target);
  } catch {
    // A missing index.html means the bundle was never built — say so, rather
    // than a bare 404 that looks like the server is broken.
    if (rel === "index.html") {
      return send(
        res,
        503,
        "playground/dist/index.html is missing — run `npm run playground:build` first.",
        PLAIN,
      );
    }
    return send(res, 404, "not found", PLAIN);
  }
  send(res, 200, body, {
    "content-type": contentType(target.pathname),
    "cache-control": cacheControl(target.pathname),
  });
};

createServer((req, res) => void handler(req, res)).listen(PORT, () => {
  console.error(`VL playground: http://localhost:${PORT}/`);
});
