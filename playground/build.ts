// Bundles the playground for the browser with esbuild, into playground/dist/: the resolved
// `index.html`, content-hashed entry points and chunks, and the hashed seed (see assets.ts).
// Run via `npm run playground:build`, or `npm run playground` to build and serve.
//
//   * platform "browser", format "esm": binaryen initialises with a top-level await, legal
//     only in ESM output.
//   * conditions ["browser"]: a package's browser export wins over its node one.
//   * `node:*` external: binaryen's Emscripten glue has a runtime-guarded Node branch that
//     esbuild would otherwise fail to resolve.

import * as esbuild from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  cleanDist,
  hashedSeed,
  renderIndexHtml,
  SEED_FALLBACK,
  TEMPLATE,
  writeRunWorkerModule,
  writeSeedModule,
} from "./assets.ts";

const HERE = new URL(".", import.meta.url);
const ROOT = new URL("../", HERE);
const DIST = new URL("dist/", HERE);

const build = async (): Promise<{ js: string; css: string }> => {
  const result = await esbuild.build({
    metafile: true,
    external: ["node:*"],
    absWorkingDir: fileURLToPath(ROOT),
    // The object form names the entry `playground-<hash>.js` (and its `.css`) under `outdir`,
    // which `splitting` requires; chunks sit beside them and load by relative URL.
    entryPoints: { playground: fileURLToPath(new URL("src/main.ts", HERE)) },
    outdir: fileURLToPath(DIST),
    // Hash the entries too; esbuild's entry hash covers the chunks it imports.
    entryNames: "[name]-[hash]",
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["browser"],
    target: "es2022",
    // binaryen is reached only by dynamic import from the WAT renderer (`wasmToWat`), so it lands
    // in its own chunk fetched when the WAT pane opens.
    splitting: true,
    chunkNames: "chunk-[hash]",
    // Monaco imports its CSS (bundled beside the entry) and the codicon `.ttf`, inlined as a data URL.
    loader: { ".ttf": "dataurl" },
    sourcemap: true,
    // Quiet, but surface real problems.
    logLevel: "info",
  });
  for (const w of result.warnings) {
    console.warn(`warn: ${w.text}`);
  }
  // Take the emitted names from the metafile, since esbuild owns the hash: the JS entry is the
  // output whose `entryPoint` is `main.ts`, and `cssBundle` names its CSS.
  const outputs = Object.entries(result.metafile.outputs);
  const entry = outputs.find(([, o]) => o.entryPoint?.endsWith("playground/src/main.ts"));
  if (!entry) throw new Error("esbuild emitted no entry output for src/main.ts");
  const [jsPath, jsMeta] = entry;
  if (!jsMeta.cssBundle) {
    throw new Error("esbuild emitted no CSS bundle for the entry (Monaco styles missing)");
  }
  const base = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
  return { js: base(jsPath), css: base(jsMeta.cssBundle) };
};

// Write the seed into dist under its content-hashed name and return the name. A missing seed
// leaves the page's seed-backed features empty, so it warns: build it with
// `./scripts/refresh-compiler.sh`.
const emitSeed = async (): Promise<string> => {
  const seed = await hashedSeed(new URL("build/vl-compiler.wasm", ROOT));
  if (!seed) {
    console.warn(
      "warn: could not read build/vl-compiler.wasm — the playground's LSP " +
        "features will be disabled. Build the seed with ./scripts/refresh-compiler.sh",
    );
    return SEED_FALLBACK;
  }
  await writeFile(new URL(seed.name, DIST), seed.bytes);
  console.error(`seed: build/vl-compiler.wasm → playground/dist/${seed.name}`);
  return seed.name;
};

// Resolve the template against the emitted names. `index.html` is the one un-hashed file.
const writeIndexHtml = async (assets: { js: string; css: string }): Promise<void> => {
  const html = renderIndexHtml(await readFile(TEMPLATE, "utf8"), assets);
  await writeFile(new URL("index.html", DIST), html);
  console.error(`page: playground/dist/index.html → ${assets.js} + ${assets.css}`);
};

// Empty dist first, so it holds only this build; hash the seed and the run worker before
// bundling, because the bundle imports their generated modules.
await cleanDist(DIST);
await writeSeedModule(await emitSeed());
await writeRunWorkerModule();
await writeIndexHtml(await build());
await esbuild.stop();
