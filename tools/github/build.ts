// Bundles dist/vl-github.user.js, one IIFE behind the metadata block Tampermonkey and
// Violentmonkey read (the Pages workflow publishes it so the @updateURL below serves updates), and
// dist/extension/, the unpacked extension one manifest serves to Chromium and Firefox. Run via
// `npm run github:build`.

import * as esbuild from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const HERE = new URL(".", import.meta.url);
const URL_BASE = "https://voces.github.io/vl/";
const FILE = "vl-github.user.js";

const header = [
  "// ==UserScript==",
  "// @name         VL on GitHub",
  "// @namespace    https://github.com/voces/vl",
  "// @description  Highlights VL (```vl blocks and .vl files) on github.com, with playground links.",
  "// @version      1." + Math.floor(Date.now() / 1000),
  "// @match        https://github.com/*",
  "// @run-at       document-idle",
  "// @grant        none",
  `// @updateURL    ${URL_BASE}${FILE}`,
  `// @downloadURL  ${URL_BASE}${FILE}`,
  "// ==/UserScript==",
].join("\n");

await esbuild.build({
  entryPoints: [fileURLToPath(new URL("src/userscript.ts", HERE))],
  outfile: fileURLToPath(new URL("dist/" + FILE, HERE)),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  banner: { js: header },
  logLevel: "info",
});

const EXT = new URL("dist/extension/", HERE);
await mkdir(EXT, { recursive: true });
await copyFile(new URL("extension/manifest.json", HERE), new URL("manifest.json", EXT));
await esbuild.build({
  entryPoints: ["background", "content"].map((name) => ({
    in: fileURLToPath(new URL(`extension/${name}.ts`, HERE)),
    out: name,
  })),
  outdir: fileURLToPath(EXT),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  external: ["node:*"],
  logLevel: "info",
});
