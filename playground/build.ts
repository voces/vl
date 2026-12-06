// Bundles the playground for the browser with esbuild on Node.
//
//   * platform "browser" + format "esm": binaryen@130 self-initializes with a
//     *top-level await* (it instantiates its inlined wasm at module-eval time).
//     TLA is only legal in an ESM output, which is why it runs unmodified in the
//     page. A "node" platform or an IIFE/CJS format would break that.
//   * conditions ["browser"]: pick a package's browser export over its node one.
//   * `node:*` external: binaryen's Emscripten glue has a NODE-only branch
//     guarded at runtime (`if (isNode) { await import("node:module") ... }`). It
//     never executes in a browser, but esbuild would still try to resolve the
//     specifier at bundle time and fail; external, it stays a dead `import()`.
//
// Output: playground/dist/ — a SELF-CONTAINED, deployable directory holding the
// resolved `index.html`, the content-hashed entry points, the code-split chunks
// and the hashed compiler seed. Run via `npm run playground:build` (or
// `npm run playground`, which also serves).
//
// Cache busting (see assets.ts for the full rationale): every asset the browser
// caches carries a content hash in its filename, and the one un-hashed file —
// `index.html`, which points at them — is served no-cache. Shipping a change
// therefore reaches a returning visitor without a hard reload, while a rebuild
// that changes nothing emits byte-identical names and keeps their cache warm.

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
    // The object form names the entry output `playground-<hash>.js` (+ the
    // sibling `playground-<hash>.css`) under `outdir`, which `splitting`
    // requires (it can't target a single `outfile`). The resolved `index.html`
    // written below loads those exact names; the split chunk(s) sit beside them
    // and are fetched lazily by their relative URLs.
    entryPoints: { playground: fileURLToPath(new URL("src/main.ts", HERE)) },
    outdir: fileURLToPath(DIST),
    // Content-hash the ENTRY points, as the chunks already were. These are the
    // two URLs index.html hard-referenced under stable names, so they were the
    // two a browser could serve from cache indefinitely after a ship. esbuild's
    // entry hash covers the chunk specifiers the entry imports, so a change
    // anywhere in the graph propagates out to this name.
    entryNames: "[name]-[hash]",
    bundle: true,
    format: "esm",
    platform: "browser",
    conditions: ["browser"],
    target: "es2022",
    // Code-split so binaryen — reached ONLY via dynamic `import("binaryen")` /
    // `import("./toWasm.ts")` (the WAT renderer `wasmToWat`; codegen is on the
    // seed now) — lands in its own chunk fetched on demand when the WAT pane is
    // shown, instead of being inlined into the ~13 MB-heavier initial bundle.
    splitting: true,
    chunkNames: "chunk-[hash]",
    // Monaco's ESM imports `.css` (its widget styles) and a `.ttf` (the codicon
    // icon font). esbuild bundles the CSS into a sibling `dist/playground.css`
    // (loaded by index.html); inline the font as a data: URL so there's no extra
    // asset to serve. Without these loaders esbuild errors on the imports.
    loader: { ".ttf": "dataurl" },
    sourcemap: true,
    // Quiet, but surface real problems.
    logLevel: "info",
  });
  for (const w of result.warnings) {
    console.warn(`warn: ${w.text}`);
  }
  // Read the emitted entry names out of the metafile rather than reconstructing
  // them: esbuild owns the hash, so asking it is the only way to be sure the
  // names in index.html are the names on disk. The JS entry is the single output
  // whose `entryPoint` is our `main.ts`; `cssBundle` names its style sibling.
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

// Write the compiler seed into dist under its CONTENT-HASHED name, and return
// that name for the generated module the bundle imports. The seed backs the
// playground's LSP features (hover/completion/semantic tokens/inlay/definition/
// format) — the same one the Node LSP and `vl check` run — and it is rebuilt on
// every compiler merge, which made its old stable name the most frequently
// stale URL on the deployed site. A missing seed isn't fatal (the page degrades
// those features to empty), but warn loudly: build it with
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

// Resolve the hand-maintained template against the names esbuild just emitted.
// This is the ONE un-hashed file the browser fetches, so it is also the only one
// that must not be cached (serve.ts sends it no-cache; see assets.ts).
const writeIndexHtml = async (assets: { js: string; css: string }): Promise<void> => {
  const html = renderIndexHtml(await readFile(TEMPLATE, "utf8"), assets);
  await writeFile(new URL("index.html", DIST), html);
  console.error(`page: playground/dist/index.html → ${assets.js} + ${assets.css}`);
};

// Order matters: dist is emptied first so it stays a snapshot of THIS build
// (hashed names would otherwise accumulate forever), and the seed is hashed
// before bundling because esbuild inlines its name via the generated module (the
// run worker's script likewise).
await cleanDist(DIST);
await writeSeedModule(await emitSeed());
await writeRunWorkerModule();
await writeIndexHtml(await build());
