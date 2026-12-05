// Bundles the userscript into dist/vl-github.user.js: one IIFE behind the metadata block that
// Tampermonkey and Violentmonkey read. Run via `npm run github:build`; the Pages workflow
// publishes the result beside the playground so the @updateURL below serves updates.

import * as esbuild from "esbuild";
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
